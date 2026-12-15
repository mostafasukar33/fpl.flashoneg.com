import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  bestLineup, bestSquadFor, buildTeamSummary, captainPicks, chipAdvice, evaluateManual, ftValue, planInput, planNext, planPath,
  serverPlan, squadAfterPlan, summarizeBootstrapHead, type PlanInput, type PlanPlayer, type PlayerSlim, type Position,
} from '../src/index';

/** دوري صغير مصطنع: 4 فرق، وكل لاعب نقطه ثابتة عشان نعرف الإجابة الصح */
function league(): PlanPlayer[] {
  const out: PlanPlayer[] = [];
  let id = 1;
  const add = (pos: Position, team: number, price: number, xp: number, extra: Partial<PlanPlayer> = {}) =>
    out.push({ id: id++, name: `${pos}${id}`, team, pos, price, xp: [xp, xp, xp, xp, xp, xp], pStart: 1, owned: 10, ...extra });
  for (let t = 1; t <= 6; t++) {
    add('GKP', t, 45, 3);
    add('DEF', t, 45, 3);
    add('DEF', t, 50, 3.5);
    add('MID', t, 55, 4);
    add('MID', t, 80, 5.5);
    add('FWD', t, 60, 4);
  }
  return out;
}

function squadOf(pl: PlanPlayer[]): { id: number; sell: number }[] {
  // فريق صالح: 2 حارس، 5 دفاع، 5 وسط، 3 هجوم، و3 من كل فريق بالكتير
  const pick = (pos: Position, n: number, filter: (p: PlanPlayer) => boolean = () => true) => pl.filter((p) => p.pos === pos && filter(p)).slice(0, n);
  const sq = [
    ...pick('GKP', 2),
    ...pick('DEF', 5, (p) => p.price === 45 || p.team === 1),
    ...pick('MID', 5, (p) => p.price === 55),
    ...pick('FWD', 3, (p) => p.team >= 4),
  ];
  return sq.map((p) => ({ id: p.id, sell: p.price }));
}

describe('solver: lineup', () => {
  it('picks a legal XI (1 GK, ≥3 DEF, ≥2 MID, ≥1 FWD) and the best captain', () => {
    const pl = league();
    const pm = new Map(pl.map((p) => [p.id, p]));
    const sq = squadOf(pl).map((s) => s.id);
    const lu = bestLineup(sq, 0, (id) => pm.get(id)!.xp[0]!, (id) => pm.get(id)!.pos);
    expect(lu.xi).toHaveLength(11);
    expect(lu.bench).toHaveLength(4);
    const c = (pos: Position) => lu.xi.filter((id) => pm.get(id)!.pos === pos).length;
    expect(c('GKP')).toBe(1);
    expect(c('DEF')).toBeGreaterThanOrEqual(3);
    expect(c('MID')).toBeGreaterThanOrEqual(2);
    expect(c('FWD')).toBeGreaterThanOrEqual(1);
    expect(pm.get(lu.bench[0]!)!.pos).toBe('GKP');
    const best = Math.max(...lu.xi.map((id) => pm.get(id)!.xp[0]!));
    expect(pm.get(lu.captain)!.xp[0]).toBe(best);
    expect(lu.points).toBeCloseTo(lu.xi.reduce((a, id) => a + pm.get(id)!.xp[0]!, 0) + best, 9);
  });
});

