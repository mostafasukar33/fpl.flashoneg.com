/**
 * التحليل (المرحلة 4): جدول صعوبة الماتشات من موديلنا، وإحصائيات اللعيبة، وتغييرات الماتشات (إشعار 8).
 */
import type { Fixture } from '../model/data';
import { matchRates, type TeamStrength } from '../model/teams';

// ───────────── جدول صعوبة الماتشات ─────────────

export interface FdrGame {
  opp: number;
  home: boolean;
  /** الأهداف المتوقعة للفريق (سهولة الهجوم) */
  xgFor: number;
  /** الأهداف المتوقعة عليه (صعوبة الدفاع) */
  xgAgainst: number;
  /** احتمال الكلين شيت */
  cs: number;
}

export interface FdrRow {
  team: number;
  /** لكل جولة: الماتشات (0 = بلانك، 2 = دبل) */
  gws: FdrGame[][];
}

export function fdrTable(s: TeamStrength, fixtures: Fixture[], gws: number[], teamIds: number[]): FdrRow[] {
  return teamIds.map((team) => ({
    team,
    gws: gws.map((gw) =>
      fixtures
        .filter((f) => f.event === gw && (f.home === team || f.away === team))
        .sort((a, b) => (a.kickoff ?? '').localeCompare(b.kickoff ?? ''))
        .map((f) => {
          const r = matchRates(s, f.home, f.away);
          const home = f.home === team;
          const xgFor = home ? r.home : r.away;
          const xgAgainst = home ? r.away : r.home;
          return { opp: home ? f.away : f.home, home, xgFor, xgAgainst, cs: Math.exp(-xgAgainst) };
        }),
    ),
  }));
}

/** مجموع على أول n جولة: الهجوم = مجموع الأهداف المتوقعة، والدفاع = مجموع احتمالات الكلين شيت */
export function fdrScore(row: FdrRow, n: number, kind: 'att' | 'def'): number {
  return row.gws.slice(0, n).reduce((a, g) => a + g.reduce((b, x) => b + (kind === 'att' ? x.xgFor : x.cs), 0), 0);
}

// ───────────── إحصائيات اللعيبة (من bootstrap الكامل) ─────────────

/**
 * [id, costChangeStart, costChangeEvent, transfersInEvent, transfersOutEvent, minutes, starts, xG, xA, dcPer90,
 *  penaltiesOrder, cornersOrder, priceLikelihood, ppg, goals, assists, cleanSheets, bonus, selectedRank, pricePercent]
 */
export type StatRow = [number, number, number, number, number, number, number, number, number, number, number | null, number | null, number, number, number, number, number, number, number, number];

const num = (x: unknown) => (x === null || x === undefined || x === '' ? 0 : Number(x) || 0);

/** ترتيب البلنتيات لكل لاعب من صفوف الإحصائيات (للموديل) */
export function penOrderFromStats(stats: StatRow[] | undefined | null): Record<number, number | null> {
  const out: Record<number, number | null> = {};
  for (const r of stats ?? []) if (r[10] !== null && r[10] !== undefined) out[r[0]] = r[10];
  return out;
}

export function compactStats(elements: Record<string, any>[]): StatRow[] {
  return elements.map((e) => [
    e.id,
    num(e.cost_change_start),
    num(e.cost_change_event),
    num(e.transfers_in_event),
    num(e.transfers_out_event),
    num(e.minutes),
    num(e.starts),
    Math.round(num(e.expected_goals) * 100) / 100,
    Math.round(num(e.expected_assists) * 100) / 100,
    Math.round(num(e.defensive_contribution_per_90) * 100) / 100,
    e.penalties_order ?? null,
    e.corners_and_indirect_freekicks_order ?? null,
    num(Array.isArray(e.price_change_projections) ? e.price_change_projections[0]?.likelihood : 0),
    num(e.points_per_game),
    num(e.goals_scored),
    num(e.assists),
    num(e.clean_sheets),
    num(e.bonus),
    num(e.selected_rank),
    Math.round(num(Array.isArray(e.price_change_projections) ? e.price_change_projections[0]?.projected_percent : 0)),
  ]);
}

