import { describe, expect, it } from 'vitest';
import highsLoader from 'highs';
import {
  bestLineup, bestSquad, fixtureEase, lineupDiff, ownLineup, pitchRows, planNext, rateTeam, ratingBand, ratingUpgrades, rng, scoreSquad, squadPoints, swapOptions, typicalSquad, HORIZON_WEIGHTS,
  type FdrRow, type LpSolver, type PlanPlayer, type Position,
} from '../src/index';

// نفس السوق الصناعي بتاع chips.test.ts: 20 فريق، و7 لعيبة لكل فريق
function market(seed: number, gws = [15, 16, 17, 18, 19, 20]) {
  const r = rng(seed);
  const players: PlanPlayer[] = [];
  let id = 1;
  for (let team = 1; team <= 20; team++) {
    for (const pos of ['GKP', 'GKP', 'DEF', 'DEF', 'MID', 'MID', 'FWD'] as const) {
      const base = pos === 'GKP' ? 3 : pos === 'DEF' ? 3.5 : pos === 'MID' ? 4.5 : 5;
      const q = r();
      players.push({
        id: id++, name: `p${id}`, team, pos, price: Math.round(40 + q * 80),
        xp: gws.map(() => Math.max(0, base * (0.5 + q) + (r() - 0.5) * 2)), pStart: 0.9, owned: Math.round(r() * 50),
      });
    }
  }
  return { players, gws };
}

const valid = (squad: number[], players: PlanPlayer[]) => {
  const pm = new Map(players.map((p) => [p.id, p]));
  const by: Record<string, number> = {};
  const teams = new Map<number, number>();
  for (const id of squad) {
    by[pm.get(id)!.pos] = (by[pm.get(id)!.pos] ?? 0) + 1;
    teams.set(pm.get(id)!.team, (teams.get(pm.get(id)!.team) ?? 0) + 1);
  }
  expect(by).toEqual({ GKP: 2, DEF: 5, MID: 5, FWD: 3 });
  expect(Math.max(...teams.values())).toBeLessThanOrEqual(3);
};

