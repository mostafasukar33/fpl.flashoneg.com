import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, getSavedTeam, getToken, saveTeam, setToken, teamFromCookie } from '../api';
import { enablePush, isIOS, isStandalone, pushState } from '../push';
import { navigate } from '../router';
import { Btn, Card, ErrorBox, Note } from '../ui';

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
    <ol class="mb-5 flex items-center gap-2 text-xs">
      {all.map(([s, label], i) => (
        <li key={s} class="flex flex-1 items-center gap-2">
          <span class={`grid h-7 w-7 shrink-0 place-items-center rounded-full font-semibold ${i <= idx ? 'bg-brand text-bg' : 'bg-card2 text-mute'}`}>{i + 1}</span>
          <span class={i <= idx ? 'text-ink' : 'text-mute'}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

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
        .catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'مفيش فريق بالرقم ده، اتأكد منه' : 'مش قادر أوصل لـ FPL دلوقتي، جرّب كمان شوية'));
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
      setTestMsg('اتبعت ✅ المفروض يوصلك دلوقتي');
    } catch (e) {
      setTestMsg(e instanceof ApiError && e.status === 429 ? 'استنى شوية قبل ما تجرّب تاني' : 'الإشعار مااتبعتش، جرّب كمان شوية');
    }
  }

  return (
    <main class="pt-safe px-4 pb-10">
      <div class="mb-6 mt-4 flex items-center gap-3">
        <img src="/icons/icon.svg" alt="" width="48" height="48" class="h-12 w-12 rounded-xl" />
        <div>
          <h1 class="text-xl font-bold">FPL Pro</h1>
          <p class="text-sm text-mute">مساعدك في الفانتازي: الديدلاين والإصابات والأسعار في إشعار</p>
        </div>
      </div>
      <Steps step={step} />

      {step === 'team' && (
        <div class="space-y-4">
          <Card title="اكتب الـ Team ID بتاعك">
            <input
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              placeholder="3502303"
              value={input}
              onInput={(e) => setInput((e.target as HTMLInputElement).value)}
              class="min-h-12 w-full rounded-xl border border-line bg-bg px-4 text-center text-xl tracking-wider outline-none focus:border-brand"
            />
            {preview && (
              <Note kind="ok">
                <b class="text-ink">{preview.name}</b> · <bdi>{preview.manager}</bdi>
              </Note>
            )}
            {err && <ErrorBox>{err}</ErrorBox>}
            <Btn class="mt-3 w-full" disabled={!preview} busy={busy} onClick={confirmTeam}>
              ده فريقي، كمّل
            </Btn>
          </Card>
          <Card title="تجيبه منين؟">
            <ol class="list-inside list-decimal space-y-2 text-sm leading-6 text-mute">
              <li>
                افتح <b class="text-ink ltr">fantasy.premierleague.com</b> من المتصفح وسجّل دخول.
              </li>
              <li>
                دوس على <b class="text-ink">Points</b>.
              </li>
              <li>
                بص على اللينك فوق: <span class="ltr rounded bg-bg px-1 text-ink">…/entry/<b class="text-brand">3502303</b>/event/14</span>. الرقم اللي بعد <span class="ltr">entry</span> هو الـ Team ID.
              </li>
              <li>تقدر تنسخ اللينك كله وتلزقه هنا، وأنا هطلّع الرقم.</li>
            </ol>
            <p class="mt-3 text-xs text-mute">مش محتاج إيميل ولا باسورد: الأبلكيشن بيعرف رقم الفريق بس.</p>
          </Card>
        </div>
      )}

      {step === 'install' && (
        <div class="space-y-4">
          <Card title="نزّل الأبلكيشن على الشاشة الرئيسية">
            <p class="mb-3 text-sm text-mute">على الأيفون، الإشعارات بتشتغل بس لما الأبلكيشن يبقى متنزّل على الشاشة الرئيسية. من Safari:</p>
            <ol class="space-y-3 text-[17px] leading-7">
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card2 text-sm">1</span>
                <span>
                  دوس على زرار المشاركة <ShareIcon /> تحت في Safari (أو فوق على الآيباد).
                </span>
              </li>
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card2 text-sm">2</span>
                <span>
                  انزل واختار <b>إضافة إلى الشاشة الرئيسية</b> <PlusIcon /> <span class="text-mute">(Add to Home Screen)</span>.
                </span>
              </li>
              <li class="flex gap-3">
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card2 text-sm">3</span>
                <span>
                  دوس <b>إضافة</b>، وبعدين افتح <b>FPL Pro</b> من الأيقونة على الشاشة.
                </span>
              </li>
            </ol>
            <button type="button" onClick={() => navigate('/install')} class="mb-3 block text-sm text-brand2 underline">الشرح بالصور ‹</button>
            <Note>لو الرقم مااتحفظش لما تفتحه من الأيقونة، اكتبه تاني ({teamId}) وهتكمل على طول.</Note>
          </Card>
          <button class="min-h-11 w-full text-sm text-mute underline" onClick={register}>
            كمّل هنا من غير تنزيل (من غير إشعارات)
          </button>
          {err && <ErrorBox>{err}</ErrorBox>}
        </div>
      )}

      {step === 'notify' && (
        <div class="space-y-4">
          <Card title="شغّل الإشعارات">
            <ul class="mb-4 space-y-2 text-sm text-mute">
              <li>⏰ تذكير قبل الديدلاين بـ 24 ساعة وبساعتين</li>
              <li>🚑 إصابات وحالة لعيبتك أول ما الخبر ينزل</li>
              <li>💸 الأسعار اللي هتتغير الليلة وأثرها على فلوس بيعك</li>
              <li>📊 تقرير الجولة بعد البونص</li>
            </ul>
            {pushState() === 'needs-install' ? (
              <Note kind="warn">على الأيفون لازم تفتح الأبلكيشن من أيقونته على الشاشة الرئيسية الأول.</Note>
            ) : pushState() === 'unsupported' ? (
              <Note kind="warn">المتصفح ده مش بيدعم الإشعارات. تقدر تشغّلها بعدين من الإعدادات على جهاز تاني.</Note>
            ) : pushDone ? (
              <div class="space-y-3">
                <Note kind="ok">الإشعارات اشتغلت ✅</Note>
                <Btn kind="ghost" class="w-full" onClick={test}>
                  جرّب إشعار دلوقتي
                </Btn>
                {testMsg && <p class="text-center text-sm text-mute">{testMsg}</p>}
              </div>
            ) : (
              <Btn class="w-full" busy={busy} onClick={turnOn}>
                🔔 شغّل الإشعارات
              </Btn>
            )}
            {err && <div class="mt-3"><ErrorBox>{err}</ErrorBox></div>}
          </Card>
          <Btn kind={pushDone ? 'primary' : 'ghost'} class="w-full" onClick={() => navigate('/', true)}>
            {pushDone ? 'يلا بينا' : 'بعدين'}
          </Btn>
        </div>
      )}
    </main>
  );
}
