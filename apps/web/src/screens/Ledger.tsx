import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, type LedgerEntry, type LedgerMove, type LedgerSummary } from '@fpl/core';
import { cachedGet } from '../api';
import { navigate } from '../router';
import { Badge, Card, CapBadge, Empty, ErrorBox, Help, Icon, Name, Note, Page, PageHeader, Row, IconTile, Skeleton, Stat, Stats, SubHead, Updated } from '../ui';

export interface LedgerView {
  pending?: boolean;
  teamId?: number;
  entries?: LedgerEntry[];
  summary?: LedgerSummary;
}

const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** رقم بعلامة (+/-) من غير ما الاتجاه العربي يقلبه */
const Signed = (p: { n: number; class?: string }) => <bdi class={`ltr ${p.class ?? ''}`}>{sign(p.n)}</bdi>;

/** سطر واحد بالنتيجة: الخطة أحسن ولا انت */
export function verdict(delta: number): { text: string; cls: string } {
  if (delta > 0) return { text: `لو مشيت على الخطة كاملة كنت هتاخد ${sign(delta)} نقطة زيادة`, cls: 'text-warn' };
  if (delta < 0) return { text: `قراراتك سبقت الخطة بـ ${-delta} نقطة`, cls: 'text-brand' };
  return { text: 'قراراتك والخطة جابوا نفس النقط', cls: 'text-ink' };
}

function Verdict(p: { delta: number; big?: boolean }) {
  const v = verdict(p.delta);
  const icon = p.delta > 0 ? 'alert' : p.delta < 0 ? 'trendUp' : 'check';
  return (
    <p class={`flex items-start gap-2 font-bold ${p.big ? 'text-lg leading-snug' : 'text-sm'} ${v.cls}`}>
      <Icon name={icon} class={`shrink-0 ${p.big ? 'mt-1 h-5 w-5' : 'mt-0.5 h-4 w-4'}`} stroke={2.2} />
      <span>{v.text}</span>
    </p>
  );
}