export interface PlayerStats {
  id: number;
  costChangeStart: number;
  costChangeEvent: number;
  transfersIn: number;
  transfersOut: number;
  minutes: number;
  starts: number;
  xg: number;
  xa: number;
  dc90: number;
  penOrder: number | null;
  cornerOrder: number | null;
  /** ميل السعر الليلة: من −5 لـ +5 (±3 أو أكتر = غالبًا هيتغير) */
  priceLikelihood: number;
  /** التقدم ناحية تغيير السعر الليلة: 100 = هيتغير، والسالب ناحية النزول */
  pricePct: number;
  ppg: number;
  goals: number;
  assists: number;
  cs: number;
  bonus: number;
}

export function expandStats(rows: StatRow[]): Map<number, PlayerStats> {
  return new Map(
    rows.map((r) => [
      r[0],
      {
        id: r[0], costChangeStart: r[1], costChangeEvent: r[2], transfersIn: r[3], transfersOut: r[4], minutes: r[5], starts: r[6], xg: r[7], xa: r[8],
        dc90: r[9], penOrder: r[10], cornerOrder: r[11], priceLikelihood: r[12], pricePct: r[19] ?? 0, ppg: r[13], goals: r[14], assists: r[15], cs: r[16], bonus: r[17],
      },
    ]),
  );
}

// ───────────── تغيير الماتشات (إشعار 8) ─────────────

export interface FixtureChange {
  kind: 'postponed' | 'moved' | 'double' | 'blank';
  team?: number;
  gw?: number;
  fixture?: { home: number; away: number; from: number | null; to: number | null };
}

const countBy = (fx: Fixture[], gws: Set<number>) => {
  const m = new Map<string, number>();
  for (const f of fx) {
    if (f.event === null || !gws.has(f.event)) continue;
    for (const t of [f.home, f.away]) m.set(`${t}:${f.event}`, (m.get(`${t}:${f.event}`) ?? 0) + 1);
  }
  return m;
};

/**
 * الفرق بين نسختين من ماتشات الأفق (fixtures?event للجولات الجاية).
 * ماتش اختفى من الأفق = اتأجل (أو اتنقل لبرّه)، وماتش جولته اتغيرت = اتنقل، وفريق بقى عنده 2 أو 0 = دبل أو بلانك جديد.
 */
export function fixtureChanges(prev: Fixture[], next: Fixture[], gwList: number[]): FixtureChange[] {
  const gws = new Set(gwList);
  const out: FixtureChange[] = [];
  const nextById = new Map(next.map((f) => [f.id, f]));
  const prevById = new Map(prev.map((f) => [f.id, f]));
  for (const p of prev) {
    if (p.event === null || !gws.has(p.event)) continue;
    const n = nextById.get(p.id);
    if (!n || n.event === null) out.push({ kind: 'postponed', fixture: { home: p.home, away: p.away, from: p.event, to: null } });
    else if (n.event !== p.event) out.push({ kind: 'moved', fixture: { home: p.home, away: p.away, from: p.event, to: n.event } });
  }
  for (const n of next) {
    if (n.event === null || !gws.has(n.event) || prevById.has(n.id)) continue;
    // ماتش اتضاف للأفق من غير ما يكون عندنا قبل كده (اتحدد ميعاده)
    out.push({ kind: 'moved', fixture: { home: n.home, away: n.away, from: null, to: n.event } });
  }
  const a = countBy(prev, gws);
  const b = countBy(next, gws);
  const teams = new Set([...prev, ...next].flatMap((f) => [f.home, f.away]));
  for (const t of teams)
    for (const gw of gws) {
      const before = a.get(`${t}:${gw}`) ?? 0;
      const after = b.get(`${t}:${gw}`) ?? 0;
      if (after >= 2 && before < 2) out.push({ kind: 'double', team: t, gw });
      if (after === 0 && before > 0) out.push({ kind: 'blank', team: t, gw });
    }
  return out;
}
