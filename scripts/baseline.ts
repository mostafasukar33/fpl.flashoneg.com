/**
 * خط الأساس: backtest للموديل الحالي على المواسم اللي فاتت كاملة (الجولات 6–38) والموسم الحالي (6–14).
 * الاستخدام: npx vite-node scripts/baseline.ts
 */
import { backtest, type BacktestResult } from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, loadCurrent, loadSeason } from './history-data';

const f = (x: number) => x.toFixed(2);
const line = (name: string, r: BacktestResult) => {
  const out: string[] = [];
  for (const k of ['model', 'form', 'ppg'] as const) {
    const m = r.overall[k];
    out.push(`${k}: MAE ${f(m.mae)} rank ${f(m.spearman)} top20 ${f(r.top20PerGw[k])} cap ${f(r.captain[k].squad)} cap1 ${f(r.captain[k].top1)} bias ${f(m.bias)}`);
  }
  console.log(`${name} (n=${r.overall.model.n}, gws=${r.captain.model.gws})\n  ${out.join('\n  ')}`);
};
for (const s of [...TRAIN_SEASONS, HOLDOUT_SEASON]) line(s, backtest(await loadSeason(s), 6, 38));
line('current', backtest(loadCurrent(), 6, 14));
