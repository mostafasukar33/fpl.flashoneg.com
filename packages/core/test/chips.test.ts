import { describe, expect, it } from 'vitest';
import highsLoader from 'highs';
import {
  autoSubs, bestLineup, bestSquad, bestSquadFor, chipDeadlineWarnings, chipToPlay, chipValues, CHIP_MIN_GAIN, chipWindows, extendXp, fixtureCounts, naiveChipGw, playSeason, rng, seasonChipPlan, wcSignals,
  type LpSolver, type PlanInput, type PlanPlayer, type Position,
} from '../src/index';

// نفس السوق الصناعي بتاع اختبار الـ MILP: 20 فريق، و6 لعيبة لكل فريق
function market(seed: number, gws = [15, 16, 17, 18, 19, 20]): { players: PlanPlayer[]; input: PlanInput } {
  const r = rng(seed);
  const players: PlanPlayer[] = [];
  let id = 1;
  for (let team = 1; team <= 20; team++) {
    for (const pos of ['GKP', 'GKP', 'DEF', 'DEF', 'MID', 'MID', 'FWD'] as const) {
      const base = pos === 'GKP' ? 3 : pos === 'DEF' ? 3.5 : pos === 'MID' ? 4.5 : 5;
      const q = r();
      players.push({
        id: id++, name: `p${id}`, team, pos, price: Math.round(40 + q * 80),
        xp: gws.map(() => Math.max(0, base * (0.5 + q) + (r() - 0.5) * 2)), pStart: 0.9, owned: 10,
      });
    }
  }
  const need: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
  const squad: PlanPlayer[] = [];
  const perTeam = new Map<number, number>();
  for (const p of [...players].sort((a, b) => a.price - b.price)) {
    if (need[p.pos] === 0 || (perTeam.get(p.team) ?? 0) >= 3) continue;
    need[p.pos]--;
    perTeam.set(p.team, (perTeam.get(p.team) ?? 0) + 1);
    squad.push(p);
  }
  return { players, input: { players, squad: squad.map((p) => ({ id: p.id, sell: p.price })), bank: 60, ft: 1, gws, risk: 'balanced', beam: 3, candidates: 20 } };
}

function valid(squad: number[], players: PlanPlayer[], budget: number, cost = (p: PlanPlayer) => p.price) {
  const pm = new Map(players.map((p) => [p.id, p]));
  const by: Record<string, number> = {};
  const teams = new Map<number, number>();
  let spent = 0;
  for (const id of squad) {
    const p = pm.get(id)!;
    by[p.pos] = (by[p.pos] ?? 0) + 1;
    teams.set(p.team, (teams.get(p.team) ?? 0) + 1);
    spent += cost(p);
  }
  expect(new Set(squad).size).toBe(15);
  expect(by).toEqual({ GKP: 2, DEF: 5, MID: 5, FWD: 3 });
  expect(Math.max(...teams.values())).toBeLessThanOrEqual(3);
  expect(spent).toBeLessThanOrEqual(budget);
}

