/**
 * مواصفات اللاعب: مجاميع بوزن بيقل مع الوقت (exponential decay)، وبتتحدث جولة بجولة.
 * عشان كده السيرفر بيضيف جولة واحدة في التشغيلة من غير ما يرجع للتاريخ كله،
 * والـ backtest بيبني نفس المواصفات لحد أي جولة.
 *  - "سريع" (half-life 3 جولات): الدقايق والبداية، لأن مكان اللاعب في التشكيلة بيتغير بسرعة.
 *  - "بطيء" (half-life 10 جولات): المعدلات (xG وxA والسيفز والـ DC والكروت والبونص).
 */
import type { PlayerGw } from './data';

export const FAST_HL = 3;
export const SLOW_HL = 10;

export interface PlayerFeatures {
  id: number;
  // سريع
  fOpp: number;
  fSt: number;
  fApp: number;
  fM60: number;
  fMin: number;
  // بطيء
  sMin: number;
  sSt: number;
  sXg: number;
  sXa: number;
  sSv: number;
  sDch: number;
  sYc: number;
  sRc: number;
  sBn: number;
  // للـ baseline والعرض
  last: number[];
  seasonPts: number;
  seasonGws: number;
  seasonMin: number;
}

export interface FeatureState {
  gw: number;
  players: Record<number, PlayerFeatures>;
}

const dF = Math.pow(0.5, 1 / FAST_HL);
const dS = Math.pow(0.5, 1 / SLOW_HL);

export function emptyFeatures(): FeatureState {
  return { gw: 0, players: {} };
}

function blank(id: number): PlayerFeatures {
  return {
    id, fOpp: 0, fSt: 0, fApp: 0, fM60: 0, fMin: 0,
    sMin: 0, sSt: 0, sXg: 0, sXa: 0, sSv: 0, sDch: 0, sYc: 0, sRc: 0, sBn: 0,
    last: [], seasonPts: 0, seasonGws: 0, seasonMin: 0,
  };
}

/**
 * يضيف جولة للمواصفات (لازم الجولات تتضاف بالترتيب).
 * teamFixtures: عدد ماتشات كل فريق في الجولة، عشان اللاعب اللي فريقه لعب ومنزلش يتحسب عليه "فرصة" ضاعت.
 */
export function addGameweek(
  state: FeatureState,
  gw: number,
  rows: PlayerGw[],
  teamFixtures: Map<number, number>,
  playerTeam: Map<number, number>,
): FeatureState {
  if (gw <= state.gw) return state;
  const steps = gw - state.gw;
  const df = Math.pow(dF, steps);
  const ds = Math.pow(dS, steps);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set<number>([...Object.keys(state.players).map(Number), ...byId.keys(), ...playerTeam.keys()]);
  for (const id of ids) {
    const p = (state.players[id] ??= blank(id));
    p.fOpp *= df; p.fSt *= df; p.fApp *= df; p.fM60 *= df; p.fMin *= df;
    p.sMin *= ds; p.sSt *= ds; p.sXg *= ds; p.sXa *= ds; p.sSv *= ds; p.sDch *= ds; p.sYc *= ds; p.sRc *= ds; p.sBn *= ds;
    const r = byId.get(id);
    const team = playerTeam.get(id);
    const fx = r?.fx ?? (team !== undefined ? teamFixtures.get(team) ?? 0 : 0);
    if (fx > 0) {
      p.fOpp += fx;
      p.seasonGws += 1;
      p.last.push(r?.pts ?? 0);
      if (p.last.length > 6) p.last.shift();
    }
    if (!r) continue;
    p.fSt += r.st; p.fApp += r.app; p.fM60 += r.m60; p.fMin += r.min;
    p.sMin += r.min; p.sSt += r.st; p.sXg += r.xg; p.sXa += r.xa; p.sSv += r.sv; p.sDch += r.dch;
    p.sYc += r.yc; p.sRc += r.rc; p.sBn += r.bn;
    p.seasonPts += r.pts;
    p.seasonMin += r.min;
  }
  state.gw = gw;
  return state;
}

/** نسخة مضغوطة للتخزين (أرقام مقرّبة) */
export function packFeatures(s: FeatureState): string {
  const r = (x: number) => Math.round(x * 1000) / 1000;
  const rows = Object.values(s.players).map((p) => [
    p.id, r(p.fOpp), r(p.fSt), r(p.fApp), r(p.fM60), r(p.fMin),
    r(p.sMin), r(p.sSt), r(p.sXg), r(p.sXa), r(p.sSv), r(p.sDch), r(p.sYc), r(p.sRc), r(p.sBn),
    p.last, p.seasonPts, p.seasonGws, p.seasonMin,
  ]);
  return JSON.stringify({ gw: s.gw, rows });
}

export function unpackFeatures(text: string | null | undefined): FeatureState {
  if (!text) return emptyFeatures();
  const o = JSON.parse(text) as { gw: number; rows: any[][] };
  const players: Record<number, PlayerFeatures> = {};
  for (const a of o.rows) {
    const [id, fOpp, fSt, fApp, fM60, fMin, sMin, sSt, sXg, sXa, sSv, sDch, sYc, sRc, sBn, last, seasonPts, seasonGws, seasonMin] = a;
    players[id] = { id, fOpp, fSt, fApp, fM60, fMin, sMin, sSt, sXg, sXa, sSv, sDch, sYc, sRc, sBn, last, seasonPts, seasonGws, seasonMin };
  }
  return { gw: o.gw, players };
}
