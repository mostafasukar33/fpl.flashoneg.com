import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { ratingBand, WEAK_LABEL, money, type LineRating, type PlanPlayer, type TeamRating } from '@fpl/core';
import { useRating } from '../brain';
import { RecordedBanner } from '../recorded';
import { TryPitch } from '../sandbox';
import type { RatingResult, RatingUpgrade } from '../brainTypes';
import { navigate, useRoute } from '../router';
import { Badge, bandText, Btn, Card, CardLink, ErrorBox, Fold, Help, Icon, IconBtn, Money, Name, Note, Page, PageHeader, PageSkeleton, ScoreRing, Signed, Stat, Stats, SubHead, TeamTag, Updated } from '../ui';

const x1 = (n: number) => n.toFixed(1);
const POS_LINE: Record<LineRating['pos'], string> = { GKP: 'الحارس', DEF: 'الدفاع', MID: 'الوسط', FWD: 'الهجوم' };
const BAND_AR = { great: 'ممتاز', good: 'كويس', ok: 'متوسط', poor: 'ضعيف' } as const;

/** أرقام القياس (ب) اللي بتتعرض تحت التقييم عشان تعرف الرقم ده يستاهل قد إيه (من `npm run rating-check`) */
const RATING_PROOF =
  'اتجرب على 810 فريق في 3 مواسم سابقة: الفرق اللي في أعلى ثلث جابت حوالي 57 نقطة أكتر من أقل ثلث في الـ 6 جولات اللي بعدها. الرقم تقريبي، ودقته زي دقة مجموع النقط المتوقعة لفريقك بالظبط. الأهم منه: نقط الضعف والتبديلات المقترحة.';

function PlayerName(p: { pm: Map<number, PlanPlayer>; id: number; teams: Record<string, string> }) {
  const pl = p.pm.get(p.id);
  return (
    <span class="inline-flex min-w-0 items-center gap-1.5">
      <span class="truncate font-semibold">
        <Name>{pl?.name ?? String(p.id)}</Name>
      </span>
      <TeamTag>{p.teams[pl?.team ?? 0] ?? ''}</TeamTag>
    </span>
  );
}

function Score(p: { r: TeamRating; exact: boolean; approx?: boolean }) {
  const band = ratingBand(p.r.score);
  const t = p.r.typical;
  return (
    <section class="card relative overflow-hidden rounded-2xl border border-line bg-card p-5 text-center">
      <div class="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand/10 to-transparent" />
      <div class="relative flex justify-center">
        <ScoreRing score={p.r.score} size={148} stroke={11}>
          <span class="mt-1 block text-xs text-mute">من 100 · {BAND_AR[band]}</span>
        </ScoreRing>
      </div>
      {t && (
        <p class={`relative mt-4 text-base font-bold ${t.diff >= 0 ? 'text-brand' : 'text-warn'}`}>
          {Math.abs(t.diff) < 0.5 ? 'زي الفريق المتوسط تقريبًا' : t.diff > 0 ? `أحسن من الفريق المتوسط بـ ${x1(t.diff)} نقطة` : `أقل من الفريق المتوسط بـ ${x1(-t.diff)} نقطة`}
        </p>
      )}
      <Stats class="relative mt-4 text-start">
        <Stat label="نقط فريقك المتوقعة" value={x1(p.r.teamRaw)} sub="أحسن 11 بالكابتن · 6 جولات" />
        <Stat label="أحسن فريق بفلوسك" value={x1(p.r.bestRaw)} sub={<>بنفس الـ <Money v={p.r.budget} /></>} />
      </Stats>
      {(!p.exact || p.approx) && (
        <div class="relative mt-3 flex flex-wrap justify-center gap-1.5">
          {!p.exact && <Badge tone="warn">تقريبي (من غير الحل الدقيق)</Badge>}
          {p.approx && <Badge>فلوس البيع تقريبية (التشكيلة العامة)</Badge>}
        </div>
      )}
    </section>
  );
}

