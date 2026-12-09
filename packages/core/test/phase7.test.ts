import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  addGameweek, backtest, emptyFeatures, featuresStale, featuresUpTo, FEATURES_VERSION, minutesX, packFeatures, PARAMS, penOrderFromStats,
  playerRates, project, rangeLabel, rebuildFeatures, scoringPts, simulate, unpackFeatures, withParams,
  type ModelDataset, type PlayerFeatures, type PositionPriors, type StatRow,
} from '../src/index';

const ds = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/model-gw1-14.json.gz', import.meta.url))).toString('utf8')) as ModelDataset;
const pr: PositionPriors = { xg90: 0.1, xa90: 0.1, sv90: 0, dchPerStart: 0.1, yc90: 0.1, rc90: 0, bn90: 0.2, bps90: 15 };

function feat(o: Partial<PlayerFeatures>): PlayerFeatures {
  return {
    id: 1, fOpp: 4, fSt: 4, fApp: 4, fM60: 4, fMin: 360, sMin: 900, sSt: 10, sXg: 2, sXa: 1, sSv: 0, sDch: 2, sYc: 1, sRc: 0, sBn: 2,
    sBps: 200, sOpp: 10, ls: [1, 1, 1], last: [], seasonPts: 50, seasonGws: 10, seasonMin: 900, ...o,
  };
}

describe('phase 7: params file', () => {
  it('loads trained numbers with an honest range', () => {
    expect(PARAMS.fit.halfLife).toBeGreaterThan(0);
    expect(PARAMS.range).not.toBeNull();
    expect(PARAMS.range!.lo).toBeLessThan(PARAMS.range!.hi);
    // المدى اتضبط عشان يغطي حوالي 80% على موسم ما اتدربش عليه
    expect(PARAMS.range!.coverage!).toBeGreaterThan(0.75);
    expect(PARAMS.range!.coverage!).toBeLessThan(0.85);
  });
});

describe('phase 7: features v2 (starts history, BPS, slow opportunities)', () => {
  it('pack/unpack keeps the new fields, and the old format is marked stale', () => {
    const f = featuresUpTo(ds, 10);
    expect(f.v).toBe(FEATURES_VERSION);
    const back = unpackFeatures(packFeatures(f));
    const id = Number(Object.keys(f.players)[5]);
    expect(back.players[id]!.ls).toEqual(f.players[id]!.ls);
    expect(back.players[id]!.sBps).toBeCloseTo(f.players[id]!.sBps, 2);
    expect(featuresStale(back)).toBe(false);
    const old = JSON.stringify({ gw: 9, rows: [[1, 1, 1, 1, 1, 90, 90, 1, 0.1, 0.1, 0, 0, 0, 0, 0, [2], 2, 1, 90]] });
    const o = unpackFeatures(old);
    expect(o.players[1]!.ls).toEqual([]);
    expect(featuresStale(o)).toBe(true);
  });

  it('rebuilding from saved GW rows gives the same features as adding them one by one', () => {
    const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
    const gwRows: Record<number, any[]> = {};
    for (let g = 1; g <= 9; g++) gwRows[g] = ds.gws[g] ?? [];
    const a = rebuildFeatures(gwRows, ds.fixtures, playerTeam);
    const b = featuresUpTo(ds, 10);
    expect(a.gw).toBe(9);
    const id = Number(Object.keys(b.players)[20]);
    expect(a.players[id]!.fSt).toBeCloseTo(b.players[id]!.fSt, 6);
    expect(a.players[id]!.ls).toEqual(b.players[id]!.ls);
  });

  it('start history: a GW where the team played and he did not start is a 0', () => {
    const st = emptyFeatures();
    addGameweek(st, 1, [{ id: 7, gw: 1, fx: 1, min: 90, st: 1, app: 1, m60: 1, gs: 0, ast: 0, cs: 0, gc: 0, sv: 0, bn: 0, bps: 20, dch: 0, yc: 0, rc: 0, xg: 0, xa: 0, pts: 2 }], new Map([[1, 1]]), new Map([[7, 1]]));
    addGameweek(st, 2, [], new Map([[1, 1]]), new Map([[7, 1]]));
    expect(st.players[7]!.ls).toEqual([1, 0]);
    expect(st.players[7]!.sBps).toBeCloseTo(20 * Math.pow(0.5, 1 / PARAMS.hl.slow), 6);
  });
});