describe('solver: transfers', () => {
  it('uses free transfers on clear upgrades, respects budget and 3-per-team', () => {
    const pl = league();
    const input: PlanInput = { players: pl, squad: squadOf(pl), bank: 60, ft: 2, gws: [1, 2, 3, 4, 5, 6] };
    const plan = planNext(input);
    const safe = plan.options.find((o) => o.kind === 'safe')!;
    expect(safe.moves.length).toBeGreaterThan(0);
    expect(safe.hits).toBe(0);
    expect(safe.gain).toBeGreaterThan(0);
    const pm = new Map(pl.map((p) => [p.id, p]));
    // كل تبديلة في نفس المركز، والفريق بعدها صالح
    for (const m of safe.moves) expect(pm.get(m.in)!.pos).toBe(pm.get(m.out)!.pos);
    const counts = new Map<number, number>();
    for (const id of plan.squadAfter) counts.set(pm.get(id)!.team, (counts.get(pm.get(id)!.team) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(3);
    const cost = plan.squadAfter.reduce((a, id) => a + pm.get(id)!.price, 0);
    expect(cost).toBeLessThanOrEqual(input.squad.reduce((a, s) => a + s.sell, 0) + input.bank);
    expect(plan.recommended).toBe('safe');
  });
  it('never sells a locked player and never buys a banned one; keeps the bank reserve', () => {
    const pl = league();
    const squad = squadOf(pl);
    const first = planNext({ players: pl, squad, bank: 60, ft: 2, gws: [1, 2, 3, 4, 5, 6] });
    const sold = first.options.find((o) => o.kind === 'safe')!.moves.map((m) => m.out);
    const bought = first.options.find((o) => o.kind === 'safe')!.moves.map((m) => m.in);
    const again = planNext({ players: pl, squad, bank: 60, ft: 2, gws: [1, 2, 3, 4, 5, 6], locked: sold, banned: bought, reserve: 30 });
    for (const o of again.options) {
      for (const m of o.moves) {
        expect(sold).not.toContain(m.out);
        expect(bought).not.toContain(m.in);
      }
    }
    const pm = new Map(pl.map((p) => [p.id, p]));
    const safe = again.options.find((o) => o.kind === 'safe');
    if (safe) {
      let bank = 60;
      for (const m of safe.moves) bank += pm.get(m.out)!.price - pm.get(m.in)!.price;
      expect(bank).toBeGreaterThanOrEqual(30);
    }
  });
  it('rolls when nothing is worth more than a banked free transfer', () => {
    const pl = league().map((p) => ({ ...p, xp: p.xp.map(() => 3) }));
    const plan = planNext({ players: pl, squad: squadOf(pl), bank: 0, ft: 1, gws: [1, 2, 3, 4, 5, 6] });
    expect(plan.recommended).toBe('roll');
    expect(plan.options[0]!.ftAfter).toBe(2);
  });
  it('a -4 only when the gain beats 4 + the risk margin', () => {
    const pl = league();
    const squad = squadOf(pl);
    // لاعب واحد في الفريق هيغيب الـ 6 جولات: بيعه مجاني. والتاني بيعه مكسبه صغير فمش هيستاهل hit
    const out1 = squad[7]!.id;
    const pl2 = pl.map((p) => (p.id === out1 ? { ...p, xp: [0, 0, 0, 0, 0, 0] } : p));
    const plan = planNext({ players: pl2, squad, bank: 100, ft: 1, gws: [1, 2, 3, 4, 5, 6], risk: 'safe' });
    const bold = plan.options.find((o) => o.kind === 'bold');
    if (bold) expect(bold.gain).toBeGreaterThan(bold.hits * 4);
    expect(plan.options.find((o) => o.kind === 'safe')!.moves.map((m) => m.out)).toContain(out1);
  });
  it('المرحلة 9 (D41): الـ -4 بتتقترح في "متوازن" لو مكسبها أكبر من 4 + 0.75، والقديم (recommendBold: false) عمره ما يقترحها', () => {
    const pl = league();
    const squad = squadOf(pl);
    // لاعبين في الفريق هيغيبوا الـ 6 جولات، وتبديلة مجانية واحدة: التانية تستاهل -4 بوضوح
    const outs = [squad[2]!.id, squad[7]!.id];
    const pl2 = pl.map((p) => (outs.includes(p.id) ? { ...p, xp: [0, 0, 0, 0, 0, 0] } : p));
    const input: PlanInput = { players: pl2, squad, bank: 100, ft: 1, gws: [1, 2, 3, 4, 5, 6] };
    const now = planNext(input);
    expect(now.recommended).toBe('bold');
    const rec = now.options.find((o) => o.kind === 'bold')!;
    expect(rec.hits).toBeGreaterThanOrEqual(1);
    expect(rec.gain).toBeGreaterThan(rec.hits * (4 + 0.75));
    expect(planNext({ ...input, recommendBold: false }).recommended).not.toBe('bold');
    // الهامش الكبير (آمن = 3) بيمنعها لو المكسب مش كفاية
    expect(planNext({ ...input, hitMargin: 1000 }).recommended).not.toBe('bold');
  });
  it('free-transfer value is concave and capped', () => {
    expect(ftValue(1)).toBeGreaterThan(0);
    expect(ftValue(2) - ftValue(1)).toBeLessThan(ftValue(1));
    expect(ftValue(9)).toBe(ftValue(5));
  });
});

describe('solver: captain, chips, manual planner', () => {
  const pl = league();
  const pm = new Map(pl.map((p) => [p.id, p]));
  const squad = squadOf(pl);
  it('top 5 captains sorted by xP, safe/bold by ownership', () => {
    const lu = bestLineup(squad.map((s) => s.id), 0, (id) => pm.get(id)!.xp[0]!, (id) => pm.get(id)!.pos);
    const own = new Map(pl.map((p) => [p.id, p.id === lu.captain ? 45 : p.owned]));
    const picks = captainPicks(lu.xi, new Map(pl.map((p) => [p.id, { ...p, owned: own.get(p.id)! }])), new Map([[lu.captain, 0.3]]));
    expect(picks).toHaveLength(5);
    expect(picks[0]!.id).toBe(lu.captain);
    expect(picks[0]!.style).toBe('safe');
    expect(picks[0]!.pHaul).toBe(0.3);
    for (let i = 1; i < picks.length; i++) expect(picks[i - 1]!.xp).toBeGreaterThanOrEqual(picks[i]!.xp);
  });
  it('triple captain picks the gameweek where the captain scores most, and stops at the chip deadline', () => {
    const big = squad[12]!.id;
    const pl2 = pl.map((p) => (p.id === big ? { ...p, xp: [5, 5, 12, 5, 30, 5] } : p));
    const adv = chipAdvice({ players: pl2, squad, bank: 0, ft: 1, gws: [15, 16, 17, 18, 19, 20] }, [{ name: '3xc', stopEvent: 18 }]);
    expect(adv[0]!.best).toEqual({ gw: 17, gain: 12 });
    expect(adv[0]!.perGw.map((x) => x.gw)).toEqual([15, 16, 17, 18]);
  });
  it('free hit squad is legal, in budget, and at least as good as the current squad', () => {
    const budget = squad.reduce((a, s) => a + s.sell, 0);
    const fh = bestSquadFor(pl, 0, budget);
    expect(fh).toHaveLength(15);
    expect(fh.reduce((a, id) => a + pm.get(id)!.price, 0)).toBeLessThanOrEqual(budget);
    const pos = (p: Position) => fh.filter((id) => pm.get(id)!.pos === p).length;
    expect([pos('GKP'), pos('DEF'), pos('MID'), pos('FWD')]).toEqual([2, 5, 5, 3]);
    const val = (sq: number[]) => bestLineup(sq, 0, (id) => pm.get(id)!.xp[0]!, (id) => pm.get(id)!.pos).points;
    expect(val(fh)).toBeGreaterThanOrEqual(val(squad.map((s) => s.id)));
  });
  it('manual planner: valid moves score over the horizon, invalid ones are rejected with a reason', () => {
    const input: PlanInput = { players: pl, squad, bank: 100, ft: 1, gws: [1, 2, 3, 4, 5, 6] };
    const out = squad.find((s) => pm.get(s.id)!.pos === 'MID')!.id;
    const inn = pl.find((p) => p.pos === 'MID' && p.price === 80 && !squad.some((s) => s.id === p.id) && p.team === 6)!.id;
    const r = evaluateManual(input, [[{ out, in: inn }]]);
    expect(r.valid).toBe(true);
    expect(r.total).toBeGreaterThan(r.baseline);
    expect(r.perGw[0]!.hits).toBe(0);
    const twoMoves = evaluateManual(input, [[{ out, in: inn }, { out: squad[0]!.id, in: pl.find((p) => p.pos === 'GKP' && !squad.some((s) => s.id === p.id))!.id }]]);
    expect(twoMoves.perGw[0]!.hits).toBe(1);
    const bad = evaluateManual(input, [[{ out, in: pl.find((p) => p.pos === 'FWD' && !squad.some((s) => s.id === p.id))!.id }]]);
    expect(bad.valid).toBe(false);
    expect(bad.error).toBe('لازم نفس المركز');
  });
  it('planPath gives one decision per gameweek', () => {
    const path = planPath({ players: pl, squad, bank: 60, ft: 1, gws: [1, 2, 3], beam: 4, candidates: 20 });
    expect(path.map((p) => p.gw)).toEqual([1, 2, 3]);
  });
});

describe('solver: real team 3502303 before GW15', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/team/team-3502303-gw14.json', import.meta.url), 'utf8'));
  const players = new Map<number, PlayerSlim>(fx.players.map((p: PlayerSlim) => [p.id, p]));
  const team = buildTeamSummary({ entry: fx.entry, history: fx.history, transfers: fx.transfers, picks: fx.picks, players, boot: summarizeBootstrapHead(fx.head) });
  // نقط ثابتة مصطنعة لكل اللعيبة في الملف (الموديل نفسه متختبر فوق)
  const pp: PlanPlayer[] = [...players.values()].map((p) => ({
    id: p.id, name: p.web_name, team: p.team, pos: (['GKP', 'DEF', 'MID', 'FWD'] as Position[])[p.element_type - 1]!, price: p.now_cost,
    xp: Array(6).fill(Math.max(0, Number(p.form) || 0)), pStart: 1, owned: parseFloat(p.selected_by_percent) || 0,
  }));
  it('server plan works with the real selling prices and 4 free transfers', () => {
    const s = serverPlan(team, pp, [15, 16, 17, 18, 19, 20]);
    expect(s.gw).toBe(15);
    expect(s.hits).toBe(0);
    expect(s.moves.length).toBeLessThanOrEqual(4);
    expect([...team.squad.map((x) => x.id), ...s.moves.map((m) => m.in)]).toContain(s.captain.id);
    const input = planInput(team, pp, [15, 16, 17, 18, 19, 20]);
    const plan = planNext(input);
    const after = squadAfterPlan(team, plan, pp);
    expect(after.bank).toBeGreaterThanOrEqual(0);
    expect(after.squad).toHaveLength(15);
  });
});

import { alternatives, cautiousChoice, comparePlans, scoringPts, shortRest, type Projection } from '../src';

describe('مقارنة التبديلات',()=>{
  const players=league();
  const input:PlanInput={players,squad:squadOf(players),bank:200,ft:4,gws:[1,2,3,4,5,6],beam:12};
  const plan=planNext(input,true);
  it('المقارنة مش بتغير الخطة وبتحترم العدد والتكلفة',()=>{
    expect(plan.options).toEqual(planNext(input).options);
    expect(alternatives(plan).slice(0,5).map(x=>x.moves.length)).toEqual([0,1,2,3,4]);
    for(const o of alternatives(plan))expect(o.hits).toBe(Math.max(0,o.moves.length-4));
    expect(cautiousChoice({...plan,recommended:'roll'}).moves).toHaveLength(0);
  });
  it('نفس السيناريو للاعب المشترك والخصم بيتحسب مرة والتأجيل بيوفر خصم',()=>{
    const projections=new Map(players.map(p=>[p.id,{id:p.id,pos:p.pos,next:[{
      pPlay:1,p60:1,mins:90,xg:0,xa:0,lamAgainst:0,dcProb:0,saves:0,opp:1,home:true,pCS:1,
    }]} as Projection]));
    const a=comparePlans(input,plan,projections,scoringPts(),{1:1},200);
    expect(a).toEqual(comparePlans(input,plan,projections,scoringPts(),{1:1},200));
    expect(a.rows[0]!.loss+a.rows[0]!.win).toBe(0);
    expect(a.signals[1]?.pen).toBe(true);
    const fifth=a.rows.find(x=>x.moves.length===5)!;
    expect(fifth.hits).toBe(1);
    expect(fifth.waitGain).toBeCloseTo(a.rows[0]!.net-fifth.net);
    expect(a.rows.every(x=>x.win+x.loss<=1 && x.bigLoss<=x.loss)).toBe(true);
  });
  it('اللاعب من غير مباراة ما نعرضلوش احتمال وهمي',()=>{
    const c=comparePlans(input,plan,new Map(),scoringPts(),{},50);
    expect(c.signals).toEqual({});
    expect(c.rows.every(x=>x.hits?x.loss===1:x.loss===0)).toBe(true);
  });
  it('تدوير لو فيه أقل من ٩٦ ساعة بين ماتشين لنفس الفريق',()=>{
    const fx={id:1,home:5,away:3,event:1,kickoff:'2026-12-10T12:00Z',finished:false,hs:null,as:null};
    expect([...shortRest([fx,{...fx,id:2,event:2,away:4,kickoff:'2026-12-13T15:00Z'}],1)]).toEqual([5]);
    expect(shortRest([fx,{...fx,id:2,kickoff:null}],1).size).toBe(0);
  });
});
