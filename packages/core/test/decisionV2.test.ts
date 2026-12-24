import { describe, expect, it } from 'vitest';
import { chooseV2, leaders, recentStarts, reviseMinutes } from '../src/plan/decisionV2';
import type { Plan, PlanInput, PlanOption, PlanPlayer } from '../src/plan/solver';
import type { PlayerGw } from '../src/model/data';

const player = (id: number, xp: number, pStart = 0.9): PlanPlayer => ({
  id, xp: [xp, xp, xp], pStart, name: String(id), team: id, pos: 'MID', price: 60, owned: 0,
});
const input: PlanInput = {
  players: [player(1, 5), player(2, 5.2), player(3, 7)], squad: [{ id: 1, sell: 60 }],
  gws: [36, 37, 38], bank: 0, ft: 1,
};
const roll: PlanOption = { kind: 'roll', hits: 0, moves: [], ftAfter: 2, gain: 0, objective: 100, nextPoints: 51 };
const swap: PlanOption = { ...roll, kind: 'safe', moves: [{ out: 1, in: 2 }], ftAfter: 1, objective: 101, nextPoints: 51.2 };
const plan: Plan = {
  options: [roll, swap], gw: 36, recommended: 'safe', squadAfter: [2],
  lineup: { xi: [2], captain: 2, vice: 1, bench: [], points: 51.2 },
};
describe('قرارات تجريبية من غير تغيير ترشيح التطبيق', () => {
  it('يحمي لاعب أساسي من بيع مكسبه ضعيف', () => {
    expect(chooseV2(input, plan).option).toBe(roll);
    expect(plan.recommended).toBe('safe');
  });
  it('يسمح بفرق واضح ويرفض خصم أكبر من الأصلي', () => {
    const good = { ...swap, moves: [{out:1, in:3}], objective: 105, nextPoints: 53 };
    const hit: PlanOption = { ...good, kind: 'bold', hits: 1, objective: 130, moves: [...good.moves, {out:4,in:2}] };
    const expanded = {...input, squad:[...input.squad,{id:4,sell:60}], players:[...input.players,player(4,2)]};
    expect(chooseV2(expanded, { ...plan, options:[roll,good,hit] }).option).toBe(good);
  });
  it('آخر جولة بيختار الصافي من غير مكافأة التخزين', () => {
    expect(chooseV2({...input,gws:[38]}, plan).option).toBe(swap);
    const hit: PlanOption = {...swap,kind:'bold',hits:1,nextPoints:54,objective:120};
    expect(chooseV2({...input,gws:[38],ft:0}, {...plan,options:[roll,hit],recommended:'bold'}).option).toBe(roll);
  });
  it('يتجاهل الجولة الحالية والمستقبل والبلانك ويحسب الدبل', () => {
    const row = (fx:number, st:number) => [{id:1, fx, st} as PlayerGw];
    const history = {1:row(1,1),2:row(0,0),3:row(2,1),4:row(1,0),6:row(1,1),7:row(1,1)};
    expect(recentStarts(history,6).get(1)).toEqual({starts:1,games:3});
    const original = player(1,6);
    const revised = reviseMinutes([original],history,6)[0]!;
    expect(revised.pStart).toBeLessThan(original.pStart);
    expect(revised.xp[0]).toBeLessThan(revised.xp[2]!);
    expect(original.xp).toEqual([6,6,6]);
    expect(reviseMinutes([original],history,3)[0]).toBe(original);
  });
  it('الكابتن والنايب من الأساسيين ويراعي احتمال البداية', () => {
    const players = [player(1,6,0.4),player(2,5.9),player(3,10)];
    expect(leaders([1,2],new Map(players.map(p => [p.id,p])))).toEqual({captain:2,vice:1});
  });
});

describe('اختبار المحاكي على فريق كامل', () => {
  it('نفس فريق البداية، ومفيش لاعب سعره لسه مظهرش في البيانات', async () => {
    const { loadCurrent } = await import('../../../scripts/history-data');
    const { playSeason } = await import('../src/plan/seasonSim');
    const ds = loadCurrent();
    const unavailable = ds.players[0]!.id;
    const prices = Object.fromEntries(ds.players.slice(1).map(p => [p.id, 55]));
    const data = {...ds, priceByGw: {6: prices, 7: {[unavailable]: 35}}};
    const starts: number[][] = [];
    for (const enabled of [false, true]) {
      playSeason(data, {
        historicalOnly: true, from: 6, to: 6, startSeed: 1,
        experiment: { decision: enabled, captain: enabled, minutes: enabled },
        observe(i) {
          expect(i.players.some(p => p.id === unavailable)).toBe(false);
          expect(i.squad.length).toBe(15);
          starts.push(i.squad.map(p => p.id));
        },
      });
    }
    expect(starts).toHaveLength(2);
    expect(starts[0]).toEqual(starts[1]);
  }, 30000);
});
