import { useEffect, useState } from 'preact/hooks';
import { cachedGet, type Cached } from '../api';
import type { StatusView } from '../types';
import type { ComponentChildren } from 'preact';
import { ago, cairo, Card, ErrorBox, Icon, Page, PageHeader, Skeleton, Updated } from '../ui';
import { APP_VERSION } from '../version';

const JOB_AR: Record<string, string> = {
  deliver: 'إرسال الإشعارات',
  bootstrap: 'بيانات اللاعبين (bootstrap)',
  teams: 'بيانات الفريق',
  eventStatus: 'حالة الجولة',
  fixtures: 'الماتشات',
  deadline: 'تذكير الديدلاين',
  report: 'تقرير الجولة',
  allPlayers: 'كل اللاعبين',
  history: 'تاريخ اللاعبين',
  model: 'حساب الموديل',
  plan: 'حساب الخطة',
  rivals: 'فرق المنافسين',
  live: 'النقط لايف',
  matchday: 'يوم الماتشات',
  odds: 'الأودز',
};

function Row(p: { label: string; children: ComponentChildren; tone?: 'ok' | 'bad' | 'warn' }) {
  const c = p.tone === 'ok' ? 'text-brand' : p.tone === 'bad' ? 'text-bad' : p.tone === 'warn' ? 'text-warn' : '';
  return (
    <div class="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm">
      <span class="shrink-0 text-mute">{p.label}</span>
      <span class={`flex items-center gap-1.5 text-end font-semibold ${c}`}>
        {p.tone && <span class={`h-2 w-2 shrink-0 rounded-full ${p.tone === 'ok' ? 'bg-brand' : p.tone === 'bad' ? 'bg-bad' : 'bg-warn'}`} />}
        {p.children}
      </span>
    </div>
  );
}

function Rows(p: { children: ComponentChildren }) {
  return <div class="divide-y divide-line border-t border-line">{p.children}</div>;
}

