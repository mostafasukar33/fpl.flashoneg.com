import { useEffect, useState } from 'preact/hooks';
import type { Metrics } from '@fpl/core';
import { accuracy } from '../brain';
import type { AccuracyResult } from '../brainTypes';
import { Card, ErrorBox, Note, Skeleton } from '../ui';

const f2 = (n: number) => n.toFixed(2);

function Row(p: { label: string; m: Metrics; best?: boolean }) {
  return (
    <tr class={p.best ? 'text-brand' : ''}>
      <td class="py-2 text-start">{p.label}</td>
      <td>{f2(p.m.mae)}</td>
      <td>{f2(p.m.rmse)}</td>
      <td>{f2(p.m.spearman)}</td>
      <td>{p.m.top20.toFixed(1)}</td>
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

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">دقة الموديل</h1>
        <p class="text-xs text-mute">كل جولة اتوقعناها من الجولات اللي قبلها بس، وقارنّا بالنقط الحقيقية</p>
      </header>
      {err && <ErrorBox>مش قادر أحسب: {err}</ErrorBox>}
      {!r && !err && (
        <>
          <Note>بحسب الـ backtest على موبايلك…</Note>
          <Skeleton h="h-40" />
        </>
      )}
      {r?.pending && <Note>البيانات لسه بتتجهز على السيرفر.</Note>}
      {bt && (
        <>
          <Card>
            <p class="text-center text-[17px]">
              الموديل غلطه أقل من أحسن طريقة بسيطة بـ <b class="text-brand">{better}%</b>
            </p>
            <p class="mt-1 text-center text-xs text-mute">
              الجولات {bt.from} لـ {bt.to} · {bt.overall.model.n.toLocaleString('en-US')} توقع (اللعيبة اللي بدأت ماتش في آخر 3 جولات)
            </p>
          </Card>

          <Card title="المقارنة">
            <table class="w-full text-center text-sm">
              <thead class="text-xs text-mute">
                <tr>
                  <th class="text-start font-normal"></th>
                  <th class="font-normal">متوسط الغلط</th>
                  <th class="font-normal">RMSE</th>
                  <th class="font-normal">الترتيب</th>
                  <th class="font-normal">أعلى 20</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <Row label="الموديل" m={bt.overall.model} best />
                <Row label="الفورم (آخر 4)" m={bt.overall.form} />
                <Row label="متوسط الموسم" m={bt.overall.ppg} />
              </tbody>
            </table>
            <ul class="mt-3 space-y-1 text-xs text-mute">
              <li>متوسط الغلط وRMSE: الأقل أحسن.</li>
              <li>الترتيب (Spearman): قد إيه الموديل بيرتب اللعيبة صح، والأعلى أحسن.</li>
              <li>أعلى 20: متوسط النقط الحقيقية لأعلى 20 لاعب في التوقع.</li>
            </ul>
          </Card>

          <Card title="كل جولة (متوسط الغلط)">
            <div class="space-y-1.5">
              {bt.perGw.map((g) => (
                <div key={g.gw} class="flex items-center gap-2 text-xs">
                  <span class="w-8 shrink-0 text-mute">ج{g.gw}</span>
                  <div class="flex-1 space-y-0.5">
                    <div class="h-2 rounded-full bg-brand" style={{ width: `${(g.model.mae / maxMae) * 100}%` }} />
                    <div class="h-2 rounded-full bg-line" style={{ width: `${(g.form.mae / maxMae) * 100}%` }} />
                  </div>
                  <span class="w-16 shrink-0 text-end">
                    {f2(g.model.mae)} / <span class="text-mute">{f2(g.form.mae)}</span>
                  </span>
                </div>
              ))}
            </div>
            <p class="mt-2 text-xs text-mute">
              <span class="inline-block h-2 w-3 rounded-full bg-brand" /> الموديل · <span class="inline-block h-2 w-3 rounded-full bg-line" /> الفورم
            </p>
          </Card>

          <Card title="المعايرة">
            <p class="mb-2 text-xs text-mute">لما الموديل يقول X نقطة، اللعيبة جابت كام في المتوسط؟</p>
            <table class="w-full text-center text-sm">
              <thead class="text-xs text-mute">
                <tr>
                  <th class="font-normal">التوقع</th>
                  <th class="font-normal">العدد</th>
                  <th class="font-normal">متوسط التوقع</th>
                  <th class="font-normal">الحقيقي</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                {bt.calibration
                  .filter((c) => c.n > 0)
                  .map((c) => (
                    <tr key={c.lo}>
                      <td class="py-1.5">
                        <span class="ltr inline-block">{c.hi > 50 ? `${c.lo}+` : `${c.lo}–${c.hi}`}</span>
                      </td>
                      <td>{c.n}</td>
                      <td>{f2(c.predicted)}</td>
                      <td>{f2(c.actual)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {r && !r.pending && (
        <Card title="قدام توقعات FPL الرسمية (ep_next)">
          {r.vsFpl?.length ? (
            <>
              {(() => {
                const wins = r.vsFpl.filter((x) => x.ours.mae <= x.fpl.mae).length;
                const topWins = r.vsFpl.filter((x) => x.ours.top20 >= x.fpl.top20).length;
                return (
                  <Note kind={wins * 2 >= r.vsFpl.length ? 'ok' : 'warn'}>
                    غلطنا كان أقل من FPL في <b>{wins}</b> من {r.vsFpl.length} جولة، وأحسن 20 لاعب اخترناهم جابوا نقط أكتر من بتوعهم في <b>{topWins}</b> من {r.vsFpl.length}.
                  </Note>
                );
              })()}
              <table class="mt-3 w-full text-center text-sm">
                <thead class="text-xs text-mute">
                  <tr>
                    <th class="py-1 text-start font-normal">الجولة</th>
                    <th class="font-normal">الغلط: احنا / FPL</th>
                    <th class="font-normal">أحسن 20: احنا / FPL</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  {r.vsFpl.map((x) => (
                    <tr key={x.gw}>
                      <td class="py-2 text-start">{x.gw}</td>
                      <td>
                        <b class={x.ours.mae <= x.fpl.mae ? 'text-brand' : ''}>{f2(x.ours.mae)}</b> / <b class={x.fpl.mae < x.ours.mae ? 'text-brand' : ''}>{f2(x.fpl.mae)}</b>
                      </td>
                      <td>
                        <b class={x.ours.top20 >= x.fpl.top20 ? 'text-brand' : ''}>{x.ours.top20.toFixed(1)}</b> / <b class={x.fpl.top20 > x.ours.top20 ? 'text-brand' : ''}>{x.fpl.top20.toFixed(1)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p class="mt-2 text-xs text-mute">الغلط: الأقل أحسن. أحسن 20: متوسط النقط الحقيقية لأعلى 20 لاعب في التوقع، والأعلى أحسن.</p>
            </>
          ) : (
            <p class="text-sm text-mute">بنحفظ توقعات FPL وتوقعاتنا قبل كل ديدلاين من الجولة 15. المقارنة هتظهر هنا بعد ما الجولة 15 تخلص.</p>
          )}
        </Card>
      )}
    </main>
  );
}
