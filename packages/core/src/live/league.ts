/**
 * الدوري لايف، والـ EO، والمنافسين، ومراجعة ما بعد الديدلاين، وأحداث الماتشات.
 * كله pure: السيرفر بيستخدمه للإشعارات (9 و10 و12)، والموبايل للشاشات.
 */
import type { TeamSummary } from '../fpl/team';
import type { PlanSummary } from '../plan/build';
import { CAIRO_TZ } from '../notify/quiet';
import { bonusAdded, provisionalBonus, teamLive, type LiveContext, type LiveFixtureRaw, type PickIn, type TeamLive } from './live';

// ───────────── الشيبس ─────────────

export const CHIP_NAMES = ['wildcard', 'freehit', 'bboost', '3xc'] as const;
/** النص التاني بيبدأ من الجولة دي (كل شيب مرة في كل نص) */
export const SECOND_HALF_FROM = 20;

/** الشيبس اللي لسه متاحة في النص اللي فيه الجولة دي */
export function chipsLeft(used: { name: string; event: number }[], gw: number): string[] {
  const h2 = gw >= SECOND_HALF_FROM;
  return CHIP_NAMES.filter((c) => !used.some((u) => u.name === c && u.event >= (h2 ? SECOND_HALF_FROM : 1) && u.event < (h2 ? 39 : SECOND_HALF_FROM)));
}

// ───────────── المنافسين ─────────────

/** عضو في الدوري: اللي بيتحفظ على السيرفر بعد الديدلاين (من غير بيانات شخصية زيادة) */
export interface Rival {
  entry: number;
  /** اسم الفريق واسم صاحبه زي ما في جدول الدوري */
  name: string;
  player: string;
  /** الترتيب والمجموع وقت الديدلاين (لحد الجولة اللي فاتت) */
  rank: number;
  prevTotal: number;
  picks: PickIn[];
  chip: string | null;
  hits: number;
  /** مجموع التبديلات في الموسم (لحد الديدلاين): لو المجموع متعادل، الأقل تبديلات بيترتب الأول */
  transfers: number;
  chipsUsed: { name: string; event: number }[];
}

/** picks مضغوطة للتخزين: [element, position, captain, vice] */
export type PickRow = [number, number, 0 | 1, 0 | 1];
export const packPicks = (p: PickIn[]): PickRow[] => p.map((x) => [x.element, x.position, x.is_captain ? 1 : 0, x.is_vice_captain ? 1 : 0]);
export const unpackPicks = (p: PickRow[]): PickIn[] => p.map(([element, position, c, v]) => ({ element, position, is_captain: !!c, is_vice_captain: !!v }));

export interface LeagueRow {
  entry: number;
  name: string;
  player: string;
  /** نقط الجولة لايف (قبل الـ hits زي جدول FPL) */
  gwPoints: number;
  hits: number;
  total: number;
  rank: number;
  /** الترتيب وقت الديدلاين */
  startRank: number;
  captain: number | null;
  chip: string | null;
  /** لعيبة لسه هتلعب (في التشكيلة) */
  toPlay: number;
  live: TeamLive;
}

/** جدول الدوري لايف: المجموع = المجموع وقت الديدلاين + نقط الجولة − الـ hits */
export function leagueLive(rivals: Rival[], ctx: LiveContext, typeOf: (id: number) => number): LeagueRow[] {
  const rows = rivals.map((r) => {
    const live = teamLive(r.picks, r.chip, ctx, typeOf);
    return {
      entry: r.entry,
      name: r.name,
      player: r.player,
      gwPoints: live.total,
      hits: r.hits,
      total: r.prevTotal + live.total - r.hits,
      rank: 0,
      startRank: r.rank,
      captain: live.captainUsed,
      chip: r.chip,
      toPlay: live.toPlay + live.playing,
      live,
    };
  });
  // قاعدة FPL: المجموع، وبعده الأقل تبديلات. ولو الاتنين متساويين بياخدوا نفس الترتيب
  const tr = new Map(rivals.map((r) => [r.entry, r.transfers]));
  rows.sort((a, b) => b.total - a.total || tr.get(a.entry)! - tr.get(b.entry)! || a.startRank - b.startRank);
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    r.rank = p && p.total === r.total && tr.get(p.entry) === tr.get(r.entry) ? p.rank : i + 1;
  });
  return rows;
}