function Lines(p: { r: TeamRating }) {
  const weakest = [...p.r.lines].sort((a, b) => a.score - b.score)[0];
  return (
    <Fold id="rating-lines" title="الخطوط" sub={weakest ? `الأضعف: ${POS_LINE[weakest.pos]} (${Math.round(weakest.score)} من 100)` : undefined}>
      <div class="p-4">
      <p class="mb-3 text-xs text-mute">كل خط مقارنة بأحسن خط ممكن بنفس فلوسه.</p>
      <Stats>
        {p.r.lines.map((l) => (
          <div key={l.pos} class="px-3 py-3">
            <div class="flex items-center justify-between">
              <span class="text-sm font-semibold">{POS_LINE[l.pos]}</span>
              <span class={`text-2xl font-bold leading-none ${bandText(l.score)}`}>{Math.round(l.score)}</span>
            </div>
            <div class="mt-2 h-1.5 rounded-full bg-card2">
              <div class="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, l.score))}%`, background: `var(--color-${ratingBand(l.score) === 'great' ? 'brand' : ratingBand(l.score) === 'good' ? 'brand2' : ratingBand(l.score) === 'ok' ? 'warn' : 'bad'})` }} />
            </div>
            <div class="mt-1.5 text-xs text-mute">
              {x1(l.pts)} من {x1(l.bestPts)} · <Money v={l.budget} />
            </div>
          </div>
        ))}
      </Stats>
      <Help>
        <p>فلوس الخط = أسعار الأساسيين اللي في تشكيلتك فيه، والباقي بيتحسب بأرخص لاعبين.</p>
      </Help>
      </div>
    </Fold>
  );
}

