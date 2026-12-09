import { useMemo, useState } from 'preact/hooks';
import { ratingBand, WEAK_LABEL, money, type LineRating, type PlanPlayer, type TeamRating } from '@fpl/core';
import { useRating } from '../brain';
import { RecordedBanner } from '../recorded';
import { TryPitch } from '../sandbox';
import type { RatingResult, RatingUpgrade } from '../brainTypes';
import { navigate, useRoute } from '../router';
import { Btn, Card, ErrorBox, Name, Note, Skeleton, Updated } from '../ui';

const x1 = (n: number) => n.toFixed(1);
const POS_LINE: Record<LineRating['pos'], string> = { GKP: 'الحارس', DEF: 'الدفاع', MID: 'الوسط', FWD: 'الهجوم' };
const BAND_TEXT = { great: 'text-brand', good: 'text-brand2', ok: 'text-warn', poor: 'text-bad' } as const;
const BAND_RING = { great: 'border-brand', good: 'border-brand2', ok: 'border-warn', poor: 'border-bad' } as const;
const BAND_AR = { great: 'ممتاز', good: 'كويس', ok: 'متوسط', poor: 'ضعيف' } as const;

/** أرقام القياس (ب) اللي بتتعرض تحت التقييم عشان تعرف الرقم ده يستاهل قد إيه (من `npm run rating-check`) */
const RATING_PROOF =
  'اتجرب على 810 فريق في 3 مواسم قديمة: الفرق اللي في أعلى تلت جابت حوالي 57 نقطة أكتر من أقل تلت في الـ 6 جولات اللي بعدها. بس الرقم تقريبي ومش سحري: بيتنبأ زي مجموع متوقع فريقك بالظبط، مش أحسن منه. الأهم تحت: نقط الضعف والتبديلات.';

function PlayerName(p: { pm: Map<number, PlanPlayer>; id: number; teams: Record<string, string> }) {
  const pl = p.pm.get(p.id);
  return (
    <span>
      <Name>{pl?.name ?? String(p.id)}</Name> <span class="text-xs text-mute">{p.teams[pl?.team ?? 0] ?? ''}</span>
    </span>
  );
}

function Score(p: { r: TeamRating; exact: boolean; approx?: boolean }) {
  const band = ratingBand(p.r.score);
  const t = p.r.typical;
  return (
    <section class="rounded-2xl border border-line bg-card p-4 text-center">
      <div class={`mx-auto grid h-32 w-32 place-items-center rounded-full border-8 ${BAND_RING[band]}`}>
        <div>
          <div class={`text-4xl font-bold ${BAND_TEXT[band]}`}>{Math.round(p.r.score)}</div>
          <div class="text-xs text-mute">من 100 · {BAND_AR[band]}</div>
        </div>
      </div>
      {t && (
        <p class={`mt-3 font-semibold ${t.diff >= 0 ? 'text-brand' : 'text-warn'}`}>
          {Math.abs(t.diff) < 0.5 ? 'زي الفريق المتوسط تقريبًا' : t.diff > 0 ? `أحسن من الفريق المتوسط بـ ${x1(t.diff)} نقطة` : `أقل من الفريق المتوسط بـ ${x1(-t.diff)} نقطة`}
        </p>
      )}
      <p class="mt-1 text-sm text-mute">
        المتوقع لأحسن 11 (بالكابتن) في الـ 6 جولات الجاية {x1(p.r.teamRaw)} نقطة، وأحسن فريق ممكن بنفس فلوسك ({money(p.r.budget)}) {x1(p.r.bestRaw)}
      </p>
      <div class="mt-2 flex flex-wrap justify-center gap-1.5 text-xs">
        {!p.exact && <span class="rounded-full bg-warn/15 px-2 py-0.5 text-warn">تقريبي (من غير الحل الدقيق)</span>}
        {p.approx && <span class="rounded-full bg-card2 px-2 py-0.5 text-mute">فلوس البيع تقريبية (التشكيلة العامة)</span>}
      </div>
    </section>
  );
}

