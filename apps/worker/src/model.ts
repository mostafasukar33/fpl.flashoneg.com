/**
 * أدوات الموديل على السيرفر: تحويل bootstrap الكامل لصفوف صغيرة، وتشغيل الموديل، وتجهيز مدخلات الموبايل.
 * الحساب نفسه في @fpl/core (نفس الكود اللي بيشتغل على الموبايل).
 */
import {
  compactPlayers,
  expandPlayers,
  fitTeamStrength,
  project,
  unpackFeatures,
  type FeatureState,
  type Fixture,
  type PlanPlayer,
  type PlayerRow,
  type Position,
  type ScoringConfig,
  type TeamMatch,
  POSITION_BY_TYPE,
} from '@fpl/core';

export { compactPlayers, expandPlayers };

export interface AllPlayers {
  at: number;
  rows: PlayerRow[];
}

export interface ModelInputs {
  players: PlayerRow[];
  features: string;
  matches: TeamMatch[];
  teamIds: number[];
  prior: Record<number, { att: number; def: number }>;
  fixtures: Fixture[];
  gws: { id: number; deadline: string }[];
  scoring: ScoringConfig | null;
  /** ترتيب البلنتيات (من الإحصائيات) */
  penOrder?: Record<number, number | null>;
  /** الأهداف المتوقعة من أسعار المراهنات لكل ماتش (D31) */
  market?: Record<number, [number, number]>;
}

/** صف نتيجة الموديل المضغوط للسيرفر: [id, pos, team, price, pStart, owned, ...xp] */
export type XpRow = [number, number, number, number, number, number, ...number[]];

export interface ModelResult {
  at: number;
  gws: number[];
  upTo: number;
  rows: XpRow[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function runModel(i: ModelInputs, now: number): { result: ModelResult; features: FeatureState } {
  const features = unpackFeatures(i.features);
  const strength = fitTeamStrength(i.matches, i.teamIds, { forGw: i.gws[0]?.id ?? features.gw + 1, prior: i.prior, iterations: 20 });
  // كل اللعيبة (حتى اللي مشيت u: توقعها 0 من الإتاحة، بس ممكن تكون في فريق حد)
  const players = expandPlayers(i.players);
  const proj = project({ players, features, strength, fixtures: i.fixtures, gws: i.gws, scoring: i.scoring, now: new Date(now), penOrder: i.penOrder, market: i.market });
  const pm = new Map(players.map((p) => [p.id, p]));
  const rows: XpRow[] = proj.map((x) => {
    const p = pm.get(x.id)!;
    return [x.id, p.element_type, p.team, p.now_cost, r2(x.rates.pStart * (x.avail[0] ?? 1)), r2(parseFloat(p.selected_by_percent) || 0), ...x.xp.map(r2)];
  });
  return { result: { at: now, gws: i.gws.map((g) => g.id), upTo: features.gw, rows }, features };
}

export function planPlayersFromResult(res: ModelResult, names: Map<number, string>): PlanPlayer[] {
  return res.rows.map(([id, type, team, price, pStart, owned, ...xp]) => ({
    id,
    name: names.get(id) ?? String(id),
    team,
    pos: (POSITION_BY_TYPE[type] ?? 'MID') as Position,
    price,
    xp,
    pStart,
    owned,
  }));
}
