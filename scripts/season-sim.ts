/**
 * المرحلة 8 (القاعدة الذهبية رقم 4): المساعد يلعب المواسم اللي فاتت كاملة (الجولات 6–38).
 *   npm run season-sim                 ← كل الطرق على التلات مواسم
 *   npm run season-sim -- --quick      ← موسم واحد (2025-26) للتجربة
 * الناتج: جدول في الطرفية وفي docs/season-report.md
 */
import { writeFileSync } from 'node:fs';
import { playSeason, withParams, type ChipPolicy, type LpSolver, type ModelParams } from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, attachMarket, loadSeason } from './history-data';

const quick = process.argv.includes('--quick');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const highs = (await import('highs')).default as unknown as () => Promise<LpSolver>;
const solver = await highs();

const seasonArg = process.argv.find((a) => a.startsWith('--season='))?.slice(9);
const seasons = seasonArg ? seasonArg.split(',') : quick ? [HOLDOUT_SEASON] : [...TRAIN_SEASONS, HOLDOUT_SEASON];
interface Strategy { key: string; ar: string; transfers: 'assistant' | 'none'; chips: ChipPolicy; params?: ModelParams }
const strategies: Strategy[] = (only?.length === 1 && only[0] === 'sep') ? [] : [
  { key: 'none', ar: 'من غير تبديلات ولا شيبس', transfers: 'none', chips: 'none' },
  { key: 'assist', ar: 'المساعد، من غير شيبس', transfers: 'assistant', chips: 'none' },
  { key: 'naive', ar: 'المساعد + الشيبس بالطريقة البسيطة (أول دبل/بلانك)', transfers: 'assistant', chips: 'naive' },
  { key: 'planner', ar: 'المساعد + خطة الشيبس (المرحلة 9: الـ -4 بهامش 0.75، والوايلد كارد)', transfers: 'assistant', chips: 'planner' },
  // المعايرة اترفضت في المرحلة 8 (D35)، وفضلت هنا كمرجع بس لو اتطلبت: --only=calib
  ...(only?.includes('calib') ? [{ key: 'calib', ar: 'المساعد + خطة الشيبس + معايرة المستوى ×1.15', transfers: 'assistant' as const, chips: 'planner' as const, params: withParams({ calib: { mult: 1.15, perApp: 0 } }) }] : []),
].filter((s) => !only || only.includes(s.key));

// "نفس المسار": التبديلات واحدة، ومكسب الشيبس (من غير وايلد كارد) بالنقط الحقيقية في جولتها
const sepRows: string[] = [];
const sepTot: Record<string, Record<string, number>> = {};
const rows: string[] = [];
const totals: Record<string, number[]> = {};
for (const s of seasons) {
  const ds = await loadSeason(s);
  await attachMarket(ds, s);
  for (const st of strategies) {
    const t0 = Date.now();
    const r = playSeason(ds, { transfers: st.transfers, chips: st.chips, solver, params: st.params, beam: 4, candidates: 30 });
    const chips = r.chips.map((c) => `${c.chip}@${c.gw}`).join(' ');
    (totals[st.key] ??= []).push(r.total);
    const line = `| ${s} | ${st.ar} | ${r.gws.length} | ${r.total} | ${r.transfers} | ${r.hits} | ${chips || '—'} |`;
    if (seasonArg) console.log('ROW', JSON.stringify({ s, key: st.key, total: r.total, line }));
    rows.push(line);
    console.log(line, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  if (!only || only.includes('sep')) {
    for (const pol of ['naive', 'planner'] as const) {
      const t0 = Date.now();
      const r = playSeason(ds, { transfers: 'assistant', chips: pol, solver, beam: 4, candidates: 30, separable: true });
      const per: Record<string, number> = {};
      for (const c of r.chips) per[c.chip] = (per[c.chip] ?? 0) + (c.gain ?? 0);
      const acc = (sepTot[pol] ??= {});
      for (const [k, v] of Object.entries(per)) acc[k] = (acc[k] ?? 0) + v;
      acc.total = (acc.total ?? 0) + r.chipGain;
      const line = `| ${s} | ${pol === 'naive' ? 'الطريقة البسيطة' : 'خطة الشيبس'} | ${r.chips.map((c) => `${c.chip}@${c.gw} (${c.gain! >= 0 ? '+' : ''}${c.gain})`).join(' ')} | ${r.chipGain} |`;
      if (seasonArg) console.log('SEP', JSON.stringify({ s, pol, per, total: r.chipGain, line }));
      sepRows.push(line);
      console.log(line, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
  }
}
const md = [
  '# محاكي الموسم (اتولّد من `npm run season-sim`)',
  '',
  `> ${new Date().toISOString().slice(0, 10)}. كل موسم من الجولة 6 لـ 38 (33 جولة)، من أحسن 15 بـ 100 مليون في الجولة 6. النقط الحقيقية بالتبديل الأوتوماتيكي والنايب.`,
  '',
  '| الموسم | الطريقة | الجولات | النقط | التبديلات | الـ -4 | الشيبس (الشيبة@الجولة) |',
  '|---|---|---|---|---|---|---|',
  ...rows,
  '',
  '| الطريقة | المتوسط على المواسم |',
  '|---|---|',
  ...strategies.map((s) => `| ${s.ar} | ${(totals[s.key]!.reduce((a, b) => a + b, 0) / totals[s.key]!.length).toFixed(1)} |`),
  '',
  '## نفس المسار: مكسب الشيبس لوحده (التريبل كابتن والبنش بوست والفري هيت)',
  '> التبديلات واحدة في الطريقتين (المساعد)، والشيبة مبتغيرش الفريق. المكسب = النقط الحقيقية اللي الشيبة زودتها في جولتها: التريبل كابتن = نقط الكابتن مرة زيادة، والبنش بوست = نقط البنش، والفري هيت = فريق الفري هيت − فريقك.',
  '',
  '| الموسم | الطريقة | الشيبس (الشيبة@الجولة (المكسب)) | المجموع |',
  '|---|---|---|---|',
  ...sepRows,
  '',
  '| الطريقة | التريبل كابتن | البنش بوست | الفري هيت | المجموع (كل المواسم) |',
  '|---|---|---|---|---|',
  ...(['naive', 'planner'] as const).filter((k) => sepTot[k]).map((k) => `| ${k === 'naive' ? 'الطريقة البسيطة' : 'خطة الشيبس'} | ${sepTot[k]!['3xc'] ?? 0} | ${sepTot[k]!.bboost ?? 0} | ${sepTot[k]!.freehit ?? 0} | ${sepTot[k]!.total ?? 0} |`),
];
if (!quick && !only && !seasonArg) writeFileSync(new URL('../docs/season-report.md', import.meta.url), md.join('\n') + '\n');
console.log(md.slice(-12).join('\n'));