describe('الشيبس (المرحلة 8)', async () => {
  const highs = (await highsLoader({})) as unknown as LpSolver;

  it('الفري هيت بالـ MILP: 15 صحيحين في الميزانية، وعمره ما يقل عن الـ greedy', () => {
    for (const seed of [1, 2, 3]) {
      const { players } = market(seed);
      const budget = 1000;
      const w = [1, 0, 0, 0, 0, 0];
      const exact = bestSquad(players, { budget, weights: w }, highs);
      expect(exact.exact).toBe(true);
      valid(exact.squad, players, budget);
      const greedy = bestSquadFor(players, 0, budget);
      const pm = new Map(players.map((p) => [p.id, p]));
      const pts = (sq: number[]) => bestLineup(sq, 0, (id, g) => pm.get(id)!.xp[g]!, (id) => pm.get(id)!.pos).points;
      expect(pts(exact.squad)).toBeGreaterThanOrEqual(pts(greedy) - 1e-6);
    }
  });

  it('الوايلد كارد بفلوس البيع: لاعيبتك بتتحسب بفلوس بيعهم مش بسعرهم', () => {
    const { players, input } = market(4);
    const sell = new Map(input.squad.map((s) => [s.id, s.sell - 5]));
    const budget = input.bank + [...sell.values()].reduce((a, b) => a + b, 0);
    const cost = (p: PlanPlayer) => sell.get(p.id) ?? p.price;
    const wc = bestSquad(players, { budget, weights: [1, 0.95, 0.9, 0.85, 0.8, 0.75], costOf: cost }, highs);
    valid(wc.squad, players, budget, cost);
  });

  it('من غير solver: greedy (السيرفر أو لو المكتبة فشلت)', () => {
    const { players } = market(5);
    const r = bestSquad(players, { budget: 1000, weights: [1, 0.5] }, null);
    expect(r.exact).toBe(false);
    valid(r.squad, players, 1000);
  });

  it('بعد الأفق: البلانك صفر، والدبل ضعف، والجولة اللي مش معروفة ماتش واحد', () => {
    const p: PlanPlayer = { id: 1, name: 'x', team: 7, pos: 'MID', price: 80, xp: [6, 6], pStart: 1, owned: 0 };
    const counts = { 1: { 7: 1 }, 2: { 7: 1 }, 3: { 8: 1 }, 4: { 7: 2 } };
    const ext = extendXp([p], [1, 2], counts, 5);
    expect(ext.gws).toEqual([1, 2, 3, 4, 5]);
    expect(ext.players[0]!.xp[2]).toBe(0);
    expect(ext.players[0]!.xp[3]).toBeCloseTo(2 * 6 * 0.95);
    expect(ext.players[0]!.xp[4]).toBeCloseTo(6 * 0.95);
  });

  it('خطة الموسم: كل شيبة في جولة لوحدها جوه مداها، والبنش بوست في الدبل', () => {
    const gws = [15, 16, 17, 18, 19, 20];
    const { input } = market(6, gws);
    // كل الفرق بتلعب ماتش واحد، والجولة 24 دبل لكل الفرق، والجولة 29 بلانك لنص الفرق
    const counts: Record<number, Record<number, number>> = {};
    for (let g = 15; g <= 38; g++) {
      counts[g] = {};
      for (let t = 1; t <= 20; t++) {
        if (g === 29 && t > 10) continue;
        counts[g]![t] = g === 24 ? 2 : 1;
      }
    }
    const chips = [
      { name: '3xc' as const, startEvent: 15, stopEvent: 19 },
      { name: 'freehit' as const, startEvent: 15, stopEvent: 19 },
      { name: 'wildcard' as const, startEvent: 20, stopEvent: 38 },
      { name: 'bboost' as const, startEvent: 20, stopEvent: 38 },
    ];
    const si = { plan: input, chips, fixtureCount: counts, solver: highs };
    const vals = chipValues(si);
    const plan = seasonChipPlan(si, vals);
    expect(plan.items).toHaveLength(4);
    expect(new Set(plan.items.map((i) => i.gw)).size).toBe(4);
    for (const it of plan.items) {
      const w = chips.find((c) => c.name === it.chip)!;
      expect(it.gw).toBeGreaterThanOrEqual(w.startEvent);
      expect(it.gw).toBeLessThanOrEqual(w.stopEvent);
    }
    expect(plan.items.find((i) => i.chip === 'bboost')!.gw).toBe(24);
    // المكسب قدام أحسن جولة تانية فاضية
    const tc = plan.items.find((i) => i.chip === '3xc')!;
    expect(tc.alt).not.toBeNull();
    expect(tc.gain).toBeGreaterThanOrEqual(tc.alt!.gain);
    expect(plan.total).toBeCloseTo(plan.items.reduce((a, i) => a + i.gain, 0));
  });

  it('المرحلة 9 (D43): البنش بوست بعد الوايلد كارد بجولتين: فريق الوايلد كارد بيتبني والبنش محسوب كامل', () => {
    const gws = [15, 16, 17, 18, 19, 20];
    const m = market(7, gws);
    const players = m.players;
    // فلوس كفاية عشان الوايلد كارد يقدر يبني بنش كويس
    const input = { ...m.input, bank: 150 };
    const counts: Record<number, Record<number, number>> = {};
    for (let g = 15; g <= 38; g++) counts[g] = Object.fromEntries(Array.from({ length: 20 }, (_, t) => [t + 1, 1]));
    const chips = [
      { name: 'wildcard' as const, startEvent: 15, stopEvent: 15 },
      { name: 'bboost' as const, startEvent: 17, stopEvent: 17 },
    ];
    const old = seasonChipPlan({ plan: input, chips, fixtureCount: counts, solver: highs, bbAfterWc: false });
    const now = seasonChipPlan({ plan: input, chips, fixtureCount: counts, solver: highs });
    const bb = now.items.find((i) => i.chip === 'bboost')!;
    const wc = now.items.find((i) => i.chip === 'wildcard')!;
    expect(bb.afterWc).toBe(true);
    expect(old.items.find((i) => i.chip === 'bboost')!.afterWc).toBeUndefined();
    // البنش المحسوب = بنش فريق الوايلد كارد الجديد في جولة البنش بوست، وأحسن من بنش فريق الوايلد كارد العادي
    const pm = new Map(players.map((p) => [p.id, p]));
    const bench = (sq: number[]) => bestLineup(sq, 2, (id, g) => pm.get(id)!.xp[g]!, (id) => pm.get(id)!.pos).bench.reduce((a, id) => a + pm.get(id)!.xp[2]!, 0);
    expect(bb.gain).toBeCloseTo(bench(wc.squad!));
    expect(bench(wc.squad!)).toBeGreaterThan(bench(old.items.find((i) => i.chip === 'wildcard')!.squad!));
    valid(wc.squad!, players, input.bank + input.squad.reduce((a, x) => a + x.sell, 0), (p) => input.squad.find((x) => x.id === p.id)?.sell ?? p.price);
    expect(now.total).toBeCloseTo(now.items.reduce((a, i) => a + i.gain, 0));
  });

  it('نسختين من نفس الشيبة (النص الأول والتاني): كل واحدة بمداها والمقارنة جوه مداها', () => {
    const gws = [15, 16, 17, 18, 19, 20];
    const { input } = market(8, gws);
    const counts: Record<number, Record<number, number>> = {};
    for (let g = 15; g <= 38; g++) counts[g] = Object.fromEntries(Array.from({ length: 20 }, (_, k) => [k + 1, g === 30 ? 2 : 1]));
    const chips = [
      { name: '3xc' as const, startEvent: 15, stopEvent: 19 },
      { name: '3xc' as const, startEvent: 20, stopEvent: 38 },
    ];
    const plan = seasonChipPlan({ plan: input, chips, fixtureCount: counts });
    expect(plan.items).toHaveLength(2);
    const [a, b] = plan.items;
    expect(a!.stopEvent).toBe(19);
    expect(a!.gw).toBeLessThanOrEqual(19);
    expect(b!.startEvent).toBe(20);
    expect(b!.gw).toBe(30);
    for (const it of plan.items) if (it.alt) {
      expect(it.alt.gw).toBeGreaterThanOrEqual(it.startEvent);
      expect(it.alt.gw).toBeLessThanOrEqual(it.stopEvent);
      expect(it.gain).toBeGreaterThanOrEqual(it.alt.gain);
    }
  });

  it('التريبل كابتن بياخد احتمال الـ 15 نقطة من الـ Monte Carlo في الاعتبار', () => {
    const { input } = market(7, [15, 16]);
    const counts = { 15: Object.fromEntries(Array.from({ length: 20 }, (_, k) => [k + 1, 1])), 16: Object.fromEntries(Array.from({ length: 20 }, (_, k) => [k + 1, 1])) };
    const base = chipValues({ plan: input, chips: [{ name: '3xc', startEvent: 15, stopEvent: 16 }], fixtureCount: counts });
    const capId = base['3xc'][0]!.captain!.id;
    // لاعب تاني في التشكيلة متوقعه أقل بشوية بس فرصة الجولة الكبيرة عنده عالية
    const pm = new Map(input.players.map((p) => [p.id, p]));
    const lu = bestLineup(input.squad.map((s) => s.id), 0, (id, g) => pm.get(id)!.xp[g]!, (id) => pm.get(id)!.pos);
    const second = lu.xi.filter((id) => id !== capId).sort((a, b) => pm.get(b)!.xp[0]! - pm.get(a)!.xp[0]!)[0]!;
    const gap = pm.get(capId)!.xp[0]! - pm.get(second)!.xp[0]!;
    const haulOf = (id: number) => (id === second ? { p15: Math.min(1, gap + 0.3), range: [2, 16] as [number, number] } : { p15: 0.01, range: [1, 9] as [number, number] });
    const withMc = chipValues({ plan: input, chips: [{ name: '3xc', startEvent: 15, stopEvent: 16 }], fixtureCount: counts, haulOf });
    if (gap < 0.69) expect(withMc['3xc'][0]!.captain!.id).toBe(second);
    expect(withMc['3xc'][0]!.captain!.p15).not.toBeNull();
    expect(withMc['3xc'][0]!.captain!.range).not.toBeNull();
  });

  it('الشيبس المتاحة: نسخة النص ده من الجولة الجاية، والنص التاني لو لسه ما بدأش', () => {
    const team = { chipsLeft: [{ name: 'freehit', stopEvent: 19 }, { name: '3xc', stopEvent: 19 }], chipsUsed: [{ name: 'wildcard', event: 3 }, { name: 'bboost', event: 9 }] };
    const w = chipWindows(team, 15);
    expect(w).toEqual([
      { name: 'freehit', startEvent: 15, stopEvent: 19 },
      { name: '3xc', startEvent: 15, stopEvent: 19 },
      { name: 'wildcard', startEvent: 20, stopEvent: 38 },
      { name: 'freehit', startEvent: 20, stopEvent: 38 },
      { name: 'bboost', startEvent: 20, stopEvent: 38 },
      { name: '3xc', startEvent: 20, stopEvent: 38 },
    ]);
    // بعد الجولة 20: chipsLeft فيها نسخة النص التاني بس
    expect(chipWindows({ chipsLeft: [{ name: 'bboost', stopEvent: 38 }], chipsUsed: [] }, 25)).toEqual([{ name: 'bboost', startEvent: 25, stopEvent: 38 }]);
  });

  it('تحذير آخر فرصة: الجولة الجاية آخر جولة للشيبة أو قبلها بجولة', () => {
    const chips = [{ name: 'freehit', stopEvent: 19 }, { name: '3xc', stopEvent: 19 }];
    expect(chipDeadlineWarnings(chips, 17)).toEqual([]);
    expect(chipDeadlineWarnings(chips, 18).map((c) => c.lastChance)).toEqual([false, false]);
    expect(chipDeadlineWarnings(chips, 19).every((c) => c.lastChance)).toBe(true);
  });

  it('عدد الماتشات لكل فريق في كل جولة', () => {
    expect(fixtureCounts([{ event: 3, home: 1, away: 2 }, { event: 3, home: 1, away: 4 }, { event: null, home: 5, away: 6 }])).toEqual({ 3: { 1: 2, 2: 1, 4: 1 } });
  });
});

