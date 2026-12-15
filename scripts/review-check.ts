import { comparePlans, autoSubs, bestLineup, scoringPts, playSeason, type LpSolver } from '../packages/core/src/index';
import { loadSeason, attachMarket } from './history-data';
const solver = await ((await import('highs')).default as unknown as () => Promise<LpSolver>)();
const season = process.argv.at(-1)!;
const ds = await loadSeason(season);
console.log(season, await attachMarket(ds, season));
for (let startSeed = 1; startSeed <= Number(process.env.SEEDS ?? 16); startSeed++) {
  for (const cautious of [false, true]) {
    let decisions = 0,
      won = 0,
      predicted = 0,
      missed = 0,
      badLoss = 0,
      goodMoves = 0,
      nMoves = 0;
    const r = playSeason(ds, {
      startSeed,
      observe(input, plan, opt, proj) {
        if (!opt.moves.length) return;
        const gw = input.gws[0]!;
        const pred = comparePlans(
          input,
          { ...plan, options: [plan.options[0]!, opt], byCount: undefined, recommended: opt.kind },
          new Map(proj.map((p) => [p.id, p])),
          scoringPts(),
          {},
          200,
        ).rows[1]!;
        const pm = new Map(input.players.map((p) => [p.id, p]));
        const actual = new Map(ds.gws[gw]!.map((p) => [p.id, p]));
        const played = (id: number) => (actual.get(id)?.min ?? 0) > 0;
        const pts = (id: number) => actual.get(id)?.pts ?? 0;
        const pos = (id: number) => pm.get(id)!.pos;
        function score(sq: number[]) {
          const lu = bestLineup(sq, 0, (id, g) => pm.get(id)!.xp[g] ?? 0, pos);
          const xi = autoSubs(lu.xi, lu.bench, played, pos);
          return xi.reduce(
            (v, id) => v + pts(id),
            played(lu.captain) ? pts(lu.captain) : played(lu.vice) ? pts(lu.vice) : 0,
          );
        }
        const old = input.squad.map((s) => s.id);
        const delta =
          score(opt.moves.reduce((sq, m) => sq.map((id) => (id === m.out ? m.in : id)), old)) - 4 * opt.hits - score(old);
        decisions++;
        predicted += pred.win;
        won += Number(delta > 0);
        missed += Number(delta < 0);
        badLoss += Number(delta <= -10);
        for (const m of opt.moves) {
          nMoves++;
          goodMoves += Number(pts(m.in) > pts(m.out));
        }
      },
      solver,
      chips: process.env.CHIPS ? 'planner' : 'none',
      beam: 4,
      candidates: 30,
      cautious,
    });
    console.log(
      JSON.stringify({
        season,
        startSeed,
        cautious,
        points: r.total,
        decisions,
        won,
        predicted,
        missed,
        badLoss,
        goodMoves,
        nMoves,
        captain10: r.gws.filter((g) => (ds.gws[g.gw]?.find((p) => p.id === g.captain)?.pts ?? 0) >= 10).length,
        moves: r.transfers,
        hits: r.hits,
        low: r.gws.filter((g) => g.points < 40).length,
        chip: r.chips.map((x) => x.chip),
      }),
    );
  }
}
