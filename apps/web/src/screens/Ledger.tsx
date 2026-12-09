import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, type LedgerEntry, type LedgerMove, type LedgerSummary } from '@fpl/core';
import { cachedGet } from '../api';
import { navigate } from '../router';
import { Card, ErrorBox, Name, Note, Skeleton, Updated } from '../ui';

export interface LedgerView {
  pending?: boolean;
  teamId?: number;
  entries?: LedgerEntry[];
  summary?: LedgerSummary;
}

const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
/** رقم بعلامة (+/-) من غير ما الاتجاه العربي يقلبه */
const Signed = (p: { n: number; class?: string }) => <bdi class={`ltr ${p.class ?? ''}`}>{sign(p.n)}</bdi>;

/** سطر واحد بالنتيجة: الخطة أحسن ولا انت */
export function verdict(delta: number): { text: string; cls: string } {
  if (delta > 0) return { text: `لو مشيت على الخطة كاملة كنت هتاخد ${sign(delta)} نقطة زيادة`, cls: 'text-warn' };
  if (delta < 0) return { text: `قراراتك سبقت الخطة بـ ${-delta} نقطة`, cls: 'text-brand' };
  return { text: 'قراراتك والخطة جابوا نفس النقط', cls: 'text-ink' };
}

function Moves(p: { title: string; moves: LedgerMove[]; hits: number; done: boolean }) {
  if (!p.moves.length) return <p class="text-sm text-mute">{p.title}: من غير تبديلات</p>;
  return (
    <div class="text-sm">
      <p class="text-mute">
        {p.title}
        {p.hits ? <> (خصم <bdi class="ltr">-{p.hits}</bdi>)</> : ''}:
      </p>
      <ul class="mt-1 space-y-1">
        {p.moves.map((m) => (
          <li key={`${m.out}-${m.in}`} class="flex items-center justify-between gap-2">
            <span>
              <Name>{m.outName ?? `#${m.out}`}</Name> ← <Name>{m.inName ?? `#${m.in}`}</Name>
            </span>
            {p.done && (
              <span class="shrink-0 text-mute">
                {m.inPts} بدل {m.outPts} (<Signed n={m.inPts - m.outPts} class={m.inPts - m.outPts >= 0 ? 'text-brand' : 'text-bad'} />)
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const SKIP_AR: Record<string, string> = {
  wildcard: 'جولة وايلد كارد: الفريق كله اتغير، فالتبديلات مش بتتقارن',
  freehit: 'جولة فري هيت: الفريق كله اتغير، فالتبديلات مش بتتقارن',
  no_prev: 'تشكيلتك قبل الديدلاين مش محفوظة، فالتبديلات مش بتتقارن',
};

function GwCard(p: { e: LedgerEntry }) {
  const e = p.e;
  const done = e.status === 'done';
  const c = e.captain;
  const v = e.delta !== null ? verdict(e.delta) : null;
  return (
    <Card title={`الجولة ${e.gw}`} action={<span class="text-xs text-mute">{e.followed ? '✅ مشيت على الخطة' : 'خطة ' + (e.source === 'device' ? 'الموبايل' : 'السيرفر')}</span>}>
      {done ? (
        <div class="mb-3 grid grid-cols-2 gap-2 text-center">
          <div class="rounded-xl bg-card2 py-2">
            <p class="text-xs text-mute">نقطك</p>
            <p class="text-xl font-bold">{e.actual}</p>
          </div>
          <div class="rounded-xl bg-card2 py-2">
            <p class="text-xs text-mute">الخطة (تقريبي)</p>
            <p class="text-xl font-bold">{e.planPoints}</p>
          </div>
        </div>
      ) : (
        <Note>الديدلاين عدّى. الأرقام هتطلع بعد ما الجولة تخلص والنقط تتأكد.</Note>
      )}
      {v && <p class={`mb-3 text-sm font-semibold ${v.cls}`}>{v.text}</p>}

      <div class="space-y-3">
        <div class="text-sm">
          <p>
            🧢 اقترحنا <Name>{c.plannedName ?? `#${c.planned}`}</Name>
            {c.plannedPts !== null && <span class="text-mute"> ({c.plannedPts})</span>}
            {c.followed ? ' · وانت مشيت عليه ✅' : ''}
          </p>
          {!c.followed && c.actual !== null && (
            <p class="mt-1">
              وانت اخترت <Name>{c.actualName ?? '#' + c.actual}</Name>
              {c.actualPts !== null && <span class="text-mute"> ({c.actualPts})</span>}
              {c.delta !== null && c.delta !== 0 && <span class={c.delta > 0 ? 'text-warn' : 'text-brand'}> · فرق الكابتن <Signed n={c.delta} /></span>}
            </p>
          )}
          {c.plannedEffective !== c.planned && <p class="mt-1 text-xs text-mute">الكابتن المقترح ملعبش، فالنايب اتحسب مكانه.</p>}
        </div>

        <Moves title="التبديلات المقترحة" moves={e.transfers.planned} hits={e.transfers.plannedHits * 4} done={done} />
        {e.transfers.followedCount < e.transfers.planned.length || e.transfers.mine.length > e.transfers.followedCount ? (
          <Moves title="تبديلاتك" moves={e.transfers.mine} hits={e.transfers.myHitsCost} done={done} />
        ) : (
          e.transfers.planned.length > 0 && <p class="text-sm text-brand">نفّذت التبديلات المقترحة ✅</p>
        )}
        {e.transfers.skipReason && <p class="text-xs text-mute">{SKIP_AR[e.transfers.skipReason]}</p>}
        {done && e.transfers.delta !== null && e.transfers.delta !== 0 && (
          <p class="text-sm">
            فرق التبديلات: <b class={e.transfers.delta > 0 ? 'text-warn' : 'text-brand'}><Signed n={e.transfers.delta} /></b>
          </p>
        )}
        {(e.chip.planned || e.chip.actual) && (
          <p class="text-sm">
            الشيب: اقترحنا {e.chip.planned ? CHIP_AR[e.chip.planned] ?? e.chip.planned : 'من غير شيب'} · انت {e.chip.actual ? CHIP_AR[e.chip.actual] ?? e.chip.actual : 'من غير شيب'}
          </p>
        )}
      </div>
    </Card>
  );
}

export function SummaryBox(p: { s: LedgerSummary }) {
  const s = p.s;
  const v = verdict(s.delta);
  return (
    <div class="space-y-2">
      <p class={`text-lg font-bold ${v.cls}`}>{v.text}</p>
      <ul class="space-y-1 text-sm">
        <li>
          من الكابتن: <b><Signed n={s.captainDelta} /></b> · من التبديلات: <b><Signed n={s.transfersDelta} /></b>
        </li>
        <li>
          اللي نفّذته من تبديلاتنا كسّبك: <b class={s.followedGain >= 0 ? 'text-brand' : 'text-bad'}><Signed n={s.followedGain} /></b> نقطة
        </li>
        <li class="text-mute">
          {s.gws} جولة: الخطة أحسن في {s.planBetter}، وانت أحسن في {s.youBetter}، ونفس النقط في {s.same}. مشيت على الخطة بالكامل في {s.followedGws}.
        </li>
      </ul>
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
      .catch(() => setErr('مش قادر أجيب السجل دلوقتي'));
  }, []);

  const entries = data?.entries ?? [];
  return (
    <main class="pt-safe space-y-3 px-4 pb-4">
      <h1 class="mt-2 text-lg font-bold">سجل القرارات</h1>
      <Note>
        كل جولة: الأبلكيشن اقترح إيه، وانت عملت إيه، وكل واحد جاب كام. حسبة التبديلات تقريبية: بتفترض إن اللاعب اللي اشتريته لعب مكان اللي بعته.
      </Note>
      {err && <ErrorBox>{err}</ErrorBox>}
      {!data && !err && <Skeleton h="h-48" />}
      {data && (data.pending || !entries.length) && (
        <Card title="لسه مفيش جولات">
          <p class="text-sm text-mute">أول جولة هتتسجل هي اللي جاية، بعد ما الديدلاين بتاعها يعدّي. والأرقام بتطلع بعد ما الجولة تخلص والنقط تتأكد.</p>
        </Card>
      )}
      {data?.summary && data.summary.gws > 0 && (
        <Card title="الموسم لحد دلوقتي">
          <SummaryBox s={data.summary} />
        </Card>
      )}
      {entries.map((e) => (
        <GwCard key={e.gw} e={e} />
      ))}
      <button class="min-h-11 w-full rounded-xl border border-line bg-card text-sm text-brand" onClick={() => navigate('/model')}>
        توقعاتنا قدام توقعات FPL الرسمية ←
      </button>
      {at && <Updated at={at.at} offline={at.offline} />}
    </main>
  );
}
