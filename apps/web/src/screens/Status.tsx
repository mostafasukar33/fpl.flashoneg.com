import { useEffect, useState } from 'preact/hooks';
import { cachedGet, type Cached } from '../api';
import type { StatusView } from '../types';
import { ago, cairo, Card, ErrorBox, Skeleton, Updated } from '../ui';
import { APP_VERSION } from '../version';

const JOB_AR: Record<string, string> = {
  deliver: 'إرسال الإشعارات',
  bootstrap: 'بيانات اللعيبة (bootstrap)',
  teams: 'بيانات الفريق',
  eventStatus: 'حالة الجولة',
  fixtures: 'الماتشات',
  deadline: 'تذكير الديدلاين',
  report: 'تقرير الجولة',
};

function Row(p: { label: string; children: preact.ComponentChildren; tone?: 'ok' | 'bad' | 'warn' }) {
  const c = p.tone === 'ok' ? 'text-brand' : p.tone === 'bad' ? 'text-bad' : p.tone === 'warn' ? 'text-warn' : '';
  return (
    <div class="flex items-start justify-between gap-3 py-2 text-sm">
      <span class="text-mute">{p.label}</span>
      <span class={`text-end ${c}`}>{p.children}</span>
    </div>
  );
}

export function Status() {
  const [res, setRes] = useState<Cached<StatusView> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const load = () =>
      cachedGet<StatusView>('/api/status')
        .then(setRes)
        .catch(() => setErr('مش قادر أجيب حالة النظام'));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!res)
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">حالة النظام</h1>
        {err ? <ErrorBox>{err}</ErrorBox> : <Skeleton h="h-64" />}
      </main>
    );

  const s = res.data;
  const lt = s.engine.lastTick;
  const engineOk = !!lt && s.now - lt.at < 45 * 60_000 && s.errors.consecutiveFailures < 3;
  const fplOk = !s.fpl.downSince;
  const es = s.fpl.eventStatus;
  const reminders = Object.entries(s.engine.reminders).filter(([k]) => !k.endsWith(':tries'));

  return (
    <main class="pt-safe space-y-3 px-4">
      <h1 class="mt-2 text-lg font-bold">حالة النظام</h1>

      <div class="grid grid-cols-3 gap-2 text-center text-sm">
        {[
          ['المحرك', engineOk],
          ['FPL', fplOk],
          ['الإشعارات', s.push.subscribed && (!s.push.deviceLastPush || s.push.deviceLastPush.status < 300)],
        ].map(([l, ok]) => (
          <div key={String(l)} class={`rounded-2xl border p-3 ${ok ? 'border-brand/30 bg-brand/10' : 'border-warn/30 bg-warn/10'}`}>
            <div class="text-xl">{ok ? '✅' : '⚠️'}</div>
            <div class="mt-1">{l}</div>
          </div>
        ))}
      </div>

      <Card title="المحرك">
        <div class="divide-y divide-line">
          <Row label="آخر تشغيلة فيها شغل" tone={lt?.ok ? 'ok' : 'bad'}>
            {lt ? `${JOB_AR[lt.job ?? ''] ?? lt.job} · ${ago(lt.at, s.now)}` : 'لسه'}
          </Row>
          <Row label="الصحيان الجاي">{cairo(s.engine.nextWake, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</Row>
          <Row label="الديدلاين الجاي">{s.engine.nextDeadline ? `الجولة ${s.engine.nextDeadline.gw} · ${cairo(s.engine.nextDeadline.at)}` : '-'}</Row>
          <Row label="التذكيرات اللي اتبعتت">{reminders.length ? reminders.map(([k]) => k.replace('deadline24:', '24س ج').replace('deadline2:', 'ساعتين ج')).join('، ') : 'لسه'}</Row>
          <Row label="آخر تقرير جولة">{s.engine.reportedGw ? `الجولة ${s.engine.reportedGw}` : 'لسه'}</Row>
          <Row label="لعيبة متابَعين">{s.counts.trackedPlayers}</Row>
        </div>
      </Card>

      <Card title="الإشعارات">
        <div class="divide-y divide-line">
          <Row label="الجهاز ده" tone={s.push.subscribed ? 'ok' : 'warn'}>
            {s.push.subscribed ? 'مشترك' : 'مش مشترك'}
          </Row>
          <Row label="آخر إشعار للجهاز ده" tone={s.push.deviceLastPush ? (s.push.deviceLastPush.status < 300 ? 'ok' : 'bad') : undefined}>
            {s.push.deviceLastPush ? `${ago(s.push.deviceLastPush.at, s.now)} · ${s.push.deviceLastPush.status}` : 'لسه'}
          </Row>
          <Row label="آخر إشعار في النظام">{s.push.lastPush ? `${ago(s.push.lastPush.at, s.now)} · ${s.push.lastPush.ok ? 'وصل' : `فشل ${s.push.lastPush.status}`}` : 'لسه'}</Row>
          <Row label="في الانتظار">{s.counts.outbox}</Row>
          <Row label="ساعات الهدوء دلوقتي">{s.quietNow ? 'آه' : 'لأ'}</Row>
        </div>
      </Card>

      <Card title="FPL">
        <div class="divide-y divide-line">
          <Row label="آخر رد ناجح" tone={fplOk ? 'ok' : 'bad'}>
            {ago(s.fpl.okAt, s.now)}
          </Row>
          {s.fpl.downSince && <Row label="مش بيرد من" tone="bad">{ago(s.fpl.downSince, s.now)}</Row>}
          {es && (
            <Row label={`الجولة ${es.status[0]?.event ?? '-'}`}>
              البونص {es.status.every((x) => x.bonus_added) ? 'اتضاف' : 'لسه'} · الدوريات {es.leagues === 'Updated' ? 'اتحدّثت' : es.leagues || 'لسه'}
            </Row>
          )}
        </div>
      </Card>

      <Card title="آخر خطأ">
        {s.errors.lastError ? (
          <div class="text-sm">
            <div class="text-bad">{s.errors.lastError.message}</div>
            <div class="mt-1 text-xs text-mute">
              {JOB_AR[s.errors.lastError.job] ?? s.errors.lastError.job} · {ago(s.errors.lastError.at, s.now)} · فشل ورا بعض: {s.errors.consecutiveFailures}
            </div>
          </div>
        ) : (
          <p class="text-sm text-mute">مفيش أخطاء ✅</p>
        )}
      </Card>

      <Card title="آخر التشغيلات">
        <ul class="divide-y divide-line text-xs">
          {s.engine.runs.map((r, i) => (
            <li key={i} class="py-2">
              <div class="flex justify-between">
                <span class={r.ok ? '' : 'text-bad'}>
                  {r.ok ? '✓' : '✗'} {JOB_AR[r.job] ?? r.job}
                </span>
                <span class="text-mute">{cairo(r.at, { hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              <div class="ltr mt-0.5 truncate text-start text-mute">{r.note}</div>
            </li>
          ))}
        </ul>
      </Card>

      <p class="text-center text-xs text-mute">
        السيرفر <span class="ltr">{s.version}</span> · الواجهة <span class="ltr">{APP_VERSION}</span>
      </p>
      <Updated at={res.at} offline={res.offline} />
    </main>
  );
}
