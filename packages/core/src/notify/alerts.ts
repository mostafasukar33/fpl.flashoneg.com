/**
 * بناء التنبيهات من البيانات (pure، من غير I/O) عشان تتختبر ويستخدمها السيرفر والواجهة.
 * كل تنبيه ليه key ثابت لمنع التكرار، و tag لنوعه، و deep link.
 */
import { sellingPrice } from '../rules/transfers';
import { money, STATUS_AR, type TeamSummary } from '../fpl/team';
import type { PlayerSlim, ScoutRisk } from '../fpl/types';
import { cairoTime } from './quiet';
import type { AlertType } from './settings';
import type { PlanSummary } from '../plan/build';
import type { LeagueInsight, MatchEvent, PlanReview } from '../live/league';
import type { TeamLive } from '../live/live';
import type { FixtureChange } from '../analysis/analysis';
import { translateNews } from '../season/season';

/** الخبر بالعربي لو عرفنا نترجمه، وإلا زي ما هو */
const ar = (news: string | null | undefined) => translateNews(news) ?? news ?? '';

export interface Alert {
  type: AlertType;
  /** مفتاح منع التكرار: نفس الـ key مايتبعتش مرتين لنفس الجهاز */
  key: string;
  title: string;
  /** سطر أو اتنين للإشعار */
  body: string;
  /** التفاصيل الكاملة لصندوق الإشعارات */
  detail?: string;
  url: string;
  urgency: 'high' | 'normal' | 'low';
  /** الديدلاين بس بيعدّي ساعات الهدوء */
  bypassQuiet?: boolean;
  /** بعد الوقت ده الإشعار ملوش لازمة (بيتساب في الصندوق بس) */
  expiresAt?: number;
  playerIds?: number[];
}

export const TAGS: Record<AlertType | 'batch', string> = {
  deadline24: 'fpl-deadline',
  deadline2: 'fpl-deadline',
  plan: 'fpl-plan',
  injury: 'fpl-injury',
  price: 'fpl-price',
  risk: 'fpl-risk',
  report: 'fpl-report',
  fixtures: 'fpl-fixtures',
  rivals: 'fpl-rivals',
  live: 'fpl-live',
  matchday: 'fpl-matchday',
  system: 'fpl-system',
  test: 'fpl-test',
  batch: 'fpl-batch',
};

/** hash قصير ثابت (FNV-1a) للـ keys */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const chanceText = (p: PlayerSlim) => (p.chance_of_playing_next_round === null ? '' : ` ${p.chance_of_playing_next_round}%`);

/** هل اللاعب في خطر على الجولة الجاية؟ (مش متاح أو نسبته أقل من 100) */
export function isDoubtful(p: PlayerSlim): boolean {
  return p.status !== 'a' || (p.chance_of_playing_next_round !== null && p.chance_of_playing_next_round < 100);
}

// ───────────── 4) الإصابات والحالة ─────────────

export function detectStatusChanges(
  prev: Map<number, PlayerSlim>,
  cur: Map<number, PlayerSlim>,
  relevant: Iterable<number>,
  nextGw: number,
): Alert[] {
  const out: Alert[] = [];
  for (const id of relevant) {
    const a = prev.get(id);
    const b = cur.get(id);
    if (!a || !b) continue; // أول مرة نشوفه: مفيش مقارنة، والرئيسية بتعرض حالته
    if (a.status === b.status && a.chance_of_playing_next_round === b.chance_of_playing_next_round && a.news === b.news) continue;
    const recovered = b.status === 'a' && !isDoubtful(b);
    const key = `injury:${id}:${shortHash(`${b.status}|${b.chance_of_playing_next_round}|${b.news}`)}`;
    if (recovered) {
      out.push({
        type: 'injury',
        key,
        title: `✅ ${b.web_name} رجع متاح`,
        body: `الجولة ${nextGw}${b.news ? ` · ${ar(b.news)}` : ''}`,
        url: '/#team',
        urgency: 'normal',
        playerIds: [id],
      });
    } else {
      const st = STATUS_AR[b.status] ?? b.status;
      out.push({
        type: 'injury',
        key,
        title: `🚑 ${b.web_name}: ${st}${chanceText(b)}`,
        body: `${ar(b.news) || 'من غير تفاصيل'} · الجولة ${nextGw}`,
        detail: `الحالة قبل كده: ${STATUS_AR[a.status] ?? a.status}${chanceText(a)}${a.news ? ` (${ar(a.news)})` : ''}`,
        url: '/#team',
        urgency: 'high',
        playerIds: [id],
      });
    }
  }
  return out;
}

