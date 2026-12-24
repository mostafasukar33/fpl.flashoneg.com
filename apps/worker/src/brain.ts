import { DurableObject } from 'cloudflare:workers';
import {
  playerFacts, type Facts,
  buildLive,
  buildLiveAlert,
  buildMatchdayAlert,
  buildRivalsAlert,
  buildFixturesAlert,
  compactStats,
  fixtureChanges,
  type FixtureChange,
  type StatRow,
  finishedMatchdays,
  leagueInsight,
  leagueLive,
  matchEvents,
  packPicks,
  reviewPlan,
  ledgerEntry, auditTransfers, unchanged, type Position,
  summarizeLedger,
  planAfterTransfers,
  planLogAction,
  type GwPoints,
  type SquadSnapshot,
  teamLive,
  unpackPicks,
  type LiveElementRaw,
  type LiveFixtureRaw,
  type PickRow,
  type Rival,
  addGameweek,
  buildPlanChangeAlert,
  extractGameweek,
  packFeatures,
  priorFromBootstrap,
  serverPlan,
  slimFixture,
  unpackFeatures,
  featuresStale,
  rebuildFeatures,
  penOrderFromStats,
  marketByFixture,
  parseOddsCsv,
  PARAMS,
  type PlayerGw,
  type Fixture,
  type PlanSummary,
  type TeamMatch,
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
import { compactPlayers, expandPlayers, planPlayersFromResult, runModel, type AllPlayers, type ModelResult } from './model';
import { EMPTY_BRAIN, EMPTY_LIVE, EMPTY_STATE, INTERVALS, lastDeadline, nextWake, pickJob, type EngineState, type Job } from './engine/schedule';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** أسعار المراهنات داخلة في الموديل؟ (من ملف الأرقام المتدرب) */
const MARKET_ON = !!PARAMS.market && (PARAMS.market.weight > 0 || (PARAMS.market.def ?? 0) > 0);
const ODDS_URL = 'https://www.football-data.co.uk/fixtures.csv';
export const VERSION = 'predeadline-2026-12-24';

export interface ApiResult {
  status: number;
  body: unknown;
  /** JSON جاهز (للردود الكبيرة) */
  raw?: string;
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
  /** في الميموري: تشغيلة شغالة دلوقتي (الـ alarm والـ cron ممكن يتداخلوا وقت الـ await) */
  private running = false;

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
      CREATE TABLE IF NOT EXISTS gw_rows (gw INTEGER PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS plans (team_id INTEGER PRIMARY KEY, gw INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL,
        device_gw INTEGER, device_data TEXT, device_at INTEGER);
      CREATE TABLE IF NOT EXISTS rival_entries (gw INTEGER NOT NULL, entry INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (gw, entry));
      CREATE TABLE IF NOT EXISTS league_members (gw INTEGER NOT NULL, league_id INTEGER NOT NULL, entry INTEGER NOT NULL, name TEXT NOT NULL,
        player TEXT NOT NULL, rank INTEGER NOT NULL, PRIMARY KEY (gw, league_id, entry));
      CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, job TEXT NOT NULL, reason TEXT, ok INTEGER NOT NULL,
        ms INTEGER NOT NULL, note TEXT);
    `);
    // المرحلة 4: إحصائيات التحليل بتيجي مع تحميل كل اللعيبة، فلو مش موجودة نحمّلهم في أول فرصة بدل ما نستنى 6 ساعات
    const st = this.getMeta<EngineState>('engine');
    if (st?.brain?.allPlayersAt && !this.getMetaRaw('stats')) {
      st.brain.allPlayersAt = 0;
      this.setMeta('engine', st);
    }
  }

  // ───────────────────────── meta ─────────────────────────

  private getMeta<T>(k: string): T | null {
    const row = this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0];
    return row ? (JSON.parse(row.v) as T) : null;
  }

  private getMetaRaw(k: string): string | null {
    return this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v ?? null;
  }

  private setMeta(k: string, v: unknown): void {
    this.setMetaRaw(k, JSON.stringify(v));
  }

  private setMetaRaw(k: string, v: string): void {
    this.sql.exec(
      'INSERT INTO meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at',
      k,
      v,
      Date.now(),
    );
  }

  private state(): EngineState {
    const st = { ...EMPTY_STATE, ...(this.getMeta<EngineState>('engine') ?? {}) };
    st.brain = { ...EMPTY_BRAIN, ...(st.brain ?? {}) };
    st.live = { ...EMPTY_LIVE, ...(st.live ?? {}) };
    return st;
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
    const due = pickJob(st, Date.now(), this.outboxDue(Date.now()), MARKET_ON, VERSION);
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
        if (JSON.stringify(s.plan) !== JSON.stringify(dev.s.plan) && s.teamId) {
          // تفضيلات المساعد اتغيرت: الخطة تتحسب تاني
          const st3 = this.state();
          delete st3.brain.plansAt[String(s.teamId)];
          this.setMeta('engine', st3);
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
      case 'model':
        return this.modelInputsView();
      case 'plan.get':
        return this.planView(dev);
      case 'plan.put':
        return this.planPut(dev, body);
      case 'dataset':
        return this.datasetView();
      case 'league':
        return this.leagueView(dev, Number(body?.id));
      case 'season':
        return this.seasonView(dev, String(body?.ids ?? ''));
      case 'ledger':
        return this.ledgerView(dev);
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
        review: this.reviewFor(team),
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
        nextWake: nextWake(st, now, this.outboxNext(), MARKET_ON, VERSION),
        nextDeadline: next,
        reminders: st.done,
        reportedGw: st.reportedGw,
        currentGw: st.currentGw,
        runs,
      },
      // حالة الموديل (D34): المواصفات اتبنت بأنهي نسخة، والموديل اتحسب بأنهي نسخة، والسوق فيه كام ماتش
      brain: (() => {
        const fs = unpackFeatures(this.getMetaRaw('features'));
        const mk = this.getMeta<{ at: number; map: Record<number, unknown> }>('market');
        return {
          featuresGw: fs.gw, featuresV: fs.v, featuresHl: fs.hl, featuresAt: st.brain.featuresAt,
          modelAt: st.brain.modelAt, modelVer: st.brain.modelVer ?? null,
          marketOn: MARKET_ON, marketAt: mk?.at ?? null, marketMatches: mk ? Object.keys(mk.map).length : 0,
        };
      })(),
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
    if (this.running) return { job: null, reason: 'busy' };
    const st = this.state();
    const job = pickJob(st, now, this.outboxDue(now), MARKET_ON, VERSION);
    if (!job) {
      this.sleepUntil = nextWake(st, now, this.outboxNext(), MARKET_ON, VERSION);
      return { job: null, reason: 'idle' };
    }
    this.sleepUntil = 0;
    const t0 = Date.now();
    let ok = true;
    let note = '';
    this.running = true;
    try {
      note = await this.runJob(job, now);
    } catch (e) {
      ok = false;
      note = String((e as Error).message ?? e).slice(0, 300);
      this.onFailure(job, e, now);
    } finally {
      this.running = false;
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
    } else if (job.name === 'allPlayers') {
      st.brain.allPlayersAt = now - INTERVALS.allPlayers + 10 * MIN; // نحاول تاني بعد 10 دقايق
    } else if (job.name === 'history') {
      // نعدّي الجولة دي مؤقتًا: نقلل lastFinishedGw لحد الـ allPlayers الجاي
      st.brain.lastFinishedGw = st.brain.featuresGw;
    } else if (job.name === 'model') {
      st.brain.modelAt = now;
    } else if (job.name === 'plan' && job.arg?.teamId) {
      st.brain.plansAt[String(job.arg.teamId)] = now;
    } else if (job.name === 'live') {
      st.live.pollAt = now;
    } else if (job.name === 'matchday') {
      // مرة واحدة بس: لو فشل بنعدّي اليوم
      if (st.live.dayPending) st.live.daysDone.push(st.live.dayPending);
      st.live.dayPending = null;
    } else if (job.name === 'rivals') {
      const k = `rivals:tries:${job.arg?.gw}`;
      st.done[k] = (st.done[k] ?? 0) + 1;
      if (st.done[k]! >= 8) {
        st.live.gw = job.arg?.gw ?? st.live.gw;
        st.live.rivalsDone = true;
      }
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
      case 'allPlayers':
        return this.jobAllPlayers(now);
      case 'history':
        return this.jobHistory(job.arg!.gw!, now);
      case 'model':
        return this.jobModel(now);
      case 'plan':
        return this.jobPlan(job.arg!.teamId!, now);
      case 'rivals':
        return this.jobRivals(job.arg!.gw!, now);
      case 'live':
        return this.jobLive(now);
      case 'matchday':
        return this.jobMatchday(now);
      case 'odds':
        return this.jobOdds(now);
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
    st.deadlines = boot.events.filter((e) => Date.parse(e.deadline_time) > now - 8 * 24 * HOUR).slice(0, 6).map((e) => ({ gw: e.id, at: Date.parse(e.deadline_time) }));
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
        const pa = buildPriceAlert(priceMoves(cur, squad, d.s.watchlist, boot.rules.transfers_sell_on_fee, (d.s.teamId ? this.planFor(d.s.teamId, nextGw)?.moves : null) ?? []), pd.s);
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
    // تشكيلة الجولة اللي فاتت (عشان مراجعة التبديلات بعد الديدلاين)
    const old = this.teamRaw(teamId)?.picks;
    if (old && picks && old.entry_history.event !== picks.entry_history.event)
      this.setMeta(`prevsquad:${teamId}:${picks.entry_history.event}`, old.picks.map((p) => p.element));
    // تشكيلة الجولة دي (الكابتن والمضاعف والشيب) لسجل القرارات، قبل ما تتمسح مع الجولة اللي بعدها
    if (picks)
      this.setMeta(`squad:${teamId}:${picks.entry_history.event}`, {
        gw: picks.entry_history.event,
        picks: picks.picks.map((p) => [p.element, p.multiplier, p.is_captain, p.is_vice_captain]),
        chip: picks.active_chip ?? null,
      } satisfies SquadSnapshot);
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
    const boot = this.boot();
    const nextGw = boot?.events.find((e) => e.is_next)?.id ?? (st.currentGw ?? 0) + 1;
    // الجولة الحالية (للماتشات اللايف) + أفق المساعد (6 جولات من الجاية)
    const events = [...new Set([st.currentGw, ...Array.from({ length: 6 }, (_, k) => nextGw + k)])].filter((x): x is number => !!x && x >= 1 && x <= 38);
    const windows: { start: number; end: number }[] = [];
    const horizon: Fixture[] = [];
    for (const ev of events) {
      const fx = await fplJson<Record<string, any>[]>(`fixtures/?event=${ev}`);
      for (const f of fx) {
        if (f.kickoff_time && (ev === st.currentGw || ev === nextGw)) windows.push({ start: Date.parse(f.kickoff_time), end: Date.parse(f.kickoff_time) + 150 * MIN });
        if (ev >= nextGw) horizon.push(slimFixture(f));
      }
    }
    const prevFx = this.getMeta<Fixture[]>('fx');
    const prevGws = this.getMeta<number[]>('fxGws');
    this.setMeta('fx', horizon);
    const horizonGws = events.filter((e) => e >= nextGw);
    this.setMeta('fxGws', horizonGws);
    // إشعار 8: الفرق عن النسخة اللي فاتت، على الجولات اللي في النسختين بس
    let changeNote = '';
    if (prevFx && prevGws) {
      const both = horizonGws.filter((g) => prevGws.includes(g));
      const changes = fixtureChanges(prevFx, horizon, both);
      if (changes.length) {
        this.setMeta('fxChanges', { at: now, changes });
        const names = new Map((boot?.teams ?? []).map((t) => [t.id, t.short_name]));
        const tname = (id: number) => names.get(id) ?? `#${id}`;
        const players = this.playersMap();
        let n = 0;
        for (const dev of this.devices()) {
          const team = this.teamSummary(dev.s.teamId, dev.s, players);
          const mine = new Set((team?.squad ?? []).map((p) => players.get(p.id)?.team).filter((t): t is number => !!t));
          const alert = buildFixturesAlert(changes, tname, mine);
          if (alert && this.enqueue(dev, alert, now)) n++;
        }
        changeNote = `, ${changes.length} changes, ${n} alerts`;
      }
    }
    const st2 = this.state();
    st2.matchWindows = windows.filter((w) => w.end > now - HOUR);
    st2.lastRun.fixtures = now;
    st2.brain.fixturesAt = now;
    // تنضيف دوري
    this.sql.exec('DELETE FROM alert_keys WHERE created_at < ?', now - 60 * 24 * HOUR);
    this.sql.exec('DELETE FROM runs WHERE id < (SELECT MAX(id) - 500 FROM runs)');
    for (const d of this.devices())
      this.sql.exec('DELETE FROM inbox WHERE device_id = ? AND id < (SELECT MIN(id) FROM (SELECT id FROM inbox WHERE device_id = ? ORDER BY id DESC LIMIT ?))', d.id, d.id, LIMITS.inboxKeep);
    this.setMeta('engine', st2);
    return `${windows.length} live fixtures, ${horizon.length} horizon fixtures (GW${events.join(',')})${changeNote}`;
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
      const { alert, issues } = buildDeadlineAlert(kind, gw, deadline, team, players, prevIssues, dev.s.teamId ? this.planFor(dev.s.teamId, gw) : null);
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

  // ───────────────────────── الموديل والمساعد (المرحلة 2) ─────────────────────────

  private allPlayers(): AllPlayers | null {
    return this.getMeta<AllPlayers>('allPlayers');
  }

  /** bootstrap كامل (فك كامل) عشان الموديل محتاج كل اللعيبة. تشغيلة لوحدها من غير أي شغل تاني (D12) */
  private async jobAllPlayers(now: number): Promise<string> {
    const text = await fplText('bootstrap-static/');
    const full = JSON.parse(text) as Record<string, any>;
    const rows = compactPlayers(full.elements as Record<string, any>[]);
    this.setMeta('allPlayers', { at: now, rows } satisfies AllPlayers);
    // إحصائيات التحليل (المرحلة 4): نفس التحميل، من غير طلب زيادة
    const clubs = Object.fromEntries(full.teams.map((t: { id: number; short_name: string }) => [t.id, t.short_name]));
    this.setMeta('playerFacts', playerFacts(full.elements, clubs, this.getMeta<Facts>('playerFacts') ?? {}, now));
    this.setMeta('stats', compactStats(full.elements as Record<string, any>[]));
    this.setMeta('teamPrior', { ids: (full.teams as any[]).map((t) => t.id), prior: priorFromBootstrap(full.teams) });
    this.setMeta('scoring', full.game_config?.scoring ?? null);
    const events = full.events as { id: number; finished: boolean; data_checked: boolean; is_next: boolean; deadline_time: string }[];
    const nextGw = events.find((e) => e.is_next)?.id;
    // توقعات FPL الرسمية (ep_next) للجولة الجاية: بنقارن بيها دقة الموديل بعد الجولة
    if (nextGw) this.setMeta(`ep:${nextGw}`, Object.fromEntries((full.elements as any[]).map((e) => [e.id, Number(e.ep_next) || 0])));
    const st = this.state();
    st.brain.allPlayersAt = now;
    st.brain.lastFinishedGw = Math.max(0, ...events.filter((e) => e.finished && e.data_checked).map((e) => e.id));
    this.setMeta('engine', st);
    return `${rows.length} players, last finished GW${st.brain.lastFinishedGw}, ${text.length} bytes`;
  }

  /** جولة واحدة للتاريخ: live + ماتشات الجولة ← صفوف ← مواصفات اللعيبة وماتشات الفرق */
  private async jobHistory(gw: number, now: number): Promise<string> {
    const ap = this.allPlayers();
    if (!ap) throw new Error('no players yet');
    const info = new Map(ap.rows.map((r) => [r[0], { team: r[2], type: r[3] }]));
    const fx = (await fplJson<Record<string, any>[]>(`fixtures/?event=${gw}`)).map(slimFixture);
    const live = await fplJson<{ elements: any[] }>(`event/${gw}/live/`);
    const { players, teams } = extractGameweek(gw, live, fx, info);
    const feats = unpackFeatures(this.getMetaRaw('features'));
    if (feats.gw >= gw) return `GW${gw} already in features`;
    const teamFixtures = new Map<number, number>();
    for (const f of fx) {
      teamFixtures.set(f.home, (teamFixtures.get(f.home) ?? 0) + 1);
      teamFixtures.set(f.away, (teamFixtures.get(f.away) ?? 0) + 1);
    }
    addGameweek(feats, gw, players, teamFixtures, new Map([...info].map(([id, x]) => [id, x.team])));
    this.setMetaRaw('features', packFeatures(feats));
    const matches = (this.getMeta<TeamMatch[]>('teamMatches') ?? []).filter((m) => m.gw !== gw);
    matches.push(...teams);
    this.setMeta('teamMatches', matches);
    const past = (this.getMeta<Fixture[]>('fxPast') ?? []).filter((f) => f.event !== gw);
    past.push(...fx);
    this.setMeta('fxPast', past);
    const kept = players.filter((r) => r.min > 0 || r.pts !== 0);
    this.sql.exec('INSERT OR REPLACE INTO gw_rows (gw, data) VALUES (?, ?)', gw, JSON.stringify(kept));
    const st = this.state();
    st.brain.featuresGw = gw;
    st.brain.featuresAt = now;
    this.setMeta('engine', st);
    return `GW${gw}: ${kept.length} player rows, ${teams.length / 2} matches`;
  }

  private modelInputs() {
    const ap = this.allPlayers();
    const boot = this.boot();
    const tp = this.getMeta<{ ids: number[]; prior: Record<number, { att: number; def: number }> }>('teamPrior');
    const fixtures = this.getMeta<Fixture[]>('fx') ?? [];
    if (!ap || !boot || !tp) return null;
    const nextGw = boot.events.find((e) => e.is_next)?.id;
    if (!nextGw) return null;
    const gws = boot.events.filter((e) => e.id >= nextGw && e.id < nextGw + 6).map((e) => ({ id: e.id, deadline: e.deadline_time }));
    return {
      players: ap.rows,
      features: this.getMetaRaw('features') ?? JSON.stringify({ gw: 0, rows: [] }),
      matches: this.getMeta<TeamMatch[]>('teamMatches') ?? [],
      teamIds: tp.ids,
      prior: tp.prior,
      fixtures,
      gws,
      scoring: this.getMeta<Record<string, any>>('scoring'),
      penOrder: penOrderFromStats(this.getMeta<StatRow[]>('stats')),
      market: MARKET_ON ? this.getMeta<{ map: Record<number, [number, number]> }>('market')?.map : undefined,
      playersAt: ap.at,
    };
  }

  /**
   * أسعار المراهنات المجانية (D31): ملف صغير (حوالي 10KB) فيه ماتشات الأسبوع. لو الموقع واقع، الموديل بيكمل
   * بموديلنا لوحده، والتشغيلة مش بتتحسب فشل (عشان متطلعش تنبيه "المحرك بيفشل" بسبب موقع برّه).
   */
  private async jobOdds(now: number): Promise<string> {
    const st = this.state();
    st.lastRun.odds = now;
    this.setMeta('engine', st);
    const boot = this.boot();
    const fx = this.getMeta<Fixture[]>('fx') ?? [];
    if (!boot) return 'no bootstrap';
    let text: string;
    try {
      const r = await fetch(ODDS_URL, { headers: { 'user-agent': 'fpl-pro (personal use)' }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return `odds http ${r.status}`;
      text = await r.text();
    } catch (e) {
      return `odds fetch failed: ${String((e as Error).message ?? e).slice(0, 100)}`;
    }
    const names = Object.fromEntries(boot.teams.map((t) => [t.id, t.name]));
    const fresh = marketByFixture(parseOddsCsv(text), fx, names);
    // الماتشات اللي اتجابت قبل كده وفاضلة في الأفق بتفضل (fixtures.csv فيه ماتشات الأسبوع بس)
    const prev = this.getMeta<{ at: number; map: Record<number, [number, number]> }>('market');
    const keep = new Set(fx.filter((f) => !f.finished).map((f) => f.id));
    const map: Record<number, [number, number]> = {};
    for (const [k, v] of Object.entries(prev?.map ?? {})) if (keep.has(Number(k))) map[Number(k)] = v;
    Object.assign(map, fresh);
    // أسعار جديدة أو متغيرة ← الموديل يتعاد (D34)
    const changed = Object.entries(fresh).some(([k, v]) => JSON.stringify(prev?.map?.[Number(k)]) !== JSON.stringify(v));
    if (changed) {
      const st2 = this.state();
      st2.brain.marketAt = now;
      this.setMeta('engine', st2);
    }
    this.setMeta('market', { at: now, map });
    return `odds: ${Object.keys(fresh).length} new, ${Object.keys(map).length} total`;
  }

  /** الموديل: قوة الفرق + توقعات كل اللعيبة على الأفق. تشغيلة لوحدها */
  private jobModel(now: number): string {
    // بعد تدريب جديد (المرحلة 7): لو المواصفات المحفوظة بشكل قديم أو نص عمر مختلف، نبنيها من الأول من الجولات المحفوظة
    // في التشغيلة دي لوحدها، والموديل بيشتغل في التشغيلة اللي بعدها (D12).
    const raw = this.getMetaRaw('features');
    if (raw && featuresStale(unpackFeatures(raw))) return this.rebuildFeaturesNow(now);
    const inp = this.modelInputs();
    if (!inp) throw new Error('model inputs not ready');
    const { result } = runModel(inp, now);
    this.setMeta('model', result);
    // توقعاتنا للجولة الجاية (للمقارنة بالرسمي بعدين)، آخر نسخة قبل الديدلاين هي اللي بتفضل
    this.setMeta(`ours:${result.gws[0]}`, Object.fromEntries(result.rows.map((r) => [r[0], r[6]])));
    const st = this.state();
    st.brain.modelAt = now;
    st.brain.modelVer = VERSION;
    this.setMeta('engine', st);
    return `GW${result.gws.join(',')}: ${result.rows.length} players, features up to GW${result.upTo}`;
  }

  private rebuildFeaturesNow(now: number): string {
    const ap = this.allPlayers();
    if (!ap) throw new Error('no players yet');
    const gwRows: Record<number, PlayerGw[]> = {};
    for (const r of this.sql.exec<{ gw: number; data: string }>('SELECT gw, data FROM gw_rows ORDER BY gw').toArray()) gwRows[r.gw] = JSON.parse(r.data);
    const feats = rebuildFeatures(gwRows, this.getMeta<Fixture[]>('fxPast') ?? [], new Map(ap.rows.map((r) => [r[0], r[2]])));
    this.setMetaRaw('features', packFeatures(feats));
    const st = this.state();
    st.brain.featuresAt = now;
    this.setMeta('engine', st);
    return `features rebuilt v${feats.v} hl=${feats.hl?.join('/')} up to GW${feats.gw}`;
  }

  /** الخطة لفريق واحد (بتفضيلات أول جهاز عليه)، وإشعار 5 لو اتغيرت */
  private jobPlan(teamId: number, now: number): string {
    const model = this.getMeta<ModelResult>('model');
    const ap = this.allPlayers();
    if (!model || !ap) throw new Error('no model');
    const devs = this.devices().filter((d) => d.s.teamId === teamId);
    const prefs = devs[0]?.s.plan;
    const team = this.teamSummary(teamId, devs[0]?.s);
    const st0 = this.state();
    if (!team) {
      st0.brain.plansAt[String(teamId)] = now;
      this.setMeta('engine', st0);
      return `team ${teamId}: no data yet`;
    }
    const names = new Map(ap.rows.map((r) => [r[0], r[1]]));
    const pp = planPlayersFromResult(model, names);
    const plan = serverPlan(team, pp, model.gws, prefs);
    const prev = this.sql.exec<{ data: string }>('SELECT data FROM plans WHERE team_id = ?', teamId).toArray()[0];
    const prevPlan = prev ? (JSON.parse(prev.data) as PlanSummary) : null;
    this.sql.exec(
      `INSERT INTO plans (team_id, gw, data, at) VALUES (?, ?, ?, ?)
       ON CONFLICT(team_id) DO UPDATE SET gw = excluded.gw, data = excluded.data, at = excluded.at`,
      teamId,
      plan.gw,
      JSON.stringify(plan),
      now,
    );
    // إشعار 5: بس في آخر 3 أيام قبل الديدلاين، ولو الخطة اتغيرت فعلًا
    let n = 0;
    const dl = st0.deadlines.find((d) => d.gw === plan.gw);
    // سجل الخطة للمراجعة بعد الديدلاين (خطة الجهاز لو موجودة بتكسب)
    if (dl && dl.at > now && !this.getMetaRaw(`planlog:${teamId}:${plan.gw}:device`)) this.setMeta(`planlog:${teamId}:${plan.gw}`, plan);
    if (dl && dl.at - now <= 72 * HOUR && dl.at > now) {
      const reason = prevPlan ? this.planChangeReason(prevPlan, plan, pp) : undefined;
      const alert = buildPlanChangeAlert(prevPlan, plan, dl.at, reason);
      if (alert) for (const d of devs) if (this.enqueue(d, alert, now)) n++;
    }
    const st = this.state();
    st.brain.plansAt[String(teamId)] = now;
    this.setMeta('engine', st);
    const mv = plan.moves.map((m) => `${m.outName}>${m.inName}`).join(',') || 'roll';
    return `team ${teamId} GW${plan.gw}: ${mv}, C ${plan.captain.name}, +${plan.gain}${n ? `, ${n} alerts` : ''}`;
  }

  private planChangeReason(prev: PlanSummary, next: PlanSummary, pp: { id: number; name: string; xp: number[] }[]): string {
    const pm = new Map(pp.map((p) => [p.id, p]));
    const players = this.playersMap();
    const why: string[] = [];
    if (prev.captain.id !== next.captain.id) {
      const old = players.get(prev.captain.id);
      if (old && old.status !== 'a') why.push(`${old.web_name}: ${old.news || 'حالته اتغيرت'}`);
      else why.push(`توقع ${prev.captain.name} بقى ${(pm.get(prev.captain.id)?.xp[0] ?? 0).toFixed(1)} بدل ${prev.captain.xp}`);
    }
    for (const m of prev.moves) {
      if (next.moves.some((x) => x.in === m.in)) continue;
      const p = players.get(m.in);
      if (p && p.status !== 'a') why.push(`${p.web_name}: ${p.news || 'حالته اتغيرت'}`);
    }
    return why.slice(0, 2).join(' · ') || 'التوقعات اتحدثت';
  }

  /** الخطة اللي هتتبعت في التذكير: خطة الجهاز لو اتبعتت للجولة دي، وإلا خطة السيرفر */
  private planFor(teamId: number, gw: number): PlanSummary | null {
    const r = this.sql
      .exec<{ gw: number; data: string; device_gw: number | null; device_data: string | null }>('SELECT gw, data, device_gw, device_data FROM plans WHERE team_id = ?', teamId)
      .toArray()[0];
    if (!r) return null;
    if (r.device_gw === gw && r.device_data) return JSON.parse(r.device_data) as PlanSummary;
    return r.gw === gw ? (JSON.parse(r.data) as PlanSummary) : null;
  }

  private modelInputsView(): ApiResult {
    const inp = this.modelInputs();
    if (!inp) return { status: 200, body: { pending: true } };
    const st = this.state();
    const boot = this.boot();
    return {
      status: 200,
      body: null,
      raw: JSON.stringify({
        ...inp,
        modelAt: st.brain.modelAt,
        facts: this.getMeta<Facts>('playerFacts') ?? {},
        stats: this.getMeta<StatRow[]>('stats') ?? [],
        teamNames: Object.fromEntries((boot?.teams ?? []).map((t) => [t.id, t.short_name])),
        fixtureChanges: this.getMeta<{ at: number; changes: FixtureChange[] }>('fxChanges'),
      }),
    };
  }

  private planView(dev: DeviceRow & { s: DeviceSettings }): ApiResult {
    if (!dev.s.teamId) return { status: 200, body: { pending: true } };
    const r = this.sql
      .exec<{ gw: number; data: string; at: number; device_gw: number | null; device_data: string | null; device_at: number | null }>('SELECT * FROM plans WHERE team_id = ?', dev.s.teamId)
      .toArray()[0];
    if (!r) return { status: 200, body: { pending: true } };
    return {
      status: 200,
      body: { server: JSON.parse(r.data), at: r.at, device: r.device_data ? JSON.parse(r.device_data) : null, deviceAt: r.device_at },
    };
  }

  /** الموبايل بيبعت الخطة اللي اختارها (ملخص بس) عشان التذكير يمشي عليها */
  private planPut(dev: DeviceRow & { s: DeviceSettings }, body: any): ApiResult {
    if (!dev.s.teamId) return { status: 400, body: { error: 'no_team' } };
    const p = body?.plan;
    const okId = (x: unknown) => Number.isInteger(x) && (x as number) > 0 && (x as number) < 10000;
    const str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 40) : '');
    if (!p || !Number.isInteger(p.gw) || !p.captain || !okId(p.captain.id) || !Array.isArray(p.moves) || p.moves.length > 6)
      return { status: 400, body: { error: 'bad_plan' } };
    if (!p.moves.every((m: any) => okId(m?.out) && okId(m?.in))) return { status: 400, body: { error: 'bad_plan' } };
    // التبديلات اللي كانت متسجلة على الموبايل لما الخطة اتحسبت (D66). الموبايل القديم مش بيبعتها
    if (p.done !== undefined && (!Array.isArray(p.done) || p.done.length > 15 || !p.done.every((m: any) => okId(m?.out) && okId(m?.in))))
      return { status: 400, body: { error: 'bad_plan' } };
    const clean: PlanSummary = {
      gw: p.gw,
      recommended: ['roll', 'safe', 'bold'].includes(p.recommended) ? p.recommended : 'safe',
      moves: p.moves.map((m: any) => ({ out: m.out, outName: str(m.outName), in: m.in, inName: str(m.inName) })),
      hits: Number.isInteger(p.hits) ? Math.max(0, Math.min(6, p.hits)) : 0,
      gain: Number.isFinite(p.gain) ? Math.round(p.gain * 10) / 10 : 0,
      captain: { id: p.captain.id, name: str(p.captain.name), xp: Number.isFinite(p.captain.xp) ? p.captain.xp : 0 },
      vice: { id: okId(p.vice?.id) ? p.vice.id : p.captain.id, name: str(p.vice?.name), xp: Number.isFinite(p.vice?.xp) ? p.vice.xp : 0 },
      nextPoints: Number.isFinite(p.nextPoints) ? p.nextPoints : 0,
      options: [],
      chips: Array.isArray(p.chips)
        ? p.chips.slice(0, 4).map((c: any) => ({ chip: str(c?.chip), gw: Number.isInteger(c?.gw) ? c.gw : null, gain: Number.isFinite(c?.gain) ? c.gain : 0, stopEvent: Number.isInteger(c?.stopEvent) ? c.stopEvent : 0 }))
        : [],
      source: 'device',
      at: new Date().toISOString(),
      ...(Array.isArray(p.done) ? { done: p.done.map((m: any) => ({ out: m.out, in: m.in })) } : {}),
    };
    const now = Date.now();
    const dl = this.state().deadlines.find((d) => d.gw === clean.gw);
    if (dl && dl.at > now) {
      // سجل القرارات (D66): الخطة اللي اتحسبت بعد ما سجّلت تبديلاتك ما تكتبش فوق اللي قبلها
      const key = `planlog:${dev.s.teamId}:${clean.gw}`;
      const action = planLogAction(clean, !!this.getMetaRaw(key));
      if (action !== 'keep') this.setMeta(key, clean);
      if (action === 'write') this.setMeta(`${key}:device`, 1);
    }
    const exists = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM plans WHERE team_id = ?', dev.s.teamId).one().n;
    if (exists) this.sql.exec('UPDATE plans SET device_gw = ?, device_data = ?, device_at = ? WHERE team_id = ?', clean.gw, JSON.stringify(clean), now, dev.s.teamId);
    else this.sql.exec('INSERT INTO plans (team_id, gw, data, at, device_gw, device_data, device_at) VALUES (?, ?, ?, ?, ?, ?, ?)', dev.s.teamId, clean.gw, JSON.stringify(clean), 0, clean.gw, JSON.stringify(clean), now);
    return { status: 200, body: { ok: true, plan: clean } };
  }

  // ───────────────────────── اللايف والدوري (المرحلة 3) ─────────────────────────

  /** مراجعة خطة الجولة بعد الديدلاين */
  private reviewFor(team: TeamSummary) {
    const dl = this.state().deadlines.find((d) => d.gw === team.event);
    const passed = dl ? dl.at <= Date.now() : true;
    if (!passed) return null;
    const plan = this.getMeta<PlanSummary>(`planlog:${team.teamId}:${team.event}`);
    if (!plan) return null;
    const after = planAfterTransfers(plan, this.teamRaw(team.teamId)?.transfers);
    return reviewPlan(plan, team, this.getMeta<number[]>(`prevsquad:${team.teamId}:${team.event}`), after);
  }

  /** الدوريات المتابعة لكل الأجهزة (الصغيرة بس: ≤ 100 عضو) */
  private followedLeagues(): Map<number, { id: number; name: string; size: number | null }> {
    const out = new Map<number, { id: number; name: string; size: number | null }>();
    for (const d of this.devices()) {
      const team = d.s.teamId ? this.teamSummary(d.s.teamId, d.s) : null;
      if (!team) continue;
      const ids = d.s.leagues.length ? d.s.leagues : team.leagues.filter((l) => (l.size ?? 0) <= 100).map((l) => l.id);
      for (const l of team.leagues) if (ids.includes(l.id)) out.set(l.id, { id: l.id, name: l.name, size: l.size });
    }
    return out;
  }

  private rivals(gw: number, leagueId: number): Rival[] {
    return this.sql
      .exec<{ entry: number; name: string; player: string; rank: number; data: string | null }>(
        `SELECT m.entry, m.name, m.player, m.rank, e.data FROM league_members m LEFT JOIN rival_entries e ON e.gw = m.gw AND e.entry = m.entry
         WHERE m.gw = ? AND m.league_id = ? ORDER BY m.rank`,
        gw,
        leagueId,
      )
      .toArray()
      .filter((r) => r.data)
      .map((r) => {
        const e = JSON.parse(r.data!) as { picks: PickRow[]; chip: string | null; hits: number; transfers: number; prevTotal: number; chipsUsed: { name: string; event: number }[] };
        return { entry: r.entry, name: r.name, player: r.player, rank: r.rank, prevTotal: e.prevTotal, picks: unpackPicks(e.picks), chip: e.chip, hits: e.hits, transfers: e.transfers, chipsUsed: e.chipsUsed };
      });
  }

  /** أعضاء الدوري وتشكيلاتهم في الجولة دي (الموبايل بيحسب اللايف) */
  /** موسمي (المرحلة 5): تاريخ الفريق + متوسط كل جولة + نقط ودقايق اللعيبة اللي الموبايل بيطلبها (من picks كل جولة) */
  private seasonView(dev: DeviceRow & { s: DeviceSettings }, idsRaw: string): ApiResult {
    if (!dev.s.teamId) return { status: 200, body: { pending: true } };
    const raw = this.teamRaw(dev.s.teamId);
    const boot = this.boot();
    if (!raw || !boot) return { status: 200, body: { pending: true } };
    const ids = new Set(idsRaw.split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0 && x < 10000).slice(0, 120));
    const pts: Record<number, Record<number, [number, number]>> = {};
    if (ids.size)
      for (const r of this.sql.exec<{ gw: number; data: string }>('SELECT gw, data FROM gw_rows ORDER BY gw').toArray()) {
        const m: Record<number, [number, number]> = {};
        for (const x of JSON.parse(r.data) as { id: number; pts: number; min: number }[]) if (ids.has(x.id)) m[x.id] = [(m[x.id]?.[0] ?? 0) + x.pts, (m[x.id]?.[1] ?? 0) + x.min];
        pts[r.gw] = m;
      }
    return {
      status: 200,
      body: {
        teamId: dev.s.teamId,
        history: raw.history,
        events: boot.events.filter((e) => e.finished).map((e) => ({ id: e.id, avg: e.average_entry_score, high: e.highest_score })),
        totalPlayers: boot.totalPlayers,
        pts,
      },
    };
  }

  /**
   * سجل القرارات (المرحلة 6): لكل جولة الديدلاين بتاعها عدّى وعندنا خطتها،
   * الخطة اقترحت إيه وانت عملت إيه، وبعد ما الجولة تخلص كل واحد جاب كام.
   */
  private ledgerView(dev: DeviceRow & { s: DeviceSettings }): ApiResult {
    const teamId = dev.s.teamId;
    if (!teamId) return { status: 200, body: { pending: true } };
    const boot = this.boot();
    if (!boot) return { status: 200, body: { pending: true } };
    const raw = this.teamRaw(teamId);
    const now = Date.now();
    const passed = new Set(boot.events.filter((e) => Date.parse(e.deadline_time) <= now).map((e) => e.id));
    const players = this.allPlayers()?.rows ?? [];
    const names = new Map(players.map(r=>[r[0],r[1]]));
    const positions = new Map<number,Position>();
    for(const p of players) {
      const pos = (['GKP','DEF','MID','FWD'] as const)[p[3]-1];
      if(pos) positions.set(p[0],pos);
    }
    const cache = new Map<number,GwPoints>();
    const read = (gw:number) => {
      if(!boot.events.some(e=>e.id===gw && e.finished && e.data_checked)) return null;
      if(cache.has(gw)) return cache.get(gw)!;
      const row=this.sql.exec<{data:string}>('SELECT data FROM gw_rows WHERE gw = ?',gw).toArray()[0];
      if(!row) return null;
      const points:GwPoints=new Map();
      for(const x of JSON.parse(row.data) as {id:number;pts:number;min:number}[]) points.set(x.id,{pts:x.pts,min:x.min});
      cache.set(gw,points);
      return points;
    };
    const entries = this.sql
      .exec<{ k: string; v: string }>('SELECT k, v FROM meta WHERE k LIKE ?', `planlog:${teamId}:%`)
      .toArray()
      .filter((r) => !r.k.endsWith(':device'))
      .map((r) => JSON.parse(r.v) as PlanSummary)
      .filter((p) => passed.has(p.gw))
      .sort((a, b) => b.gw - a.gw)
      .map((plan) => {
        const points = read(plan.gw);
        const h = raw?.history.current.find((c) => c.event === plan.gw);
        const entry = ledgerEntry({
          plan,
          prevSquad: this.getMeta<number[]>(`prevsquad:${teamId}:${plan.gw}`),
          squad: this.getMeta<SquadSnapshot>(`squad:${teamId}:${plan.gw}`),
          result: h && points ? { points: h.points, hitsCost: h.event_transfers_cost } : null,
          points,
          names,
          transfers: raw?.transfers,
        });
        const prev = this.getMeta<SquadSnapshot>(`squad:${teamId}:${plan.gw-1}`);
        entry.unchangedPoints = points && entry.status==='done' && !entry.chip.actual
          ? unchanged(prev,plan.gw,points,positions) : null;
        entry.audit = auditTransfers(entry,read);
        return entry;
      });
    return { status: 200, body: { teamId, entries, summary: summarizeLedger(entries) } };
  }

  private leagueView(dev: DeviceRow & { s: DeviceSettings }, leagueId: number): ApiResult {
    if (!Number.isInteger(leagueId) || leagueId < 1) return { status: 400, body: { error: 'bad_league' } };
    const team = this.teamSummary(dev.s.teamId, dev.s);
    const league = team?.leagues.find((l) => l.id === leagueId);
    if (!team || !league) return { status: 404, body: { error: 'not_your_league' } };
    const st = this.state();
    const gw = st.live.gw;
    const rivals = gw ? this.rivals(gw, leagueId) : [];
    return { status: 200, body: { gw, league, ready: rivals.length > 0, done: st.live.rivalsDone, rivals: rivals.map((r) => ({ ...r, picks: packPicks(r.picks) })) } };
  }

  /**
   * بعد الديدلاين بـ 45 دقيقة: نحمّل أعضاء كل دوري متابَع وتشكيلاتهم، على دفعات صغيرة (كل دفعة تشغيلة).
   * لما كله يخلص: إشعار 12 (المنافسين) + مراجعة الخطة.
   */
  private async jobRivals(gw: number, now: number): Promise<string> {
    let st = this.state();
    if (st.live.gw !== gw) {
      st.live = { ...EMPTY_LIVE, gw, daysDone: st.live.daysDone };
      this.setMeta('engine', st);
      this.sql.exec('DELETE FROM league_members WHERE gw < ?', gw - 1);
      this.sql.exec('DELETE FROM rival_entries WHERE gw < ?', gw - 1);
    }
    const leagues = [...this.followedLeagues().values()];
    // 1) أعضاء دوري لسه متحملش (صفحتين بالكتير = 100 عضو)
    for (const l of leagues) {
      const have = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM league_members WHERE gw = ? AND league_id = ?', gw, l.id).one().n;
      if (have) continue;
      let page = 1;
      let added = 0;
      for (; page <= 2; page++) {
        const r = await fplJson<{ standings: { has_next: boolean; results: { entry: number; entry_name: string; player_name: string; rank: number; last_rank: number }[] } }>(
          `leagues-classic/${l.id}/standings/?page_standings=${page}`,
        );
        for (const m of r.standings.results) {
          this.sql.exec(
            'INSERT OR REPLACE INTO league_members (gw, league_id, entry, name, player, rank) VALUES (?, ?, ?, ?, ?, ?)',
            gw,
            l.id,
            m.entry,
            m.entry_name.slice(0, 40),
            m.player_name.slice(0, 40),
            m.rank,
          );
          added++;
        }
        if (!r.standings.has_next) break;
      }
      return `GW${gw} league ${l.id}: ${added} members`;
    }
    // 2) تشكيلات الأعضاء: 6 في كل تشغيلة (12 طلب)
    const pending = this.sql
      .exec<{ entry: number }>(
        `SELECT DISTINCT m.entry FROM league_members m LEFT JOIN rival_entries e ON e.gw = m.gw AND e.entry = m.entry WHERE m.gw = ? AND e.entry IS NULL LIMIT 6`,
        gw,
      )
      .toArray()
      .map((r) => r.entry);
    if (pending.length) {
      for (const entry of pending) {
        const picks = await fplJson<EntryPicks>(`entry/${entry}/event/${gw}/picks/`);
        const hist = await fplJson<EntryHistory>(`entry/${entry}/history/`);
        const before = hist.current.filter((h) => h.event < gw);
        const data = {
          picks: packPicks(picks.picks),
          chip: picks.active_chip ?? null,
          hits: picks.entry_history.event_transfers_cost,
          transfers: hist.current.filter((h) => h.event <= gw).reduce((a, h) => a + (h.event_transfers ?? 0), 0),
          prevTotal: before.length ? before[before.length - 1]!.total_points : 0,
          chipsUsed: hist.chips.map((c) => ({ name: c.name, event: c.event })),
        };
        this.sql.exec('INSERT OR REPLACE INTO rival_entries (gw, entry, data) VALUES (?, ?, ?)', gw, entry, JSON.stringify(data));
      }
      const left = this.sql
        .exec<{ n: number }>(
          'SELECT COUNT(DISTINCT m.entry) AS n FROM league_members m LEFT JOIN rival_entries e ON e.gw = m.gw AND e.entry = m.entry WHERE m.gw = ? AND e.entry IS NULL',
          gw,
        )
        .one().n;
      return `GW${gw}: ${pending.length} rivals, ${left} left`;
    }
    // 3) كله خلص: إشعار 12 (لو لسه في نفس اليوم بتاع الديدلاين، مش بيانات قديمة)
    const dl = st.deadlines.find((d) => d.gw === gw);
    const fresh = !!dl && now - dl.at < 12 * HOUR;
    let n = 0;
    if (fresh) {
      const ap = this.allPlayers();
      const names = new Map((ap?.rows ?? []).map((r) => [r[0], r[1]]));
      const name = (id: number) => names.get(id) ?? `#${id}`;
      const players = this.playersMap();
      for (const dev of this.devices()) {
        const team = this.teamSummary(dev.s.teamId, dev.s, players);
        if (!team || team.event !== gw) continue;
        const review = this.reviewFor(team);
        const ids = dev.s.leagues.length ? dev.s.leagues : team.leagues.filter((l) => (l.size ?? 0) <= 100).map((l) => l.id);
        for (const l of team.leagues.filter((x) => ids.includes(x.id))) {
          const rv = this.rivals(gw, l.id);
          if (!rv.length) continue;
          const me = rv.find((r) => r.entry === team.teamId) ?? null;
          const others = rv.filter((r) => r.entry !== team.teamId);
          const ins = leagueInsight(others, me, gw);
          const cap = team.squad.find((p) => p.isCaptain)?.id ?? null;
          if (this.enqueue(dev, buildRivalsAlert(gw, l, ins, cap, name, review), now)) n++;
        }
      }
    }
    st = this.state();
    st.live.gw = gw;
    st.live.rivalsDone = true;
    this.setMeta('engine', st);
    return `GW${gw}: rivals done, ${n} alerts${fresh ? '' : ' (stale, no alerts)'}`;
  }

  /** نوع وفريق كل لاعب (من كل اللعيبة) */
  private playerMeta() {
    const ap = this.allPlayers();
    const team = new Map<number, number>();
    const type = new Map<number, number>();
    const names = new Map<number, string>();
    for (const r of ap?.rows ?? []) {
      team.set(r[0], r[2]);
      type.set(r[0], r[3]);
      names.set(r[0], r[1]);
    }
    return { team, type, name: (id: number) => names.get(id) ?? `#${id}` };
  }

  /** وقت الماتشات: fixtures?event (ملف صغير) كل دقيقتين ← أحداث لعيبتك (إشعار 9) + يوم خلص؟ */
  private async jobLive(now: number): Promise<string> {
    const st0 = this.state();
    const gw = st0.currentGw!;
    const raw = await fplJson<LiveFixtureRaw[]>(`fixtures/?event=${gw}`);
    const keep = new Set(['goals_scored', 'assists', 'own_goals', 'penalties_saved', 'penalties_missed', 'red_cards', 'bonus', 'bps']);
    const fx: LiveFixtureRaw[] = raw.map((f) => ({
      id: f.id,
      event: f.event,
      team_h: f.team_h,
      team_a: f.team_a,
      team_h_score: f.team_h_score,
      team_a_score: f.team_a_score,
      started: f.started,
      finished: f.finished,
      finished_provisional: f.finished_provisional,
      minutes: f.minutes,
      kickoff_time: f.kickoff_time,
      stats: (f.stats ?? []).filter((x) => keep.has(x.identifier)),
    }));
    this.setMeta(`livefx:${gw}`, fx);
    const prev = this.getMeta<Record<string, number>>(`livestats:${gw}`);
    const { events, next } = matchEvents(prev ?? {}, fx);
    this.setMeta(`livestats:${gw}`, next);
    const st = this.state();
    st.live.pollAt = now;
    const days = finishedMatchdays(fx);
    let n = 0;
    if (!prev) {
      // أول مرة للجولة دي: خط أساس من غير إشعارات قديمة
      st.live.daysDone = [...new Set([...st.live.daysDone, ...days])].slice(-20);
    } else {
      const newDays = days.filter((d) => !st.live.daysDone.includes(d));
      if (newDays.length) {
        st.live.dayPending = newDays[newDays.length - 1]!;
        st.live.daysDone = [...new Set([...st.live.daysDone, ...newDays.slice(0, -1)])].slice(-20);
      }
      if (events.length) {
        const meta = this.playerMeta();
        for (const dev of this.devices()) {
          if (!dev.s.notify.live || !dev.s.teamId) continue;
          const picks = this.teamRaw(dev.s.teamId)?.picks;
          if (!picks || picks.entry_history.event !== gw) continue;
          const mult = new Map(picks.picks.map((p) => [p.element, p.multiplier]));
          const mine = events.filter((e) => mult.has(e.element)).map((e) => ({ ...e, mult: mult.get(e.element)! }));
          const alert = buildLiveAlert(gw, mine, meta.name);
          if (alert && this.enqueue(dev, alert, now)) n++;
        }
      }
    }
    this.setMeta('engine', st);
    const live = fx.filter((f) => f.started && !f.finished_provisional).length;
    return `GW${gw}: ${live} live, ${events.length} events${prev ? '' : ' (baseline)'}, ${n} alerts${st.live.dayPending ? ` → matchday ${st.live.dayPending}` : ''}`;
  }

  /** يوم ماتشات خلص: event/live كامل ← نقطك وترتيبك اللايف في دورياتك (إشعار 10). تشغيلة لوحدها */
  private async jobMatchday(now: number): Promise<string> {
    const st0 = this.state();
    const day = st0.live.dayPending!;
    const gw = st0.currentGw!;
    const fx = this.getMeta<LiveFixtureRaw[]>(`livefx:${gw}`) ?? [];
    const live = await fplJson<{ elements: LiveElementRaw[] }>(`event/${gw}/live/`);
    const meta = this.playerMeta();
    const ctx = buildLive(gw, live.elements, fx, meta.team);
    const typeOf = (id: number) => meta.type.get(id) ?? 3;
    const players = this.playersMap();
    let n = 0;
    for (const dev of this.devices()) {
      if (!dev.s.notify.matchday || !dev.s.teamId) continue;
      const team = this.teamSummary(dev.s.teamId, dev.s, players);
      const picks = this.teamRaw(dev.s.teamId)?.picks;
      if (!team || !picks || picks.entry_history.event !== gw) continue;
      const me = teamLive(picks.picks, picks.active_chip ?? null, ctx, typeOf);
      const ids = dev.s.leagues.length ? dev.s.leagues : team.leagues.filter((l) => (l.size ?? 0) <= 100).map((l) => l.id);
      const leagues: { id: number; name: string; rank: number; startRank: number; size: number }[] = [];
      if (st0.live.gw === gw) {
        for (const l of team.leagues.filter((x) => ids.includes(x.id))) {
          const rv = this.rivals(gw, l.id);
          const row = leagueLive(rv, ctx, typeOf).find((r) => r.entry === team.teamId);
          if (row) leagues.push({ id: l.id, name: l.name, rank: row.rank, startRank: row.startRank, size: rv.length });
        }
      }
      if (this.enqueue(dev, buildMatchdayAlert(gw, day, me, meta.name, leagues, ctx.final), now)) n++;
    }
    const st = this.state();
    st.live.daysDone = [...new Set([...st.live.daysDone, day])].slice(-20);
    st.live.dayPending = null;
    this.setMeta('engine', st);
    return `GW${gw} ${day}: ${n} alerts`;
  }

  /** بيانات الـ backtest للموبايل: صفوف كل جولة + ماتشات الفرق + توقعات FPL وتوقعاتنا لكل جولة */
  private datasetView(): ApiResult {
    const ap = this.allPlayers();
    const tp = this.getMeta<{ ids: number[]; prior: Record<number, { att: number; def: number }> }>('teamPrior');
    if (!ap || !tp) return { status: 200, body: { pending: true } };
    const gws: Record<number, unknown> = {};
    for (const r of this.sql.exec<{ gw: number; data: string }>('SELECT gw, data FROM gw_rows ORDER BY gw').toArray()) gws[r.gw] = JSON.parse(r.data);
    const ep: Record<string, unknown> = {};
    const ours: Record<string, unknown> = {};
    for (const r of this.sql.exec<{ k: string; v: string }>("SELECT k, v FROM meta WHERE k LIKE 'ep:%' OR k LIKE 'ours:%'").toArray()) {
      const [kind, gw] = r.k.split(':');
      (kind === 'ep' ? ep : ours)[gw!] = JSON.parse(r.v);
    }
    const body = {
      players: expandPlayers(ap.rows).map((p) => ({ id: p.id, team: p.team, type: p.element_type, name: p.web_name })),
      fixtures: this.getMeta<Fixture[]>('fxPast') ?? [],
      gws,
      teams: this.getMeta<TeamMatch[]>('teamMatches') ?? [],
      teamIds: tp.ids,
      prior: tp.prior,
      ep,
      ours,
    };
    return { status: 200, body: null, raw: JSON.stringify(body) };
  }

  /** للأدمن: حالة المحرك كاملة */
  async adminState() {
    return { state: this.state(), health: this.health(), boot: !!this.boot(), devices: this.devices().map((d) => ({ id: d.id, teamId: d.s.teamId, sub: !!d.sub })) };
  }
}
