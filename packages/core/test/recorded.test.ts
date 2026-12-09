import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyRecorded, buildTeamSummary, planInput, planNext, recordedValid, summarizeBootstrapHead, type PlanPlayer, type PlayerSlim, type Position } from '../src/index';

const fx = JSON.parse(readFileSync(new URL('./fixtures/team/team-3502303-gw14.json', import.meta.url), 'utf8'));
const players = new Map<number, PlayerSlim>(fx.players.map((p: PlayerSlim) => [p.id, p]));
const team = buildTeamSummary({ entry: fx.entry, history: fx.history, transfers: fx.transfers, picks: fx.picks, players, boot: summarizeBootstrapHead(fx.head) });
const info = (id: number) => {
  const p = players.get(id);
  return p ? { id, name: p.web_name, team: p.team, elementType: p.element_type, now: p.now_cost } : undefined;
};
const inSquad = new Set(team.squad.map((s) => s.id));
/** بديل من نفس المركز ومش في الفريق */
const sub = (outId: number, skip: number[] = []) => {
  const o = team.squad.find((s) => s.id === outId)!;
  return [...players.values()].find((p) => p.element_type === o.elementType && !inSquad.has(p.id) && !skip.includes(p.id) && p.now_cost <= o.sell)!.id;
};

describe('recorded transfers (made in the official app, hidden until the deadline)', () => {
  const out1 = team.squad[3]!.id;
  const in1 = sub(out1);
  const rec = { teamId: team.teamId, gw: team.freeTransfers.forEvent, moves: [{ out: out1, in: in1 }], at: 0 };

  it('is valid only for the same team and the same upcoming gw', () => {
    expect(recordedValid(team, rec)).toBe(true);
    expect(recordedValid(team, { ...rec, gw: rec.gw - 1 })).toBe(false);
    expect(recordedValid(team, { ...rec, teamId: 1 })).toBe(false);
    expect(recordedValid({ ...team, event: rec.gw }, rec)).toBe(false);
    expect(recordedValid(team, { ...rec, moves: [] })).toBe(false);
    expect(recordedValid(team, null)).toBe(false);
  });

  it('swaps the player, fixes the bank and uses a free transfer', () => {
    const o = team.squad.find((s) => s.id === out1)!;
    const r = applyRecorded(team, rec.moves, info);
    expect(r.applied).toHaveLength(1);
    expect(r.team.squad.map((s) => s.id)).toContain(in1);
    expect(r.team.squad.map((s) => s.id)).not.toContain(out1);
    expect(r.team.squad).toHaveLength(15);
    expect(r.team.bank).toBe(team.bank + o.sell - players.get(in1)!.now_cost);
    expect(r.team.freeTransfers.effective).toBe(Math.max(0, team.freeTransfers.effective - 1));
    expect(r.hits).toBe(0);
    expect(r.overBudget).toBe(false);
    // الفريق الأصلي متغيرش
    expect(team.squad.map((s) => s.id)).toContain(out1);
  });

  it('counts hits beyond the free transfers', () => {
    const ft = team.freeTransfers.effective;
    const moves = team.squad.slice(0, ft + 1).map((s) => ({ out: s.id, in: 0 }));
    const used: number[] = [];
    for (const m of moves) {
      m.in = sub(m.out, used);
      used.push(m.in);
    }
    const r = applyRecorded(team, moves, info);
    expect(r.applied).toHaveLength(ft + 1);
    expect(r.hits).toBe(1);
    expect(r.team.freeTransfers.effective).toBe(0);
  });

  it('drops moves that no longer make sense', () => {
    const gk = team.squad.find((s) => s.elementType === 1)!.id;
    const fwd = [...players.values()].find((p) => p.element_type === 4 && !inSquad.has(p.id))!.id;
    const r = applyRecorded(team, [{ out: 999999, in: in1 }, { out: out1, in: team.squad[0]!.id }, { out: gk, in: fwd }], info);
    expect(r.applied).toHaveLength(0);
    expect(r.team.bank).toBe(team.bank);
    expect(r.team.freeTransfers.effective).toBe(team.freeTransfers.effective);
  });

  it('the planner runs on the team after the recorded moves (even with 0 free transfers)', () => {
    const pp: PlanPlayer[] = [...players.values()].map((p) => ({
      id: p.id, name: p.web_name, team: p.team, pos: (['GKP', 'DEF', 'MID', 'FWD'] as Position[])[p.element_type - 1]!, price: p.now_cost,
      xp: Array(6).fill(Math.max(0, Number(p.form) || 0)), pStart: 1, owned: parseFloat(p.selected_by_percent) || 0,
    }));
    const zero = applyRecorded({ ...team, freeTransfers: { ...team.freeTransfers, effective: 1 } }, rec.moves, info);
    expect(zero.team.freeTransfers.effective).toBe(0);
    const plan = planNext(planInput(zero.team, pp, [15, 16, 17, 18, 19, 20]));
    expect(plan.options.length).toBeGreaterThan(0);
    const roll = plan.options.find((o) => o.moves.length === 0);
    expect(roll?.hits ?? 0).toBe(0);
    for (const o of plan.options) expect(o.hits).toBeGreaterThanOrEqual(o.moves.length);
  });
});
