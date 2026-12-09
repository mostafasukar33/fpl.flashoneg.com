import { describe, expect, it } from 'vitest';
import highsLoader from 'highs';
import { buildMilp, planNext, planNextMilp, planObjective, rng, solveMilp, type LpSolver, type PlanInput, type PlanPlayer } from '../src/index';

// سوق صناعي: 20 فريق، و6 لعيبة في كل مركز لكل فريق، وأرقام عشوائية ثابتة
function market(seed: number): { players: PlanPlayer[]; input: PlanInput } {
  const r = rng(seed);
  const players: PlanPlayer[] = [];
  let id = 1;
  for (let team = 1; team <= 20; team++) {
    for (const pos of ['GKP', 'DEF', 'DEF', 'MID', 'MID', 'FWD'] as const) {
      const base = pos === 'GKP' ? 3 : pos === 'DEF' ? 3.5 : pos === 'MID' ? 4.5 : 5;
      const q = r();
      players.push({
        id: id++, name: `p${id}`, team, pos, price: Math.round(40 + q * 80),
        xp: Array.from({ length: 6 }, () => Math.max(0, base * (0.5 + q) + (r() - 0.5) * 2)), pStart: 0.7 + 0.3 * r(), owned: 10,
      });
    }
  }
  // فريق بدايته: أرخص 2/5/5/3 من فرق مختلفة
  const need = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
  const squad: PlanPlayer[] = [];
  const perTeam = new Map<number, number>();
  for (const p of [...players].sort((a, b) => a.price - b.price)) {
    if (need[p.pos] === 0 || (perTeam.get(p.team) ?? 0) >= 3) continue;
    need[p.pos]--;
    perTeam.set(p.team, (perTeam.get(p.team) ?? 0) + 1);
    squad.push(p);
  }
  return { players, input: { players, squad: squad.map((p) => ({ id: p.id, sell: p.price })), bank: 60, ft: 2, gws: [15, 16, 17, 18, 19, 20], risk: 'balanced', beam: 14, candidates: 70 } };
}

describe('MILP (HiGHS) = same calculation as the beam search, solved exactly', async () => {
  const highs = (await highsLoader({})) as unknown as LpSolver;

  it('builds a valid LP and the solution respects money, positions and 3 per team', () => {
    const { input, players } = market(3);
    const m = buildMilp(input);
    expect(m.lp).toContain('Maximize');
    expect(m.lp).toContain('Binary');
    const r = solveMilp(input, highs);
    expect(r.status).toBe('Optimal');
    const pm = new Map(players.map((p) => [p.id, p]));
    expect(r.squad).toHaveLength(15);
    const pos = r.squad.map((id) => pm.get(id)!.pos);
    expect(['GKP', 'DEF', 'MID', 'FWD'].map((p) => pos.filter((x) => x === p).length)).toEqual([2, 5, 5, 3]);
    const per = new Map<number, number>();
    for (const id of r.squad) per.set(pm.get(id)!.team, (per.get(pm.get(id)!.team) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
    const sell = new Map(input.squad.map((s) => [s.id, s.sell]));
    let bank = input.bank;
    for (const mv of r.moves) bank += sell.get(mv.out)! - pm.get(mv.in)!.price;
    expect(bank).toBeGreaterThanOrEqual(0);
    // الهدف اللي HiGHS طلّعه = نفس هدف planNext لنفس التبديلات
    expect(planObjective(input, r.moves)).toBeCloseTo(r.objective, 3);
  });

  it('is never worse than the beam on the same objective (5 random markets)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { input } = market(seed);
      const beam = planNext(input);
      const beamBest = Math.max(...beam.options.map((o) => planObjective(input, o.moves)));
      const r = solveMilp(input, highs);
      expect(planObjective(input, r.moves)).toBeGreaterThanOrEqual(beamBest - 1e-6);
    }
  }, 30000);

  it('planNextMilp keeps the same three options and rules (no hits in "safe", locked players stay)', () => {
    const { input } = market(7);
    const locked = [input.squad[3]!.id];
    const p = planNextMilp({ ...input, locked }, highs);
    expect(p.options[0]!.kind).toBe('roll');
    const safe = p.options.find((o) => o.kind === 'safe');
    expect(safe?.hits ?? 0).toBe(0);
    for (const o of p.options) expect(o.moves.some((m) => m.out === locked[0])).toBe(false);
    expect(p.lineup.xi).toHaveLength(11);
  });
});
