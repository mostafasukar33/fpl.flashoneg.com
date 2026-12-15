import { simulate } from '../model/montecarlo';
import type { Projection, ScoringPts } from '../model/predict';
import { bestLineup, type PlanInput, type Plan } from './solver';
import { autoSubs } from './seasonSim';
import { alternatives, cautiousChoice } from './review';

type Signal = {
  goal: number;
  assist: number;
  low: number;
  haul: number;
  start: number;
  pen: boolean;
  season?: { xg:number; goals:number };
  fixtures: { opp: number; home: boolean; xg: number; xa: number; cs: number }[];
};
export function comparePlans(
  input: PlanInput,
  plan: Plan,
  projections: Map<number, Projection>,
  pts: ScoringPts,
  pens: Record<number, number | null>,
  n = 10000,
) {
  const players = new Map(input.players.map((p) => [p.id, p]));
  const pos = (id: number) => players.get(id)!.pos;
  const xp = (id: number, g: number) => players.get(id)?.xp[g] ?? 0;
  const signals: Record<number, Signal> = {};
  const samples = new Map<number, { points: Int16Array; played: Uint8Array }>();
  function prepare(id: number) {
    if (samples.has(id)) return;
    const p = projections.get(id);
    const points = new Int16Array(n),
      played = new Uint8Array(n);
    samples.set(id, { points, played });
    if (!p?.next.length) return;
    let goals = 0,
      assists = 0,
      low = 0;
    const sim = simulate(p.next, p.pos, pts, n, id, 10, undefined, (k, x, on, g, a) => {
      points[k] = x;
      played[k] = Number(on);
      goals += Number(g > 0);
      assists += Number(a > 0);
      low += Number(x <= 2);
    });
    signals[id] = {
      goal: goals / n,
      assist: assists / n,
      low: low / n,
      haul: sim.pHaul,
      start: players.get(id)!.pStart,
      pen: pens[id] === 1,
      fixtures: p.next.map((f) => ({ opp: f.opp, home: f.home, xg: f.xg, xa: f.xa, cs: f.pCS })),
    };
  }
  const old = input.squad.map((s) => s.id);
  const baseline = new Int16Array(n);
  const cautious = cautiousChoice(plan);
  const rows = alternatives(plan).map((o) => {
    const squad = o.moves.reduce((arr, m) => arr.map((id) => (id === m.out ? m.in : id)), old);
    squad.forEach(prepare);
    const lu = bestLineup(squad, 0, xp, pos);
    let wins = 0,
      losses = 0,
      bigLoss = 0;
    for (let k = 0; k < n; k++) {
      const played = (id: number) => !!samples.get(id)!.played[k];
      const score = (id: number) => samples.get(id)!.points[k]!;
      const xi = lu.xi.every(played) ? lu.xi : autoSubs(lu.xi, lu.bench, played, pos);
      const cap = played(lu.captain) ? lu.captain : played(lu.vice) ? lu.vice : null;
      const total = xi.reduce((v, id) => v + score(id), -4 * o.hits) + (cap === null ? 0 : score(cap));
      if (!o.moves.length) baseline[k] = total;
      const delta = total - baseline[k]!;
      wins += Number(delta > 0);
      losses += Number(delta < 0);
      bigLoss += Number(delta <= -10);
    }
    // لو أجلنا نفس المجموعة جولة، بافتراض ثبات الأسعار والتشكيلة بعد الشراء.
    const laterHits = Math.max(0, o.moves.length - Math.min(input.ft + 1, input.maxFt ?? 5));
    return {
      moves: o.moves,
      net: lu.points - 4 * o.hits,
      hits: o.hits,
      ft: o.ftAfter,
      gain: o.gain,
      waitGain: input.gws.length > 1 ? bestLineup(old, 0, xp, pos).points - lu.points + 4 * (o.hits - laterHits) : null,
      win: wins / n,
      loss: losses / n,
      bigLoss: bigLoss / n,
      cautious: o === cautious,
    };
  });
  for (const opt of plan.options) for (const m of opt.moves) prepare(m.in);
  return { rows, signals, n };
}
export type PlanComparison = ReturnType<typeof comparePlans>;
