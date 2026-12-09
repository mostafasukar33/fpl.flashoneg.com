import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { fdrScore, type FdrGame } from '@fpl/core';
import { useAnalysis } from '../brain';
import { LEVEL_BG, level, quintiles, r1 } from '../analysisUi';
import { cairo, Card, ErrorBox, Note, Skeleton, Updated } from '../ui';

type Kind = 'att' | 'def';

/** جدول صعوبة الماتشات من موديلنا (مش أرقام FPL): الهجوم = أهداف متوقعة للفريق، والدفاع = احتمال كلين شيت */
export function Fdr() {
  const a = useAnalysis();
  const [kind, setKind] = useState<Kind>('att');
  const [n, setN] = useState(6);
  const [open, setOpen] = useState<number | null>(null);

  const rows = useMemo(() => {
    const t = a.result?.fdr ?? [];
    return [...t].sort((x, y) => fdrScore(y, n, kind) - fdrScore(x, n, kind));
  }, [a.result, n, kind]);
  const val = (g: FdrGame) => (kind === 'att' ? g.xgFor : g.cs);
  const q = useMemo(() => quintiles((a.result?.fdr ?? []).flatMap((r) => r.gws.flat().map(val))), [a.result, kind]);
  const gws = (a.result?.gws ?? []).slice(0, n);
  const changes = a.model?.fixtureChanges;

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">صعوبة الماتشات</h1>
        <p class="text-xs text-mute">من موديلنا: قوة هجوم ودفاع كل فريق من نتايجه الحقيقية، مش ترتيب FPL.</p>
      </header>

      <div class="flex gap-2">
        {(
          [
            ['att', 'للهجوم (أهداف)'],
            ['def', 'للدفاع (كلين شيت)'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setKind(k)} class={`min-h-10 flex-1 rounded-xl border px-3 text-sm ${kind === k ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card2'}`}>
            {l}
          </button>
        ))}
      </div>
      <div class="flex items-center gap-2 text-sm">
        <span class="text-mute">عدد الجولات:</span>
        {[1, 3, 6].map((k) => (
          <button key={k} onClick={() => setN(k)} class={`min-h-9 min-w-10 rounded-lg border px-2 ${n === k ? 'border-brand2 bg-brand2/15 text-brand2' : 'border-line bg-card2'}`}>
            {k}
          </button>
        ))}
      </div>

      {a.loading && <Skeleton h="h-96" />}
      {a.error === 'pending' && <Note>الموديل لسه بيتحسب على السيرفر. ارجع بعد شوية.</Note>}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}

      {changes && Date.now() - changes.at < 7 * 24 * 3600_000 && changes.changes.length > 0 && (
        <Note kind="warn">
          آخر تغيير في الماتشات {cairo(changes.at, { weekday: 'long', day: 'numeric', month: 'long' })}: {changes.changes.length} تغيير. الجدول ده محسوب على المواعيد الجديدة.
        </Note>
      )}

      {rows.length > 0 && (
        <Card class="!p-2">
          <div class="overflow-x-auto">
            <table class="w-full border-separate border-spacing-[3px] text-center text-xs">
              <thead>
                <tr class="text-mute">
                  <th class="sticky start-0 bg-card px-1 text-start font-normal">الفريق</th>
                  {gws.map((g) => (
                    <th key={g} class="min-w-12 font-normal">
                      ج{g}
                    </th>
                  ))}
                  <th class="font-normal">{kind === 'att' ? 'أهداف' : 'CS'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.team}>
                    <tr onClick={() => setOpen(open === r.team ? null : r.team)} class="cursor-pointer">
                      <td class="sticky start-0 bg-card px-1 text-start font-semibold ltr">{a.team(r.team)}</td>
                      {r.gws.slice(0, n).map((games, i) => (
                        <td key={i} class="p-0 align-top">
                          {games.length === 0 ? (
                            <div class="rounded-md border border-dashed border-line py-1.5 text-mute">-</div>
                          ) : (
                            <div class="flex flex-col gap-[2px]">
                              {games.map((g, j) => (
                                <div key={j} class="rounded-md py-1.5 ltr" style={{ background: LEVEL_BG[level(val(g), q)] }}>
                                  {g.home ? a.team(g.opp) : a.team(g.opp).toLowerCase()}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      ))}
                      <td class="font-semibold ltr">{kind === 'att' ? r1(fdrScore(r, n, 'att')) : r1(fdrScore(r, n, 'def'))}</td>
                    </tr>
                    {open === r.team && (
                      <tr>
                        <td colSpan={n + 2} class="rounded-lg bg-card2 p-2 text-start text-mute">
                          {r.gws.slice(0, n).map((games, i) => (
                            <div key={i}>
                              ج{gws[i]}:{' '}
                              {games.length === 0
                                ? 'مالوش ماتش (بلانك)'
                                : games.map((g) => (
                                    <span key={g.opp} class="me-2">
                                      <bdi>{a.team(g.opp)}</bdi> {g.home ? '(أرضه)' : '(برّه)'}: يجيب {r1(g.xgFor)} ويدخل فيه {r1(g.xgAgainst)}، كلين شيت {Math.round(g.cs * 100)}%
                                    </span>
                                  ))}
                            </div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p class="mt-2 px-1 text-[11px] text-mute">
            الحروف الكبيرة = على أرضه، والصغيرة = برّه. الأخضر أسهل والأحمر أصعب. الرقم في الآخر مجموع {kind === 'att' ? 'الأهداف المتوقعة' : 'احتمالات الكلين شيت'} (الدبل بيتجمع). دوس على فريق للتفاصيل.
          </p>
        </Card>
      )}
      {a.model && <Updated at={a.model.modelAt} offline={a.offline} />}
    </main>
  );
}
