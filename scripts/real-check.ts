/**
 * المرحلة 9 (أ): الأرقام الحقيقية من السيرفر بعد ما الجولات تتلعب.
 *   FPL_TOKEN=<توكن جهاز> npm run real-check -- [--from=15]
 * التوكن بتاع أي جهاز متسجل على فريقك (بيرجع من POST /api/device). مبيتكتبش في git.
 *
 * بيطلّع: سجل القرارات (الأبلكيشن كسّبك ولا لأ)، ومقارنة بتوقعات FPL الرسمية، والمدى (كام % من النقط وقعت جواه)،
 * وحالة أسعار المراهنات، والشيبس اللي اتلعبت (من FPL) قدام المتوقع.
 */
import {
  backtest, metrics, PARAMS, POSITION_BY_TYPE, scoringPts, simulate, type Metrics, type ModelDataset,
} from '../packages/core/src/index';

const BASE = process.env.FPL_BASE ?? 'https://fpl.flashoneg.com';
const token = process.env.FPL_TOKEN;
const from = Number(process.argv.find((a) => a.startsWith('--from='))?.slice(7) ?? 15);
if (!token) {
  console.error('محتاج FPL_TOKEN (توكن جهاز متسجل). مثال: FPL_TOKEN=xxx npm run real-check');
  process.exit(1);
}
const get = async <T>(p: string): Promise<T> => {
  const r = await fetch(BASE + p, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${p} → HTTP ${r.status}`);
  return (await r.json()) as T;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

const status = await get<any>('/api/status');
console.log(`\n## الحالة (${status.version})`);
console.log(`- آخر جولة اتسجلت: ${status.engine.reportedGw}، والجولة الحالية: ${status.engine.currentGw}`);
console.log(`- أسعار المراهنات: ${status.brain.marketOn ? 'شغالة' : 'مقفولة'}، ${status.brain.marketMatches} ماتش في الموديل`);

const ledger = await get<{ teamId: number; entries: any[]; summary: any }>('/api/ledger');
const done = ledger.entries.filter((e) => e.status === 'done' && e.gw >= from);
console.log(`\n## سجل القرارات (من الجولة ${from})`);
if (!done.length) console.log('- لسه مفيش جولة خلصت ليها خطة متسجلة.');
for (const e of done)
  console.log(`- الجولة ${e.gw}: نقطك ${e.actual}، والكابتن ${e.captain.followed ? 'زي الخطة' : `الخطة ${e.captain.delta >= 0 ? '+' : ''}${e.captain.delta}`}، والتبديلات ${e.transfers?.delta ?? '—'}`);
if (done.length) {
  const s = ledger.summary;
  console.log(`- **المجموع على ${s.gws} جولة:** الخطة − انت = ${s.delta} (الكابتن ${s.captainDelta}، والتبديلات ${s.transfersDelta}). الخطة أحسن ${s.planBetter}، وانت أحسن ${s.youBetter}، وزي بعض ${s.same}.`);
}

const d = await get<ModelDataset & { pending?: boolean; ep: Record<string, Record<string, number>>; ours: Record<string, Record<string, number>> }>('/api/dataset');
console.log('\n## احنا قدام FPL (على اللعيبة اللي لعبت)');
if (d.pending) console.log('- الداتا لسه بتتجهز على السيرفر.');
else {
  const rows: { gw: number; ours: Metrics; fpl: Metrics }[] = [];
  for (const g of Object.keys(d.ep).map(Number).filter((g) => g >= from && d.ours?.[g] && d.gws[g]).sort((a, b) => a - b)) {
    const pl = d.gws[g]!.filter((r) => r.min > 0);
    rows.push({ gw: g, ours: metrics(pl.map((r) => d.ours[g]![r.id] ?? 0), pl.map((r) => r.pts)), fpl: metrics(pl.map((r) => d.ep[g]![r.id] ?? 0), pl.map((r) => r.pts)) });
  }
  if (!rows.length) console.log('- لسه مفيش جولة فيها توقعنا وتوقع FPL والنتيجة.');
  for (const r of rows)
    console.log(`- الجولة ${r.gw} (${r.ours.n} لاعب): الغلط احنا ${r2(r.ours.mae)} / FPL ${r2(r.fpl.mae)}، والترتيب احنا ${r2(r.ours.spearman)} / FPL ${r2(r.fpl.spearman)}، وأحسن 20 احنا ${r2(r.ours.top20)} / FPL ${r2(r.fpl.top20)}`);

  // المدى: نفس طريقة التدريب (backtest جولة بجولة من الجولات اللي قبلها بس)
  const gws = Object.keys(d.gws).map(Number).sort((a, b) => a - b);
  const to = gws[gws.length - 1] ?? 0;
  if (to >= from && PARAMS.range) {
    const pos = new Map(d.players.map((p) => [p.id, POSITION_BY_TYPE[p.type]!]));
    const pts = scoringPts(null);
    let n = 0;
    let inside = 0;
    backtest(d, from, to, {}, {
      squads: 0,
      inspect: (_t, pr, a) => {
        const s = simulate(pr.next, pos.get(pr.id)!, pts, 400, pr.id, 10, PARAMS.range!);
        n++;
        if ((a?.pts ?? 0) >= s.lo && (a?.pts ?? 0) <= s.hi) inside++;
      },
    });
    console.log(`\n## المدى (${PARAMS.range.lo * 100}–${PARAMS.range.hi * 100})\n- ${n} توقع على الجولات ${from}–${to}: ${((inside / Math.max(1, n)) * 100).toFixed(1)}% وقعوا جوه المدى (المفروض حوالي 80%).`);
  } else console.log(`\n## المدى\n- لسه مفيش جولة من ${from} خلصت.`);
}

// الشيبس اللي اتلعبت (من FPL مباشرة عن طريق الـ proxy بتاعنا)
const hist = await (await fetch(`${BASE}/api/fpl/entry/${ledger.teamId}/history/`)).json() as { chips: { name: string; event: number }[]; current: { event: number; points: number; event_transfers_cost: number }[] };
console.log('\n## الشيبس');
for (const c of hist.chips) {
  const e = ledger.entries.find((x) => x.gw === c.event);
  const g = hist.current.find((x) => x.event === c.event);
  console.log(`- ${c.name} في الجولة ${c.event}: جبت ${g?.points ?? '—'}${e?.chips ? `، والمتوقع ${JSON.stringify(e.chips)}` : ''}`);
}