// ───────────── 7) scout_risks ─────────────

export function riskText(name: string, r: ScoutRisk): { title: string; body: string } {
  switch (r.property) {
    case 'suspension_risk':
      return { title: `🟨 ${name} على إنذار`, body: 'كارت أصفر كمان = إيقاف ماتش' };
    case 'loan_ineligible':
      return { title: `🚫 ${name} مش هيلعب${r.gameweek ? ` الجولة ${r.gameweek}` : ''}`, body: 'شروط الإعارة: مش هيلعب قدام فريقه الأصلي' };
    default:
      return { title: `⚠️ ${name}: ${r.property.replace(/_/g, ' ')}${r.gameweek ? ` (الجولة ${r.gameweek})` : ''}`, body: r.notes.slice(0, 140) };
  }
}

const riskId = (r: ScoutRisk) => `${r.property}:${r.gameweek ?? ''}:${shortHash(r.notes)}`;

export function detectRiskChanges(prev: Map<number, PlayerSlim>, cur: Map<number, PlayerSlim>, relevant: Iterable<number>): Alert[] {
  const out: Alert[] = [];
  for (const id of relevant) {
    const a = prev.get(id);
    const b = cur.get(id);
    if (!a || !b) continue;
    const old = new Set((a.scout_risks ?? []).map(riskId));
    for (const r of b.scout_risks ?? []) {
      if (old.has(riskId(r))) continue;
      const t = riskText(b.web_name, r);
      out.push({ type: 'risk', key: `risk:${id}:${riskId(r)}`, ...t, detail: r.notes, url: '/#team', urgency: 'normal', playerIds: [id] });
    }
  }
  return out;
}

// ───────────── 6) الأسعار ─────────────

export interface PriceMove {
  id: number;
  name: string;
  dir: 'down' | 'up';
  percent: number;
  likelihood: number;
  now: number;
  /** لو في فريقك: فلوس البيع دلوقتي وبعد التغيير */
  sellNow?: number;
  sellAfter?: number;
  /** المرحلة 8 (و): اللاعب ده في خطة الجولة: هتشتريه (buy) أو هتبيعه (sell) */
  planned?: 'buy' | 'sell';
}

/** likelihood من -5 لـ +5: ±3 = من 40% لـ 95%، و±4/±5 = 95% أو أكتر (من بيانات FPL الحقيقية) */
export const PRICE_LIKELIHOOD_MIN = 3;

export function priceMoves(
  players: Map<number, PlayerSlim>,
  squad: Map<number, number>, // id → سعر الشراء
  watch: Iterable<number>,
  fee = 0.5,
  /** تبديلات الخطة المحفوظة (من غير طلبات جديدة) */
  plan: { out: number; in: number }[] = [],
): PriceMove[] {
  const out: PriceMove[] = [];
  const buys = new Set(plan.map((m) => m.in));
  const sells = new Set(plan.map((m) => m.out));
  const consider = (id: number, inSquad: boolean) => {
    const p = players.get(id);
    const proj = p?.price_change_projections?.find((x) => x.offset === 0);
    if (!p || !proj || p.price_change_locked_until) return;
    const lk = proj.likelihood;
    if (Math.abs(lk) < PRICE_LIKELIHOOD_MIN) return;
    const dir = lk < 0 ? 'down' : 'up';
    // لاعب عندك: يهمنا النزول (وكمان الطلوع بيزوّد فلوس بيعك). لاعب في المتابعة: يهمنا الطلوع بس
    if (!inSquad && dir === 'down') return;
    const m: PriceMove = { id, name: p.web_name, dir, percent: Number(proj.projected_percent), likelihood: lk, now: p.now_cost };
    // التوقيت يفرق بس لو التبديلة في الخطة: اشتري قبل ما يعلى، وبيع قبل ما ينزل
    if (!inSquad && buys.has(id) && dir === 'up') m.planned = 'buy';
    if (inSquad && sells.has(id) && dir === 'down') m.planned = 'sell';
    if (inSquad) {
      const buy = squad.get(id)!;
      m.sellNow = sellingPrice(buy, p.now_cost, fee);
      m.sellAfter = sellingPrice(buy, p.now_cost + (dir === 'down' ? -1 : 1), fee);
    }
    out.push(m);
  };
  for (const id of squad.keys()) consider(id, true);
  const seen = new Set<number>();
  for (const id of [...watch, ...buys]) if (!squad.has(id) && !seen.has(id)) (seen.add(id), consider(id, false));
  return out.sort((a, b) => Number(!!b.planned) - Number(!!a.planned) || Math.abs(b.likelihood) - Math.abs(a.likelihood));
}