export interface LeagueInsight {
  members: number;
  /** الكباتن: لاعب ← عدد ونسبة */
  captains: { id: number; n: number; pct: number }[];
  /** الشيبس اللي اتلعبت الجولة دي */
  chips: { chip: string; n: number }[];
  /** ملكية فعلية (مجموع المضاعفات ÷ الأعضاء) */
  eo: Map<number, number>;
  /** عند منافسينك كتير ومش عندك: لو جاب نقط انت بتخسر */
  threats: { id: number; eo: number }[];
  /** عندك وقليل عندهم: لو جاب نقط انت بتكسب */
  differentials: { id: number; eo: number }[];
  /** الشيبس الباقية عند كل منافس */
  chipsLeft: { entry: number; name: string; chips: string[] }[];
}

/** ملخص الدوري بعد الديدلاين (قبل أي ماتش): مين كابتن إيه، والشيبس، والـ EO قدام فريقك */
export function leagueInsight(rivals: Rival[], me: { picks: PickIn[]; chip: string | null } | null, gw: number): LeagueInsight {
  const n = Math.max(1, rivals.length);
  const caps = new Map<number, number>();
  const chips = new Map<string, number>();
  const eo = new Map<number, number>();
  for (const r of rivals) {
    const cap = r.picks.find((p) => p.is_captain)?.element;
    if (cap) caps.set(cap, (caps.get(cap) ?? 0) + 1);
    if (r.chip) chips.set(r.chip, (chips.get(r.chip) ?? 0) + 1);
    const capMult = r.chip === '3xc' ? 3 : 2;
    for (const p of r.picks) {
      const counts = r.chip === 'bboost' || p.position <= 11;
      if (!counts) continue;
      eo.set(p.element, (eo.get(p.element) ?? 0) + (p.is_captain ? capMult : 1));
    }
  }
  for (const [k, v] of eo) eo.set(k, v / n);
  const mine = new Set((me?.picks ?? []).filter((p) => me?.chip === 'bboost' || p.position <= 11).map((p) => p.element));
  const threats = [...eo.entries()].filter(([id]) => !mine.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, e]) => ({ id, eo: e }));
  const differentials = [...mine].map((id) => ({ id, eo: eo.get(id) ?? 0 })).filter((x) => x.eo < 0.3).sort((a, b) => a.eo - b.eo).slice(0, 5);
  return {
    members: rivals.length,
    captains: [...caps.entries()].sort((a, b) => b[1] - a[1]).map(([id, k]) => ({ id, n: k, pct: k / n })),
    chips: [...chips.entries()].sort((a, b) => b[1] - a[1]).map(([chip, k]) => ({ chip, n: k })),
    eo,
    threats,
    differentials,
    chipsLeft: rivals.map((r) => ({ entry: r.entry, name: r.name, chips: chipsLeft(r.chipsUsed, gw) })),
  };
}

// ───────────── مراجعة ما بعد الديدلاين ─────────────

export interface PlanReview {
  gw: number;
  moves: { out: number; outName?: string; in: number; inName?: string; done: boolean }[];
  /** تبديلات عملتها برّه الخطة */
  extra: { in: number; name?: string }[];
  captain: { planned: number; plannedName?: string; actual: number | null; actualName?: string; ok: boolean };
  chip: { planned: string | null; actual: string | null; ok: boolean };
  /** كل حاجة زي الخطة */
  followed: boolean;
  /** الخطة المحفوظة اتحسبت بعد ما سجّلت تبديلاتك، فالتبديلات مش بتتقارن (D66) */
  afterTransfers?: boolean;
}