export function Status() {
  const [res, setRes] = useState<Cached<StatusView> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const load = () =>
      cachedGet<StatusView>('/api/status')
        .then(setRes)
        .catch(() => setErr('حصلت مشكلة في تحميل حالة النظام'));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!res)
    return (
      <Page>
        <PageHeader title="حالة النظام" back />
        {err ? <ErrorBox>{err}</ErrorBox> : <Skeleton h="h-64" />}
      </Page>
    );

  const s = res.data;
  const lt = s.engine.lastTick;
  const engineOk = !!lt && s.now - lt.at < 45 * 60_000 && s.errors.consecutiveFailures < 3;
  const fplOk = !s.fpl.downSince;
  const es = s.fpl.eventStatus;
  const reminders = Object.entries(s.engine.reminders).filter(([k]) => !k.endsWith(':tries'));

  const pushOk = s.push.subscribed && (!s.push.deviceLastPush || s.push.deviceLastPush.status < 300);
  const allOk = engineOk && fplOk && pushOk;
  return (
    <Page>
      <PageHeader title="حالة النظام" sub={allOk ? 'كله شغال تمام' : 'في حاجة محتاجة نظرة'} back />

      <div class="grid grid-cols-3 gap-2 text-center text-sm">
        {(
          [
            ['المحرك', engineOk, 'server'],
            ['FPL', fplOk, 'zap'],
            ['الإشعارات', pushOk, 'bell'],
          ] as const
        ).map(([l, ok, icon]) => (
          <div key={l} class={`card rounded-2xl border p-3 ${ok ? 'border-brand/25 bg-brand/8' : 'border-warn/30 bg-warn/8'}`}>
            <span class={`mx-auto grid h-10 w-10 place-items-center rounded-full ${ok ? 'bg-brand/15 text-brand' : 'bg-warn/15 text-warn'}`}>
              <Icon name={icon} class="h-5 w-5" stroke={2} />
            </span>
            <div class="mt-1.5 font-semibold">{l}</div>
            <div class={`text-xs ${ok ? 'text-brand' : 'text-warn'}`}>{ok ? 'شغال' : 'محتاج نظرة'}</div>
          </div>
        ))}
      </div>

      <Card title="المحرك" flush>
        <Rows>
          <Row label="آخر تشغيلة فيها شغل" tone={lt?.ok ? 'ok' : 'bad'}>
            {lt ? `${JOB_AR[lt.job ?? ''] ?? lt.job} · ${ago(lt.at, s.now)}` : 'لسه'}
          </Row>
          <Row label="الصحيان الجاي">{cairo(s.engine.nextWake, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</Row>
          <Row label="الديدلاين الجاي">{s.engine.nextDeadline ? `الجولة ${s.engine.nextDeadline.gw} · ${cairo(s.engine.nextDeadline.at)}` : '-'}</Row>
          <Row label="التذكيرات اللي اتبعتت">{reminders.length ? reminders.map(([k]) => k.replace('deadline24:', '24س ج').replace('deadline2:', 'ساعتين ج')).join('، ') : 'لسه'}</Row>
          <Row label="آخر تقرير جولة">{s.engine.reportedGw ? `الجولة ${s.engine.reportedGw}` : 'لسه'}</Row>
          <Row label="لاعبين متابَعين">{s.counts.trackedPlayers}</Row>
        </Rows>
      </Card>

      <Card title="الإشعارات" flush>
        <Rows>
          <Row label="الجهاز ده" tone={s.push.subscribed ? 'ok' : 'warn'}>
            {s.push.subscribed ? 'مشترك' : 'مش مشترك'}
          </Row>
          <Row label="آخر إشعار للجهاز ده" tone={s.push.deviceLastPush ? (s.push.deviceLastPush.status < 300 ? 'ok' : 'bad') : undefined}>
            {s.push.deviceLastPush ? `${ago(s.push.deviceLastPush.at, s.now)} · ${s.push.deviceLastPush.status}` : 'لسه'}
          </Row>
          <Row label="آخر إشعار في النظام">{s.push.lastPush ? `${ago(s.push.lastPush.at, s.now)} · ${s.push.lastPush.ok ? 'وصل' : `فشل ${s.push.lastPush.status}`}` : 'لسه'}</Row>
          <Row label="في الانتظار">{s.counts.outbox}</Row>
          <Row label="ساعات الهدوء دلوقتي">{s.quietNow ? 'آه' : 'لأ'}</Row>
        </Rows>
      </Card>

      <Card title="FPL" flush>
        <Rows>
          <Row label="آخر رد ناجح" tone={fplOk ? 'ok' : 'bad'}>
            {ago(s.fpl.okAt, s.now)}
          </Row>
          {s.fpl.downSince && (
            <Row label="مش بيرد من" tone="bad">
              {ago(s.fpl.downSince, s.now)}
            </Row>
          )}
          {es && (
            <Row label={`الجولة ${es.status[0]?.event ?? '-'}`}>
              البونص {es.status.every((x) => x.bonus_added) ? 'اتضاف' : 'لسه'} · الدوريات {es.leagues === 'Updated' ? 'اتحدّثت' : es.leagues || 'لسه'}
            </Row>
          )}
        </Rows>
      </Card>

      <Card title="آخر خطأ">
        {s.errors.lastError ? (
          <div class="text-sm">
            <div class="ltr text-start font-semibold text-bad">{s.errors.lastError.message}</div>
            <div class="mt-1 text-xs text-mute">
              {JOB_AR[s.errors.lastError.job] ?? s.errors.lastError.job} · {ago(s.errors.lastError.at, s.now)} · مرات فشل متتالية: {s.errors.consecutiveFailures}
            </div>
          </div>
        ) : (
          <p class="flex items-center gap-2 text-sm text-mute">
            <Icon name="check" class="h-4 w-4 text-brand" stroke={2.4} />
            مفيش أخطاء
          </p>
        )}
      </Card>

      <Card title="آخر التشغيلات" flush>
        <ul class="divide-y divide-line border-t border-line text-xs">
          {s.engine.runs.map((r, i) => (
            <li key={i} class="flex items-start gap-2.5 px-4 py-2.5">
              <span class={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${r.ok ? 'bg-brand/15 text-brand' : 'bg-bad/15 text-bad'}`}>
                <Icon name={r.ok ? 'check' : 'x'} class="h-3 w-3" stroke={3} />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex justify-between gap-2">
                  <span class={`font-semibold ${r.ok ? 'text-ink' : 'text-bad'}`}>{JOB_AR[r.job] ?? r.job}</span>
                  <span class="shrink-0 text-mute">{cairo(r.at, { hour: 'numeric', minute: '2-digit' })}</span>
                </div>
                <div class="ltr mt-0.5 truncate text-start text-mute">{r.note}</div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <p class="text-center text-xs text-faint">
        السيرفر <span class="ltr">{s.version}</span> · الواجهة <span class="ltr">{APP_VERSION}</span>
      </p>
      <Updated at={res.at} offline={res.offline} />
    </Page>
  );
}