export function priceLine(m: PriceMove): string {
  if (m.planned === 'buy') return `🛒 لو هتجيب ${m.name}، جيبه النهارده قبل ما يغلى 0.1 (دلوقتي ${money(m.now)}، وهو في خطتك)`;
  if (m.planned === 'sell') {
    const loss = m.sellNow !== undefined && m.sellAfter !== undefined ? m.sellNow - m.sellAfter : 0;
    return `🏷️ بيع ${m.name} النهارده قبل ما يرخص${loss > 0 ? ` (هتكسب ${money(loss)} زيادة: ${money(m.sellNow!)} بدل ${money(m.sellAfter!)})` : ''}، وهو في خطتك`;
  }
  const arrow = m.dir === 'down' ? '🔻' : '🔺';
  const base = `${arrow} ${m.name} ${money(m.now)} (${m.percent > 0 ? '+' : ''}${m.percent.toFixed(0)}%)`;
  if (m.sellNow === undefined || m.sellAfter === undefined) return `${base} · في المتابعة`;
  const delta = m.sellAfter - m.sellNow;
  if (delta === 0) return `${base} · مش هيأثر على فلوس بيعك (${money(m.sellNow)})`;
  return `${base} · فلوس بيعك من ${money(m.sellNow)} لـ ${money(m.sellAfter)}`;
}

export function buildPriceAlert(moves: PriceMove[], priceDeadline: string): Alert | null {
  if (!moves.length) return null;
  const at = Date.parse(priceDeadline);
  const down = moves.filter((m) => m.dir === 'down' && m.sellNow !== undefined);
  const hurts = down.filter((m) => m.sellAfter! < m.sellNow!);
  const planned = moves.filter((m) => m.planned);
  const title = planned.length
    ? planned.length === 1
      ? planned[0]!.planned === 'buy'
        ? `🛒 جيب ${planned[0]!.name} النهارده قبل ما يغلى`
        : `🏷️ بيع ${planned[0]!.name} النهارده قبل ما يرخص`
      : `⏰ ${planned.length} تبديلات في خطتك سعرها هيتغير الليلة`
    : hurts.length
    ? `💸 ${hurts.length === 1 ? hurts[0]!.name : `${hurts.length} لعيبة عندك`} هينزل الليلة`
    : down.length
      ? `💸 ${down.length === 1 ? down[0]!.name : `${down.length} لعيبة عندك`} هينزل الليلة، من غير أثر على البيع`
      : `📈 ${moves.length === 1 ? moves[0]!.name : `${moves.length} لعيبة`} سعره هيعلى الليلة`;
  const lines = moves.map(priceLine);
  return {
    type: 'price',
    key: `price:${priceDeadline.slice(0, 10)}:${moves.map((m) => `${m.id}${m.dir[0]}`).sort().join(',')}`,
    title,
    body: lines.slice(0, 3).join('\n'),
    detail: `التغيير ${cairoTime(at)} بتوقيت القاهرة.\n${lines.join('\n')}`,
    url: '/#team',
    urgency: planned.length ? 'high' : 'normal',
    expiresAt: at,
    playerIds: moves.map((m) => m.id),
  };
}

// ───────────── تنبيهات فريقي (للرئيسية وللديدلاين) ─────────────

export interface TeamIssue {
  kind: 'doubt' | 'suspended' | 'suspension_risk' | 'unavailable_gw' | 'price_down' | 'chip_expiring' | 'risk';
  level: 'high' | 'medium' | 'low';
  text: string;
  playerId?: number;
}

