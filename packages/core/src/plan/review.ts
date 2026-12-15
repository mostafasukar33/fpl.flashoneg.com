import type { Fixture } from '../model/data';
import type { Plan, PlanOption } from './solver';

export function alternatives(plan: Plan): PlanOption[] {
  const best = new Map<number, PlanOption>();
  for (const o of [...plan.options, ...(plan.byCount ?? [])]) {
    const n = o.moves.length;
    if (o.objective > (best.get(n)?.objective ?? -Infinity)) best.set(n, o);
  }
  return [...best.values()].sort((a, b) => a.moves.length - b.moves.length);
}

// بديل تجريبي. ما يسمحش بخصم جديد أو عدد أكبر من توصية المساعد.
export function cautiousChoice(plan: Plan) {
  const rec = plan.options.find((o) => o.kind === plan.recommended)!;
  const choices = alternatives(plan);
  const base = choices[0]!.nextPoints;
  const value = (o: PlanOption) => o.objective - 0.75 * o.moves.length - Math.max(0, base - o.nextPoints + 4 * o.hits);
  return choices
    .filter((o) => !o.hits || o === rec)
    .filter((o) => o.moves.length <= rec.moves.length)
    .reduce((a, b) => (value(b) > value(a) ? b : a));
}

export function shortRest(fixtures: Fixture[], gw: number) {
  const teams = new Set<number>();
  for (const a of fixtures.filter((f) => f.event === gw && f.kickoff)) {
    for (const b of fixtures) {
      if (a.id === b.id || !b.kickoff || !(Math.abs(Date.parse(a.kickoff!) - Date.parse(b.kickoff)) < 96 * 3600000))
        continue;
      for (const t of [a.home, a.away]) if (t === b.home || t === b.away) teams.add(t);
    }
  }
  return teams;
}
