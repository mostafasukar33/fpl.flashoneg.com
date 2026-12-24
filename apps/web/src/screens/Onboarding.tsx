import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, getSavedTeam, getToken, saveTeam, setToken, teamFromCookie } from '../api';
import { enablePush, isIOS, isStandalone, pushState } from '../push';
import { navigate } from '../router';
import { Btn, Card, Fold, ErrorBox, Icon, IconTile, Note, Page, type IconName, type Tone } from '../ui';

type Step = 'team' | 'install' | 'notify';

/** بياخد رقم أو لينك من موقع FPL ويطلّع الـ Team ID */
export function parseTeamId(input: string): number | null {
  const s = input.trim();
  const m = s.match(/entry\/(\d{1,9})/) ?? s.match(/^(\d{1,9})$/);
  return m ? Number(m[1]) : null;
}

function Steps(p: { step: Step }) {
  const all: [Step, string][] = [
    ['team', 'فريقك'],
    ['install', 'التنزيل'],
    ['notify', 'الإشعارات'],
  ];
  const idx = all.findIndex(([s]) => s === p.step);
  return (
    <ol class="flex items-start gap-2 text-xs" aria-label={`خطوة ${idx + 1} من ${all.length}`}>
      {all.map(([s, label], i) => {
        const done = i < idx;
        const on = i === idx;
        return (
          <li key={s} class="flex-1" aria-current={on ? 'step' : undefined}>
            <span class={`block h-1.5 rounded-full ${i <= idx ? 'bg-brand' : 'bg-line2'}`} />
            <span class={`mt-1.5 flex items-center gap-1 font-semibold ${on ? 'text-ink' : done ? 'text-brand' : 'text-faint'}`}>
              {done && <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const PERKS: [IconName, Tone, string][] = [
  ['clock', 'warn', 'تذكير قبل الديدلاين بـ 24 ساعة وبساعتين'],
  ['cross', 'bad', 'إصابات وحالة لعيبتك أول ما الخبر ينزل'],
  ['pound', 'cyan', 'الأسعار اللي هتتغير الليلة وأثرها على فلوس بيعك'],
  ['chart', 'brand', 'تقرير الجولة بعد البونص'],
];

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" class="inline h-5 w-5 align-[-4px] text-brand2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </svg>
);
const PlusIcon = () => (
  <svg viewBox="0 0 24 24" class="inline h-5 w-5 align-[-4px] text-brand2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <rect x="3" y="3" width="18" height="18" rx="4" />
    <path d="M12 8v8M8 12h8" />
  </svg>
);

export function Onboarding() {
  const standalone = isStandalone();
  const ios = isIOS();
  const [step, setStep] = useState<Step>(getToken() ? 'notify' : 'team');
  const [input, setInput] = useState(String(getSavedTeam() ?? teamFromCookie() ?? ''));
  const [preview, setPreview] = useState<{ id: number; name: string; manager: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pushDone, setPushDone] = useState(false);
  const [testMsg, setTestMsg] = useState('');

  const teamId = parseTeamId(input);

  // معاينة الفريق أول ما الرقم يبقى صح
  useEffect(() => {
    setPreview(null);
    setErr('');
    if (!teamId) return;
    const t = setTimeout(() => {
      api<{ id: number; name: string; player_first_name: string; player_last_name: string }>('GET', `/api/fpl/entry/${teamId}/`)
        .then((e) => setPreview({ id: e.id, name: e.name, manager: `${e.player_first_name} ${e.player_last_name}` }))
        .catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'مفيش فريق بالرقم ده، اتأكد منه' : 'مش قادرين نوصل لـ FPL دلوقتي، جرّب تاني بعد شوية'));
    }, 350);
    return () => clearTimeout(t);
  }, [teamId]);

  async function register() {
    if (!teamId) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ token: string }>('POST', '/api/device', { teamId });
      setToken(r.token);
      saveTeam(teamId);
      setStep('notify');
    } catch (e) {
      const code = e instanceof ApiError ? e.body?.error : '';
      setErr(code === 'team_not_found' ? 'مفيش فريق بالرقم ده' : code === 'rate_limited' ? 'محاولات كتير، استنى شوية' : 'حصلت مشكلة، جرّب تاني');
    } finally {
      setBusy(false);
    }
  }

  async function confirmTeam() {
    if (!teamId) return;
    saveTeam(teamId);
    // على الأيفون: الأبلكيشن المتنزّل ليه تخزين لوحده، فالتسجيل يبقى جوّاه
    if (ios && !standalone) setStep('install');
    else await register();
  }

  async function turnOn() {
    setBusy(true);
    setErr('');
    try {
      await enablePush();
      setPushDone(true);
    } catch (e) {
      const m = (e as Error).message;
      setErr(m === 'denied' ? 'الإذن اترفض. افتح إعدادات الأيفون ← الإشعارات ← FPL Pro وشغّلها.' : m === 'dismissed' ? 'لازم توافق على الإذن عشان الإشعارات توصل' : `مقدرتش أشغّل الإشعارات: ${m}`);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setTestMsg('');
    try {
      await api('POST', '/api/test-push', {});
      setTestMsg('اتبعت. المفروض يوصلك دلوقتي');
    } catch (e) {
      setTestMsg(e instanceof ApiError && e.status === 429 ? 'استنى شوية قبل ما تجرّب تاني' : 'الإشعار مااتبعتش، جرّب كمان شوية');
    }
  }

  return (
    <Page class="pt-safe pb-10">
      <div class="mt-4 flex items-center gap-3">
        <img src="/icons/icon.svg" alt="" width="56" height="56" class="pop h-14 w-14 rounded-2xl" />
        <div>
          <h1 class="text-2xl font-bold">FPL Pro</h1>
          <p class="text-sm text-mute">فريقك وخطة الجولة في مكان واحد</p>
        </div>
      </div>
      <Steps step={step} />

      {step === 'team' && (
        <div class="space-y-4">
          <Card title="رقم فريقك أو لينك الفريق">
            <input
              aria-label="رقم الفريق أو اللينك" inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              placeholder="3502303"
              value={input}
              onInput={(e) => setInput((e.target as HTMLInputElement).value)}
              class="min-h-14 w-full rounded-xl border border-line bg-card2 px-4 text-center text-2xl font-bold tracking-wider outline-none focus:border-brand"
            />
            {preview && (
              <Note kind="ok" class="mt-3">
                <b class="text-ink">{preview.name}</b> · <bdi>{preview.manager}</bdi>
              </Note>
            )}
            {err && <div class="mt-3"><ErrorBox>{err}</ErrorBox></div>}
            <Btn class="mt-3 w-full" disabled={!preview} busy={busy} onClick={confirmTeam}>
              ده فريقي، كمّل
            </Btn>
          </Card>
          <Fold id="team-help" title="أجيب رقم الفريق منين؟"><div class="p-4">
            <ol class="space-y-2.5 text-sm leading-6 text-mute">
              {[
                <>
                  افتح <b class="ltr text-ink">fantasy.premierleague.com</b> من المتصفح وسجّل دخول.
                </>,
                <>
                  اضغط على <b class="text-ink">Points</b>.
                </>,
                <>
                  بص على اللينك فوق: <span class="ltr rounded bg-card2 px-1 text-ink">…/entry/<b class="text-brand">3502303</b>/event/14</span>. الرقم اللي بعد <span class="ltr">entry</span> هو الـ Team ID.
                </>,
                <>تقدر تنسخ اللينك كله وتلزقه هنا، وأنا هطلّع الرقم.</>,
              ].map((t, i) => (
                <li key={i} class="flex items-start gap-2.5">
                  <span class="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-card2 text-xs font-bold text-ink">{i + 1}</span>
                  <span class="min-w-0 flex-1">{t}</span>
                </li>
              ))}
            </ol>
            <p class="mt-3 flex items-center gap-1.5 text-xs text-mute">
              <Icon name="shield" class="h-4 w-4 text-brand" />
              مش محتاج إيميل ولا باسورد: الأبلكيشن بيعرف رقم الفريق بس.
            </p>
          </div></Fold>
        </div>
      )}

      {step === 'install' && (
        <div class="space-y-4">
          <Card title="نزّل الأبلكيشن على الشاشة الرئيسية">
            <p class="mb-3 text-sm text-mute">على الأيفون، الإشعارات بتشتغل بس لما الأبلكيشن يبقى متنزّل على الشاشة الرئيسية. من Safari:</p>
            <ol class="space-y-3 text-[17px] leading-7">
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-onbrand">1</span>
                <span>
                  اضغط على زرار المشاركة <ShareIcon /> تحت في Safari (أو فوق على الآيباد).
                </span>
              </li>
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-onbrand">2</span>
                <span>
                  انزل واختار <b>إضافة إلى الشاشة الرئيسية</b> <PlusIcon /> <span class="text-mute">(Add to Home Screen)</span>.
                </span>
              </li>
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-onbrand">3</span>
                <span>
                  اضغط <b>إضافة</b>، وبعدين افتح <b>FPL Pro</b> من الأيقونة على الشاشة.
                </span>
              </li>
            </ol>
            <Btn kind="soft" icon="phone" class="my-3 w-full" onClick={() => navigate('/install')}>
              الشرح بالصور
            </Btn>
            <Note>لو الرقم مااتحفظش لما تفتحه من الأيقونة، اكتبه تاني ({teamId}) وهتكمل على طول.</Note>
          </Card>
          <button type="button" class="press min-h-11 w-full text-sm text-mute underline underline-offset-4" onClick={register}>
            كمّل هنا من غير تنزيل (من غير إشعارات)
          </button>
          {err && <ErrorBox>{err}</ErrorBox>}
        </div>
      )}

      {step === 'notify' && (
        <div class="space-y-4">
          <Card title="شغّل الإشعارات">
            <ul class="mb-4 space-y-2.5 text-sm">
              {PERKS.map(([icon, tone, t]) => (
                <li key={icon} class="flex items-center gap-3">
                  <IconTile icon={icon} tone={tone} />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            {pushState() === 'needs-install' ? (
              <Note kind="warn">على الأيفون لازم تفتح الأبلكيشن من أيقونته على الشاشة الرئيسية الأول.</Note>
            ) : pushState() === 'unsupported' ? (
              <Note kind="warn">المتصفح ده مش بيدعم الإشعارات. تقدر تشغّلها بعدين من الإعدادات على جهاز تاني.</Note>
            ) : pushDone ? (
              <div class="space-y-3">
                <Note kind="ok">الإشعارات اشتغلت</Note>
                <Btn kind="ghost" icon="send" class="w-full" onClick={test}>
                  جرّب إشعار دلوقتي
                </Btn>
                {testMsg && <p class="text-center text-sm text-mute">{testMsg}</p>}
              </div>
            ) : (
              <Btn class="w-full" icon="bell" busy={busy} onClick={turnOn}>
                شغّل الإشعارات
              </Btn>
            )}
            {err && <div class="mt-3"><ErrorBox>{err}</ErrorBox></div>}
          </Card>
          <Btn kind={pushDone ? 'primary' : 'ghost'} class="w-full" onClick={() => navigate('/', true)}>
            {pushDone ? 'يلا بينا' : 'بعدين'}
          </Btn>
        </div>
      )}
    </Page>
  );
}
