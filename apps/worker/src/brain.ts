import { DurableObject } from 'cloudflare:workers';
import {
  b64uEncode,
  buildDeadlineAlert,
  buildPriceAlert,
  buildReportAlert,
  buildSystemAlert,
  buildTeamSummary,
  composePushes,
  defaultLeagues,
  detectRiskChanges,
  detectStatusChanges,
  isQuiet,
  normalizeSettings,
  parseBootstrapPartial,
  priceMoves,
  quietEndsAt,
  sendPush,
  slimPlayer,
  summarizeBootstrapHead,
  teamIssues,
  TAGS,
  type Alert,
  type BootstrapSummary,
  type DeviceSettings,
  type Entry,
  type EntryHistory,
  type EntryPicks,
  type PlayerSlim,
  type PushPayload,
  type PushSubscriptionJSON,
  type TeamSummary,
  type TransferRecord,
  isAllowedPushEndpoint,
} from '@fpl/core';
import { VAPID_SUBJECT, type Env } from './env';
import { FplError, fplJson, fplText } from './fpl';
import { EMPTY_STATE, INTERVALS, nextWake, pickJob, type EngineState, type Job } from './engine/schedule';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const VERSION = 'phase1-2026-12-09';

export interface ApiResult {
  status: number;
  body: unknown;
}

interface DeviceRow {
  id: string;
  settings: string;
  sub: string | null;
  created_at: number;
  last_seen: number;
  last_push_at: number | null;
  last_push_status: number | null;
}

interface Health {
  consecutiveFailures: number;
  failStreakStart: number | null;
  lastError: { at: number; job: string; message: string } | null;
  fplOkAt: number | null;
  fplDownSince: number | null;
  lastPush: { at: number; status: number; ok: boolean; type: string } | null;
  lastTick: { at: number; job: string | null; reason?: string; ok: boolean; ms: number } | null;
}

const EMPTY_HEALTH: Health = {
  consecutiveFailures: 0,
  failStreakStart: null,
  lastError: null,
  fplOkAt: null,
  fplDownSince: null,
  lastPush: null,
  lastTick: null,
};

const LIMITS = {
  maxDevices: 25,
  registerPerIpPerHour: 10,
  testPushPer10Min: 3,
  inboxKeep: 200,
};

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const randomToken = (bytes: number) => b64uEncode(crypto.getRandomValues(new Uint8Array(bytes)));

/**
 * Brain: Durable Object واحد بـ SQLite جواه.
 * بيشيل: الأجهزة (اشتراك + device token + إعدادات)، وصندوق الإشعارات، ومنع التكرار، والـ outbox،
 * وكاش اللعيبة المتابَعين والفرق، وحالة المحرك. والمحرك نفسه بيشتغل هنا (tick).
 */
