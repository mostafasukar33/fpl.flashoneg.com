import { useEffect, useRef, useState } from 'preact/hooks';
import { money, NOTIF_TYPES, POS_AR, type DeviceSettings, type PlayerSlim } from '@fpl/core';
import { api, ApiError, cachedGet, peekCache, saveTeam, setToken } from '../api';
import { disablePush, enablePush, hasSubscription, pushState } from '../push';
import { navigate } from '../router';
import type { SettingsView, TeamView } from '../types';
import { Badge, Btn, Card, ErrorBox, Help, Icon, Money, Name, Note, Page, PageHeader, Row, IconTile, Segmented, Skeleton, SubHead, TeamTag, Toggle, type IconName } from '../ui';
import { APP_VERSION } from '../version';
import { getTheme, setTheme, type ThemeMode } from '../theme';

interface Lite {
  id: number;
  web_name: string;
  team: number;
  element_type: number;
  now_cost: number;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Watchlist(p: { ids: number[]; known: Record<number, Lite | PlayerSlim>; teams: Record<string, string>; onChange: (ids: number[]) => void; empty?: string; max?: number }) {
  const [all, setAll] = useState<Lite[] | null>(null);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  async function loadAll() {
    if (all || loading) return;
    setLoading(true);
    try {
      const b = await api<{ elements: Lite[]; teams: { id: number; short_name: string }[] }>('GET', '/api/fpl/bootstrap-static/');
      setAll(b.elements.map((e) => ({ id: e.id, web_name: e.web_name, team: e.team, element_type: e.element_type, now_cost: e.now_cost })));
    } catch {
      setErr('حصلت مشكلة في تحميل قايمة اللاعبين');
    } finally {
      setLoading(false);
    }
  }

  const byId = (id: number) => p.known[id] ?? all?.find((x) => x.id === id);
  const results = q.trim().length >= 2 && all ? all.filter((e) => norm(e.web_name).includes(norm(q.trim())) && !p.ids.includes(e.id)).slice(0, 8) : [];

  return (
    <div>
      {p.ids.length ? (
        <ul class="mb-3 flex flex-wrap gap-2">
          {p.ids.map((id) => {
            const e = byId(id);
            return (
              <li key={id} class="flex items-center gap-1 rounded-full border border-line bg-card2 py-0.5 ps-3 pe-0.5 text-sm font-semibold">
                <Name>{e?.web_name ?? `#${id}`}</Name>
                <button aria-label="شيل" class="press grid h-8 w-8 place-items-center rounded-full text-mute" onClick={() => p.onChange(p.ids.filter((x) => x !== id))}>
                  <Icon name="x" class="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="mb-3 text-sm text-mute">{p.empty ?? 'ضيف لاعبين ناوي تشتريهم: هيوصلك لو سعرهم هيزيد أو حالتهم اتغيرت.'}</p>
      )}
      <div class="relative">
      <Icon name="search" class="pointer-events-none absolute start-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-mute" />
      <input
        dir="auto"
        placeholder="دوّر على لاعب (بالإنجليزي)"
        value={q}
        onFocus={loadAll}
        disabled={p.max !== undefined && p.ids.length >= p.max}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
        class="min-h-11 w-full rounded-xl border border-line bg-card2 ps-9 pe-3 outline-none focus:border-brand disabled:opacity-50"
      />
      </div>
      {loading && <p class="mt-2 text-xs text-mute">بيحمّل قايمة اللاعبين…</p>}
      {err && <ErrorBox>{err}</ErrorBox>}
      {results.length > 0 && (
        <ul class="fade-in mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {results.map((e) => (
            <li key={e.id}>
              <button
                class="row-press flex min-h-12 w-full items-center justify-between gap-2 px-3 text-start text-sm"
                onClick={() => {
                  p.onChange([...p.ids, e.id]);
                  setQ('');
                }}
              >
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate font-semibold">
                    <Name>{e.web_name}</Name>
                  </span>
                  <TeamTag>{p.teams[e.team] ?? ''}</TeamTag>
                  <span class="text-xs text-mute">{POS_AR[e.element_type]}</span>
                </span>
                <span class="flex shrink-0 items-center gap-1.5 text-mute">
                  <Money v={e.now_cost} />
                  <span class="grid h-7 w-7 place-items-center rounded-full bg-brand/12 text-brand">
                    <Icon name="plus" class="h-4 w-4" stroke={2.4} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const THEMES: { v: ThemeMode; label: string; icon: IconName }[] = [
  { v: 'light', label: 'نهاري', icon: 'sun' },
  { v: 'dark', label: 'ليلي', icon: 'moon' },
  { v: 'auto', label: 'زي الموبايل', icon: 'phone' },
];

function ThemePicker() {
  const [mode, setMode] = useState<ThemeMode>(getTheme());
  return (
    <Card title="المظهر">
      <Segmented
        value={mode}
        onChange={(v) => {
          setTheme(v);
          setMode(v);
        }}
        options={THEMES.map((t) => ({
          value: t.v,
          label: (
            <span class="flex flex-col items-center gap-1 py-1">
              <Icon name={t.icon} class="h-5 w-5" />
              {t.label}
            </span>
          ),
        }))}
      />
    </Card>
  );
}

export function Settings() {
  const [s, setS] = useState<DeviceSettings | null>(null);
  const [team, setTeam] = useState<TeamView | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [saved, setSaved] = useState('');
  const [err, setErr] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const [testMsg, setTestMsg] = useState('');
  const [teamInput, setTeamInput] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    peekCache<SettingsView>('/api/settings').then((c) => c && setS((x) => x ?? c.data.settings));
    cachedGet<SettingsView>('/api/settings')
      .then((r) => {
        setS(r.data.settings);
        setSubscribed(r.data.subscribed);
        setTeamInput(String(r.data.settings.teamId ?? ''));
      })
      .catch(() => setErr('حصلت مشكلة في تحميل الإعدادات'));
    cachedGet<TeamView>('/api/team').then((r) => !r.data.pending && setTeam(r.data)).catch(() => {});
    hasSubscription().then((h) => h && setSubscribed(true));
  }, []);

  function update(patch: Partial<DeviceSettings>, debounce = 0) {
    if (!s) return;
    const next = { ...s, ...patch };
    setS(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const r = await api<{ settings: DeviceSettings }>('PUT', '/api/settings', { settings: patch });
        setS(r.settings);
        setSaved('اتحفظ');
        setTimeout(() => setSaved(''), 1500);
      } catch {
        setErr('التغيير مااتحفظش، جرّب تاني');
      }
    }, debounce);
  }

  async function togglePush(on: boolean) {
    setPushBusy(true);
    setErr('');
    try {
      if (on) await enablePush();
      else await disablePush();
      setSubscribed(on);
    } catch (e) {
      const m = (e as Error).message;
      setErr(m === 'denied' ? 'الإذن مرفوض: افتح إعدادات الأيفون ← الإشعارات ← FPL Pro' : `مقدرتش: ${m}`);
    } finally {
      setPushBusy(false);
    }
  }

  async function testPush() {
    setTestMsg('بيتبعت…');
    try {
      await api('POST', '/api/test-push', {});
      setTestMsg('اتبعت، المفروض يوصلك خلال ثواني');
    } catch (e) {
      const code = e instanceof ApiError ? e.body?.error : '';
      setTestMsg(code === 'rate_limited' ? 'جرّبت كتير: استنى 10 دقايق' : code === 'not_subscribed' ? 'شغّل الإشعارات الأول' : `الإشعار مااتبعتش (${e instanceof ApiError ? e.body?.status ?? e.status : ''})`);
    }
  }

  async function forget() {
    if (!confirm('هتمسح الجهاز ده من الأبلكيشن (الإعدادات والإشعارات). متأكد؟')) return;
    await disablePush().catch(() => {});
    await api('DELETE', '/api/device').catch(() => {});
    setToken(null);
    saveTeam(null);
    navigate('/onboarding', true);
  }

  if (!s)
    return (
      <Page>
        <PageHeader title="الإعدادات" back />
        <ThemePicker />
        {err ? <ErrorBox>{err}</ErrorBox> : <Skeleton h="h-64" />}
      </Page>
    );

  const ps = pushState();
  const ft = team?.team.freeTransfers;
  const known: Record<number, PlayerSlim> = Object.fromEntries((team?.watchlist ?? []).map((p) => [p.id, p]));

  return (
    <Page>
      <PageHeader
        title="الإعدادات"
        back
        actions={
          saved ? (
            <Badge tone="brand" class="fade-in">
              <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />
              {saved}
            </Badge>
          ) : undefined
        }
      />
      {err && <ErrorBox>{err}</ErrorBox>}

      <ThemePicker />

      <Card title="الإشعارات على الجهاز ده">
        {ps === 'needs-install' ? (
          <Note kind="warn">
            على الأيفون: نزّل الأبلكيشن على الشاشة الرئيسية وافتحه من الأيقونة عشان تشغّل الإشعارات.{' '}
            <button type="button" onClick={() => navigate('/install')} class="font-semibold text-brand underline underline-offset-2">
              الشرح بالصور
            </button>
          </Note>
        ) : ps === 'unsupported' ? (
          <Note kind="warn">المتصفح ده مش بيدعم الإشعارات.</Note>
        ) : (
          <Toggle checked={subscribed} disabled={pushBusy} onChange={togglePush} label="الإشعارات" hint={subscribed ? 'شغالة على الجهاز ده' : ps === 'denied' ? 'الإذن مرفوض من إعدادات الجهاز' : 'مقفولة'} />
        )}
        <Btn kind="ghost" icon="bell" class="mt-2 w-full" disabled={!subscribed} onClick={testPush}>
          تجربة إشعار
        </Btn>
        {testMsg && <p class="mt-2 text-center text-sm text-mute">{testMsg}</p>}
      </Card>

      <Card title="أنواع الإشعارات">
        <div class="divide-y divide-line">
          {NOTIF_TYPES.map((t) => (
            <Toggle key={t.key} checked={s.notify[t.key]} onChange={(v) => update({ notify: { ...s.notify, [t.key]: v } })} label={t.label} hint={t.hint} />
          ))}
        </div>
      </Card>

      <Card title="ساعات الهدوء">
        <Toggle checked={s.quiet.enabled} onChange={(v) => update({ quiet: { ...s.quiet, enabled: v } })} label="مفيش إشعارات في الوقت ده" hint="بتوقيت القاهرة. تذكيرات الديدلاين بس هي اللي بتعدّيها، والباقي بيوصل لما تخلص." />
        <div class={`mt-2 grid grid-cols-2 gap-3 ${s.quiet.enabled ? '' : 'opacity-50'}`}>
          {(['start', 'end'] as const).map((k) => (
            <label key={k} class="text-sm text-mute">
              {k === 'start' ? 'من' : 'لحد'}
              <input
                type="time"
                dir="ltr"
                value={s.quiet[k]}
                disabled={!s.quiet.enabled}
                onInput={(e) => update({ quiet: { ...s.quiet, [k]: (e.target as HTMLInputElement).value } }, 600)}
                class="mt-1 min-h-11 w-full rounded-xl border border-line bg-card2 px-3 text-center font-semibold text-ink"
              />
            </label>
          ))}
        </div>
      </Card>

      <Card title="الدوريات اللي بتابعها">
        {team?.team.leagues.length ? (
          <div class="divide-y divide-line">
            {team.team.leagues.map((l) => (
              <Toggle
                key={l.id}
                checked={s.leagues.includes(l.id)}
                onChange={(v) => update({ leagues: v ? [...s.leagues, l.id] : s.leagues.filter((x) => x !== l.id) })}
                label={<bdi>{l.name}</bdi>}
                hint={`مركزك ${l.rank ?? '-'} من ${l.size ?? '-'}`}
              />
            ))}
          </div>
        ) : (
          <p class="text-sm text-mute">الدوريات الخاصة بتاعتك هتظهر هنا أول ما بيانات فريقك تيجي.</p>
        )}
      </Card>

      <Card title="قايمة المتابعة (Watchlist)">
        <Watchlist ids={s.watchlist} known={known} teams={team?.teams ?? {}} onChange={(ids) => update({ watchlist: ids })} />
      </Card>

      <Card title="المساعد (الخطة)">
        <p class="mb-2 text-sm text-mute">قد إيه تحب المساعد يخاطر في التبديلات؟</p>
        <Segmented
          value={s.plan.risk}
          onChange={(k) => update({ plan: { ...s.plan, risk: k } })}
          options={[
            { value: 'safe', label: 'آمن' },
            { value: 'balanced', label: 'متوازن' },
            { value: 'bold', label: 'جريء' },
          ]}
        />
        <Help label="الفرق بينهم إيه؟">
          <p>المساعد بيقترح -4 لو مكسبها على 6 جولات أكبر من 4 نقط + هامش: آمن 3، ومتوازن 0.75، وجريء 0.5. والآمن كمان بيبعد عن اللاعبين اللي مش مضمون يلعبوا.</p>
        </Help>

        <div class="mt-4 flex items-center justify-between gap-2 border-t border-line pt-4">
          <span class="font-semibold">فلوس تفضل في البنك</span>
          <span class="flex items-center gap-1 rounded-xl border border-line bg-card2 p-1">
            <button aria-label="أقل" class="press grid h-10 w-10 place-items-center rounded-lg bg-card" onClick={() => update({ plan: { ...s.plan, reserve: Math.max(0, s.plan.reserve - 5) } }, 600)}>
              <Icon name="minus" class="h-4 w-4" stroke={2.4} />
            </button>
            <span class="w-14 text-center font-bold">
              <Money v={s.plan.reserve} />
            </span>
            <button aria-label="أكتر" class="press grid h-10 w-10 place-items-center rounded-lg bg-card" onClick={() => update({ plan: { ...s.plan, reserve: Math.min(100, s.plan.reserve + 5) } }, 600)}>
              <Icon name="plus" class="h-4 w-4" stroke={2.4} />
            </button>
          </span>
        </div>

        <SubHead class="mt-5 mb-2">
          <span class="inline-flex items-center gap-1.5 text-sm text-ink">
            <Icon name="shield" class="h-4 w-4 text-info" />
            متبيعش دول
          </span>
        </SubHead>
        <Watchlist ids={s.plan.locked} known={known} teams={team?.teams ?? {}} max={15} empty="لاعبين مش عايز المساعد يقترح تبيعهم." onChange={(ids) => update({ plan: { ...s.plan, locked: ids } })} />
        <SubHead class="mt-5 mb-2">
          <span class="inline-flex items-center gap-1.5 text-sm text-ink">
            <Icon name="ban" class="h-4 w-4 text-bad" />
            متشتريش دول
          </span>
        </SubHead>
        <Watchlist ids={s.plan.banned} known={known} teams={team?.teams ?? {}} max={15} empty="لاعبين مش عايزهم في أي اقتراح." onChange={(ids) => update({ plan: { ...s.plan, banned: ids } })} />
      </Card>

      <Card title="التبديلات المجانية">
        {ft ? (
          <>
            <p class="mb-2 text-sm text-mute">
              المحسوب من سجلّك للجولة {ft.forEvent}: <b class="text-ink">{ft.computed}</b>. لو الرقم في تطبيق FPL مختلف، اختار الصح:
            </p>
            <div class="grid grid-cols-6 gap-2">
              {[0, 1, 2, 3, 4, 5].map((n) => {
                const on = (s.ftOverride?.event === ft.forEvent ? s.ftOverride.value : null) === n;
                return (
                  <button key={n} onClick={() => update({ ftOverride: { event: ft.forEvent, value: n } })} class={`press min-h-12 rounded-xl border text-lg font-bold ${on ? 'border-brand bg-brand text-onbrand' : 'border-line bg-card2'}`}>
                    {n}
                  </button>
                );
              })}
            </div>
            {s.ftOverride && (
              <Btn kind="ghost" icon="refresh" class="mt-3 w-full" onClick={() => update({ ftOverride: null })}>
                رجّع للمحسوب
              </Btn>
            )}
          </>
        ) : (
          <p class="text-sm text-mute">هتظهر أول ما بيانات فريقك تيجي.</p>
        )}
      </Card>

      <Card title="الفريق">
        <div class="flex gap-2">
          <input
            inputMode="numeric"
            dir="ltr"
            value={teamInput}
            onInput={(e) => setTeamInput((e.target as HTMLInputElement).value)}
            class="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-card2 px-3 text-center text-lg font-semibold outline-none focus:border-brand"
          />
          <Btn
            kind="ghost"
            disabled={Number(teamInput) === s.teamId || !/^\d{1,9}$/.test(teamInput)}
            onClick={() => {
              const id = Number(teamInput);
              saveTeam(id);
              update({ teamId: id, leagues: [] });
            }}
          >
            غيّر
          </Btn>
        </div>
        <p class="mt-2 text-xs text-mute">بعد التغيير البيانات بتتحدّث خلال دقيقة.</p>
      </Card>

      <ul class="card divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        <li>
          <Row onClick={() => navigate('/model')} icon={<IconTile icon="target" tone="cyan" />} title={<span class="font-semibold">الموديل دقيق قد إيه؟</span>} chevron />
        </li>
        <li>
          <Row onClick={() => navigate('/status')} icon={<IconTile icon="server" />} title={<span class="font-semibold">حالة النظام</span>} chevron />
        </li>
        <li>
          <Row onClick={forget} icon={<IconTile icon="trash" tone="bad" />} title={<span class="font-semibold text-bad">امسح الجهاز ده</span>} sub="الإعدادات والإشعارات على الجهاز ده" />
        </li>
      </ul>
      <p class="text-center text-xs text-faint">
        نسخة <span class="ltr">{APP_VERSION}</span>
      </p>
    </Page>
  );
}
