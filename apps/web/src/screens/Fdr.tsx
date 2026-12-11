import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { fdrScore, type FdrGame } from '@fpl/core';
import { useAnalysis } from '../brain';
import { LEVEL_BG, level, quintiles, r1 } from '../analysisUi';
import { cairo, Card, ErrorBox, Help, Note, Page, PageHeader, Segmented, Skeleton, Updated } from '../ui';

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
    <Page>
      <PageHeader title="صعوبة الماتشات" sub="من موديلنا، مش ترتيب FPL" back />

      <div class="space-y-2">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'att', label: 'للهجوم', sub: 'أهداف متوقعة' },
            { value: 'def', label: 'للدفاع', sub: 'كلين شيت' },
          ]}
        />
        <div class="flex items-center gap-3">
          <span class="shrink-0 text-sm text-mute">عدد الجولات</span>
          <Segmented
            class="flex-1"
            value={n}
            onChange={setN}
            options={[1, 3, 6].map((k) => ({ value: k, label: String(k) }))}
          />
        </div>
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
        <Card flush class="pb-1">
          <div class="no-scrollbar overflow-x-auto px-2 pt-2">
            <table class="w-full border-separate border-spacing-[3px] text-center text-xs">
              <thead>
                <tr class="text-mute">
                  <th class="sticky start-0 z-[1] bg-card px-1 text-start font-semibold">الفريق</th>
                  {gws.map((g) => (
                    <th key={g} class="min-w-12 font-semibold">
                      ج{g}
                    </th>
                  ))}
                  <th class="font-semibold">{kind === 'att' ? 'أهداف' : 'CS'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.team}>
                    <tr onClick={() => setOpen(open === r.team ? null : r.team)} class="cursor-pointer">
                      <td class={`sticky start-0 z-[1] px-1 text-start font-bold ltr ${open === r.team ? 'bg-card2 text-brand' : 'bg-card'}`}>{a.team(r.team)}</td>
                      {r.gws.slice(0, n).map((games, i) => (
                        <td key={i} class="p-0 align-top">
                          {games.length === 0 ? (
                            <div class="rounded-md border border-dashed border-line py-1.5 text-mute">-</div>
                          ) : (
                            <div class="flex flex-col gap-[2px]">
                              {games.map((g, j) => (
                                <div key={j} class="rounded-md py-1.5 font-semibold ltr" style={{ background: LEVEL_BG[level(val(g), q)] }}>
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
                        <td colSpan={n + 2} class="rounded-lg bg-card2 p-2.5 text-start text-[13px] leading-6 text-mute">
                          {r.gws.slice(0, n).map((games, i) => (
                            <div key={i}>
                              <b class="text-ink">ج{gws[i]}</b>:{' '}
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
          <div class="flex items-center justify-between gap-2 px-3 pt-2 text-xs text-mute">
            <span>أسهل</span>
            <span class="flex flex-1 gap-1">
              {[1, 2, 3, 4, 5].map((l) => (
                <span key={l} class="h-2 flex-1 rounded-full" style={{ background: LEVEL_BG[l] }} />
              ))}
            </span>
            <span>أصعب</span>
          </div>
          <div class="px-3 pb-2">
            <Help label="إزاي تقرا الجدول؟">
              <p>الحروف الكبيرة = على أرضه، والصغيرة = خارج ملعبه. الأخضر أسهل والأحمر أصعب.</p>
              <p>الرقم في الآخر مجموع {kind === 'att' ? 'الأهداف المتوقعة' : 'احتمالات الكلين شيت'} (الدبل بيتجمع). اضغط على فريق للتفاصيل.</p>
              <p>قوة هجوم ودفاع كل فريق محسوبة من نتايجه الحقيقية.</p>
            </Help>
          </div>
        </Card>
      )}
      {a.model && <Updated at={a.model.modelAt} offline={a.offline} />}
    </Page>
  );
}