export class Brain extends DurableObject<Env> {
  private sql: SqlStorage;
  /** في الميموري بس: قبل الوقت ده مفيش شغل، فالتشغيلة تطلع من غير ما تقرا حاجة */
  private sleepUntil = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, settings TEXT NOT NULL, sub TEXT, ua TEXT,
        created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, last_push_at INTEGER, last_push_status INTEGER);
      CREATE TABLE IF NOT EXISTS alert_keys (device_id TEXT NOT NULL, key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (device_id, key));
      CREATE TABLE IF NOT EXISTS inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, created_at INTEGER NOT NULL, type TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL, detail TEXT, url TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, pushed INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS inbox_dev ON inbox (device_id, id);
      CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, inbox_id INTEGER, alert TEXT NOT NULL,
        not_before INTEGER NOT NULL, expires_at INTEGER);
      CREATE TABLE IF NOT EXISTS players (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS teams (team_id INTEGER PRIMARY KEY, entry TEXT NOT NULL, history TEXT NOT NULL, transfers TEXT NOT NULL,
        picks TEXT, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, job TEXT NOT NULL, reason TEXT, ok INTEGER NOT NULL,
        ms INTEGER NOT NULL, note TEXT);
    `);
  }

  // ───────────────────────── meta ─────────────────────────

  private getMeta<T>(k: string): T | null {
    const row = this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0];
    return row ? (JSON.parse(row.v) as T) : null;
  }

  private setMeta(k: string, v: unknown): void {
    this.sql.exec(
      'INSERT INTO meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at',
      k,
      JSON.stringify(v),
      Date.now(),
    );
  }

  private state(): EngineState {
    return { ...EMPTY_STATE, ...(this.getMeta<EngineState>('engine') ?? {}) };
  }

  private health(): Health {
    return { ...EMPTY_HEALTH, ...(this.getMeta<Health>('health') ?? {}) };
  }

  // ───────────────────────── الأجهزة ─────────────────────────

  private devices(): (DeviceRow & { s: DeviceSettings })[] {
    return this.sql
      .exec<DeviceRow & Record<string, SqlStorageValue>>('SELECT id, settings, sub, created_at, last_seen, last_push_at, last_push_status FROM devices')
      .toArray()
      .map((d) => ({ ...d, s: normalizeSettings(JSON.parse(d.settings)) }));
  }

  private async deviceByToken(token: string | null): Promise<(DeviceRow & { s: DeviceSettings }) | null> {
    if (!token || token.length < 20 || token.length > 100) return null;
    const h = await sha256Hex(token);
    const d = this.sql
      .exec<DeviceRow & Record<string, SqlStorageValue>>('SELECT id, settings, sub, created_at, last_seen, last_push_at, last_push_status FROM devices WHERE token_hash = ?', h)
      .toArray()[0];
    if (!d) return null;
    const now = Date.now();
    if (now - d.last_seen > 10 * MIN) this.sql.exec('UPDATE devices SET last_seen = ? WHERE id = ?', now, d.id);
    return { ...d, s: normalizeSettings(JSON.parse(d.settings)) };
  }

  /** rate limit بسيط بنافذة ثابتة */
  private rateLimit(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const r = this.getMeta<{ start: number; n: number }>(`rate:${key}`);
    if (!r || now - r.start >= windowMs) {
      this.setMeta(`rate:${key}`, { start: now, n: 1 });
      return true;
    }
    if (r.n >= max) return false;
    this.setMeta(`rate:${key}`, { start: r.start, n: r.n + 1 });
    return true;
  }

  private trackTeam(teamId: number | null) {
    if (!teamId) return;
    const st = this.state();
    if (!st.teams.some((t) => t.id === teamId)) st.teams.push({ id: teamId, updatedAt: 0 });
    if (!st.staleTeams.includes(teamId)) st.staleTeams.push(teamId);
    this.setMeta('engine', st);
  }

  /** نشيل من المتابعة الفرق اللي مبقاش ليها أجهزة */
  private pruneTeams() {
    const used = new Set(this.devices().map((d) => d.s.teamId).filter(Boolean));
    const st = this.state();
    st.teams = st.teams.filter((t) => used.has(t.id));
    st.staleTeams = st.staleTeams.filter((id) => used.has(id));
    this.setMeta('engine', st);
    for (const row of this.sql.exec<{ team_id: number }>('SELECT team_id FROM teams').toArray()) {
      if (!used.has(row.team_id)) this.sql.exec('DELETE FROM teams WHERE team_id = ?', row.team_id);
    }
  }

  /** يصحّي المحرك بعد ثانيتين (تسجيل جديد أو تغيير إعدادات) من غير ما يستنى الـ cron */
  private async kick() {
    this.sleepUntil = 0;
    const cur = await this.ctx.storage.getAlarm();
    if (!cur || cur > Date.now() + 5000) await this.ctx.storage.setAlarm(Date.now() + 2000);
  }

  async alarm() {
    await this.tick(Date.now(), true);
    // لو لسه فيه شغل مستعجل (فريق جديد ← bootstrap) نكمّل بعد ثانيتين، بحد أقصى كام لفة
    const st = this.state();
    const due = pickJob(st, Date.now(), this.outboxDue(Date.now()));
    const n = (this.getMeta<number>('alarm_chain') ?? 0) + 1;
    if (due && n < 6 && (st.staleTeams.length || st.forceBootstrap || due.name === 'deliver')) {
      this.setMeta('alarm_chain', n);
      await this.ctx.storage.setAlarm(Date.now() + 2000);
    } else this.setMeta('alarm_chain', 0);
  }

  // ───────────────────────── الـ API ─────────────────────────

  async api(op: string, token: string | null, body: any, meta: { ip?: string; ua?: string } = {}): Promise<ApiResult> {
    if (op === 'register') return this.register(body, meta);
    const dev = await this.deviceByToken(token);
    if (!dev) return { status: 401, body: { error: 'unauthorized' } };
    switch (op) {
      case 'settings.get':
        return { status: 200, body: { settings: dev.s, subscribed: !!dev.sub } };
      case 'settings.put': {
        const s = normalizeSettings(body?.settings ?? body, dev.s);
        this.sql.exec('UPDATE devices SET settings = ? WHERE id = ?', JSON.stringify(s), dev.id);
        const st = this.state();
        if (s.teamId !== dev.s.teamId) {
          this.trackTeam(s.teamId);
          this.pruneTeams();
        }
        if (s.watchlist.join() !== dev.s.watchlist.join()) {
          const st2 = this.state();
          st2.forceBootstrap = true;
          this.setMeta('engine', st2);
        }
        void st;
        await this.kick();
        return { status: 200, body: { settings: s } };
      }
      case 'subscribe': {
        const sub = body?.subscription as PushSubscriptionJSON | undefined;
        if (!sub || typeof sub.endpoint !== 'string' || !sub.keys?.p256dh || !sub.keys?.auth || sub.endpoint.length > 1000)
          return { status: 400, body: { error: 'bad_subscription' } };
        if (!isAllowedPushEndpoint(sub.endpoint)) return { status: 400, body: { error: 'push_host_not_allowed' } };
        const clean = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
        this.sql.exec('UPDATE devices SET sub = ?, ua = ? WHERE id = ?', JSON.stringify(clean), (meta.ua ?? '').slice(0, 200), dev.id);
        return { status: 200, body: { ok: true } };
      }
      case 'unsubscribe':
        this.sql.exec('UPDATE devices SET sub = NULL WHERE id = ?', dev.id);
        this.sql.exec('DELETE FROM outbox WHERE device_id = ?', dev.id);
        return { status: 200, body: { ok: true } };
      case 'test-push':
        return this.testPush(dev);
      case 'inbox': {
        const items = this.sql
          .exec('SELECT id, created_at, type, title, body, detail, url, read, pushed FROM inbox WHERE device_id = ? ORDER BY id DESC LIMIT 100', dev.id)
          .toArray();
        return { status: 200, body: { items, unread: this.unread(dev.id) } };
      }
      case 'inbox.read': {
        const ids: number[] = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => Number.isInteger(x)).slice(0, 200) : [];
        if (body?.all) this.sql.exec('UPDATE inbox SET read = 1 WHERE device_id = ?', dev.id);
        else for (const id of ids) this.sql.exec('UPDATE inbox SET read = 1 WHERE device_id = ? AND id = ?', dev.id, id);
        return { status: 200, body: { unread: this.unread(dev.id) } };
      }
      case 'status':
        return { status: 200, body: this.statusReport(dev) };
      case 'team':
        return this.teamView(dev);
      case 'device.delete':
        this.sql.exec('DELETE FROM devices WHERE id = ?', dev.id);
        this.sql.exec('DELETE FROM inbox WHERE device_id = ?', dev.id);
        this.sql.exec('DELETE FROM outbox WHERE device_id = ?', dev.id);
        this.sql.exec('DELETE FROM alert_keys WHERE device_id = ?', dev.id);
        this.pruneTeams();
        return { status: 200, body: { ok: true } };
      default:
        return { status: 404, body: { error: 'unknown_op' } };
    }
  }

  private unread(deviceId: string): number {
    return this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM inbox WHERE device_id = ? AND read = 0', deviceId).one().n;
  }

  private async register(body: any, meta: { ip?: string; ua?: string }): Promise<ApiResult> {
    const teamId = Number(body?.teamId);
    if (!Number.isInteger(teamId) || teamId < 1 || teamId > 99_999_999) return { status: 400, body: { error: 'bad_team_id' } };
    if (!this.rateLimit(`register:${meta.ip ?? 'unknown'}`, LIMITS.registerPerIpPerHour, HOUR)) return { status: 429, body: { error: 'rate_limited' } };
    const count = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM devices').one().n;
    if (count >= LIMITS.maxDevices) return { status: 403, body: { error: 'too_many_devices' } };

    // نتأكد إن الفريق موجود وناخد الدوريات الافتراضية
    let entry: Entry;
    try {
      entry = await fplJson<Entry>(`entry/${teamId}/`);
    } catch (e) {
      if (e instanceof FplError && e.status === 404) return { status: 404, body: { error: 'team_not_found' } };
      return { status: 502, body: { error: 'fpl_unavailable' } };
    }
    const settings = normalizeSettings({ ...(body?.settings ?? {}), teamId, leagues: defaultLeagues(entry) });
    const token = randomToken(32);
    const id = randomToken(12);
    const now = Date.now();
    this.sql.exec(
      'INSERT INTO devices (id, token_hash, settings, ua, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      await sha256Hex(token),
      JSON.stringify(settings),
      (meta.ua ?? '').slice(0, 200),
      now,
      now,
    );
    this.trackTeam(teamId);
    await this.kick();
    return { status: 200, body: { token, settings, team: { id: entry.id, name: entry.name, manager: `${entry.player_first_name} ${entry.player_last_name}` } } };
  }

  private vapid() {
    if (!this.env.VAPID_PUBLIC_KEY || !this.env.VAPID_PRIVATE_JWK) throw new Error('VAPID keys missing');
    return { publicKey: this.env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(this.env.VAPID_PRIVATE_JWK) as JsonWebKey };
  }

  private async testPush(dev: DeviceRow & { s: DeviceSettings }): Promise<ApiResult> {
    if (!dev.sub) return { status: 409, body: { error: 'not_subscribed' } };
    if (!this.rateLimit(`test:${dev.id}`, LIMITS.testPushPer10Min, 10 * MIN)) return { status: 429, body: { error: 'rate_limited', retryInSec: 600 } };
    const now = Date.now();
    const alert: Alert = {
      type: 'test',
      key: `test:${now}`,
      title: '✅ تجربة إشعار',
      body: `لو شايف الرسالة دي يبقى الإشعارات شغالة. ${new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }).format(now)}`,
      url: '/inbox',
      urgency: 'high',
    };
    const inboxId = this.insertInbox(dev.id, alert, now);
    const payload: PushPayload = { title: alert.title, body: alert.body, url: alert.url, tag: TAGS.test, badge: this.unread(dev.id), ts: now };
    const r = await this.pushTo(dev.id, JSON.parse(dev.sub) as PushSubscriptionJSON, payload, { ttl: 600, urgency: 'high' }, 'test');
    if (r.ok) this.sql.exec('UPDATE inbox SET pushed = 1 WHERE id = ?', inboxId);
    return { status: r.ok ? 200 : 502, body: r };
  }

  private async pushTo(
    deviceId: string,
    sub: PushSubscriptionJSON,
    payload: PushPayload,
    opts: { ttl: number; urgency: 'high' | 'normal' | 'low' },
    type: string,
  ): Promise<{ ok: boolean; status: number; gone?: boolean; detail?: string }> {
    const now = Date.now();
    let r: { ok: boolean; status: number; gone?: boolean; detail?: string };
    try {
      r = await sendPush(sub, payload, this.vapid(), VAPID_SUBJECT, opts);
    } catch (e) {
      r = { ok: false, status: 0, detail: String((e as Error).message).slice(0, 200) };
    }
    this.sql.exec('UPDATE devices SET last_push_at = ?, last_push_status = ? WHERE id = ?', now, r.status, deviceId);
    if (r.gone) {
      // الاشتراك مات (404/410): نمسحه، والصندوق بيفضل
      this.sql.exec('UPDATE devices SET sub = NULL WHERE id = ?', deviceId);
      this.sql.exec('DELETE FROM outbox WHERE device_id = ?', deviceId);
    }
    const h = this.health();
    h.lastPush = { at: now, status: r.status, ok: r.ok, type };
    this.setMeta('health', h);
    return r;
  }

  // ───────────────────────── التنبيهات ─────────────────────────

  private insertInbox(deviceId: string, a: Alert, now: number): number {
    this.sql.exec(
      'INSERT INTO inbox (device_id, created_at, type, title, body, detail, url) VALUES (?, ?, ?, ?, ?, ?, ?)',
      deviceId,
      now,
      a.type,
      a.title,
      a.body,
      a.detail ?? null,
      a.url,
    );
    return this.sql.exec<{ id: number }>('SELECT last_insert_rowid() AS id').one().id;
  }

  /**
   * يحط التنبيه في الصندوق وفي الـ outbox، مع منع التكرار واحترام الإعدادات وساعات الهدوء.
   * بيرجّع true لو التنبيه جديد.
   */
  enqueue(dev: { id: string; sub: string | null; s: DeviceSettings }, a: Alert, now: number): boolean {
    if (a.type !== 'test' && !dev.s.notify[a.type]) return false;
    this.sql.exec('INSERT OR IGNORE INTO alert_keys (device_id, key, created_at) VALUES (?, ?, ?)', dev.id, a.key, now);
    if (this.sql.exec<{ n: number }>('SELECT changes() AS n').one().n === 0) return false;
    const inboxId = this.insertInbox(dev.id, a, now);
    if (!dev.sub) return true;
    const notBefore = a.bypassQuiet ? now : quietEndsAt(now, dev.s.quiet);
    if (a.expiresAt && notBefore >= a.expiresAt) return true; // هيوصل بعد ما يبقى ملوش لازمة: الصندوق بس
    this.sql.exec(
      'INSERT INTO outbox (device_id, inbox_id, alert, not_before, expires_at) VALUES (?, ?, ?, ?, ?)',
      dev.id,
      inboxId,
      JSON.stringify(a),
      notBefore,
      a.expiresAt ?? null,
    );
    return true;
  }

  private outboxDue(now: number): boolean {
    return this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM outbox WHERE not_before <= ?', now).one().n > 0;
  }

  private outboxNext(): number | null {
    return this.sql.exec<{ t: number | null }>('SELECT MIN(not_before) AS t FROM outbox').one().t;
  }

  private async deliver(now: number): Promise<string> {
    const rows = this.sql
      .exec<{ id: number; device_id: string; inbox_id: number; alert: string; expires_at: number | null }>(
        'SELECT id, device_id, inbox_id, alert, expires_at FROM outbox WHERE not_before <= ? ORDER BY id LIMIT 100',
        now,
      )
      .toArray();
    const byDev = new Map<string, typeof rows>();
    for (const r of rows) byDev.set(r.device_id, [...(byDev.get(r.device_id) ?? []), r]);
    let sent = 0;
    let failed = 0;
    for (const [deviceId, list] of byDev) {
      for (const r of list) this.sql.exec('DELETE FROM outbox WHERE id = ?', r.id);
      const live = list.filter((r) => !r.expires_at || r.expires_at > now);
      const dev = this.sql.exec<{ sub: string | null }>('SELECT sub FROM devices WHERE id = ?', deviceId).toArray()[0];
      if (!dev?.sub || !live.length) continue;
      const alerts = live.map((r) => JSON.parse(r.alert) as Alert);
      const pushes = composePushes(alerts, this.unread(deviceId), now);
      const urgency = alerts.some((a) => a.urgency === 'high') ? 'high' : 'normal';
      const minExp = Math.min(...alerts.map((a) => a.expiresAt ?? now + 24 * HOUR));
      const ttl = Math.max(60, Math.min(24 * 3600, Math.floor((minExp - now) / 1000)));
      for (const p of pushes) {
        const r = await this.pushTo(deviceId, JSON.parse(dev.sub) as PushSubscriptionJSON, p, { ttl, urgency }, alerts.map((a) => a.type).join(','));
        if (r.ok) sent++;
        else failed++;
        if (r.gone) break;
      }
      for (const r of live) this.sql.exec('UPDATE inbox SET pushed = 1 WHERE id = ?', r.inbox_id);
    }
    if (failed && !sent) throw new Error(`push failed for ${failed} notifications`);
    return `sent ${sent}, failed ${failed}`;
  }

  // ───────────────────────── البيانات ─────────────────────────

  private boot(): BootstrapSummary | null {
    return this.getMeta<BootstrapSummary>('boot');
  }

  private playersMap(ids?: Iterable<number>): Map<number, PlayerSlim> {
    const m = new Map<number, PlayerSlim>();
    const rows = this.sql.exec<{ id: number; data: string }>('SELECT id, data FROM players').toArray();
    const want = ids ? new Set(ids) : null;
    for (const r of rows) if (!want || want.has(r.id)) m.set(r.id, JSON.parse(r.data) as PlayerSlim);
    return m;
  }

  private teamRaw(teamId: number) {
    const r = this.sql
      .exec<{ entry: string; history: string; transfers: string; picks: string | null; updated_at: number }>(
        'SELECT entry, history, transfers, picks, updated_at FROM teams WHERE team_id = ?',
        teamId,
      )
      .toArray()[0];
    if (!r) return null;
    return {
      entry: JSON.parse(r.entry) as Entry,
      history: JSON.parse(r.history) as EntryHistory,
      transfers: JSON.parse(r.transfers) as TransferRecord[],
      picks: r.picks ? (JSON.parse(r.picks) as EntryPicks) : null,
      updatedAt: r.updated_at,
    };
  }

  private teamSummary(teamId: number | null, s?: DeviceSettings, players?: Map<number, PlayerSlim>): TeamSummary | null {
    if (!teamId) return null;
    const raw = this.teamRaw(teamId);
    const boot = this.boot();
    if (!raw?.picks || !boot) return null;
    return buildTeamSummary({
      entry: raw.entry,
      history: raw.history,
      transfers: raw.transfers,
      picks: raw.picks,
      players: players ?? this.playersMap(),
      boot,
      ftOverride: s?.ftOverride ?? null,
    });
  }

  private trackedIds(): Set<number> {
    const ids = new Set<number>();
    for (const r of this.sql.exec<{ picks: string | null }>('SELECT picks FROM teams').toArray()) {
      if (r.picks) for (const p of (JSON.parse(r.picks) as EntryPicks).picks) ids.add(p.element);
    }
    for (const d of this.devices()) for (const w of d.s.watchlist) ids.add(w);
    return ids;
  }

  private teamView(dev: DeviceRow & { s: DeviceSettings }): ApiResult {
    const boot = this.boot();
    const players = this.playersMap();
    const team = this.teamSummary(dev.s.teamId, dev.s, players);
    const st = this.state();
    const next = boot?.events.find((e) => e.is_next) ?? null;
    if (!team || !boot) return { status: 200, body: { pending: true, next } };
    const watch = dev.s.watchlist.map((id) => players.get(id)).filter(Boolean);
    const squadPlayers = Object.fromEntries(team.squad.map((p) => [p.id, players.get(p.id)]).filter(([, p]) => p));
    return {
      status: 200,
      body: {
        team,
        issues: teamIssues(team, players, next?.id ?? team.event + 1),
        players: squadPlayers,
        followed: dev.s.leagues,
        watchlist: watch,
        teams: Object.fromEntries(boot.teams.map((t) => [t.id, t.short_name])),
        next,
        current: boot.events.find((e) => e.is_current) ?? null,
        priceDeadline: boot.priceChangeDeadlines.find((d) => Date.parse(d) > Date.now()) ?? null,
        dataAt: { boot: st.lastRun.bootstrap ?? null, team: this.teamRaw(team.teamId)?.updatedAt ?? null },
      },
    };
  }

  private statusReport(dev: DeviceRow & { s: DeviceSettings }) {
    const st = this.state();
    const h = this.health();
    const now = Date.now();
    const runs = this.sql.exec('SELECT at, job, reason, ok, ms, note FROM runs ORDER BY id DESC LIMIT 15').toArray();
    const next = st.deadlines.filter((d) => d.at > now).sort((a, b) => a.at - b.at)[0] ?? null;
    return {
      version: VERSION,
      now,
      engine: {
        lastTick: h.lastTick,
        lastRun: st.lastRun,
        nextWake: nextWake(st, now, this.outboxNext()),
        nextDeadline: next,
        reminders: st.done,
        reportedGw: st.reportedGw,
        currentGw: st.currentGw,
        runs,
      },
      push: { lastPush: h.lastPush, subscribed: !!dev.sub, deviceLastPush: dev.last_push_at ? { at: dev.last_push_at, status: dev.last_push_status } : null },
      errors: { lastError: h.lastError, consecutiveFailures: h.consecutiveFailures },
      fpl: { okAt: h.fplOkAt, downSince: h.fplDownSince, eventStatus: this.getMeta('event_status') },
      counts: {
        devices: this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM devices').one().n,
        subscribed: this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM devices WHERE sub IS NOT NULL').one().n,
        outbox: this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM outbox').one().n,
        trackedPlayers: this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM players').one().n,
      },
      quietNow: isQuiet(now, dev.s.quiet),
    };
  }

  // ───────────────────────── المحرك ─────────────────────────

  /** نبضة الـ cron. بيطلع على طول لو مفيش شغل. */
  async tick(scheduledTime: number = Date.now(), force = false): Promise<{ job: string | null; reason?: string; ok?: boolean; note?: string }> {
    const now = Math.max(scheduledTime, Date.now());
    if (!force && now < this.sleepUntil) return { job: null, reason: 'sleep' };
    const st = this.state();
    const job = pickJob(st, now, this.outboxDue(now));
    if (!job) {
      this.sleepUntil = nextWake(st, now, this.outboxNext());
      return { job: null, reason: 'idle' };
    }
    this.sleepUntil = 0;
    const t0 = Date.now();
    let ok = true;
    let note = '';
    try {
      note = await this.runJob(job, now);
    } catch (e) {
      ok = false;
      note = String((e as Error).message ?? e).slice(0, 300);
      this.onFailure(job, e, now);
    }
    const ms = Date.now() - t0;
    if (ok) this.onSuccess(job, now);
    this.sql.exec('INSERT INTO runs (at, job, reason, ok, ms, note) VALUES (?, ?, ?, ?, ?, ?)', now, job.name, job.reason, ok ? 1 : 0, ms, note);
    const h = this.health();
    h.lastTick = { at: now, job: job.name, reason: job.reason, ok, ms };
    this.setMeta('health', h);
    this.checkHealthAlerts(now);
    console.log(JSON.stringify({ engine: job.name, reason: job.reason, ok, ms, note }));
    return { job: job.name, reason: job.reason, ok, note };
  }

  private onSuccess(job: Job, now: number) {
    const h = this.health();
    h.consecutiveFailures = 0;
    h.failStreakStart = null;
    if (job.name !== 'deliver' && job.name !== 'deadline' && job.name !== 'report') {
      h.fplOkAt = now;
      h.fplDownSince = null;
    }
    this.setMeta('health', h);
  }

  private onFailure(job: Job, e: unknown, now: number) {
    const h = this.health();
    h.consecutiveFailures++;
    h.failStreakStart ??= now;
    h.lastError = { at: now, job: job.name, message: String((e as Error).message ?? e).slice(0, 300) };
    if (e instanceof FplError) h.fplDownSince ??= now;
    this.setMeta('health', h);
    // منعًا للّف: نعلّم الشغلانة إنها اتجرّبت
    const st = this.state();
    if (job.name === 'teams' && job.arg?.teamId) {
      const t = st.teams.find((x) => x.id === job.arg!.teamId);
      if (t) t.attemptAt = now;
      if (st.report?.stage === 'teams') st.report.teamsDone.push(job.arg.teamId);
    } else if (job.name === 'bootstrap') {
      st.lastRun.bootstrap = now;
      st.forceBootstrap = false;
      if (st.report?.stage === 'boot') st.report.stage = 'teams';
    } else if (job.name === 'deadline' && job.arg?.kind) {
      // التذكير مايتأخرش أكتر من 10 دقايق: بعدها بيتعلّم إنه خلص
      const k = `${job.arg.kind}:${job.arg.gw}:tries`;
      st.done[k] = (st.done[k] ?? 0) + 1;
      if (st.done[k]! >= 10) st.done[`${job.arg.kind}:${job.arg.gw}`] = now;
    } else if (job.name === 'report') {
      st.report = null;
    } else if (job.name === 'deliver') {
      // الـ outbox اتمسح جوه deliver، فمفيش حاجة
    } else {
      st.lastRun[job.name] = now;
    }
    this.setMeta('engine', st);
  }

  private checkHealthAlerts(now: number) {
    const h = this.health();
    const alerts: Alert[] = [];
    if (h.consecutiveFailures >= 3 && h.failStreakStart)
      alerts.push(buildSystemAlert(`fail:${h.failStreakStart}`, 'المحرك بيفشل', `${h.consecutiveFailures} مرات ورا بعض. آخر خطأ: ${h.lastError?.message ?? '-'}`));
    if (h.fplDownSince && now - h.fplDownSince >= 90 * MIN)
      alerts.push(buildSystemAlert(`fpl:${h.fplDownSince}`, 'FPL مش بيرد', `من ${Math.round((now - h.fplDownSince) / MIN)} دقيقة. البيانات اللي قدامك ممكن تكون قديمة.`));
    if (!alerts.length) return;
    for (const d of this.devices()) for (const a of alerts) this.enqueue(d, a, now);
  }

  private async runJob(job: Job, now: number): Promise<string> {
    switch (job.name) {
      case 'deliver':
        return this.deliver(now);
      case 'bootstrap':
        return this.jobBootstrap(now);
      case 'teams':
        return this.jobTeam(job.arg!.teamId!, now);
      case 'eventStatus':
        return this.jobEventStatus(now);
      case 'fixtures':
        return this.jobFixtures(now);
      case 'deadline':
        return this.jobDeadline(job.arg!.kind!, job.arg!.gw!, now);
      case 'report':
        return this.jobReport(job.arg!.gw!, now);
    }
  }

  /** bootstrap: تحميل واحد + قراية جزئية للعيبة المتابَعين + مقارنة بالنسخة اللي فاتت (شغل خفيف) */
  private async jobBootstrap(now: number): Promise<string> {
    const ids = this.trackedIds();
    const text = await fplText('bootstrap-static/');
    let parsed = parseBootstrapPartial<Record<string, any>, Record<string, unknown>>(text, ids);
    let mode = 'partial';
    if (!parsed) {
      // الشكل اتغير: نرجع للفك الكامل
      const full = JSON.parse(text) as Record<string, any>;
      const { elements, ...head } = full;
      parsed = { head, elements: new Map((elements as any[]).filter((e) => ids.has(e.id)).map((e) => [e.id, e])) };
      mode = 'full';
    }
    const boot = summarizeBootstrapHead(parsed.head);
    this.setMeta('boot', boot);
    const prev = this.playersMap(ids);
    const cur = new Map<number, PlayerSlim>();
    for (const [id, el] of parsed.elements) {
      const p = slimPlayer(el);
      cur.set(id, p);
      this.sql.exec(
        'INSERT INTO players (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        id,
        JSON.stringify(p),
        now,
      );
    }
    this.sql.exec(`DELETE FROM players WHERE id NOT IN (${[...ids].join(',') || '0'})`);

    const st = this.state();
    st.lastRun.bootstrap = now;
    st.forceBootstrap = false;
    st.deadlines = boot.events.filter((e) => Date.parse(e.deadline_time) > now - 2 * 24 * HOUR).slice(0, 6).map((e) => ({ gw: e.id, at: Date.parse(e.deadline_time) }));
    st.priceDeadlines = boot.priceChangeDeadlines.map((d) => Date.parse(d)).filter((t) => t > now - HOUR);
    st.currentGw = boot.events.find((e) => e.is_current)?.id ?? null;
    if (st.report?.stage === 'boot') st.report.stage = 'teams';
    this.setMeta('engine', st);

    // التنبيهات: إصابات وحالة (4)، و scout_risks (7)، والأسعار (6) قبل التغيير
    const nextGw = boot.events.find((e) => e.is_next)?.id ?? (st.currentGw ?? 0) + 1;
    const pd = boot.priceChangeDeadlines.map((d) => ({ s: d, t: Date.parse(d) })).find((x) => x.t > now);
    const priceWindow = pd && pd.t - now <= INTERVALS.priceChecks[0] + 5 * MIN;
    let n = 0;
    for (const d of this.devices()) {
      const team = this.teamSummary(d.s.teamId, d.s, cur);
      const squad = new Map((team?.squad ?? []).map((p) => [p.id, p.purchase]));
      const relevant = new Set([...squad.keys(), ...d.s.watchlist]);
      const alerts = [...detectStatusChanges(prev, cur, relevant, nextGw), ...detectRiskChanges(prev, cur, relevant)];
      if (priceWindow && pd) {
        const pa = buildPriceAlert(priceMoves(cur, squad, d.s.watchlist, boot.rules.transfers_sell_on_fee), pd.s);
        if (pa) alerts.push(pa);
      }
      for (const a of alerts) if (this.enqueue(d, a, now)) n++;
    }
    return `${mode}: ${parsed.elements.size}/${ids.size} players, ${text.length} bytes, ${n} alerts`;
  }

  private async jobTeam(teamId: number, now: number): Promise<string> {
    const st0 = this.state();
    const t0 = st0.teams.find((t) => t.id === teamId);
    if (t0) {
      t0.attemptAt = now;
      this.setMeta('engine', st0);
    }
    const entry = await fplJson<Entry>(`entry/${teamId}/`);
    const history = await fplJson<EntryHistory>(`entry/${teamId}/history/`);
    const transfers = await fplJson<TransferRecord[]>(`entry/${teamId}/transfers/`);
    const picks = entry.current_event ? await fplJson<EntryPicks>(`entry/${teamId}/event/${entry.current_event}/picks/`) : null;
    const slimEntry = { ...entry, leagues: { classic: entry.leagues.classic } };
    this.sql.exec(
      `INSERT INTO teams (team_id, entry, history, transfers, picks, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(team_id) DO UPDATE SET entry = excluded.entry, history = excluded.history, transfers = excluded.transfers, picks = excluded.picks, updated_at = excluded.updated_at`,
      teamId,
      JSON.stringify(slimEntry),
      JSON.stringify({ current: history.current, chips: history.chips }),
      JSON.stringify(transfers.map((t) => ({ element_in: t.element_in, element_in_cost: t.element_in_cost, event: t.event, time: t.time }))),
      picks ? JSON.stringify(picks) : null,
      now,
    );
    const st = this.state();
    const t = st.teams.find((x) => x.id === teamId);
    if (t) t.updatedAt = now;
    st.staleTeams = st.staleTeams.filter((x) => x !== teamId);
    if (st.report?.stage === 'teams' && !st.report.teamsDone.includes(teamId)) st.report.teamsDone.push(teamId);
    // لعيبة جداد في الفريق مش في الكاش ← bootstrap في أول فرصة
    const known = new Set(this.sql.exec<{ id: number }>('SELECT id FROM players').toArray().map((r) => r.id));
    if (picks?.picks.some((p) => !known.has(p.element))) st.forceBootstrap = true;
    this.setMeta('engine', st);
    return `team ${teamId}: GW${entry.current_event ?? '-'}, ${picks?.picks.length ?? 0} picks`;
  }

  private async jobEventStatus(now: number): Promise<string> {
    const es = await fplJson<{ status: { bonus_added: boolean; date: string; event: number; points: string }[]; leagues: string }>('event-status/');
    this.setMeta('event_status', { ...es, at: now });
    const st = this.state();
    st.lastRun.eventStatus = now;
    const gw = es.status[0]?.event;
    const complete = !!gw && es.status.length > 0 && es.status.every((s) => s.bonus_added && s.event === gw) && es.leagues === 'Updated';
    if (complete && gw > st.reportedGw && !st.report) {
      st.report = { gw, stage: 'boot', teamsDone: [] };
    }
    this.setMeta('engine', st);
    return `GW${gw ?? '-'} bonus=${es.status.map((s) => (s.bonus_added ? 1 : 0)).join('')} leagues=${es.leagues}${st.report ? ' → report' : ''}`;
  }

  private async jobFixtures(now: number): Promise<string> {
    const st = this.state();
    const events = [st.currentGw, (st.currentGw ?? 0) + 1].filter((x): x is number => !!x && x <= 38);
    const windows: { start: number; end: number }[] = [];
    for (const ev of events) {
      const fx = await fplJson<{ kickoff_time: string | null; finished: boolean }[]>(`fixtures/?event=${ev}`);
      for (const f of fx) if (f.kickoff_time) windows.push({ start: Date.parse(f.kickoff_time), end: Date.parse(f.kickoff_time) + 150 * MIN });
    }
    const st2 = this.state();
    st2.matchWindows = windows.filter((w) => w.end > now - HOUR);
    st2.lastRun.fixtures = now;
    // تنضيف دوري
    this.sql.exec('DELETE FROM alert_keys WHERE created_at < ?', now - 60 * 24 * HOUR);
    this.sql.exec('DELETE FROM runs WHERE id < (SELECT MAX(id) - 500 FROM runs)');
    for (const d of this.devices())
      this.sql.exec('DELETE FROM inbox WHERE device_id = ? AND id < (SELECT MIN(id) FROM (SELECT id FROM inbox WHERE device_id = ? ORDER BY id DESC LIMIT ?))', d.id, d.id, LIMITS.inboxKeep);
    this.setMeta('engine', st2);
    return `${windows.length} fixtures in GW${events.join(',')}`;
  }

  private jobDeadline(kind: 'deadline24' | 'deadline2', gw: number, now: number): string {
    const st = this.state();
    const d = st.deadlines.find((x) => x.gw === gw);
    if (!d) throw new Error(`no deadline for GW${gw}`);
    const deadline = new Date(d.at).toISOString();
    const players = this.playersMap();
    let n = 0;
    for (const dev of this.devices()) {
      const team = this.teamSummary(dev.s.teamId, dev.s, players);
      const prevIssues = kind === 'deadline2' ? (this.getMeta<string[]>(`dl24:${dev.id}:${gw}`) ?? undefined) : undefined;
      const { alert, issues } = buildDeadlineAlert(kind, gw, deadline, team, players, prevIssues);
      if (kind === 'deadline24') this.setMeta(`dl24:${dev.id}:${gw}`, issues);
      if (this.enqueue(dev, alert, now)) n++;
    }
    const st2 = this.state();
    st2.done[`${kind}:${gw}`] = now;
    // ننضف مفاتيح الجولات القديمة
    for (const k of Object.keys(st2.done)) {
      const g = Number(k.split(':')[1]);
      if (g && g < gw - 2) delete st2.done[k];
    }
    this.setMeta('engine', st2);
    return `${kind} GW${gw}: ${n} devices`;
  }

  private jobReport(gw: number, now: number): string {
    const boot = this.boot();
    const avg = boot?.events.find((e) => e.id === gw)?.average_entry_score ?? 0;
    const players = this.playersMap();
    let n = 0;
    for (const dev of this.devices()) {
      const team = this.teamSummary(dev.s.teamId, dev.s, players);
      if (!team || team.event !== gw) continue;
      if (this.enqueue(dev, buildReportAlert(gw, team, players, avg, dev.s.leagues), now)) n++;
    }
    const st = this.state();
    st.reportedGw = gw;
    st.report = null;
    this.setMeta('engine', st);
    return `report GW${gw}: ${n} devices`;
  }

  /** للأدمن: حالة المحرك كاملة */
  async adminState() {
    return { state: this.state(), health: this.health(), boot: !!this.boot(), devices: this.devices().map((d) => ({ id: d.id, teamId: d.s.teamId, sub: !!d.sub })) };
  }
}
