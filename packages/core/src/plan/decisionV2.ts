import type { PlayerGw } from '../model/data';
import type { Plan, PlanInput, PlanPlayer } from './solver';
import { alternatives } from './review';

// للتجارب فقط. آخر أربع جولات قبل القرار، مع تجاهل البلانك وعدّ الدبل مرتين.
export function recentStarts(history: Record<number, PlayerGw[]>, gw: number) {
  const sample = new Map<number, { starts: number; games: number }>();
  for (let g = Math.max(1, gw - 4); g < gw; g++) {
    for (const row of history[g] ?? []) {
      if (!row.fx) continue;
      const tally = sample.get(row.id) ?? { starts: 0, games: 0 };
      tally.starts += row.st;
      tally.games += row.fx;
      sample.set(row.id, tally);
    }
  }
  return sample;
}

export function startDelta(pStart: number, sample?: { starts: number; games: number }) {
  if (!sample || sample.games < 3) return 0;
  // تأثير محدود عشان الموديل الأصلي حاسب المشاركة بالفعل.
  return 0.2 * (sample.starts / sample.games - pStart);
}

export function reviseMinutes(players: PlanPlayer[], history: Record<number, PlayerGw[]>, gw: number) {
  const sample = recentStarts(history, gw);
  return players.map(p => {
    const delta = startDelta(p.pStart, sample.get(p.id));
    if (!delta) return p;
    return {
      ...p, pStart: p.pStart + delta,
      xp: p.xp.map((v, i) => v * (1 + delta / (1 + i))),
    };
  });
}

export function leaders(xi: number[], players: Map<number, PlanPlayer>) {
  const score = (id: number) => {
    const p = players.get(id)!;
    return (p.xp[0] ?? 0) * (0.85 + 0.15 * p.pStart);
  };
  const ranked = [...xi].sort((a, b) => score(b) - score(a));
  return { captain: ranked[0]!, vice: ranked[1]! };
}

export function chooseV2(input: PlanInput, plan: Plan) {
  const choices = alternatives(plan);
  const roll = choices.find(o => !o.moves.length)!;
  const rec = plan.options.find(o => o.kind === plan.recommended)!;
  const pm = new Map(input.players.map(p => [p.id, p]));
  const held = new Set(input.squad.map(h => h.id));
  const last = input.gws.length === 1;
  const scored = choices.filter(o =>
    o.hits <= rec.hits && o.moves.every(m => held.has(m.out) && !held.has(m.in))
  ).map(option => {
    const immediate = option.nextPoints - roll.nextPoints - 4 * option.hits;
    let protection = 0;
    for (const m of option.moves) {
      const out = pm.get(m.out)!, buy = pm.get(m.in)!;
      const near = (p: PlanPlayer) => p.xp.slice(0, 3).reduce((a, b) => a + b, 0);
      if (out.pStart >= 0.8 && near(out) >= near(buy) - 1) protection += 1;
      protection += Math.max(0, out.pStart - buy.pStart);
    }
    const cost = (input.ft === 5 ? 0 : 0.5 * option.moves.length) + protection;
    // الـ objective فيه الخصم وقيمة التخزين بالفعل. آخر جولة مفيش قيمة للتخزين.
    const score = last ? immediate : option.objective - roll.objective - cost + Math.min(0, immediate);
    return { option, score, immediate, protection };
  });
  return scored.reduce((a,b) => b.score > a.score ? b : a);
}