function Lines(p: { r: TeamRating }) {
  return (
    <Card title="الخطوط">
      <div class="grid grid-cols-2 gap-2">
        {p.r.lines.map((l) => {
          const b = ratingBand(l.score);
          return (
            <div key={l.pos} class="rounded-xl bg-card2 p-3">
              <div class="text-xs text-mute">{POS_LINE[l.pos]}</div>
              <div class={`text-2xl font-bold ${BAND_TEXT[b]}`}>{Math.round(l.score)}</div>
              <div class="text-xs text-mute">
                {x1(l.pts)} من {x1(l.bestPts)} بفلوسه ({money(l.budget)})
              </div>
            </div>
          );
        })}
      </div>
      <p class="mt-2 text-xs text-mute">كل خط قدام أحسن خط ممكن بنفس فلوس الخط (الأساسيين اللي في تشكيلتك، والباقي أرخص لعيبة).</p>
    </Card>
  );
}

function Weak(p: { r: TeamRating; pm: Map<number, PlanPlayer>; teams: Record<string, string> }) {
  if (!p.r.weak.length) return null;
  return (
    <Card title="نقط الضعف">
      <ul class="divide-y divide-line">
        {p.r.weak.map((w) => (
          <li key={w.id} class="py-2.5">
            <div class="flex items-center justify-between gap-2">
              <PlayerName pm={p.pm} id={w.id} teams={p.teams} />
              <span class="shrink-0 text-sm font-semibold text-warn">−{x1(w.loss)}</span>
            </div>
            <div class="mt-1 flex flex-wrap gap-1">
              {w.reasons.map((r) => (
                <span key={r} class="rounded-full bg-bad/10 px-2 py-0.5 text-xs text-bad">{WEAK_LABEL[r]}</span>
              ))}
            </div>
            {w.better && (
              <div class="mt-1 text-xs text-mute">
                أحسن بديل بفلوسه: <PlayerName pm={p.pm} id={w.better} teams={p.teams} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <p class="mt-2 text-xs text-mute">الرقم: النقط اللي فريقك بيخسرها في الـ 6 جولات قدام أحسن بديل بفلوس بيعه + البنك.</p>
    </Card>
  );
}

function Details(p: { r: TeamRating; pm: Map<number, PlanPlayer>; teams: Record<string, string>; gws: number[] }) {
  const { r } = p;
  return (
    <>
      {r.bench && (
        <Card title="البنش">
          <p class="text-sm">
            متوقع البنش في الـ 6 جولات {x1(r.bench.pts)} نقطة، وأحسن بنش بنفس فلوسه {x1(r.bench.bestPts)} (<b>{Math.round(r.bench.score)}</b> من 100).
          </p>
          <p class="mt-1 text-xs text-mute">البنش القوي مش دايمًا أحسن: الفلوس اللي فيه ممكن تبقى في الأساسيين. ده مهم أكتر قبل البنش بوست.</p>
        </Card>
      )}
      {r.captain && (
        <Card title="الكابتن">
          <p class={`text-sm ${r.captain.reliant ? 'text-warn' : ''}`}>
            {r.captain.reliant ? (
              <>معتمد على لاعب واحد: <PlayerName pm={p.pm} id={r.captain.mainId} teams={p.teams} /> (أحسن من التاني بـ {x1(r.captain.avgGap)} نقطة في المتوسط)</>
            ) : (
              <>الفرق بين أحسن كابتن والتاني {x1(r.captain.avgGap)} نقطة في المتوسط</>
            )}
          </p>
          <ul class="mt-2 space-y-1 text-xs">
            {r.captain.perGw.map((c) => (
              <li key={c.gw} class="flex justify-between gap-2">
                <span class="text-mute">ج{c.gw}</span>
                <span class="flex-1 truncate">
                  <Name>{p.pm.get(c.first)?.name ?? ''}</Name> {x1(c.firstXp)} · <Name>{p.pm.get(c.second)?.name ?? ''}</Name> {x1(c.secondXp)}
                </span>
                <span class="text-mute">+{x1(c.gap)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {r.fixtures && (
        <Card title="الماتشات">
          <p class="text-sm">
            سهولة ماتشات أساسيينك في الـ 6 جولات: <b>{r.fixtures.score}</b> من 100 (50 = متوسط الدوري)
          </p>
          <p class="mt-1 text-xs text-mute">
            بلانك: {r.fixtures.blanks} (لاعب × جولة) · دبل: {r.fixtures.doubles} · من جدول الصعوبة بتاعنا (الهجوم للوسط والهجوم، والكلين شيت للدفاع والحارس)
          </p>
        </Card>
      )}
      <Card title="الفلوس">
        <div class="grid grid-cols-2 gap-2 text-sm">
          <div class="rounded-xl bg-card2 p-3">
            <div class="text-xs text-mute">قيمة الفريق</div>
            <div class="font-bold">{money(r.money.value)}</div>
          </div>
          <div class="rounded-xl bg-card2 p-3">
            <div class="text-xs text-mute">البنك الواقف</div>
            <div class="font-bold">{money(r.money.bank)}</div>
          </div>
          <div class="rounded-xl bg-card2 p-3">
            <div class="text-xs text-mute">هيعلوا الليلة</div>
            <div class="font-bold text-brand">{r.money.rising.length}</div>
          </div>
          <div class="rounded-xl bg-card2 p-3">
            <div class="text-xs text-mute">هينزلوا الليلة</div>
            <div class="font-bold text-bad">{r.money.falling.length}</div>
          </div>
        </div>
        {r.money.falling.length > 0 && (
          <p class="mt-2 text-xs text-mute">
            هينزل: {r.money.falling.map((id, k) => <span key={id}>{k ? '، ' : ''}<Name>{p.pm.get(id)?.name ?? ''}</Name></span>)}
          </p>
        )}
      </Card>
    </>
  );
}

const UP_AR: Record<RatingUpgrade['kind'], string> = { one: 'أحسن تبديلة واحدة', two: 'أحسن تبديلتين', hit: 'بـ -4؟' };

function Upgrades(p: { res: RatingResult; pm: Map<number, PlanPlayer>; teams: Record<string, string> }) {
  if (!p.res.upgrades.length) return null;
  return (
    <Card title="علّي تقييمك" action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/plan')}>الخطة ←</button>}>
      <ul class="space-y-2">
        {p.res.upgrades.map((u) => (
          <li key={u.kind} class="rounded-xl bg-card2 p-3">
            <div class="flex items-center justify-between">
              <span class="text-sm font-semibold">{UP_AR[u.kind]}</span>
              <span class="text-sm">
                {Math.round(p.res.mine.score)} ← <b class={BAND_TEXT[ratingBand(u.score)]}>{Math.round(u.score)}</b>
              </span>
            </div>
            <ul class="mt-1 text-sm">
              {u.moves.map((m) => (
                <li key={m.in}>
                  <PlayerName pm={p.pm} id={m.out} teams={p.teams} /> ← <PlayerName pm={p.pm} id={m.in} teams={p.teams} />
                </li>
              ))}
            </ul>
            <p class="mt-1 text-xs text-mute">
              +{x1(u.gain)} نقطة متوقعة على الأفق (بالأوزان)
              {u.hits > 0 && <> · بعد الـ -{4 * u.hits}: ‎{x1(u.gain - 4 * u.hits)}. المساعد شايفها تستاهل (عدّت الهامش، D41)</>}
            </p>
          </li>
        ))}
      </ul>
      <p class="mt-2 text-xs text-mute">من المساعد نفسه (نفس حسبة الخطة)، والتبديلتين على فرض إن عندك تبديلتين مجانيتين.</p>
    </Card>
  );
}

function Rival(p: { res: RatingResult }) {
  const v = p.res.rivals[0];
  if (!v) return null;
  const [, entry, rank, ...rest] = v.key.split(':');
  const stronger = v.lines.filter((l) => {
    const mine = p.res.mine.lines.find((x) => x.pos === l.pos);
    return mine && l.pts - mine.pts >= 1;
  });
  return (
    <Card title={`قدام ${rank === '1' ? 'الأول' : `رقم ${rank}`} في ${rest.join(':')}`} action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate(`/rating?id=${entry}`)}>تقييمه ←</button>}>
      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="rounded-xl bg-card2 p-3">
          <div class="text-xs text-mute">انت</div>
          <div class={`text-2xl font-bold ${BAND_TEXT[ratingBand(p.res.mine.score)]}`}>{Math.round(p.res.mine.score)}</div>
        </div>
        <div class="rounded-xl bg-card2 p-3">
          <div class="text-xs text-mute">
            <bdi>{v.name}</bdi>
          </div>
          <div class={`text-2xl font-bold ${BAND_TEXT[ratingBand(v.score)]}`}>{Math.round(v.score)}</div>
        </div>
      </div>
      <p class="mt-2 text-sm">
        {stronger.length
          ? <>هو أقوى في: {stronger.map((l) => `${POS_LINE[l.pos]} (+${x1(l.pts - p.res.mine.lines.find((x) => x.pos === l.pos)!.pts)})`).join('، ')}</>
          : 'مفيش خط هو أقوى فيه بنقطة أو أكتر.'}
      </p>
      <p class="mt-1 text-xs text-mute">متوقع أحسن 11 بتاعه {x1(v.teamRaw)} قدام {x1(p.res.mine.teamRaw)} ليك. فلوس بيعه تقريبية (من التشكيلة العامة).</p>
    </Card>
  );
}

export function Rating() {
  const { search } = useRoute();
  const otherId = Number(new URLSearchParams(search).get('id')) || null;
  const [force, setForce] = useState(0);
  const st = useRating(otherId, force);
  const [input, setInput] = useState('');
  const r = st.result;
  const pm = useMemo(() => new Map((r?.players ?? []).map((p) => [p.id, p])), [r]);
  const teams = st.team?.teams ?? {};
  const mineIsOther = !!otherId && otherId !== st.team?.team.teamId;
  const title = mineIsOther ? (r ? `تقييم ${r.mine.name}` : 'تقييم الفريق') : 'تقييمي';

  const ask = (
    <Card title="قيّم فريق تاني">
      <form
        class="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const id = Number(input.trim());
          if (id > 0) navigate(`/rating?id=${id}`);
        }}
      >
        <input
          inputMode="numeric"
          placeholder="Team ID (منافس أو صاحب)"
          value={input}
          onInput={(e) => setInput((e.target as HTMLInputElement).value.replace(/\D/g, ''))}
          class="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-card2 px-3 text-[17px]"
        />
        <Btn type="submit">قيّم</Btn>
      </form>
      <p class="mt-1 text-xs text-mute">من تشكيلته العامة بس، من غير أي تسجيل دخول.</p>
      {mineIsOther && (
        <button class="mt-2 min-h-11 text-sm text-brand" onClick={() => navigate('/rating')}>
          ← ارجع لفريقي
        </button>
      )}
    </Card>
  );

  if (st.error === 'pending')
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">{title}</h1>
        <Note>الموديل بيتجهز لأول مرة. جرّب كمان كام دقيقة.</Note>
      </main>
    );
  if (!r)
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">{title}</h1>
        {st.error ? <ErrorBox>مش قادر أحسب التقييم: {st.error}</ErrorBox> : <><Note>بحسب التقييم على موبايلك…</Note><Skeleton h="h-48" /><Skeleton h="h-40" /></>}
        {ask}
      </main>
    );

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-center justify-between">
        <h1 class="text-lg font-bold">{title}</h1>
        <button class="min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 text-sm text-mute" aria-label="إعادة الحساب" onClick={() => setForce((x) => x + 1)}>
          ↻
        </button>
      </header>
      {!mineIsOther && <RecordedBanner recorded={st.recorded} onChange={() => setForce((x) => x + 1)} />}
      <Score r={r.mine} exact={r.exact} approx={r.mine.approxSell} />
      {!mineIsOther && st.team && <TryPitch res={r} team={st.team.team} teams={teams} />}
      <Lines r={r.mine} />
      <Weak r={r.mine} pm={pm} teams={teams} />
      {!mineIsOther && <Upgrades res={r} pm={pm} teams={teams} />}
      {!mineIsOther && <Rival res={r} />}
      <Details r={r.mine} pm={pm} teams={teams} gws={r.gws} />
      {ask}
      <Note>
        <b>الرقم ده بيعني إيه؟</b> {RATING_PROOF}
      </Note>
      <p class="text-center text-xs text-mute">
        الجولات {r.gws[0]}–{r.gws[r.gws.length - 1]} · اتحسب على موبايلك في {(r.ms / 1000).toFixed(1)} ثانية {r.exact ? '· بالحل الدقيق (MILP)' : ''}
      </p>
      <Updated at={st.at} offline={st.offline} />
    </main>
  );
}