/** نفّذت إيه من الخطة؟ بيتحسب من تشكيلة الجولة بعد الديدلاين */
export function reviewPlan(plan: PlanSummary, team: TeamSummary, prevSquad: number[] | null, afterTransfers = false): PlanReview | null {
  if (team.event !== plan.gw) return null;
  const squad = new Set(team.squad.map((p) => p.id));
  // لو الخطة اتحسبت بعد تبديلاتك: مفيش تبديلات نقارن بيها (D66)
  const moves = afterTransfers ? [] : plan.moves.map((m) => ({ ...m, done: squad.has(m.in) && !squad.has(m.out) }));
  const planned = new Set(plan.moves.map((m) => m.in));
  const extra =
    prevSquad && !afterTransfers ? team.squad.filter((p) => !prevSquad.includes(p.id) && !planned.has(p.id)).map((p) => ({ in: p.id, name: p.name })) : [];
  const cap = team.squad.find((p) => p.isCaptain) ?? null;
  const plannedChip = plan.chips.find((c) => c.gw === plan.gw && c.gain >= 6)?.chip ?? null;
  const actualChip = team.activeChip ?? null;
  const review: PlanReview = {
    gw: plan.gw,
    moves,
    extra,
    captain: { planned: plan.captain.id, plannedName: plan.captain.name, actual: cap?.id ?? null, actualName: cap?.name, ok: cap?.id === plan.captain.id },
    chip: { planned: plannedChip, actual: actualChip, ok: plannedChip === actualChip },
    followed: false,
  };
  review.followed = !afterTransfers && moves.every((m) => m.done) && review.captain.ok && review.chip.ok && !extra.length;
  if (afterTransfers) review.afterTransfers = true;
  return review;
}

// ───────────── أحداث الماتشات (إشعار 9) ─────────────

export const LIVE_STATS = ['goals_scored', 'assists', 'own_goals', 'penalties_saved', 'penalties_missed', 'red_cards'] as const;
export type LiveStat = (typeof LIVE_STATS)[number] | 'bonus';

export interface MatchEvent {
  fixture: number;
  element: number;
  stat: LiveStat;
  /** القيمة الجديدة (عدد الأهداف لحد دلوقتي مثلًا، أو البونص المبدئي) */
  value: number;
  /** مفتاح منع التكرار */
  key: string;
}

/**
 * الأحداث الجديدة من آخر مرة: بنقارن إحصائيات كل ماتش بالقيم اللي اتحفظت.
 * البونص المبدئي بيطلع مرة واحدة لما الماتش يخلص (finished_provisional) ولسه البونص الرسمي متضافش.
 * بيرجّع الأحداث والقيم الجديدة اللي تتحفظ.
 */
export function matchEvents(prev: Record<string, number>, fixtures: LiveFixtureRaw[]): { events: MatchEvent[]; next: Record<string, number> } {
  const next: Record<string, number> = {};
  const events: MatchEvent[] = [];
  for (const f of fixtures) {
    if (!f.started) continue;
    for (const stat of LIVE_STATS) {
      const s = f.stats?.find((x) => x.identifier === stat);
      if (!s) continue;
      for (const { element, value } of [...s.h, ...s.a]) {
        const k = `${f.id}:${stat}:${element}`;
        next[k] = value;
        if (value > (prev[k] ?? 0)) events.push({ fixture: f.id, element, stat, value, key: `${k}:${value}` });
      }
    }
    if ((f.finished_provisional || f.finished) && !bonusAdded(f)) {
      const k = `${f.id}:bonus`;
      next[k] = 1;
      if (!prev[k]) {
        const bps = f.stats?.find((x) => x.identifier === 'bps');
        for (const [element, value] of provisionalBonus(bps ? [...bps.h, ...bps.a] : [])) events.push({ fixture: f.id, element, stat: 'bonus', value, key: `${f.id}:bonus:${element}` });
      }
    } else if (prev[`${f.id}:bonus`]) next[`${f.id}:bonus`] = 1;
  }
  return { events, next };
}

const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** يوم الماتشات (بتوقيت القاهرة، والتوقيت الصيفي محسوب) لماتش: YYYY-MM-DD */
export function cairoDate(iso: string | null): string | null {
  if (!iso) return null;
  return DAY_FMT.format(new Date(iso));
}

/** أيام الماتشات اللي كل ماتشاتها خلصت (finished_provisional) */
export function finishedMatchdays(fixtures: LiveFixtureRaw[]): string[] {
  const days = new Map<string, boolean>();
  for (const f of fixtures) {
    const d = cairoDate(f.kickoff_time);
    if (!d) continue;
    days.set(d, (days.get(d) ?? true) && (f.finished_provisional || f.finished));
  }
  return [...days.entries()].filter(([, done]) => done).map(([d]) => d).sort();
}