function Weak(p: { r: TeamRating; pm: Map<number, PlanPlayer>; teams: Record<string, string> }) {
  if (!p.r.weak.length) return null;
  return (
    <Card title="نقط الضعف" sub="النقط اللي بتخسرها في 6 جولات مقارنة بأحسن بديل" flush>
      <ul class="divide-y divide-line border-t border-line">
        {p.r.weak.map((w) => (
          <li key={w.id} class="flex items-start gap-3 px-4 py-3">
            <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-bad/12 text-bad">
              <Icon name="trendDown" class="h-[18px] w-[18px]" stroke={2} />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <PlayerName pm={p.pm} id={w.id} teams={p.teams} />
                <span class="shrink-0 font-bold text-bad">
                  <Signed v={-w.loss} />
                </span>
              </div>
              <div class="mt-1 flex flex-wrap gap-1">
                {w.reasons.map((r) => (
                  <Badge key={r} tone="bad">
                    {WEAK_LABEL[r]}
                  </Badge>
                ))}
              </div>
              {w.better && (
                <div class="mt-1.5 flex items-center gap-1.5 text-xs text-mute">
                  <span>أحسن بديل بفلوسه:</span>
                  <PlayerName pm={p.pm} id={w.better} teams={p.teams} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** عنوان قسم جوه المطوي: الاسم، ورقم على الطرف التاني لو فيه */
function Sec(p: { title: string; end?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="px-4 py-3.5">
      <div class="mb-1.5 flex items-center justify-between gap-2">
        <h3 class="font-bold">{p.title}</h3>
        {p.end}
      </div>
      {p.children}
    </div>
  );
}

function Details(p: { r: TeamRating; pm: Map<number, PlanPlayer>; teams: Record<string, string>; gws: number[] }) {
  const { r } = p;
  return (
    <Fold id="rating-details" title="البنش والكابتن والماتشات والفلوس" sub={r.captain?.reliant ? 'الكابتن معتمد على لاعب واحد' : undefined}>
      <div class="divide-y divide-line">
      {r.bench && (
        <Sec title="البنش" end={<span class={`text-2xl font-bold ${bandText(r.bench.score)}`}>{Math.round(r.bench.score)}</span>}>
          <p class="text-sm">
            متوقع البنش في الـ 6 جولات {x1(r.bench.pts)} نقطة، وأحسن بنش بنفس فلوسه {x1(r.bench.bestPts)}.
          </p>
          <p class="mt-1 text-xs text-mute">البنش القوي مش دايمًا أفضل، لأن فلوسه ممكن تتصرف على الأساسيين. بيفرق أكتر قبل البنش بوست.</p>
        </Sec>
      )}
      {r.captain && (
        <Sec title="الكابتن">
          <p class={`text-sm ${r.captain.reliant ? 'text-warn' : ''}`}>
            {r.captain.reliant ? (
              <>الكابتن معتمد على لاعب واحد: <PlayerName pm={p.pm} id={r.captain.mainId} teams={p.teams} /> (متقدم على اللي بعده بـ {x1(r.captain.avgGap)} نقطة في المتوسط)</>
            ) : (
              <>الفرق بين أحسن كابتن واللي بعده {x1(r.captain.avgGap)} نقطة في المتوسط</>
            )}
          </p>
          <ul class="mt-3 divide-y divide-line text-sm">
            {r.captain.perGw.map((c) => (
              <li key={c.gw} class="flex items-center gap-2 py-1.5">
                <span class="w-10 shrink-0 text-xs font-semibold text-mute">ج{c.gw}</span>
                <span class="flex-1 truncate">
                  <span class="font-semibold">
                    <Name>{p.pm.get(c.first)?.name ?? ''}</Name>
                  </span>{' '}
                  {x1(c.firstXp)} <span class="text-mute">· <Name>{p.pm.get(c.second)?.name ?? ''}</Name> {x1(c.secondXp)}</span>
                </span>
                <span class="shrink-0 text-xs font-semibold text-brand">
                  <Signed v={c.gap} />
                </span>
              </li>
            ))}
          </ul>
        </Sec>
      )}
      {r.fixtures && (
        <Sec title="الماتشات" end={<span class={`text-2xl font-bold ${r.fixtures.score >= 60 ? 'text-brand' : r.fixtures.score >= 45 ? 'text-ink' : 'text-warn'}`}>{r.fixtures.score}</span>}>
          <p class="text-sm">سهولة ماتشات الأساسيين في الـ 6 جولات الجاية، من 100 (50 = متوسط الدوري).</p>
          <p class="mt-1 text-xs text-mute">
            جولات بلانك: {r.fixtures.blanks} · جولات دبل: {r.fixtures.doubles} (محسوبة لكل لاعب). الصعوبة من جدولنا: قوة الهجوم للوسط والهجوم، وفرصة الكلين شيت للدفاع والحارس.
          </p>
        </Sec>
      )}
      <Sec title="الفلوس">
        <Stats>
          <Stat label="قيمة الفريق" value={<Money v={r.money.value} />} />
          <Stat label="الفلوس في البنك" value={<Money v={r.money.bank} />} />
          <Stat label="سعرهم هيزيد الليلة" value={<span class="text-brand">{r.money.rising.length}</span>} />
          <Stat label="سعرهم هيقل الليلة" value={<span class="text-bad">{r.money.falling.length}</span>} />
        </Stats>
        {r.money.falling.length > 0 && (
          <p class="mt-2 text-xs text-mute">
            سعرهم هيقل: {r.money.falling.map((id, k) => <span key={id}>{k ? '، ' : ''}<Name>{p.pm.get(id)?.name ?? ''}</Name></span>)}
          </p>
        )}
      </Sec>
      </div>
    </Fold>
  );
}

const UP_AR: Record<RatingUpgrade['kind'], string> = { one: 'أحسن تبديلة واحدة', two: 'أحسن تبديلتين', hit: 'بخصم 4 نقط' };

function Upgrades(p: { res: RatingResult; pm: Map<number, PlanPlayer>; teams: Record<string, string> }) {
  if (!p.res.upgrades.length) return null;
  return (
    <Card title="إزاي تعلّي تقييمك" sub="بنفس حسبة الخطة" action={<CardLink onClick={() => navigate('/plan')}>الخطة</CardLink>}>
      <ul class="space-y-2">
        {p.res.upgrades.map((u) => (
          <li key={u.kind} class="rounded-xl border border-line bg-card2/60 p-3">
            <div class="flex items-center justify-between">
              <span class="font-semibold">{UP_AR[u.kind]}</span>
              <span class="flex items-center gap-1.5 text-sm">
                <span class="text-mute">{Math.round(p.res.mine.score)}</span>
                <Icon name="chev" class="h-3.5 w-3.5 text-faint" />
                <b class={`text-lg ${bandText(u.score)}`}>{Math.round(u.score)}</b>
              </span>
            </div>
            <ul class="mt-2 space-y-1.5 text-sm">
              {u.moves.map((m) => (
                <li key={m.in} class="flex flex-wrap items-center gap-1.5">
                  <Icon name="up" class="h-3.5 w-3.5 text-bad" stroke={2.6} />
                  <PlayerName pm={p.pm} id={m.out} teams={p.teams} />
                  <Icon name="chev" class="h-3.5 w-3.5 text-faint" />
                  <Icon name="dn" class="h-3.5 w-3.5 text-brand" stroke={2.6} />
                  <PlayerName pm={p.pm} id={m.in} teams={p.teams} />
                </li>
              ))}
            </ul>
            <p class="mt-2 text-xs text-mute">
              <span class="font-semibold text-brand">
                <Signed v={u.gain} />
              </span>{' '}
              نقطة متوقعة على 6 جولات
              {u.hits > 0 && <> · بعد خصم {4 * u.hits}: ‎{x1(u.gain - 4 * u.hits)}، وده كفاية إنها تستحق</>}
            </p>
          </li>
        ))}
      </ul>
      <p class="mt-2 text-xs text-faint">اقتراح التبديلتين على فرض إن عندك تبديلتين مجانيتين.</p>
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
    <Fold
      id="rating-rival"
      title={rank === '1' ? 'مقارنة بالمتصدر' : `مقارنة بصاحب المركز ${rank}`}
      sub={
        <>
          <bdi>{rest.join(':')}</bdi> · أنت {Math.round(p.res.mine.score)} وهو {Math.round(v.score)}
        </>
      }
    >
      <div class="p-4">
      <div class="flex items-center justify-around gap-2 text-center">
        <div class="flex flex-col items-center gap-1.5">
          <ScoreRing score={p.res.mine.score} size={72} />
          <span class="text-sm font-semibold">أنت</span>
        </div>
        <span class="text-sm font-bold text-faint">مقابل</span>
        <div class="flex min-w-0 flex-col items-center gap-1.5">
          <ScoreRing score={v.score} size={72} />
          <span class="max-w-[9rem] truncate text-sm font-semibold">
            <bdi>{v.name}</bdi>
          </span>
        </div>
      </div>
      <p class="mt-3 text-sm">
        {stronger.length
          ? <>هو أقوى في: {stronger.map((l) => `${POS_LINE[l.pos]} (+${x1(l.pts - p.res.mine.lines.find((x) => x.pos === l.pos)!.pts)})`).join('، ')}</>
          : 'مفيش خط عنده أقوى من خطك بنقطة أو أكتر.'}
      </p>
      <p class="mt-1 text-xs text-mute">النقط المتوقعة لأحسن 11 عنده: {x1(v.teamRaw)}، وعندك: {x1(p.res.mine.teamRaw)}. فلوس بيعه تقريبية (من تشكيلته العامة).</p>
      <Btn kind="soft" class="mt-3 w-full" onClick={() => navigate(`/rating?id=${entry}`)}>
        افتح تقييمه كامل
      </Btn>
      </div>
    </Fold>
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
    <Fold id="rating-ask" title="قيّم فريق تاني" sub="برقم الفريق (Team ID)" open={mineIsOther || !r}>
      <div class="p-4">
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
          placeholder="رقم الفريق (Team ID)"
          value={input}
          onInput={(e) => setInput((e.target as HTMLInputElement).value.replace(/\D/g, ''))}
          class="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-card2 px-3 text-base outline-none focus:border-brand"
        />
        <Btn type="submit">قيّم</Btn>
      </form>
      <p class="mt-1 text-xs text-mute">من تشكيلته العامة بس، من غير أي تسجيل دخول.</p>
      {mineIsOther && (
        <Btn kind="soft" icon="back" class="mt-3 w-full" onClick={() => navigate('/rating')}>
          ارجع لفريقي
        </Btn>
      )}
      </div>
    </Fold>
  );

  if (st.error === 'pending')
    return (
      <Page>
        <PageHeader title={title} back={mineIsOther ? '/rating' : undefined} />
        <Note>الموديل بيتجهز لأول مرة. جرّب تاني بعد دقايق.</Note>
      </Page>
    );
  if (!r)
    return st.error ? (
      <Page>
        <PageHeader title={title} back={mineIsOther ? '/rating' : undefined} />
        <ErrorBox onRetry={() => setForce((x) => x + 1)}>حصلت مشكلة في حساب التقييم: {st.error}</ErrorBox>
        {ask}
      </Page>
    ) : (
      <PageSkeleton title={title} back note="جاري حساب التقييم على موبايلك…" />
    );

  return (
    <Page>
      <PageHeader title={title} sub={`الجولات ${r.gws[0]}–${r.gws[r.gws.length - 1]}`} back={mineIsOther ? '/rating' : undefined} actions={<IconBtn icon="refresh" label="إعادة الحساب" onClick={() => setForce((x) => x + 1)} />} />
      {!mineIsOther && <RecordedBanner recorded={st.recorded} onChange={() => setForce((x) => x + 1)} />}
      <Score r={r.mine} exact={r.exact} approx={r.mine.approxSell} />
      {!mineIsOther && st.team && <TryPitch res={r} team={st.team.team} teams={teams} />}
      <Weak r={r.mine} pm={pm} teams={teams} />
      {!mineIsOther && <Upgrades res={r} pm={pm} teams={teams} />}
      <Lines r={r.mine} />
      <Details r={r.mine} pm={pm} teams={teams} gws={r.gws} />
      {!mineIsOther && <Rival res={r} />}
      {ask}
      <Fold id="rating-proof" title="الرقم ده بيعني إيه؟">
        <p class="p-4 text-sm leading-relaxed text-mute">{RATING_PROOF}</p>
      </Fold>
      <p class="text-center text-xs text-faint">
        اتحسب على موبايلك في {(r.ms / 1000).toFixed(1)} ثانية{r.exact ? ' · بالحل الدقيق' : ''}
      </p>
      <Updated at={st.at} offline={st.offline} />
    </Page>
  );
}
