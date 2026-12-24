import { playSeason, type LpSolver } from '../packages/core/src/index';
import { loadSeason, TRAIN_SEASONS, HOLDOUT_SEASON } from './history-data';

const solver = await ((await import('highs')).default as unknown as () => Promise<LpSolver>)();
const variants = ['current', 'cautious', 'v2', 'hold', 'decision', 'captain', 'minutes'];
const chips = process.env.CHIPS === 'planner' ? 'planner' : process.env.CHIPS === 'fixed' ? 'naive' : 'none';
for (const season of [...TRAIN_SEASONS, HOLDOUT_SEASON]) {
  const ds = await loadSeason(season);
  if (ds.fixtures.filter(f => f.finished).length !== 380) throw Error(season);
  const actual = Object.fromEntries(Object.entries(ds.gws).map(([g, rows]) => [g, new Map(rows.map(p => [p.id, p]))]));
  for (let seed = Number(process.env.FIRST ?? 1); seed <= Number(process.env.SEEDS ?? 4); seed++) {
    const selected = process.env.ONLY_DECISION === '1' ? ['decision'] : variants.slice(0, process.env.ISOLATE ? 7 : 4);
    for (const variant of selected) {
      let losses = 0, wins = 0, capt = 0, n = 0, error = 0, startError = 0, top = 0;
      const r = playSeason(ds, {
        startSeed: seed, solver, chips, historicalOnly: true,
        transfers: variant === 'hold' ? 'none' : 'assistant',
        cautious: variant === 'cautious',
        experiment: {
          minutes: variant === 'v2' || variant === 'minutes',
          captain: variant === 'v2' || variant === 'captain',
          decision: variant === 'v2' || variant === 'decision',
        },
        observeScore(gw, delta, bonus) {
          capt += bonus;
          // الوايلد كارد والفري هيت مش تبديلات عادية
          if (delta <= -10) losses++;
          if (delta > 0) wins++;
        },
        observeForecast(gw, players) {
          const pool = players.filter(p => (p.xp[0] ?? 0) > 0);
          const rows = actual[gw]!;
          for (const p of pool) {
            const row = rows.get(p.id);
            if (!row?.fx) continue;
            n++;
            error += Math.abs(p.xp[0]! - row.pts);
            startError += (p.pStart - row.st / row.fx) ** 2;
          }
          top += pool.sort((a,b) => b.xp[0]! - a.xp[0]!).slice(0,20).reduce((s,p) => s + (rows.get(p.id)?.pts ?? 0),0)/20;
        },
      });
      console.log(JSON.stringify({season, seed, chips, variant, total:r.total, hits:r.hits, moves:r.transfers, losses, wins, capt,
        mae:error/n, startError:startError/n, top:top/r.gws.length, played:r.chips.map(c => c.chip + '@' + c.gw)}));
    }
  }
}