describe('محاكي الموسم', () => {
  const pos: Record<number, Position> = { 1: 'GKP', 2: 'DEF', 3: 'DEF', 4: 'DEF', 5: 'MID', 6: 'MID', 7: 'MID', 8: 'MID', 9: 'FWD', 10: 'FWD', 11: 'MID', 12: 'GKP', 13: 'DEF', 14: 'FWD', 15: 'DEF' };
  it('التبديل الأوتوماتيكي: الحارس بالحارس، والتشكيلة تفضل صحيحة', () => {
    const xi = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const bench = [12, 13, 14, 15];
    // الحارس 1 والمدافع 2 ما لعبوش
    const out = autoSubs(xi, bench, (id) => id !== 1 && id !== 2, (id) => pos[id]!);
    expect(out).toContain(12);
    expect(out).toContain(13);
    expect(out).not.toContain(1);
    expect(out).not.toContain(2);
    // المدافع ما لعبش، والبنش مفيهوش غير مهاجم: الدفاع هيبقى 2، فمفيش تبديل
    const out2 = autoSubs(xi, [12, 14], (id) => id !== 2, (id) => pos[id]!);
    expect(out2).toContain(2);
  });

  it('الطريقة البسيطة: البنش بوست والتريبل كابتن في أول دبل، والفري هيت في أول بلانك كبير', () => {
    const counts: Record<number, Record<number, number>> = {};
    for (let g = 20; g <= 38; g++) {
      counts[g] = {};
      for (let t = 1; t <= 20; t++) {
        if (g === 31 && t <= 8) continue;
        counts[g]![t] = g === 26 && t <= 4 ? 2 : 1;
      }
    }
    const w = { name: 'bboost' as const, startEvent: 20, stopEvent: 38 };
    expect(naiveChipGw('bboost', w, counts, new Set(), 20)).toBe(26);
    expect(naiveChipGw('3xc', { ...w, name: '3xc' }, counts, new Set([26]), 20)).toBe(38);
    expect(naiveChipGw('freehit', { ...w, name: 'freehit' }, counts, new Set(), 20)).toBe(31);
    expect(naiveChipGw('wildcard', { ...w, name: 'wildcard' }, counts, new Set(), 20)).toBe(25);
  });

  it('شيبة مكسبها صغير ولسه فيه وقت: "استنى" ومتتقالش العبها، وفي آخر جولة ليها: العبها', () => {
    const mk = (gw: number, gain: number, stopEvent: number) => ({ chip: 'freehit' as const, gw, gain, exact: true, alt: null, startEvent: 15, stopEvent });
    const low = { items: [mk(15, CHIP_MIN_GAIN - 3.6, 19)], total: 0.4 };
    low.items.forEach((it: any) => (it.wait = it.gain < CHIP_MIN_GAIN && it.gw < it.stopEvent));
    expect(chipToPlay(low, 15)).toBeNull();
    const last = { items: [{ ...mk(19, 0.4, 19), wait: false }], total: 0.4 };
    expect(chipToPlay(last, 19)?.chip).toBe('freehit');
    const big = { items: [{ ...mk(15, 9, 19), wait: false }], total: 9 };
    expect(chipToPlay(big, 15)?.chip).toBe('freehit');
  });
});