describe('تقييم الفريق (أ)', { timeout: 60000 }, async () => {
  const highs = (await highsLoader({})) as unknown as LpSolver;

  it('فريق "أحسن 15" بنفس الفلوس تقييمه 100', () => {
    for (const seed of [1, 2, 3]) {
      const { players, gws } = market(seed);
      const best = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS }, highs);
      const pm = new Map(players.map((p) => [p.id, p]));
      const spent = best.squad.reduce((a, id) => a + pm.get(id)!.price, 0);
      const r = rateTeam({ players, squad: best.squad.map((id) => ({ id, sell: pm.get(id)!.price })), bank: 1000 - spent, gws, solver: highs });
      expect(r.exact).toBe(true);
      expect(r.score).toBeCloseTo(100, 5);
      valid(r.bestSquad, players);
      // وكل خط 100 تقريبًا (الخطوط بتتقارن بأحسن خط بنفس فلوسها، فممكن تبقى أقل شوية بس مش أكتر)
      for (const l of r.lines) expect(l.score).toBeLessThanOrEqual(100);
    }
  });

  it('التقييم بيقل لما تبدّل لاعب أساسي بأضعف منه في نفس المركز', () => {
    const { players, gws } = market(4);
    const pm = new Map(players.map((p) => [p.id, p]));
    const best = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS }, highs).squad;
    const xpOf = (id: number, g: number) => pm.get(id)!.xp[g]!;
    const lu = bestLineup(best, 0, xpOf, (id) => pm.get(id)!.pos);
    const sq = (s: number[]) => s.map((id) => ({ id, sell: pm.get(id)!.price }));
    const base = rateTeam({ players, squad: sq(best), bank: 0, gws, solver: highs });
    // أحسن لاعب وسط أساسي يتبدل بأضعف لاعب وسط (من فريق تاني) مش في الفريق
    const star = lu.xi.filter((id) => pm.get(id)!.pos === 'MID').sort((a, b) => xpOf(b, 0) - xpOf(a, 0))[0]!;
    const counts = new Map<number, number>();
    for (const id of best) counts.set(pm.get(id)!.team, (counts.get(pm.get(id)!.team) ?? 0) + 1);
    const weakMid = players.filter((p) => p.pos === 'MID' && !best.includes(p.id) && (counts.get(p.team) ?? 0) < 3).sort((a, b) => a.xp[0]! - b.xp[0]!)[0]!;
    const worse = best.map((id) => (id === star ? weakMid.id : id));
    const bank = pm.get(star)!.price - weakMid.price;
    const r = rateTeam({ players, squad: sq(worse), bank: Math.max(0, bank), gws, solver: highs });
    expect(r.score).toBeLessThan(base.score - 1);
    // والضعيف ده أول نقطة ضعف، وخط الوسط أقل من الخطوط التانية
    expect(r.weak[0]!.id).toBe(weakMid.id);
    expect(r.weak[0]!.loss).toBeGreaterThan(1);
    const mid = r.lines.find((l) => l.pos === 'MID')!;
    expect(mid.score).toBeLessThan(Math.min(...r.lines.filter((l) => l.pos !== 'MID').map((l) => l.score)));
    expect(mid.score).toBeLessThan(base.lines.find((l) => l.pos === 'MID')!.score);
  });

  it('أبعاد الضعف: مصاب، وبلانك، وسعره هينزل', () => {
    const { players, gws } = market(5);
    const pm = new Map(players.map((p) => [p.id, p]));
    const best = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS }, highs).squad;
    const xpOf = (id: number, g: number) => pm.get(id)!.xp[g]!;
    const xi = bestLineup(best, 0, xpOf, (id) => pm.get(id)!.pos).xi.filter((id) => pm.get(id)!.pos !== 'GKP');
    const [hurt, blankP, falling] = xi as [number, number, number];
    // المصاب: احتمال يبدأ قليل ومتوقعه صفر
    const ps = players.map((p) => (p.id === hurt ? { ...p, pStart: 0.1, xp: p.xp.map(() => 0) } : p));
    // البلانك: فريق اللاعب التاني ملوش ماتش في الجولة 15 (ومتوقعه صفر فيها)
    const team = pm.get(blankP)!.team;
    const ps2 = ps.map((p) => (p.team === team ? { ...p, xp: [0, ...p.xp.slice(1)] } : p));
    const fixtureCount: Record<number, Record<number, number>> = {};
    for (const g of gws) fixtureCount[g] = Object.fromEntries(Array.from({ length: 20 }, (_, t) => [t + 1, g === 15 && t + 1 === team ? 0 : 1]));
    const r = rateTeam({
      players: ps2, squad: best.map((id) => ({ id, sell: pm.get(id)!.price })), bank: 0, gws, solver: highs,
      fixtureCount, priceTrend: new Map([[falling, -1]]),
    });
    const w = new Map(r.weak.map((x) => [x.id, x]));
    expect(r.weak[0]!.id).toBe(hurt);
    expect(w.get(hurt)!.reasons).toContain('injury');
    const all = rateTeam({ players: ps2, squad: best.map((id) => ({ id, sell: pm.get(id)!.price })), bank: 0, gws, solver: highs, fixtureCount, priceTrend: new Map([[falling, -1]]) });
    expect(all.money.falling).toEqual([falling]);
    expect(all.fixtures!.blanks).toBeGreaterThanOrEqual(1);
    if (w.has(blankP)) expect(w.get(blankP)!.reasons).toContain('blank');
    if (w.has(falling)) expect(w.get(falling)!.reasons).toContain('falling');
  });

  it('الفريق النمطي: 15 صحيحين من الأكتر ملكية في حدود الفلوس', () => {
    const { players } = market(6);
    const t = typicalSquad(players, 1000);
    expect(t).toHaveLength(15);
    valid(t, players);
    const pm = new Map(players.map((p) => [p.id, p]));
    expect(t.reduce((a, id) => a + pm.get(id)!.price, 0)).toBeLessThanOrEqual(1000);
    // أكتر لاعب ملكية في الدوري (لو سعره يسمح) جوه الفريق النمطي
    const top = [...players].sort((a, b) => b.owned - a.owned)[0]!;
    expect(t).toContain(top.id);
  });

  it('من غير solver: greedy مع علامة "تقريبي"، والرقم من 100 بالظبط', () => {
    const { players, gws } = market(7);
    const pm = new Map(players.map((p) => [p.id, p]));
    const squad = typicalSquad(players, 1000);
    const r = rateTeam({ players, squad: squad.map((id) => ({ id, sell: pm.get(id)!.price })), bank: 0, gws, solver: null });
    expect(r.exact).toBe(false);
    expect(r.score).toBeGreaterThan(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.bench!.ids).toHaveLength(4);
    expect(r.captain!.perGw).toHaveLength(6);
    expect(r.captain!.perGw.every((x) => x.gap >= 0)).toBe(true);
  });

  it('الكابتن: لو لاعب واحد متوقعه ضعف الباقي، "معتمد على لاعب واحد"', () => {
    const { players, gws } = market(8);
    const pm = new Map(players.map((p) => [p.id, p]));
    const best = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS }, highs).squad;
    const star = best.find((id) => pm.get(id)!.pos === 'FWD')!;
    const ps = players.map((p) => (p.id === star ? { ...p, xp: p.xp.map(() => 20) } : p));
    const r = rateTeam({ players: ps, squad: best.map((id) => ({ id, sell: pm.get(id)!.price })), bank: 0, gws, solver: highs });
    expect(r.captain!.mainId).toBe(star);
    expect(r.captain!.reliant).toBe(true);
  });

  it('سهولة الماتشات: الأسهل 1 والأصعب 0', () => {
    const row = (team: number, xg: number, cs: number): FdrRow => ({ team, gws: [[{ opp: 0, home: true, xgFor: xg, xgAgainst: 1, cs }]] });
    const e = fixtureEase([row(1, 2, 0.5), row(2, 1, 0.2), row(3, 1.5, 0.3)], 1);
    expect(e.get(1)).toEqual({ att: 1, def: 1 });
    expect(e.get(2)).toEqual({ att: 0, def: 0 });
    expect(e.get(3)).toEqual({ att: 0.5, def: 0.5 });
  });

  it('squadPoints = مجموع أحسن 11 بالكابتن على الأفق بالأوزان', () => {
    const { players, gws } = market(9);
    const pm = new Map(players.map((p) => [p.id, p]));
    const sq = typicalSquad(players, 1000);
    const xpOf = (id: number, g: number) => pm.get(id)!.xp[g]!;
    const posOf = (id: number): Position => pm.get(id)!.pos;
    const w = [1, 0.5];
    expect(squadPoints(sq, w, xpOf, posOf)).toBeCloseTo(bestLineup(sq, 0, xpOf, posOf).points + 0.5 * bestLineup(sq, 1, xpOf, posOf).points);
    expect(gws.length).toBe(6);
  });

  it('لون الرقم', () => {
    expect(ratingBand(95)).toBe('great');
    expect(ratingBand(85)).toBe('good');
    expect(ratingBand(72)).toBe('ok');
    expect(ratingBand(50)).toBe('poor');
  });

  it('علّي تقييمك: من المساعد نفسه، والتقييم بعد التبديلة أعلى، ومفيش -4 في التبديلة والتبديلتين', () => {
    const { players, gws } = market(10);
    const pm = new Map(players.map((p) => [p.id, p]));
    const squad = typicalSquad(players, 950).map((id) => ({ id, sell: pm.get(id)!.price }));
    const bank = 1000 - squad.reduce((a, s) => a + s.sell, 0);
    const r = rateTeam({ players, squad, bank, gws, solver: highs, light: true });
    const input = { players, squad, bank, ft: 1, gws, risk: 'balanced' as const, beam: 4, candidates: 30 };
    for (const solver of [highs, null]) {
      const ups = ratingUpgrades(input, r, solver);
      const one = ups.find((u) => u.kind === 'one')!;
      expect(one.moves).toHaveLength(1);
      expect(one.hits).toBe(0);
      expect(one.score).toBeGreaterThan(r.score);
      // نفس تبديلة "آمن" بتاعة المساعد بتبديلة مجانية واحدة
      if (!solver) expect(one.moves).toEqual(planNext(input).options.find((o) => o.kind === 'safe')!.moves);
      const two = ups.find((u) => u.kind === 'two');
      if (two) {
        expect(two.moves).toHaveLength(2);
        expect(two.score).toBeGreaterThanOrEqual(one.score - 1e-9);
      }
      for (const u of ups.filter((u) => u.kind === 'hit')) expect(u.hits).toBeGreaterThan(0);
    }
  }, 60000);

  it('تقييم سريع للمخطط: نفس رقم التقييم، والخطوط مجموعها النقط، والـ -4 بتنزّل الرقم', () => {
    const { players, gws } = market(6);
    const pm = new Map(players.map((p) => [p.id, p]));
    const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
    const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
    const best = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS }, highs).squad;
    const mid = best.find((id) => pm.get(id)!.pos === 'MID')!;
    const worse = players.filter((p) => p.pos === 'MID' && !best.includes(p.id)).sort((a, b) => a.xp[0]! - b.xp[0]!)[0]!.id;
    const squad = best.map((id) => (id === mid ? worse : id));
    const spent = squad.reduce((a, id) => a + pm.get(id)!.price, 0);
    const r = rateTeam({ players, squad: squad.map((id) => ({ id, sell: pm.get(id)!.price })), bank: Math.max(0, 1000 - spent), gws, solver: highs, light: true });
    const w = HORIZON_WEIGHTS.slice(0, gws.length);
    const s = scoreSquad(squad, r.bestSquad, w, xpOf, posOf);
    expect(s.score).toBeCloseTo(r.score, 6);
    expect(s.lines.GKP + s.lines.DEF + s.lines.MID + s.lines.FWD).toBeCloseTo(s.pts, 6);
    // الرجوع للأحسن: 100، وأعلى من قبل
    const back = scoreSquad(r.bestSquad, r.bestSquad, w, xpOf, posOf);
    expect(back.score).toBeCloseTo(100, 6);
    expect(back.lines.MID).toBeGreaterThan(s.lines.MID);
    // -4: الرقم بعد الخصم أقل
    const hit = scoreSquad(r.bestSquad, r.bestSquad, w, xpOf, posOf, 0, 1);
    expect(hit.net).toBeLessThan(hit.score);
    expect(hit.net).toBeCloseTo(100 * (back.pts - 4) / back.pts, 6);
    // جولة متأخرة: الجولات اللي قبلها مبتتحسبش
    const late = scoreSquad(squad, r.bestSquad, w, xpOf, posOf, 3);
    expect(late.pts).toBeCloseTo(squadPoints(squad, w.map((x, g) => (g >= 3 ? x : 0)), xpOf, posOf), 6);
  });
  it('التجربة على الملعب: الاقتراح الأول، والباقي مترتب بالتقييم وفي الفلوس، والأقوى اللي الفلوس مش هتكفيه بالناقص', () => {
    const { players, gws } = market(7);
    const pm = new Map(players.map((p) => [p.id, p]));
    const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
    const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
    const w = HORIZON_WEIGHTS.slice(0, gws.length);
    const best = bestSquad(players, { budget: 1000, weights: w }, highs).squad;
    // فريق ضعيف في الوسط: أرخص 5 لاعيبة وسط بدل اللي في الأحسن
    const cheapMid = players.filter((p) => p.pos === 'MID' && !best.includes(p.id)).sort((a, b) => a.price - b.price).slice(0, 5).map((p) => p.id);
    let k = 0;
    const squad = best.map((id) => (pm.get(id)!.pos === 'MID' ? cheapMid[k++]! : id));
    const out = squad.find((id) => pm.get(id)!.pos === 'MID')!;
    const budget = pm.get(out)!.price + 30;
    const base = scoreSquad(squad, best, w, xpOf, posOf).score;
    const pin = players.filter((p) => p.pos === 'MID' && !squad.includes(p.id) && p.price <= budget).sort((a, b) => a.xp[0]! - b.xp[0]!)[0]!.id;
    const opts = swapOptions({ players: pm, squad, out, budget, best, weights: w, pin });
    // الاقتراح الأول حتى لو مش الأحسن
    expect(opts[0]!.id).toBe(pin);
    expect(opts[0]!.pin).toBe(true);
    const fits = opts.filter((o) => !o.pin && o.short === 0);
    const over = opts.filter((o) => !o.pin && o.short > 0);
    expect(fits.length).toBeGreaterThan(0);
    for (const o of opts) {
      expect(pm.get(o.id)!.pos).toBe('MID');
      expect(squad.includes(o.id)).toBe(false);
      // التقييم = تقييم التشكيلة بالبديل
      expect(o.score).toBeCloseTo(scoreSquad(squad.map((x) => (x === out ? o.id : x)), best, w, xpOf, posOf).score, 6);
      expect(o.short).toBe(Math.max(0, pm.get(o.id)!.price - budget));
    }
    for (let j = 1; j < fits.length; j++) expect(fits[j - 1]!.score).toBeGreaterThanOrEqual(fits[j]!.score);
    // اللي فلوسك مش هتكفيهم: بس اللي هيعلّوا تقييمك عن دلوقتي
    for (const o of over) expect(o.score).toBeGreaterThan(base);
    expect(over.length).toBeGreaterThan(0);
    // ومفيش 4 من نفس النادي في الاختيارات العادية
    for (const o of [...fits, ...over]) expect(o.club).toBe(false);
    // أحسن بديل بيعلّي التقييم
    expect(fits[0]!.score).toBeGreaterThan(base);
    // البحث بالاسم: بيرجّع حتى اللي غالي
    const name = pm.get(over[0]?.id ?? fits[0]!.id)!.name;
    const found = swapOptions({ players: pm, squad, out, budget, best, weights: w, query: name.toUpperCase() });
    expect(found.some((o) => pm.get(o.id)!.name === name)).toBe(true);
  });

  it('ترتيب الملعب: الصفوف بترتيب التشكيلة والخطة صح', () => {
    const { players, gws } = market(8);
    const pm = new Map(players.map((p) => [p.id, p]));
    const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
    const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
    const squad = bestSquad(players, { budget: 1000, weights: HORIZON_WEIGHTS.slice(0, gws.length) }, highs).squad;
    const lu = bestLineup(squad, 0, xpOf, posOf);
    const p = pitchRows(squad, lu.xi, lu.bench, posOf);
    expect(p.rows[0]!.length).toBe(1);
    expect(p.rows.flat().length).toBe(11);
    expect(p.bench.length).toBe(4);
    expect(p.formation).toBe(`${p.rows[1]!.length}-${p.rows[2]!.length}-${p.rows[3]!.length}`);
    // نفس ترتيب التشكيلة جوه كل صف
    for (const row of p.rows) for (let j = 1; j < row.length; j++) expect(squad.indexOf(row[j - 1]!)).toBeLessThan(squad.indexOf(row[j]!));
  });

  it('ownLineup: تشكيلتك بأماكنها، واللي بيدخل ياخد مكان اللي خرج والشارة (D60)', () => {
    // الأماكن متلخبطة في الترتيب عشان نتأكد إنه بيرتب بالمكان مش بترتيب القايمة
    const squad = Array.from({ length: 15 }, (_, k) => ({ id: 100 + k, position: 15 - k, isCaptain: k === 5, isVice: k === 7 }));
    const lu = ownLineup(squad)!;
    expect(lu.xi).toEqual([114, 113, 112, 111, 110, 109, 108, 107, 106, 105, 104]);
    expect(lu.bench).toEqual([103, 102, 101, 100]);
    expect(lu.captain).toBe(105);
    expect(lu.vice).toBe(107);
    // تبديلة للكابتن وواحدة للبنش: الجديد في نفس المكان، والكابتن الجديد ياخد الشارة
    const sw = ownLineup(squad, new Map([[105, 900], [101, 901]]))!;
    expect(sw.xi[9]).toBe(900);
    expect(sw.captain).toBe(900);
    expect(sw.bench).toEqual([103, 102, 901, 100]);
    expect(sw.vice).toBe(107);
    // أماكن ناقصة: null
    expect(ownLineup(squad.slice(0, 14))).toBeNull();
  });

  it('lineupDiff: مين يدخل أساسي مكان مين، والكابتن، وترتيب الدكة (D65)', () => {
    // 1 حارس، و2–5 دفاع، و6–9 وسط، و10–11 هجوم أساسيين. الدكة: 12 حارس، 13 دفاع، 14 وسط، 15 هجوم
    const pos: Record<number, Position> = { 1: 'GKP', 12: 'GKP', 2: 'DEF', 3: 'DEF', 4: 'DEF', 5: 'DEF', 13: 'DEF', 6: 'MID', 7: 'MID', 8: 'MID', 9: 'MID', 14: 'MID', 10: 'FWD', 11: 'FWD', 15: 'FWD' };
    const posOf = (id: number) => pos[id]!;
    const mine = { xi: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], bench: [12, 13, 14, 15], captain: 10, vice: 6 };
    // نفس التشكيلة بالظبط: مفيش فرق
    expect(lineupDiff(mine, { ...mine }, posOf)).toEqual({ swaps: [], captain: null, vice: null, bench: null });
    // المقترح: 14 (وسط) يلعب مكان 9 (وسط)، والكابتن 11، والدكة: 12، 13، 9، 15
    const plan = { xi: [1, 2, 3, 4, 5, 6, 7, 8, 14, 10, 11], bench: [12, 13, 9, 15], captain: 11, vice: 6 };
    expect(lineupDiff(mine, plan, posOf)).toEqual({ swaps: [{ start: 14, sit: 9 }], captain: { from: 10, to: 11 }, vice: null, bench: null });
    // نفس التبديل بس الدكة بترتيب تاني: 12، 15، 9، 13
    const plan2 = { ...plan, captain: 10, bench: [12, 15, 9, 13] };
    expect(lineupDiff(mine, plan2, posOf)).toEqual({ swaps: [{ start: 14, sit: 9 }], captain: null, vice: null, bench: [12, 15, 9, 13] });
    // التشكيل اتغير (5-3-2 بدل 4-4-2): 13 (دفاع) يلعب مكان 9 (وسط)، والمركز بالمركز مش ممكن
    const plan3 = { xi: [1, 2, 3, 4, 5, 13, 6, 7, 8, 10, 11], bench: [12, 9, 14, 15], captain: 10, vice: 6 };
    expect(lineupDiff(mine, plan3, posOf)!.swaps).toEqual([{ start: 13, sit: 9 }]);
    expect(lineupDiff(mine, plan3, posOf)!.bench).toBeNull();
    // حارس بحارس، حتى لو فيه تبديلة تانية في نفس الوقت
    const plan4 = { xi: [12, 2, 3, 4, 5, 6, 7, 8, 14, 10, 11], bench: [1, 13, 9, 15], captain: 10, vice: 6 };
    expect(lineupDiff(mine, plan4, posOf)!.swaps).toEqual([{ start: 12, sit: 1 }, { start: 14, sit: 9 }]);
    // لاعيبة مختلفة (مش نفس الـ 15): null
    expect(lineupDiff(mine, { ...mine, bench: [12, 13, 14, 99] }, posOf)).toBeNull();
  });
});
