/**
 * أدوات الموديل على السيرفر: تحويل bootstrap الكامل لصفوف صغيرة، وتشغيل الموديل، وتجهيز مدخلات الموبايل.
 * الحساب نفسه في @fpl/core (نفس الكود اللي بيشتغل على الموبايل).
 */
import {
  fitTeamStrength,
  project,
  unpackFeatures,
  type FeatureState,
  type Fixture,
  type PlanPlayer,
  type PlayerSlim,
  type Position,
  type ScoringConfig,
  type TeamMatch,
  POSITION_BY_TYPE,
} from '@fpl/core';

/** صف لاعب مضغوط: [id, web_name, team, type, now_cost, status, chance, news, selected%, ep_next, form, total_points] */
export type PlayerRow = [number, string, number, number, number, string, number | null, string, string, string | null, string, number];

export function compactPlayers(elements: Record<string, any>[]): PlayerRow[] {
  return elements.map((e) => [
    e.id, e.web_name, e.team, e.element_type, e.now_cost, e.status, e.chance_of_playing_next_round ?? null, e.news ?? '',
    e.selected_by_percent ?? '0', e.ep_next ?? null, e.form ?? '0', e.total_points ?? 0,
  ]);
}

export function expandPlayers(rows: PlayerRow[]): PlayerSlim[] {
  return rows.map(([id, web_name, team, element_type, now_cost, status, chance, news, sel, ep, form, total]) => ({
    id, web_name, team, element_type, now_cost, status, chance_of_playing_next_round: chance, chance_of_playing_this_round: null, news,
    news_added: null, selected_by_percent: sel, form, ep_next: ep, event_points: 0, total_points: total, cost_change_start: 0, cost_change_event: 0,
  }));
}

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
  const proj = project({ players, features, strength, fixtures: i.fixtures, gws: i.gws, scoring: i.scoring, now: new Date(now) });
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