export function teamIssues(team: TeamSummary, players: Map<number, PlayerSlim>, nextGw: number): TeamIssue[] {
  const out: TeamIssue[] = [];
  for (const sp of team.squad) {
    const p = players.get(sp.id);
    if (!p) continue;
    if (p.status === 's') out.push({ kind: 'suspended', level: 'high', text: `${p.web_name} موقوف${p.news ? `: ${ar(p.news)}` : ''}`, playerId: p.id });
    else if (isDoubtful(p))
      out.push({
        kind: 'doubt',
        level: p.chance_of_playing_next_round === 0 || p.status === 'u' || p.status === 'i' ? 'high' : 'medium',
        text: `${p.web_name} ${STATUS_AR[p.status] ?? p.status}${chanceText(p)}${p.news ? `: ${ar(p.news)}` : ''}`,
        playerId: p.id,
      });
    for (const r of p.scout_risks ?? []) {
      if (r.property === 'suspension_risk') out.push({ kind: 'suspension_risk', level: 'medium', text: `${p.web_name} على إنذار (أصفر كمان = إيقاف)`, playerId: p.id });
      else if (r.property === 'loan_ineligible') {
        if (r.gameweek === nextGw) out.push({ kind: 'unavailable_gw', level: 'high', text: `${p.web_name} مش هيلعب الجولة ${nextGw} (إعارة)`, playerId: p.id });
      } else out.push({ kind: 'risk', level: 'low', text: riskText(p.web_name, r).title, playerId: p.id });
    }
    const proj = p.price_change_projections?.find((x) => x.offset === 0);
    if (proj && proj.likelihood <= -PRICE_LIKELIHOOD_MIN && !p.price_change_locked_until) {
      const after = sellingPrice(sp.purchase, p.now_cost - 1);
      const hurt = after < sp.sell;
      out.push({ kind: 'price_down', level: hurt ? 'medium' : 'low', text: `${p.web_name} سعره ممكن ينزل الليلة${hurt ? ` (فلوس البيع من ${money(sp.sell)} لـ ${money(after)})` : ' (مش هيأثر على البيع)'}`, playerId: p.id });
    }
  }
  for (const c of team.chipsLeft) {
    if (c.stopEvent - nextGw <= 4)
      out.push({
        kind: 'chip_expiring',
        level: c.stopEvent === nextGw ? 'high' : c.stopEvent - nextGw === 1 ? 'medium' : 'low',
        text:
          c.stopEvent === nextGw
            ? `آخر فرصة: ${CHIP_AR[c.name] ?? c.name} بيضيع بعد ديدلاين الجولة دي`
            : `${CHIP_AR[c.name] ?? c.name} لسه معاك، وآخر جولة ينفع يتلعب فيها ${c.stopEvent}`,
      });
  }
  const order = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

export const CHIP_AR: Record<string, string> = { wildcard: 'الوايلد كارد', freehit: 'الفري هيت', bboost: 'البنش بوست', '3xc': 'التريبل كابتن' };

// ───────────── 1 و 2) الديدلاين ─────────────

export function buildDeadlineAlert(
  kind: 'deadline24' | 'deadline2',
  gw: number,
  deadline: string,
  team: TeamSummary | null,
  players: Map<number, PlayerSlim>,
  /** للتذكير التاني: المشاكل اللي كانت في التذكير الأول */
  previousIssues?: string[],
  /** الخطة المقترحة (لو اتحسبت للجولة دي) */
  plan?: PlanSummary | null,
): { alert: Alert; issues: string[] } {
  const at = Date.parse(deadline);
  const when = kind === 'deadline24' ? 'بكرة' : 'بعد ساعتين';
  const title = `⏰ ديدلاين الجولة ${gw} ${when} ${cairoTime(at, false)}`;
  if (!team) {
    return {
      alert: { type: kind, key: `${kind}:${gw}`, title, body: 'اكتب الـ Team ID في الإعدادات عشان التذكير يبقى فيه فريقك', url: '/', urgency: 'high', bypassQuiet: true, expiresAt: at },
      issues: [],
    };
  }
  const issues = teamIssues(team, players, gw);
  const issueTexts = issues.map((i) => i.text);
  const ft = team.freeTransfers.effective;
  const cap = team.squad.find((p) => p.isCaptain);
  const doubts = issues.filter((i) => i.kind === 'doubt' || i.kind === 'suspended' || i.kind === 'unavailable_gw');
  const parts: string[] = [`${ft} ${ft === 1 ? 'تبديلة مجانية' : 'تبديلات مجانية'} · البنك ${money(team.bank)}`];
  const names = (kinds: TeamIssue['kind'][]) =>
    [...new Set(issues.filter((i) => kinds.includes(i.kind)).map((i) => players.get(i.playerId!)?.web_name ?? '').filter(Boolean))].join('، ');
  if (doubts.length) parts.push(`⚠️ مشكوك/غايب: ${names(['doubt', 'suspended', 'unavailable_gw'])}`);
  if (issues.some((i) => i.kind === 'suspension_risk')) parts.push(`🟨 على إنذار: ${names(['suspension_risk'])}`);
  if (issues.some((i) => i.kind === 'price_down')) parts.push(`🔻 ممكن ينزلوا الليلة: ${names(['price_down'])}`);
  if (kind === 'deadline2' && previousIssues) {
    const added = issueTexts.filter((t) => !previousIssues.includes(t));
    const gone = previousIssues.filter((t) => !issueTexts.includes(t));
    if (added.length || gone.length) parts.push(`اتغير: ${[...added.map((t) => `+ ${t}`), ...gone.map((t) => `✓ ${t}`)].join(' · ')}`);
    else parts.push('مفيش جديد من امبارح');
  }
  const p = plan && plan.gw === gw ? plan : null;
  if (p) {
    parts.push(planLine(p));
    parts.push(`🧢 الكابتن: ${p.captain.name} (${p.captain.xp})، والنايب ${p.vice.name}${cap && cap.id !== p.captain.id ? ` · حاليًا ${cap.name}` : ''}`);
    // خطة الشيبس (المرحلة 8): الشيبة اللي الخطة حاطاها الجولة دي، ولو مفيش: الشيبة الجاية في الخطة
    const chip = p.chips.find((c) => c.gw === gw && (p.chipsPlanned || c.gain >= 6));
    if (chip) parts.push(`🎟️ العب ${CHIP_AR[chip.chip] ?? chip.chip} الجولة دي (+${chip.gain})`);
    else if (p.chipsPlanned) {
      const nx = p.chips.filter((c) => c.gw !== null && c.gw > gw).sort((a, b) => a.gw! - b.gw!)[0];
      if (nx) parts.push(`🎟️ الشيبة الجاية في الخطة: ${CHIP_AR[nx.chip] ?? nx.chip} في الجولة ${nx.gw}`);
    }
  } else parts.push(`🧢 الكابتن: ${cap ? cap.name : 'اختاره'}، اتأكد منه`);

  const detail = [
    `الديدلاين: ${cairoTime(at)} بتوقيت القاهرة.`,
    `التبديلات المجانية: ${ft}${team.freeTransfers.override !== null ? ' (من الـ override)' : ''}.`,
    `البنك ${money(team.bank)} · فلوس البيع الحقيقية ${money(team.sellValue)}.`,
    issues.length ? `\nتنبيهات فريقك:\n${issues.map((i) => `• ${i.text}`).join('\n')}` : '\nفريقك كله متاح ✅',
    `\nالكابتن الحالي: ${cap?.name ?? '-'}، والنايب: ${team.squad.find((p) => p.isVice)?.name ?? '-'}.`,
    p ? `\nالخطة: ${planLine(p)}\nالمتوقع الجولة دي: ${p.nextPoints} نقطة.` : '',
  ].join('\n');

  return {
    alert: {
      type: kind,
      key: `${kind}:${gw}`,
      title,
      body: parts.join('\n'),
      detail,
      url: '/',
      urgency: 'high',
      bypassQuiet: true,
      expiresAt: at,
    },
    issues: issueTexts,
  };
}

/** سطر الخطة: التبديلات أو التخزين */
export function planLine(p: PlanSummary): string {
  if (!p.moves.length) return '💾 خزّن التبديلة';
  const mv = p.moves.map((m) => `${m.inName} مكان ${m.outName}`).join('، ');
  return `🔁 ${mv}${p.hits ? ` (-${p.hits * 4})` : ''} · +${p.gain} على 6 جولات`;
}

// ───────────── 5) الخطة اتغيرت ─────────────

/**
 * إشعار لما الكابتن أو التبديلات المقترحة تتغير فعلًا بين حسبة والتانية.
 * reason: سبب مختصر (زي إن الكابتن القديم بقى مشكوك فيه، أو التوقعات اتحدثت).
 */
export function buildPlanChangeAlert(prev: PlanSummary | null, next: PlanSummary, deadlineAt: number, reason?: string): Alert | null {
  if (!prev || prev.gw !== next.gw) return null;
  const movesKey = (p: PlanSummary) => p.moves.map((m) => `${m.out}>${m.in}`).sort().join(',');
  const capChanged = prev.captain.id !== next.captain.id;
  const movesChanged = movesKey(prev) !== movesKey(next);
  if (!capChanged && !movesChanged) return null;
  const lines: string[] = [];
  if (capChanged) lines.push(`🧢 الكابتن: ${next.captain.name} (${next.captain.xp}) بدل ${prev.captain.name}`);
  if (movesChanged) lines.push(`${planLine(next)}\nبدل: ${planLine(prev).replace(/^🔁 |^💾 /, '')}`);
  if (reason) lines.push(`السبب: ${reason}`);
  return {
    type: 'plan',
    key: `plan:${next.gw}:${next.captain.id}:${shortHash(movesKey(next))}`,
    title: `🔄 خطة الجولة ${next.gw} اتغيرت`,
    body: lines.join('\n'),
    url: '/plan',
    urgency: 'normal',
    bypassQuiet: false,
    expiresAt: deadlineAt,
  };
}

// ───────────── 11) تقرير الجولة ─────────────

export function buildReportAlert(
  gw: number,
  team: TeamSummary,
  players: Map<number, PlayerSlim>,
  average: number,
  followedLeagues: number[],
): Alert {
  const rankDelta = team.lastOverallRank && team.overallRank ? team.lastOverallRank - team.overallRank : null;
  const rankText = team.overallRank
    ? `الترتيب ${team.overallRank.toLocaleString('en-US')}${rankDelta ? ` (${rankDelta > 0 ? '⬆️' : '⬇️'} ${Math.abs(rankDelta).toLocaleString('en-US')})` : ''}`
    : '';
  const leagues = team.leagues.filter((l) => followedLeagues.includes(l.id));
  const leagueText = leagues
    .map((l) => `${l.name}: ${l.rank ?? '-'}${l.lastRank && l.rank && l.lastRank !== l.rank ? ` (${l.rank < l.lastRank ? '⬆️' : '⬇️'} من ${l.lastRank})` : ''}`)
    .join(' · ');

  // أحسن وأسوأ قرار: الكابتن، وأحسن لاعب، والنقط اللي ضاعت على البنش
  const starters = team.squad.filter((p) => p.multiplier > 0);
  const pts = (id: number) => players.get(id)?.event_points ?? 0;
  const cap = team.squad.find((p) => p.isCaptain);
  const best = [...starters].sort((a, b) => pts(b.id) - pts(a.id))[0];
  const worst = [...starters].sort((a, b) => pts(a.id) - pts(b.id))[0];
  const decisions: string[] = [];
  if (cap) decisions.push(`الكابتن ${cap.name}: ${pts(cap.id)} × ${cap.multiplier} = ${pts(cap.id) * cap.multiplier}`);
  if (best && best.id !== cap?.id) decisions.push(`أحسن لاعب: ${best.name} (${pts(best.id)})`);
  if (worst) decisions.push(`أضعف لاعب: ${worst.name} (${pts(worst.id)})`);
  if (team.pointsOnBench > 0) decisions.push(`على البنش: ${team.pointsOnBench} نقطة`);

  const diff = team.eventPoints - average;
  return {
    type: 'report',
    key: `report:${gw}:${team.teamId}`,
    title: `📊 الجولة ${gw}: ${team.eventPoints} نقطة (${diff >= 0 ? '+' : ''}${diff} عن المتوسط)`,
    body: [rankText, leagueText].filter(Boolean).join('\n'),
    detail: [`نقطك ${team.eventPoints} والمتوسط ${average}.`, rankText, leagueText, ...decisions].filter(Boolean).join('\n'),
    url: '/inbox',
    urgency: 'normal',
  };
}

// ───────────── 12) المنافسين بعد الديدلاين ─────────────

const CHIP_SHORT: Record<string, string> = { wildcard: 'وايلد كارد', freehit: 'فري هيت', bboost: 'بنش بوست', '3xc': 'تريبل كابتن' };
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function buildRivalsAlert(
  gw: number,
  league: { id: number; name: string },
  ins: LeagueInsight,
  myCaptain: number | null,
  name: (id: number) => string,
  review?: PlanReview | null,
): Alert {
  const caps = ins.captains.slice(0, 3).map((c) => `${name(c.id)} ${pct(c.pct)}`).join('، ');
  const mineShare = myCaptain ? ins.captains.find((c) => c.id === myCaptain)?.pct ?? 0 : null;
  const capLine =
    mineShare === null ? '' : mineShare >= 0.5 ? `كابتنك ${name(myCaptain!)} زي ${pct(mineShare)} منهم` : `كابتنك ${name(myCaptain!)} مختلف: ${pct(mineShare)} بس معاك`;
  const chips = ins.chips.map((c) => `${CHIP_SHORT[c.chip] ?? c.chip} ×${c.n}`).join('، ');
  const threats = ins.threats.slice(0, 3).map((t) => `${name(t.id)} (${pct(t.eo)})`).join('، ');
  const diffs = ins.differentials.slice(0, 3).map((t) => name(t.id)).join('، ');
  const lines = [
    `🧢 الكباتن: ${caps}`,
    capLine,
    chips ? `🎟️ شيبس الجولة: ${chips}` : '🎟️ محدش لعب شيب الجولة دي',
  ].filter(Boolean);
  const detail = [
    ...lines,
    threats ? `⚠️ عندهم ومش عندك: ${threats}` : '',
    diffs ? `💎 عندك وقليل عندهم: ${diffs}` : '',
    review ? `\n${reviewLine(review)}` : '',
  ].filter(Boolean);
  return {
    type: 'rivals',
    key: `rivals:${gw}:${league.id}`,
    title: `👀 ${league.name}: الجولة ${gw}`,
    body: lines.join('\n'),
    detail: detail.join('\n'),
    url: `/league?id=${league.id}`,
    urgency: 'low',
  };
}

/** سطر مراجعة الخطة بعد الديدلاين */
export function reviewLine(r: PlanReview): string {
  if (r.followed) return '✅ نفّذت الخطة زي ما هي';
  if (r.afterTransfers) {
    // الخطة اتحسبت بعد تبديلاتك (D66): الكابتن بس هو اللي بيتقارن
    const cap = r.captain.ok ? 'الكابتن زي الخطة.' : `الكابتن ${r.captain.actualName ?? '-'} بدل ${r.captain.plannedName ?? '-'}.`;
    return `📋 ${cap} التبديلات مش بتتقارن، لأن الخطة اتحسبت بعد ما سجّلت تبديلاتك`;
  }
  const parts: string[] = [];
  const done = r.moves.filter((m) => m.done).length;
  if (r.moves.length) parts.push(`نفّذت ${done} من ${r.moves.length} تبديلات`);
  if (r.extra.length) parts.push(`وعملت ${r.extra.length} برّه الخطة`);
  parts.push(r.captain.ok ? 'والكابتن زي الخطة ✓' : `والكابتن ${r.captain.actualName ?? '-'} بدل ${r.captain.plannedName ?? '-'}`);
  if (!r.chip.ok) parts.push(r.chip.planned ? `والشيب ${CHIP_SHORT[r.chip.planned]} مااتلعبش` : `ولعبت ${CHIP_SHORT[r.chip.actual!] ?? r.chip.actual}`);
  return `📋 ${parts.join(' ')}`;
}

// ───────────── 10) نهاية يوم الماتشات ─────────────

export function buildMatchdayAlert(
  gw: number,
  day: string,
  me: TeamLive,
  name: (id: number) => string,
  leagues: { id: number; name: string; rank: number; startRank: number; size: number }[],
  final: boolean,
): Alert {
  const best = me.players.filter((p) => p.mult > 0).sort((a, b) => b.points * b.mult - a.points * a.mult)[0];
  const cap = me.players.find((p) => p.id === me.captainUsed);
  const left = me.toPlay + me.playing;
  const lg = leagues
    .map((l) => `${l.name}: ${l.rank}${l.rank !== l.startRank ? ` (${l.rank < l.startRank ? '⬆️' : '⬇️'} من ${l.startRank})` : ''}`)
    .join(' · ');
  const body = [
    cap ? `الكابتن ${name(cap.id)}: ${cap.points * cap.mult}` : '',
    best && best.id !== cap?.id ? `أحسن لاعب: ${name(best.id)} (${best.points * best.mult})` : '',
    left ? `فاضل ${left} ${left === 1 ? 'لاعب' : 'لعيبة'}` : 'كل لعيبتك خلصوا',
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    type: 'matchday',
    key: `matchday:${gw}:${day}`,
    title: `⚽ لحد دلوقتي: ${me.total} نقطة في الجولة ${gw}${me.provisional && !final ? ` (منهم ${me.provisional} بونص مبدئي)` : ''}`,
    body: [body, lg].filter(Boolean).join('\n'),
    detail: [body, lg, me.autoSubs.length ? `🔁 تبديلات أوتوماتيك: ${me.autoSubs.map((s) => `${name(s.in)} مكان ${name(s.out)}`).join('، ')}` : '']
      .filter(Boolean)
      .join('\n'),
    url: '/live',
    urgency: 'normal',
  };
}

// ───────────── 9) لايف ─────────────

const EVENT_AR: Record<string, string> = {
  goals_scored: '⚽ جول',
  assists: '🅰️ أسيست',
  own_goals: '😬 جول في نفسه',
  penalties_saved: '🧤 صد بلنتي',
  penalties_missed: '❌ ضيّع بلنتي',
  red_cards: '🟥 كارت أحمر',
  bonus: '⭐ بونص مبدئي',
};

/** أحداث لعيبتك في التشغيلة دي في إشعار واحد */
export function buildLiveAlert(gw: number, events: (MatchEvent & { mult: number })[], name: (id: number) => string): Alert | null {
  if (!events.length) return null;
  const lines = events.map((e) => {
    const cap = e.mult >= 2 ? ' (الكابتن)' : e.mult === 0 ? ' (بنش)' : '';
    const what = e.stat === 'bonus' ? `${EVENT_AR.bonus} +${e.value}` : EVENT_AR[e.stat];
    return `${what}: ${name(e.element)}${cap}`;
  });
  return {
    type: 'live',
    key: `live:${gw}:${shortHash(events.map((e) => e.key).join('|'))}`,
    title: lines.length === 1 ? lines[0]! : `${lines[0]} و${lines.length - 1} أحداث تانية`,
    body: lines.join('\n'),
    url: '/live',
    urgency: 'normal',
    expiresAt: Date.now() + 3 * 3600_000,
  };
}

// ───────────── 13) النظام ─────────────

/**
 * إشعار 8: تغيير الماتشات. myTeams = فرق لعيبتي (الماتشات اللي بتأثر عليا بتطلع الأول ومعاها ⭐)
 */
export function buildFixturesAlert(changes: FixtureChange[], team: (id: number) => string, myTeams: Set<number>): Alert | null {
  if (!changes.length) return null;
  const line = (c: FixtureChange): { text: string; mine: boolean } => {
    if (c.kind === 'double') return { text: `${team(c.team!)}: دبل في الجولة ${c.gw}`, mine: myTeams.has(c.team!) };
    if (c.kind === 'blank') return { text: `${team(c.team!)}: بلانك في الجولة ${c.gw} (مالوش ماتش)`, mine: myTeams.has(c.team!) };
    const f = c.fixture!;
    const name = `${team(f.home)} × ${team(f.away)}`;
    const mine = myTeams.has(f.home) || myTeams.has(f.away);
    if (c.kind === 'postponed') return { text: `${name} اتأجل من الجولة ${f.from}`, mine };
    if (f.from === null) return { text: `${name} اتحدد في الجولة ${f.to}`, mine };
    return { text: `${name} اتنقل من الجولة ${f.from} للجولة ${f.to}`, mine };
  };
  const lines = changes.map(line).sort((a, b) => Number(b.mine) - Number(a.mine));
  const mine = lines.filter((l) => l.mine).length;
  const doubles = changes.filter((c) => c.kind === 'double').length;
  const blanks = changes.filter((c) => c.kind === 'blank').length;
  const title = doubles && blanks ? '📅 دبل وبلانك جداد' : doubles ? '📅 دبل جديد' : blanks ? '📅 بلانك جديد' : '📅 ماتشات اتغيرت';
  const text = lines.map((l) => (l.mine ? '⭐ ' : '') + l.text);
  return {
    type: 'fixtures',
    key: `fixtures:${shortHash(lines.map((l) => l.text).sort().join('|'))}`,
    title: mine ? `${title} ⭐ بيأثر على فريقك` : title,
    body: text.slice(0, 3).join('\n') + (text.length > 3 ? `\n+${text.length - 3} كمان` : ''),
    detail: text.join('\n'),
    url: '/fdr',
    urgency: mine ? 'high' : 'normal',
  };
}

export function buildSystemAlert(incident: string, title: string, body: string): Alert {
  return { type: 'system', key: `system:${incident}`, title: `🛠️ ${title}`, body, url: '/status', urgency: 'normal' };
}

// ───────────── التجميع ─────────────

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  badge?: number;
  ts: number;
}

/** أكتر من تنبيه في نفس الوقت = إشعار واحد. الديدلاين دايمًا لوحده */
export function composePushes(alerts: Alert[], badge: number, now: number): PushPayload[] {
  const dl = alerts.filter((a) => a.type === 'deadline24' || a.type === 'deadline2');
  const rest = alerts.filter((a) => !dl.includes(a));
  const out: PushPayload[] = dl.map((a) => ({ title: a.title, body: a.body, url: a.url, tag: TAGS[a.type], badge, ts: now }));
  if (rest.length === 1) {
    const a = rest[0]!;
    out.push({ title: a.title, body: a.body, url: a.url, tag: TAGS[a.type], badge, ts: now });
  } else if (rest.length > 1) {
    const sameType = rest.every((a) => a.type === rest[0]!.type);
    out.push({
      title: `🔔 ${rest.length} تنبيهات جديدة`,
      body: rest.map((a) => a.title).join('\n').slice(0, 600),
      url: sameType ? rest[0]!.url : '/inbox',
      tag: sameType ? TAGS[rest[0]!.type] : TAGS.batch,
      badge,
      ts: now,
    });
  }
  return out;
}
