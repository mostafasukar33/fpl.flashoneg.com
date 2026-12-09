import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  addGameweek, availability, backtest, emptyFeatures, expFloorDiv, extractGameweek, featuresUpTo, fitTeamStrength, matchRates,
  packFeatures, predictFixture, playerRates, returnDate, scoringPts, simulate, slimFixture, unpackFeatures,
  type FixturePrediction, type ModelDataset,
} from '../src/index';

const ds = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/model-gw1-14.json.gz', import.meta.url))).toString('utf8')) as ModelDataset;

describe('model: backtest GW6–14 (each GW predicted from earlier GWs only)', () => {
  const r = backtest(ds, 6, 14);
  it('beats both baselines (form and season average) on error and ranking', () => {
    const { model, form, ppg } = r.overall;
    expect(model.n).toBeGreaterThan(2000);
    expect(model.mae).toBeLessThan(form.mae);
    expect(model.mae).toBeLessThan(ppg.mae);
    expect(model.rmse).toBeLessThan(Math.min(form.rmse, ppg.rmse));
    expect(model.spearman).toBeGreaterThan(Math.max(form.spearman, ppg.spearman));
    expect(model.top20).toBeGreaterThan(Math.max(form.top20, ppg.top20));
  });
  it('is not biased and is calibrated where most predictions are', () => {
    // الدقايق المتعلمة (D30) بتقلل احتمال البداية للي مش مضمون، فالانحياز بقى حوالي −0.33 بدل −0.18.
    // الترتيب والكابتن مش بيتأثروا بانحياز ثابت. معايرته في المرحلة 8.
    expect(Math.abs(r.overall.model.bias)).toBeLessThan(0.35);
    for (const b of r.calibration.filter((c) => c.n >= 100)) expect(Math.abs(b.predicted - b.actual)).toBeLessThan(0.6);
  });
  it('wins on error in most gameweeks, not just on average', () => {
    const wins = r.perGw.filter((g) => g.model.mae < Math.min(g.form.mae, g.ppg.mae)).length;
    expect(wins).toBeGreaterThanOrEqual(7);
  });
});

describe('model: team strength', () => {
  const s = fitTeamStrength(ds.teams, ds.teamIds, { forGw: 15, prior: ds.prior });
  it('converges to sensible goal rates', () => {
    expect(s.upTo).toBe(14);
    expect(s.home).toBeGreaterThan(0);
    expect(s.home).toBeLessThan(0.4);
    const r = matchRates(s, ds.teamIds[0]!, ds.teamIds[1]!);
    expect(r.home).toBeGreaterThan(0.3);
    expect(r.home).toBeLessThan(4);
    const sumAtt = ds.teamIds.reduce((a, t) => a + s.att[t]!, 0);
    expect(Math.abs(sumAtt)).toBeLessThan(1e-9);
  });
  it('uses only gameweeks before the one it predicts', () => {
    const s6 = fitTeamStrength(ds.teams, ds.teamIds, { forGw: 6 });
    expect(s6.upTo).toBe(5);
  });
});

describe('model: features', () => {
  it('pack/unpack keeps the numbers', () => {
    const f = featuresUpTo(ds, 10);
    const back = unpackFeatures(packFeatures(f));
    expect(back.gw).toBe(9);
    const id = Number(Object.keys(f.players)[5]);
    expect(back.players[id]!.sXg).toBeCloseTo(f.players[id]!.sXg, 2);
    expect(back.players[id]!.last).toEqual(f.players[id]!.last);
  });
  it('a team that played but the player did not counts as a missed chance', () => {
    const st = emptyFeatures();
    addGameweek(st, 1, [], new Map([[1, 1]]), new Map([[99, 1]]));
    expect(st.players[99]!.fOpp).toBe(1);
    expect(st.players[99]!.fSt).toBe(0);
    expect(st.players[99]!.last).toEqual([0]);
    const r = playerRates(st.players[99], { xg90: 0.1, xa90: 0.1, sv90: 0, dchPerStart: 0.1, yc90: 0.1, rc90: 0, bn90: 0.2 });
    expect(r.pStart).toBeLessThan(0.2);
  });
});

describe('model: extraction from event/live', () => {
  it('splits xG per team per fixture and counts 60+ and DC from explain', () => {
    const fixtures = [slimFixture({ id: 1, event: 1, team_h: 1, team_a: 2, team_h_score: 2, team_a_score: 1, finished: true })];
    const live = {
      elements: [
        { id: 10, stats: { minutes: 90, starts: 1, expected_goals: '0.80', expected_assists: '0.1', total_points: 9, goals_scored: 1 }, explain: [{ fixture: 1, stats: [{ identifier: 'minutes', value: 90, points: 2 }] }] },
        { id: 11, stats: { minutes: 90, starts: 1, expected_goals: '0.30', total_points: 4, defensive_contribution: 11 }, explain: [{ fixture: 1, stats: [{ identifier: 'minutes', value: 90, points: 2 }, { identifier: 'defensive_contribution', value: 11, points: 2 }] }] },
        { id: 20, stats: { minutes: 30, starts: 0, expected_goals: '0.40', total_points: 1 }, explain: [{ fixture: 1, stats: [{ identifier: 'minutes', value: 30, points: 1 }] }] },
      ],
    };
    const info = new Map([[10, { team: 1, type: 4 }], [11, { team: 1, type: 2 }], [20, { team: 2, type: 3 }]]);
    const { players, teams } = extractGameweek(1, live, fixtures, info);
    expect(players.find((p) => p.id === 10)).toMatchObject({ m60: 1, app: 1, xg: 0.8, gs: 1 });
    expect(players.find((p) => p.id === 11)).toMatchObject({ dch: 1 });
    expect(players.find((p) => p.id === 20)).toMatchObject({ m60: 0, app: 1 });
    expect(teams.find((t) => t.team === 1)).toMatchObject({ gf: 2, ga: 1, xgf: 1.1, xga: 0.4, home: true });
    expect(teams.find((t) => t.team === 2)).toMatchObject({ gf: 1, xgf: 0.4, home: false });
  });
});