describe('phase 7: learned minutes', () => {
  const learned = withParams({ minutes: { start: [-3.06, 0.43, 2.59, 1.91, 0.57, 0.14, 0, 0, 0], m60: [0.2, 0.6], sub: [0.2, 0.8], blend: 1, up: 0 } });
  it('dropped twice = lower start chance than a nailed starter', () => {
    const nailed = playerRates(feat({}), pr, learned).pStart;
    const dropped = playerRates(feat({ ls: [1, 0, 0], fSt: 2.5 }), pr, learned).pStart;
    expect(nailed).toBeGreaterThan(0.8);
    expect(dropped).toBeLessThan(nailed - 0.3);
    expect(minutesX(feat({}))).toHaveLength(9);
  });
  it('with up=0 the learned model can only lower the old start chance', () => {
    for (const f of [feat({}), feat({ ls: [0, 0, 1], fSt: 1.5 }), feat({ ls: [1, 1, 0], fSt: 3 })]) {
      const old = playerRates(f, pr, withParams({ minutes: null })).pStart;
      expect(playerRates(f, pr, learned).pStart).toBeLessThanOrEqual(old + 1e-9);
    }
  });
});

describe('phase 7: penalties, bonus, range', () => {
  const base = backtest(ds, 12, 12, {}, { squads: 0 });
  it('first penalty taker gets extra xG, nobody else changes', () => {
    const f = featuresUpTo(ds, 15);
    const players = ds.players.slice(0, 60).map((p) => ({
      id: p.id, web_name: p.name, team: p.team, element_type: p.type, now_cost: 50, cost_change_start: 0, cost_change_event: 0, status: 'a',
      chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null, selected_by_percent: '0', form: '0',
      ep_next: null, event_points: 0, total_points: 0,
    }));
    const strength = { mu: 0.3, home: 0.15, att: {}, def: {}, upTo: 14 };
    const fixtures = ds.teamIds.slice(0, 20).filter((_, i) => i % 2 === 0).map((t, i) => ({ id: 900 + i, event: 15, kickoff: null, home: t, away: ds.teamIds[ds.teamIds.indexOf(t) + 1]!, hs: null, as: null, finished: false }));
    const taker = players.find((p) => p.element_type === 4)!.id;
    const inp = { players, features: f, strength, fixtures, gws: [{ id: 15, deadline: '2026-12-12T13:30:00Z' }], ignoreAvailability: true };
    const a = project({ ...inp, params: withParams({ pens: null }) });
    const b = project({ ...inp, params: withParams({ pens: { xgPerPen: 0.76, perMatch: 0.13, weight: 1 } }), penOrder: { [taker]: 1 } });
    for (let i = 0; i < a.length; i++) {
      if (a[i]!.id === taker && a[i]!.next.length) expect(b[i]!.xp[0]!).toBeGreaterThan(a[i]!.xp[0]!);
      else expect(b[i]!.xp[0]!).toBeCloseTo(a[i]!.xp[0]!, 9);
    }
    expect(penOrderFromStats([[5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, null, 0, 0, 0, 0, 0, 0, 0, 0] as StatRow])).toEqual({ 5: 1 });
  });
  it('bonus: no learned bonus = the old per-90 bonus (the backtest numbers did not move)', () => {
    expect(PARAMS.bonus).toBeNull();
    expect(base.overall.model.n).toBeGreaterThan(200);
  });
  it('range: honest quantiles are inside p10..p90 and labelled in plain words', () => {
    const pts = scoringPts(null);
    const fx = { fixture: 1, opp: 2, home: true, xp: 6, pPlay: 0.95, p60: 0.9, mins: 85, xg: 0.6, xa: 0.25, pCS: 0.35, lamAgainst: 1.1, saves: 0, dcProb: 0.1, bonus: 0.8 };
    const s = simulate([fx], 'FWD', pts, 3000, 3);
    expect(s.lo).toBeGreaterThanOrEqual(s.p10);
    expect(s.hi).toBeLessThanOrEqual(s.p90);
    expect(s.lo).toBeLessThan(s.hi);
    expect(rangeLabel(3, 6)).toBe('safe');
    expect(rangeLabel(1, 12)).toBe('gamble');
    expect(rangeLabel(1, 6)).toBeNull();
  });
});