describe('المرحلة 10', async () => {
  const highs = (await highsLoader({})) as unknown as LpSolver;

  it('(د) التشكيلة المرنة في الوايلد كارد: نفس القيمة بالظبط زي "آه أو لأ"، ومن غير كسور', () => {
    for (const seed of [11, 12, 13, 14]) {
      const { players, input } = market(seed);
      const budget = input.bank + input.squad.reduce((a, s) => a + s.sell, 0);
      const w = [1, 0.95, 0.9, 0.85, 0.8, 0.75];
      const benchFull = [false, false, true, false, false, false];
      const fast = bestSquad(players, { budget, weights: w, benchFull, relaxLineup: true }, highs);
      const old = bestSquad(players, { budget, weights: w, benchFull, relaxLineup: false }, highs);
      valid(fast.squad, players, budget);
      const pm = new Map(players.map((p) => [p.id, p]));
      const val = (sq: number[]) =>
        w.reduce((a, wg, g) => {
          const lu = bestLineup(sq, g, (id, k) => pm.get(id)!.xp[k]!, (id) => pm.get(id)!.pos);
          const bench = lu.bench.reduce((b, id) => b + pm.get(id)!.xp[g]!, 0);
          return a + wg * (lu.points + bench * (benchFull[g] ? 1 : 0.03));
        }, 0);
      expect(val(fast.squad)).toBeCloseTo(val(old.squad), 4);
    }
  });

  it('(ب) إشارات الوايلد كارد: المصابين، والبلانك والدبل لفريقك والدوري، والتبديلات المجانية', () => {
    const { players, input } = market(21, [20, 21, 22, 23, 24, 25]);
    const sq = input.squad.map((s) => s.id);
    const pm = new Map(players.map((p) => [p.id, p]));
    const hurt = sq.slice(0, 2);
    const ps = players.map((p) => (hurt.includes(p.id) ? { ...p, pStart: 0.1, xp: p.xp.map(() => 0) } : p));
    const t1 = pm.get(sq[2]!)!.team;
    // الجولة 21: فريق t1 بلانك، والجولة 22: فريق t1 دبل
    const counts: Record<number, Record<number, number>> = {};
    for (let g = 20; g <= 27; g++) {
      counts[g] = {};
      for (let t = 1; t <= 20; t++) counts[g]![t] = 1;
    }
    counts[21]![t1] = 0;
    counts[22]![t1] = 2;
    const s = wcSignals({ ...input, players: ps, ft: 3 }, counts);
    expect(s.dead).toBe(2);
    expect(s.weak).toBeGreaterThanOrEqual(2);
    expect(s.ft).toBe(3);
    expect(s.leagueBlanks).toBe(1);
    expect(s.leagueDoubles).toBe(1);
    const inT1 = sq.filter((id) => pm.get(id)!.team === t1).length;
    expect(s.squadBlanks).toBe(inT1);
    expect(s.squadDoubles).toBe(inT1);
  });
});

describe('المرحلة 10 (ج): المحاكي بالـ MILP زي الموبايل', async () => {
  const highs = (await highsLoader({})) as unknown as LpSolver;
  it('playSeason بـ milp: نفس الجولات، والفريق صحيح، والنقط مش بعيدة عن الـ beam', async () => {
    const { readFileSync } = await import('node:fs');
    const { gunzipSync } = await import('node:zlib');
    const ds = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/model-gw1-14.json.gz', import.meta.url))).toString('utf8'));
    const o = { from: 6, to: 8, solver: highs, plan: { recommendBold: true, hitMargin: 0.75 } } as const;
    const beam = playSeason(ds, o);
    const milp = playSeason(ds, { ...o, milp: true });
    expect(milp.gws.map((g) => g.gw)).toEqual([6, 7, 8]);
    expect(milp.gws.every((g) => g.hits >= 0 && g.moves <= 6)).toBe(true);
    expect(Math.abs(milp.total - beam.total)).toBeLessThan(60);
  }, 120_000);
});