function Moves(p: { title: string; moves: LedgerMove[]; hits: number; done: boolean }) {
  if (!p.moves.length)
    return (
      <SubHead>
        {p.title}: <span class="font-normal">من غير تبديلات</span>
      </SubHead>
    );
  return (
    <div>
      <SubHead end={p.hits ? <Badge tone="bad">خصم <bdi class="ltr">−{p.hits}</bdi></Badge> : undefined}>{p.title}</SubHead>
      <ul class="mt-1.5 divide-y divide-line rounded-xl border border-line">
        {p.moves.map((m) => {
          const d = m.inPts - m.outPts;
          return (
            <li key={`${m.out}-${m.in}`} class="flex min-h-11 items-center gap-2 px-3 py-2 text-sm">
              <span class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
                <span class="text-mute">
                  <Name>{m.outName ?? `#${m.out}`}</Name>
                  {p.done && <span class="text-faint"> ({m.outPts})</span>}
                </span>
                <Icon name="chev" class="h-3.5 w-3.5 text-faint" stroke={2.4} />
                <span class="font-semibold">
                  <Name>{m.inName ?? `#${m.in}`}</Name>
                  {p.done && <span class="font-normal text-mute"> ({m.inPts})</span>}
                </span>
              </span>
              {p.done && <Signed n={d} class={`shrink-0 font-bold ${d > 0 ? 'text-brand' : d < 0 ? 'text-bad' : 'text-mute'}`} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const SKIP_AR: Record<string, string> = {
  wildcard: 'جولة وايلد كارد: الفريق كله اتغير، فالتبديلات مش بتتقارن',
  freehit: 'جولة فري هيت: الفريق كله اتغير، فالتبديلات مش بتتقارن',
  no_prev: 'تشكيلتك قبل الديدلاين مش محفوظة، فالتبديلات مش بتتقارن',
  after_transfers: 'الخطة المحفوظة اتحسبت بعد ما سجّلت تبديلاتك. مش معروف كانت بتقترح إيه قبلها، فالتبديلات مش بتتقارن في الجولة دي، والكابتن بس هو اللي اتحسب.',
};

const chipName = (c: string | null | undefined) => (c ? CHIP_AR[c] ?? c : 'من غير شيب');

function GwCard(p: { e: LedgerEntry }) {
  const e = p.e;
  const done = e.status === 'done';
  const c = e.captain;
  const t = e.transfers;
  // الخطة اتحسبت بعد تبديلاتك (D66): التبديلات المقترحة مش معروفة، فبنعرض تبديلاتك بس
  const unknownPlan = t.skipReason === 'after_transfers';
  const sameMoves = !unknownPlan && !(t.followedCount < t.planned.length || t.mine.length > t.followedCount);
  return (
    <Card
      title={`الجولة ${e.gw}`}
      action={
        e.followed ? (
          <Badge tone="brand">
            <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />
            مشيت على الخطة
          </Badge>
        ) : (
          <Badge>خطة {e.source === 'device' ? 'الموبايل' : 'السيرفر'}</Badge>
        )
      }
    >
      <div class="space-y-3">
        {done ? (
          <Stats cols={2}>
            <Stat label="نقطك" value={e.actual} big center />
            {t.skipReason ? <Stat label="فرق الكابتن بس" value={c.delta} center /> : <Stat label="الخطة (تقريبي)" value={e.planPoints} big center />}
          </Stats>
        ) : (
          <Note>الديدلاين عدّى. الأرقام هتطلع بعد ما الجولة تخلص والنقط تتأكد.</Note>
        )}
        {e.delta !== null && !t.skipReason && <Verdict delta={e.delta} />}
        {e.unchangedPoints!=null && e.actual!=null && (
          <div class="rounded-xl bg-card2 p-3 text-sm">
            <p>لو سيبت فريق الجولة اللي فاتت بنفس الدكة والكابتن <b>{e.unchangedPoints}</b></p>
            <p>فرق نتيجتك بعد الخصم <Signed n={e.actual-e.unchangedPoints}/> نقطة</p>
            <p class="text-xs text-mute">يشمل تغيير التشكيل والشارة، حتى لو التغييرات من اختيارك.</p>
          </div>
        )}
        {e.audit?.map(a=>{
          const worst=a.moves.reduce<typeof a.moves[number]|null>((x,m)=>m.diff<(x?.diff??0)?m:x,null);
          return a.moves.length>0 && <details key={a.span} class="rounded-xl border border-line p-3 text-sm">
            <summary class="cursor-pointer">التبديلات المقترحة بعد {a.span===1?'جولة':a.span+' جولات'} · <Signed n={a.net}/> نقطة</summary>
            <p class="my-2">نجح {a.moves.filter(m=>m.diff>0).length} من {a.moves.length} قبل الخصم</p>
            {a.moves.map(m=><p>بيع <bdi>{m.out}</bdi> وشراء <bdi>{m.in}</bdi> <Signed n={m.diff}/></p>)}
            {worst && <p class="mt-2 text-warn">أكبر خسارة من بيع <bdi>{worst.out}</bdi> · {Math.abs(worst.diff)} نقطة</p>}
            <p class="mt-1 text-xs text-mute">مقارنة نقط اللعيبة لو فضلت معاهم المدة كلها. الإجمالي بعد خصم التبديلات مرة واحدة، من غير الدكة والكابتن.</p>
          </details>;
        })}


        <div class="rounded-xl border border-line">
          <Row
            class="min-h-12 px-3"
            icon={<CapBadge v="C" />}
            title={
              <>
                اقترحنا <b><Name>{c.plannedName ?? `#${c.planned}`}</Name></b>
                {c.plannedPts !== null && <span class="text-mute"> ({c.plannedPts})</span>}
              </>
            }
            sub={c.plannedEffective !== c.planned ? 'الكابتن المقترح ملعبش، فالنايب اتحسب مكانه.' : undefined}
            end={
              c.followed ? (
                <Badge tone="brand">
                  <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />
                  مشيت عليه
                </Badge>
              ) : undefined
            }
          />
          {!c.followed && c.actual !== null && (
            <Row
              class="min-h-12 border-t border-line px-3"
              icon={<span class="grid h-5 w-5 place-items-center rounded-full bg-card2 text-[11px] font-bold text-mute">C</span>}
              title={
                <>
                  وانت اخترت <b><Name>{c.actualName ?? '#' + c.actual}</Name></b>
                  {c.actualPts !== null && <span class="text-mute"> ({c.actualPts})</span>}
                </>
              }
              end={c.delta !== null && c.delta !== 0 ? <Signed n={c.delta} class={`font-bold ${c.delta > 0 ? 'text-warn' : 'text-brand'}`} /> : undefined}
            />
          )}
        </div>

        {!unknownPlan && <Moves title="التبديلات المقترحة" moves={t.planned} hits={t.plannedHits * 4} done={done} />}
        {!sameMoves ? (
          <Moves title="تبديلاتك" moves={t.mine} hits={t.myHitsCost} done={done} />
        ) : (
          t.planned.length > 0 && (
            <p class="flex items-center gap-1.5 text-sm font-semibold text-brand">
              <Icon name="check" class="h-4 w-4" stroke={2.4} />
              نفّذت التبديلات المقترحة
            </p>
          )
        )}
        {t.skipReason && <Note>{SKIP_AR[t.skipReason]}</Note>}
        {done && t.delta !== null && t.delta !== 0 && (
          <div class="flex items-center justify-between rounded-xl bg-card2 px-3 py-2 text-sm">
            <span class="text-mute">فرق التبديلات</span>
            <Signed n={t.delta} class={`font-bold ${t.delta > 0 ? 'text-warn' : 'text-brand'}`} />
          </div>
        )}
        {(e.chip.planned || e.chip.actual) && (
          <div class="flex flex-wrap items-center gap-1.5 text-sm">
            <span class="text-mute">الشيب:</span>
            <Badge tone="cyan">اقترحنا {chipName(e.chip.planned)}</Badge>
            <Badge tone={e.chip.planned === e.chip.actual ? 'brand' : 'mute'}>انت {chipName(e.chip.actual)}</Badge>
          </div>
        )}
      </div>
    </Card>
  );
}

export function SummaryBox(p: { s: LedgerSummary }) {
  const s = p.s;
  return (
    <div class="space-y-3">
      {s.captainOnly ? <p>فرق الخطة عنك في القرارات القابلة للمقارنة <Signed n={s.delta}/> · في {s.captainOnly} من الجولات اتحسب الكابتن بس.</p> : <Verdict delta={s.delta} big />}
      <Stats cols={3}>
        <Stat label="من الكابتن" value={<Signed n={s.captainDelta} />} center />
        <Stat label="من التبديلات" value={<Signed n={s.transfersDelta} />} center />
        <Stat label="المنفّذ قبل الخصم" value={<Signed n={s.followedGain} class={s.followedGain >= 0 ? 'text-brand' : 'text-bad'} />} center />
      </Stats>
      <div class="flex flex-wrap gap-1.5">
        <Badge>{s.gws} جولة</Badge>
        <Badge tone="warn">الخطة أحسن في {s.planBetter}</Badge>
        <Badge tone="brand">انت أحسن في {s.youBetter}</Badge>
        {s.same > 0 && <Badge>نفس النقط في {s.same}</Badge>}
        <Badge tone="cyan">مشيت عليها بالكامل في {s.followedGws}</Badge>
      </div>
    </div>
  );
}

export function Ledger() {
  const [data, setData] = useState<LedgerView | null>(null);
  const [at, setAt] = useState<{ at: number; offline: boolean } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    cachedGet<LedgerView>('/api/ledger')
      .then((r) => {
        setData(r.data);
        setAt({ at: r.at, offline: r.offline });
      })
      .catch(() => setErr('حصلت مشكلة في تحميل السجل'));
  }, []);

  const entries = data?.entries ?? [];
  const audits = entries.flatMap(e=>e.audit?.filter(a=>a.span===1 && a.moves.length)??[]);
  return (
    <Page>
      <PageHeader title="حاسب المساعد" sub="اقتراحاتنا قدام اللي عملته كل جولة" back />
      {err && <ErrorBox>{err}</ErrorBox>}
      {!data && !err && <Skeleton h="h-48" />}
      {data && (data.pending || !entries.length) && (
        <Card>
          <Empty icon="book" title="لسه مفيش جولات" sub="أول جولة هتتسجل هي اللي جاية، بعد ما الديدلاين بتاعها يعدّي. والأرقام بتطلع بعد ما الجولة تخلص والنقط تتأكد." />
        </Card>
      )}
      {data?.summary && data.summary.gws > 0 && (
        <Card title="الموسم لحد دلوقتي">
          {audits.length>0 && <p class="mb-3 text-sm">صافي التبديلات المقترحة في أول جولة لكل خطة بعد الخصم <Signed n={audits.reduce((v,a)=>v+a.net,0)}/> نقطة من {audits.length} جولات فيها اقتراحات قابلة للقياس.</p>}
          <SummaryBox s={data.summary} />
          <Help label="بنحسبها إزاي؟">
            <p>كل جولة: الأبلكيشن اقترح إيه، وانت عملت إيه، وكل واحد جاب كام.</p>
            <p>حسبة التبديلات تقريبية: بتفترض إن اللاعب اللي اشتريته لعب مكان اللي بعته.</p>
          </Help>
        </Card>
      )}
      {entries.map((e) => (
        <GwCard key={e.gw} e={e} />
      ))}
      <Card flush>
        <Row icon={<IconTile icon="target" tone="cyan" />} title="توقعاتنا قدام توقعات FPL الرسمية" sub="الموديل دقيق قد إيه؟" chevron onClick={() => navigate('/model')} />
      </Card>
      {at && <Updated at={at.at} offline={at.offline} />}
    </Page>
  );
}