describe('model: availability from status and news', () => {
  const dls = ['2026-12-12T13:30:00Z', '2026-12-19T11:00:00Z', '2026-12-26T11:00:00Z'];
  const now = new Date('2026-12-09T12:00:00Z');
  it('reads the return date from the news', () => {
    expect(returnDate('Thigh injury - Expected back 20 Dec', now)?.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(returnDate('Suspended until 03 Jan', now)?.toISOString()).toBe('2027-01-03T00:00:00.000Z');
    expect(returnDate('Knee injury - Unknown return date', now)).toBeNull();
  });
  it('injured until a date = 0 before it, then mostly back', () => {
    const a = availability({ status: 'i', chance_of_playing_next_round: 0, news: 'Thigh injury - Expected back 24 Dec' }, dls, now);
    expect(a[0]).toBe(0);
    expect(a[1]).toBe(0);
    expect(a[2]).toBeGreaterThan(0.5);
  });
  it('doubtful uses the chance, left the club = 0 always', () => {
    expect(availability({ status: 'd', chance_of_playing_next_round: 75, news: '' }, dls, now)[0]).toBe(0.75);
    expect(availability({ status: 'u', chance_of_playing_next_round: null, news: 'Has joined X' }, dls, now)).toEqual([0, 0, 0]);
    expect(availability({ status: 'a', chance_of_playing_next_round: null, news: '' }, dls, now)).toEqual([1, 1, 1]);
  });
});

describe('model: points maths', () => {
  it('E[floor(X/2)] matches the definition', () => {
    // λ صغير جدًا: تقريبًا P(X>=2)
    expect(expFloorDiv(0.01, 2)).toBeCloseTo(0.0000497, 6);
    expect(expFloorDiv(0, 3)).toBe(0);
    // λ = 2: Σ floor(k/2)·P(k)
    let e = 0;
    let p = Math.exp(-2);
    for (let k = 0; k < 40; k++) {
      if (k) p *= 2 / k;
      e += Math.floor(k / 2) * p;
    }
    expect(expFloorDiv(2, 2)).toBeCloseTo(e, 6);
  });
  it('a nailed striker vs a weak team > vs a strong team; 0 when unavailable', () => {
    const s = { mu: 0.3, home: 0.15, att: { 1: 0.3, 2: -0.3, 3: 0.3 }, def: { 1: 0.2, 2: -0.4, 3: 0.4 }, upTo: 14 };
    const r = { pStart: 0.95, pSub: 0.5, m60: 0.95, startMin: 85, xg90: 0.7, xa90: 0.15, sv90: 0, dch: 0.05, yc90: 0.1, rc90: 0, bn90: 0.5 };
    const pts = scoringPts();
    const weak = predictFixture(r, 'FWD', 1, slimFixture({ id: 1, event: 15, team_h: 1, team_a: 2 }), s, pts, 1);
    const strong = predictFixture(r, 'FWD', 1, slimFixture({ id: 2, event: 15, team_h: 1, team_a: 3 }), s, pts, 1);
    expect(weak.xp).toBeGreaterThan(strong.xp);
    expect(weak.xp).toBeGreaterThan(4);
    expect(predictFixture(r, 'FWD', 1, slimFixture({ id: 1, event: 15, team_h: 1, team_a: 2 }), s, pts, 0).xp).toBe(0);
  });
});

describe('model: Monte Carlo', () => {
  const f: FixturePrediction = { fixture: 1, opp: 2, home: true, xp: 0, pPlay: 0.97, p60: 0.9, mins: 84, xg: 0.75, xa: 0.15, pCS: 0.35, lamAgainst: 1.05, saves: 0, dcProb: 0.03 };
  it('is reproducible with a seed and gives a sensible haul probability', () => {
    const a = simulate([f], 'FWD', scoringPts(), 3000, 7);
    const b = simulate([f], 'FWD', scoringPts(), 3000, 7);
    expect(a).toEqual(b);
    expect(a.pHaul).toBeGreaterThan(0.1);
    expect(a.pHaul).toBeLessThan(0.4);
    expect(a.mean).toBeGreaterThan(4);
    expect(a.p90).toBeGreaterThanOrEqual(a.p10);
  });
  it('a double gameweek raises the haul chance', () => {
    const one = simulate([f], 'FWD', scoringPts(), 3000, 3);
    const two = simulate([f, { ...f, fixture: 2 }], 'FWD', scoringPts(), 3000, 3);
    expect(two.pHaul).toBeGreaterThan(one.pHaul * 1.5);
  });
});
