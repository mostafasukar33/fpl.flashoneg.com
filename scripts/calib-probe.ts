import { withParams, type ModelParams } from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, CURRENT_SEASON, attachMarket, loadCurrent, loadSeason } from './history-data';
import { evaluate, golden, type Data } from './train-lib';
const d: Data = {
  train: await Promise.all(TRAIN_SEASONS.map(async (s) => ({ name: s, ds: await loadSeason(s) }))),
  holdout: { name: HOLDOUT_SEASON, ds: await loadSeason(HOLDOUT_SEASON) },
  current: loadCurrent(),
};
for (const t of d.train) await attachMarket(t.ds, t.name);
await attachMarket(d.holdout.ds, HOLDOUT_SEASON);
await attachMarket(d.current, CURRENT_SEASON);
const base = evaluate(d, withParams({ calib: null }));
const f = (e: any) => (['train', 'holdout', 'current'] as const).map((k) => `${k}: mae ${e[k].mae.toFixed(3)} rank ${e[k].rank.toFixed(3)} top20 ${e[k].top20.toFixed(2)} cap ${e[k].cap.toFixed(2)} bias ${e[k].bias.toFixed(3)}`).join(' | ');
console.log('BASE', f(base));
const grid: [number, number][] = process.argv[2] ? JSON.parse(process.argv[2]) : [[1.1, 0], [1.15, 0], [1.2, 0], [1, 0.2], [1, 0.3], [1, 0.4], [1.05, 0.15], [1.05, 0.25]];
for (const [mult, perApp] of grid) {
  const e = evaluate(d, withParams({ calib: { mult, perApp } }, { ...(await import('../packages/core/src/model/params')).PARAMS }));
  console.log(`mult ${mult} perApp ${perApp}`, f(e));
}
