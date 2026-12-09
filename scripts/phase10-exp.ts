/**
 * المرحلة 10: تجارب المحاكي، متقسمة على كل المعالجات لوحدها (د).
 *   npm run phase10-exp -- --set=wcdata --starts=16           ← بيانات توقيت الوايلد كارد (ب)
 *   npm run phase10-exp -- --set=hitsMilp --starts=16         ← الـ -4 بالـ MILP زي الموبايل (ج)
 * --jobs=N: عدد المعالجات (الافتراضي كلهم). كل (تجربة × موسم × بداية) شغلانة لوحدها، والنتيجة نفسها مهما كان N.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { playSeason, type ChipPolicy, type LpSolver, type SimOptions } from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, attachMarket, loadSeason } from './history-data';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const set = arg('set') ?? 'hitsMilp';
const chips = (arg('chips') ?? 'none') as ChipPolicy;
const seasons = arg('season')?.split(',') ?? [...TRAIN_SEASONS, HOLDOUT_SEASON];
const starts = Number(arg('starts') ?? 0);
const seeds = arg('seeds')?.split(',').map(Number) ?? (starts ? Array.from({ length: starts }, (_, k) => 1000 + k) : [0]);
const jobs = Number(arg('jobs') ?? availableParallelism());
const child = process.env.P10_CHILD; // "k/N" جوه الشغلانة الفرعية
const out = arg('out');

const BOLD = { recommendBold: true, hitMargin: 0.75 } as const;
type V = { key: string; o: SimOptions };
const variants: Record<string, V[]> = {
  hitsMilp: [
    { key: 'من غير -4 (القديم)، بالـ MILP', o: { milp: true, plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الـ -4 بهامش 0.75 (المنشور)، بالـ MILP', o: { milp: true, plan: BOLD } },
  ],
  hitsMilpChips: [
    { key: 'من غير -4 (القديم)، بالـ MILP + خطة الشيبس', o: { milp: true, bbAfterWc: true, plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الـ -4 بهامش 0.75 (المنشور)، بالـ MILP + خطة الشيبس', o: { milp: true, bbAfterWc: true, plan: BOLD } },
  ],
  // (د) قياس السرعة والتطابق: نفس الإعدادات المنشورة بخطة الشيبس (beam)، بالتسريع ومن غيره (RELAX_LINEUP)
  chipsBeam: [{ key: 'المنشور + خطة الشيبس (beam)', o: { bbAfterWc: true, plan: BOLD } }],
  chipsMilp: [{ key: 'المنشور + خطة الشيبس (MILP)', o: { milp: true, bbAfterWc: true, plan: BOLD } }],
  hitsBeam: [
    { key: 'من غير -4 (القديم)، beam', o: { plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الـ -4 بهامش 0.75 (المنشور)، beam', o: { plan: BOLD } },
  ],
};

type Task = { v: number; s: string; seed: number };
const WC_GWS = Array.from({ length: 28 }, (_, k) => 7 + k); // 7..34
const tasks: Task[] = [];
if (set === 'wcdata') for (const s of seasons) for (const seed of seeds) tasks.push({ v: 0, s, seed });
else for (let v = 0; v < (variants[set] ?? []).length; v++) for (const s of seasons) for (const seed of seeds) tasks.push({ v, s, seed });

if (child) {
  const [k, n] = child.split('/').map(Number) as [number, number];
  const highs = (await import('highs')).default as unknown as () => Promise<LpSolver>;
  const solver = await highs();
  const cache = new Map<string, Awaited<ReturnType<typeof loadSeason>>>();
  for (let t = k; t < tasks.length; t += n) {
    const { v, s, seed } = tasks[t]!;
    if (!cache.has(s)) {
      const ds = await loadSeason(s);
      await attachMarket(ds, s);
      cache.set(s, ds);
    }
    const ds = cache.get(s)!;
    const common: SimOptions = { transfers: 'assistant', solver, beam: 4, candidates: 30, startSeed: seed || undefined, plan: BOLD };
    if (set === 'wcdata') {
      const base = playSeason(ds, { ...common, chips: 'none' });
      for (const g of WC_GWS) {
        const to = Math.min(38, g + 7);
        const f = playSeason(ds, { ...common, chips: 'none', to, forceChip: { chip: 'wildcard', gw: g } });
        const baseTo = base.gws.filter((x) => x.gw <= to).reduce((a, x) => a + x.points, 0);
        console.log('@@' + JSON.stringify({ s, seed, gw: g, est: f.wcEstimate ?? 0, real: f.total - baseTo, ...f.wcSignals }));
      }
    } else {
      const vv = variants[set]![v]!;
      const r = playSeason(ds, { ...common, chips, ...vv.o });
      console.log('@@' + JSON.stringify({ t, v, s, seed, total: r.total, hits: r.hits, moves: r.transfers, chips: r.chips.map((c) => `${c.chip}@${c.gw}`).join(' ') }));
    }
  }
  process.exit(0);
}

// ───── الشغلانة الأساسية: بتقسم وبتجمع ─────
const t0 = Date.now();
const rows: any[] = [];
await Promise.all(
  Array.from({ length: Math.min(jobs, tasks.length) }, (_, k) =>
    new Promise<void>((res, rej) => {
      const p = spawn('npx', ['vite-node', 'scripts/phase10-exp.ts', '--', ...process.argv.slice(2).filter((a) => a !== '--')], {
        env: { ...process.env, P10_CHILD: `${k}/${Math.min(jobs, tasks.length)}` },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d;
        const lines = buf.split('\n');
        buf = lines.pop()!;
        for (const l of lines) if (l.startsWith('@@')) {
          rows.push(JSON.parse(l.slice(2)));
          process.stderr.write('.');
        }
      });
      p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`شغلانة ${k} وقفت (${c})`))));
    }),
  ),
);
console.error(`\n> ${tasks.length} شغلانة على ${jobs} معالج في ${((Date.now() - t0) / 1000).toFixed(0)} ثانية`);
if (out) writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

if (set === 'wcdata') {
  console.log(`> ${rows.length} وايلد كارد بالعافية (${seasons.length} مواسم × ${seeds.length} بداية × ${WC_GWS.length} جولة). الملف: ${out ?? '(استخدم --out=)'}`);
  process.exit(0);
}

const list = variants[set]!;
const n = seasons.length * seeds.length;
console.log(`> بدايات: ${starts || 'أحسن 15 بس'}، يعني ${n} موسم لكل تجربة (${chips}).`);
console.log(`| التجربة | ${seasons.join(' | ')} | المتوسط | الـ -4 (للموسم) | التبديلات (للموسم) |`);
console.log(`|---|${seasons.map(() => '---|').join('')}---|---|---|`);
const per = list.map((_, v) => seasons.flatMap((s) => seeds.map((seed) => rows.find((r) => r.v === v && r.s === s && r.seed === seed)!)));
list.forEach((vv, v) => {
  const rs = per[v]!;
  const bySeason = seasons.map((s) => rs.filter((r) => r.s === s).reduce((a, r) => a + r.total, 0) / seeds.length);
  console.log(`| ${vv.key} | ${bySeason.map((x) => x.toFixed(0)).join(' | ')} | ${(rs.reduce((a, r) => a + r.total, 0) / n).toFixed(1)} | ${(rs.reduce((a, r) => a + r.hits, 0) / n).toFixed(1)} | ${(rs.reduce((a, r) => a + r.moves, 0) / n).toFixed(1)} |`);
});
console.log('\n| التجربة قدام الأولى | متوسط الفرق | ± (خطأ المتوسط) | كسبت/خسرت/تعادل |\n|---|---|---|---|');
for (let v = 1; v < list.length; v++) {
  const d = per[v]!.map((r, k) => r.total - per[0]![k]!.total);
  const m = d.reduce((a, b) => a + b, 0) / d.length;
  const se = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, d.length - 1) / d.length);
  console.log(`| ${list[v]!.key} | ${m >= 0 ? '+' : ''}${m.toFixed(1)} | ${se.toFixed(1)} | ${d.filter((x) => x > 0).length}/${d.filter((x) => x < 0).length}/${d.filter((x) => x === 0).length} |`);
}
