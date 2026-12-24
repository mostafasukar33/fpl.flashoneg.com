import { backtest } from '../packages/core/src/model/backtest';
import { recentStarts, startDelta } from '../packages/core/src/plan/decisionV2';
import { loadCurrent, loadSeason, TRAIN_SEASONS, HOLDOUT_SEASON, CURRENT_SEASON } from './history-data';

for (const season of [...TRAIN_SEASONS, HOLDOUT_SEASON, CURRENT_SEASON]) {
  const current = season === CURRENT_SEASON;
  const data = current ? loadCurrent() : await loadSeason(season);
  const ds = { ...data, prior: undefined, market: undefined, setPieces: undefined };
  const to = current ? 14 : 38;
  const samples = new Map<number, ReturnType<typeof recentStarts>>();
  for (let gw = 6; gw <= to; gw++) samples.set(gw, recentStarts(ds.gws, gw));
  for (const revised of [false, true]) {
    const r = backtest(ds, 6, to, {}, {
      adjust: (gw, p) => revised
        ? p.xp[0]! * (1 + startDelta(p.rates.pStart, samples.get(gw)!.get(p.id)))
        : undefined,
    });
    console.log(JSON.stringify({ season, revised, n: r.overall.model.n, mae: r.overall.model.mae,
      rank: r.overall.model.spearman, top20: r.top20PerGw.model, captain: r.captain.model.squad }));
  }
}
