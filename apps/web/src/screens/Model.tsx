import { useEffect, useState } from 'preact/hooks';
import type { Metrics } from '@fpl/core';
import { accuracy } from '../brain';
import type { AccuracyResult } from '../brainTypes';
import { Card, ErrorBox, Help, Icon, Note, Page, PageHeader, Skeleton } from '../ui';

const f2 = (n: number) => n.toFixed(2);

function Row(p: { label: string; m: Metrics; best?: boolean }) {
  return (
    <tr class={p.best ? 'font-bold text-brand' : ''}>
      <td class="py-2.5 ps-3 text-start">{p.label}</td>
      <td>{f2(p.m.mae)}</td>
      <td>{f2(p.m.rmse)}</td>
      <td>{f2(p.m.spearman)}</td>
      <td class="pe-3">{p.m.top20.toFixed(1)}</td>
    </tr>
  );
}

export function Model() {
  const [r, setR] = useState<AccuracyResult | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    accuracy().then(setR).catch((e) => setErr(String(e.message ?? e)));
  }, []);

  const bt = r?.backtest;
  const better = bt ? Math.round((1 - bt.overall.model.mae / Math.min(bt.overall.form.mae, bt.overall.ppg.mae)) * 100) : 0;
  const maxMae = bt ? Math.max(...bt.perGw.flatMap((g) => [g.model.mae, g.form.mae])) : 1;

  const TH = 'py-2 text-xs font-semibold text-mute';
  return (
    <Page>
      <PageHeader title="دقة الموديل" sub="توقعنا كل جولة من اللي قبلها بس، وقارنّا بالحقيقة" back />
      {err && <ErrorBox>حصلت مشكلة في الحساب: {err}</ErrorBox>}
      {!r && !err && (
        <>
          <Note>بحسب الـ backtest على موبايلك…</Note>
          <Skeleton h="h-40" />
        </>
      )}
      {r?.pending && <Note>البيانات لسه بتتجهز على السيرفر.</Note>}
      {bt && (
        <>
          <section class="card relative overflow-hidden rounded-2xl border border-line bg-card p-5 text-center">
            <div class="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand/10 to-transparent" />
            <div class="relative">
              <p class="text-sm text-mute">غلط الموديل أقل من أحسن طريقة بسيطة بـ</p>
              <p class="ltr mt-1 text-5xl font-bold text-brand">{better}%</p>
              <p class="mt-2 text-xs text-mute">
                الجولات {bt.from} لـ {bt.to} · {bt.overall.model.n.toLocaleString('en-US')} توقع
              </p>
            </div>
          </section>

          <Card title="المقارنة" sub="الموديل قدام طرق بسيطة" flush>
            <div class="overflow-x-auto">
              <table class="w-full text-center text-sm">
                <thead class="border-y border-line bg-card2">
                  <tr>
                    <th class={`${TH} ps-3 text-start`}></th>
                    <th class={TH}>الغلط</th>
                    <th class={TH}>RMSE</th>
                    <th class={TH}>الترتيب</th>
                    <th class={`${TH} pe-3`}>أعلى 20</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  <Row label="الموديل" m={bt.overall.model} best />
                  <Row label="الفورم (آخر 4)" m={bt.overall.form} />
                  <Row label="متوسط الموسم" m={bt.overall.ppg} />
                </tbody>
              </table>
            </div>
            <div class="px-4 pb-3">
              <Help>
                <p>الغلط (متوسط الغلط) وRMSE: الأقل أحسن.</p>
                <p>الترتيب (Spearman): قد إيه الموديل بيرتب اللاعبين صح، والأعلى أحسن.</p>
                <p>أعلى 20: متوسط النقط الحقيقية لأعلى 20 لاعب في التوقع.</p>
                <p>اللاعبين المحسوبين: اللي بدأوا ماتش في آخر 3 جولات.</p>
              </Help>
            </div>
          </Card>

          <Card title="كل جولة" sub="متوسط الغلط: الأقصر أحسن">
            <div class="space-y-2">
              {bt.perGw.map((g) => (
                <div key={g.gw} class="flex items-center gap-2 text-xs">
                  <span class="w-8 shrink-0 font-semibold text-mute">ج{g.gw}</span>
                  <div class="flex-1 space-y-1">
                    <div class="h-2 rounded-full bg-brand" style={{ width: `${(g.model.mae / maxMae) * 100}%` }} />
                    <div class="h-2 rounded-full bg-line2" style={{ width: `${(g.form.mae / maxMae) * 100}%` }} />
                  </div>
                  <span class="ltr w-20 shrink-0 text-end">
                    <b>{f2(g.model.mae)}</b> <span class="text-faint">/</span> <span class="text-mute">{f2(g.form.mae)}</span>
                  </span>
                </div>
              ))}
            </div>
            <div class="mt-3 flex items-center gap-4 text-xs text-mute">
              <span class="flex items-center gap-1.5">
                <span class="h-2 w-3 rounded-full bg-brand" /> الموديل
              </span>
              <span class="flex items-center gap-1.5">
                <span class="h-2 w-3 rounded-full bg-line2" /> الفورم
              </span>
            </div>
          </Card>

          <Card title="المعايرة" sub="لما الموديل يقول X نقطة، اللاعبين بيجيبوا كام في المتوسط؟" flush>
            <table class="w-full text-center text-sm">
              <thead class="border-y border-line bg-card2">
                <tr>
                  <th class={`${TH} ps-3`}>التوقع</th>
                  <th class={TH}>العدد</th>
                  <th class={TH}>متوسط التوقع</th>
                  <th class={`${TH} pe-3`}>الحقيقي</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                {bt.calibration
                  .filter((c) => c.n > 0)
                  .map((c) => (
                    <tr key={c.lo}>
                      <td class="py-2 ps-3">
                        <span class="ltr inline-block font-semibold">{c.hi > 50 ? `${c.lo}+` : `${c.lo}–${c.hi}`}</span>
                      </td>
                      <td class="text-mute">{c.n}</td>
                      <td>{f2(c.predicted)}</td>
                      <td class="pe-3 font-semibold">{f2(c.actual)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {r && !r.pending && (
        <Card title="قدام توقعات FPL الرسمية" sub="ep_next اللي في تطبيق FPL" flush={!!r.vsFpl?.length}>
          {r.vsFpl?.length ? (
            <>
              {(() => {
                const wins = r.vsFpl.filter((x) => x.ours.mae <= x.fpl.mae).length;
                const topWins = r.vsFpl.filter((x) => x.ours.top20 >= x.fpl.top20).length;
                return (
                  <div class="px-4 pb-3">
                    <Note kind={wins * 2 >= r.vsFpl.length ? 'ok' : 'warn'}>
                      غلطنا كان أقل من FPL في <b>{wins}</b> من {r.vsFpl.length} جولة، وأحسن 20 لاعب اخترناهم جابوا نقط أكتر من بتوعهم في <b>{topWins}</b> من {r.vsFpl.length}.
                    </Note>
                  </div>
                );
              })()}
              <table class="w-full text-center text-sm">
                <thead class="border-y border-line bg-card2">
                  <tr>
                    <th class={`${TH} ps-3 text-start`}>الجولة</th>
                    <th class={TH}>الغلط: احنا / FPL</th>
                    <th class={`${TH} pe-3`}>أحسن 20: احنا / FPL</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  {r.vsFpl.map((x) => (
                    <tr key={x.gw}>
                      <td class="py-2.5 ps-3 text-start font-semibold">ج{x.gw}</td>
                      <td class="ltr">
                        <b class={x.ours.mae <= x.fpl.mae ? 'text-brand' : ''}>{f2(x.ours.mae)}</b> <span class="text-faint">/</span> <b class={x.fpl.mae < x.ours.mae ? 'text-brand' : 'text-mute'}>{f2(x.fpl.mae)}</b>
                      </td>
                      <td class="ltr pe-3">
                        <b class={x.ours.top20 >= x.fpl.top20 ? 'text-brand' : ''}>{x.ours.top20.toFixed(1)}</b> <span class="text-faint">/</span> <b class={x.fpl.top20 > x.ours.top20 ? 'text-brand' : 'text-mute'}>{x.fpl.top20.toFixed(1)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div class="px-4 pb-3">
                <Help>
                  <p>الغلط: الأقل أحسن.</p>
                  <p>أحسن 20: متوسط النقط الحقيقية لأعلى 20 لاعب في التوقع، والأعلى أحسن.</p>
                  <p>الأخضر = اللي كسب في الجولة دي.</p>
                </Help>
              </div>
            </>
          ) : (
            <p class="flex items-start gap-2 text-sm text-mute">
              <Icon name="clock" class="mt-0.5 h-4 w-4 shrink-0" />
              بنحفظ توقعات FPL وتوقعاتنا قبل كل ديدلاين من الجولة 15. المقارنة هتظهر هنا بعد ما الجولة 15 تخلص.
            </p>
          )}
        </Card>
      )}
    </Page>
  );
}
