import { useEffect, useRef, useState } from 'preact/hooks';
import { money, NOTIF_TYPES, POS_AR, type DeviceSettings, type PlayerSlim } from '@fpl/core';
import { api, ApiError, cachedGet, peekCache, saveTeam, setToken } from '../api';
import { disablePush, enablePush, hasSubscription, pushState } from '../push';
import { navigate } from '../router';
import type { SettingsView, TeamView } from '../types';
import { Btn, Card, ErrorBox, Name, Note, Skeleton, Toggle } from '../ui';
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
      setErr('مش قادر أحمّل قايمة اللعيبة دلوقتي');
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
              <li key={id} class="flex items-center gap-1 rounded-full bg-card2 py-1 ps-3 pe-1 text-sm">
                <Name>{e?.web_name ?? `#${id}`}</Name>
                <button aria-label="شيل" class="grid h-8 w-8 place-items-center rounded-full text-mute" onClick={() => p.onChange(p.ids.filter((x) => x !== id))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="mb-3 text-sm text-mute">{p.empty ?? 'ضيف لعيبة ناوي تشتريهم: هيوصلك لو سعرهم هيعلى أو حالتهم اتغيرت.'}</p>
      )}
      <input
        dir="auto"
        placeholder="دوّر على لاعب (بالإنجليزي)"
        value={q}
        onFocus={loadAll}
        disabled={p.max !== undefined && p.ids.length >= p.max}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
        class="min-h-11 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-brand"
      />
      {loading && <p class="mt-2 text-xs text-mute">بيحمّل قايمة اللعيبة…</p>}
      {err && <ErrorBox>{err}</ErrorBox>}
      {results.length > 0 && (
        <ul class="mt-2 divide-y divide-line rounded-xl border border-line">
          {results.map((e) => (
            <li key={e.id}>
              <button
                class="flex min-h-11 w-full items-center justify-between px-3 text-start text-sm"
                onClick={() => {
                  p.onChange([...p.ids, e.id]);
                  setQ('');
                }}
              >
                <span>
                  <Name>{e.web_name}</Name> <span class="text-xs text-mute">{p.teams[e.team]} · {POS_AR[e.element_type]}</span>
                </span>
                <span class="text-mute">{money(e.now_cost)} +</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const THEMES: { v: ThemeMode; label: string; icon: string }[] = [
  { v: 'light', label: 'نهاري', icon: '☀️' },
  { v: 'dark', label: 'ليلي', icon: '🌙' },
  { v: 'auto', label: 'زي الموبايل', icon: '📱' },
];

function ThemePicker() {
  const [mode, setMode] = useState<ThemeMode>(getTheme());
  return (
    <Card title="المظهر">
      <div role="radiogroup" class="grid grid-cols-3 gap-2">
        {THEMES.map((t) => (
          <button
            key={t.v}
            type="button"
            role="radio"
            aria-checked={mode === t.v}
            onClick={() => {
              setTheme(t.v);
              setMode(t.v);
            }}
            class={`flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl border text-sm font-semibold transition ${mode === t.v ? 'border-brand bg-brand/10 text-brand' : 'border-line bg-card2 text-ink'}`}
          >
            <span aria-hidden class="text-xl leading-none">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>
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
      .catch(() => setErr('مش قادر أجيب الإعدادات'));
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
        setSaved('اتحفظ ✓');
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
      setTestMsg('اتبعت ✅ المفروض يوصلك خلال ثواني');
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
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">الإعدادات</h1>
        <ThemePicker />
        {err ? <ErrorBox>{err}</ErrorBox> : <Skeleton h="h-64" />}
      </main>
    );

  const ps = pushState();
  const ft = team?.team.freeTransfers;
  const known: Record<number, PlayerSlim> = Object.fromEntries((team?.watchlist ?? []).map((p) => [p.id, p]));

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-center justify-between">
        <h1 class="text-lg font-bold">الإعدادات</h1>
        <span class="text-sm text-brand">{saved}</span>
      </header>
      {err && <ErrorBox>{err}</ErrorBox>}

      <ThemePicker />

      <Card title="الإشعارات على الجهاز ده">
        {ps === 'needs-install' ? (
          <Note kind="warn">
            على الأيفون: نزّل الأبلكيشن على الشاشة الرئيسية وافتحه من الأيقونة عشان تشغّل الإشعارات.{' '}
            <button type="button" onClick={() => navigate('/install')} class="underline">
              الشرح بالصور
            </button>
          </Note>
        ) : ps === 'unsupported' ? (
          <Note kind="warn">المتصفح ده مش بيدعم الإشعارات.</Note>
        ) : (
          <Toggle checked={subscribed} disabled={pushBusy} onChange={togglePush} label="الإشعارات" hint={subscribed ? 'شغالة على الجهاز ده' : ps === 'denied' ? 'الإذن مرفوض من إعدادات الجهاز' : 'مقفولة'} />
        )}
        <Btn kind="ghost" class="mt-2 w-full" disabled={!subscribed} onClick={testPush}>
          🔔 تجربة إشعار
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
                class="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 text-center text-ink"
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
        <div class="grid grid-cols-3 gap-2">
          {([
            ['safe', 'آمن'],
            ['balanced', 'متوازن'],
            ['bold', 'جريء'],
          ] as const).map(([k, label]) => (
            <button key={k} onClick={() => update({ plan: { ...s.plan, risk: k } })} class={`min-h-11 rounded-xl border text-sm ${s.plan.risk === k ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card2'}`}>
              {label}
            </button>
          ))}
        </div>
        <p class="mt-1 text-xs text-mute">المساعد بيقترح -4 لو مكسبها على 6 جولات أكبر من 4 نقط + هامش: آمن 3، ومتوازن 0.75، وجريء 0.5. والآمن كمان بيبعد عن اللعيبة اللي مش مضمون يلعبوا.</p>

        <div class="mt-4 flex items-center justify-between gap-2">
          <span class="text-sm">فلوس تفضل في البنك</span>
          <span class="flex items-center gap-2">
            <button aria-label="أقل" class="h-11 w-11 rounded-xl border border-line bg-card2" onClick={() => update({ plan: { ...s.plan, reserve: Math.max(0, s.plan.reserve - 5) } }, 600)}>
              −
            </button>
            <span class="ltr w-14 text-center">{money(s.plan.reserve)}</span>
            <button aria-label="أكتر" class="h-11 w-11 rounded-xl border border-line bg-card2" onClick={() => update({ plan: { ...s.plan, reserve: Math.min(100, s.plan.reserve + 5) } }, 600)}>
              +
            </button>
          </span>
        </div>

        <h3 class="mt-4 mb-2 text-sm font-semibold">🔒 متبيعش دول</h3>
        <Watchlist ids={s.plan.locked} known={known} teams={team?.teams ?? {}} max={15} empty="لعيبة مش عايز المساعد يقترح تبيعهم." onChange={(ids) => update({ plan: { ...s.plan, locked: ids } })} />
        <h3 class="mt-4 mb-2 text-sm font-semibold">⛔ متشتريش دول</h3>
        <Watchlist ids={s.plan.banned} known={known} teams={team?.teams ?? {}} max={15} empty="لعيبة مش عايزهم في أي اقتراح." onChange={(ids) => update({ plan: { ...s.plan, banned: ids } })} />
        <button class="mt-3 min-h-11 text-sm text-brand underline" onClick={() => navigate('/model')}>
          الموديل دقيق قد إيه؟
        </button>
      </Card>

      <Card title="التبديلات المجانية">
        {ft ? (
          <>
            <p class="mb-2 text-sm text-mute">
              المحسوب من سجلّك للجولة {ft.forEvent}: <b class="text-ink">{ft.computed}</b>. لو الرقم في الأبلكيشن الرسمي مختلف، اختار الصح:
            </p>
            <div class="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4, 5].map((n) => {
                const on = (s.ftOverride?.event === ft.forEvent ? s.ftOverride.value : null) === n;
                return (
                  <button key={n} onClick={() => update({ ftOverride: { event: ft.forEvent, value: n } })} class={`min-h-11 min-w-11 rounded-xl border text-lg font-semibold ${on ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card2'}`}>
                    {n}
                  </button>
                );
              })}
            </div>
            {s.ftOverride && (
              <button class="mt-2 min-h-11 text-sm text-mute underline" onClick={() => update({ ftOverride: null })}>
                رجّع للمحسوب
              </button>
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
            class="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-center"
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

      <Card>
        <div class="flex flex-col gap-2">
          <Btn kind="ghost" onClick={() => navigate('/status')}>
            حالة النظام
          </Btn>
          <Btn kind="danger" onClick={forget}>
            امسح الجهاز ده
          </Btn>
        </div>
        <p class="mt-3 text-center text-xs text-mute">
          نسخة <span class="ltr">{APP_VERSION}</span>
        </p>
      </Card>
    </main>
  );
}
