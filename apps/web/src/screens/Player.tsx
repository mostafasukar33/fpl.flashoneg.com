import { useEffect, useMemo, useState } from 'preact/hooks';
import { rangeLabel, translateNews } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { getCompare, LEVEL_BG, level, POS_AR, price, quintiles, r1, row, sum, toggleCompare } from '../analysisUi';
import { navigate, useRoute } from '../router';
import { Btn, Card, ErrorBox, Name, Note, Range, Skeleton } from '../ui';

interface Summary {
  history: {
    round: number;
    opponent_team: number;
    was_home: boolean;
    total_points: number;
    minutes: number;
    goals_scored: number;
    assists: number;
    clean_sheets: number;
    bonus: number;
    expected_goals: string;
    expected_assists: string;
    value: number;
  }[];
}

const Stat = (p: { label: string; value: string | number; hint?: string }) => (
  <div class="rounded-xl bg-card2 p-2 text-center">
    <div class="text-base font-semibold ltr">{p.value}</div>
    <div class="text-[13px] text-mute">{p.label}</div>
    {p.hint && <div class="text-[12px] text-mute">{p.hint}</div>}
  </div>
);

export function Player() {
  const { search } = useRoute();
  const id = Number(new URLSearchParams(search).get('id'));
  const a = useAnalysis();
  const [sum6, setSum] = useState<Summary | null>(null);
  const [err, setErr] = useState('');
  const [cmp, setCmp] = useState(getCompare);

  useEffect(() => {
    if (!id) return;
    setSum(null);
    cachedGet<Summary>(`/api/fpl/element-summary/${id}/`)
      .then((r) => setSum(r.data))
      .catch(() => setErr('مش قادر أجيب تاريخ اللاعب من FPL'));
  }, [id]);

  const r = a.model?.players.find((x) => row.id(x) === id);
  const s = a.stats.get(id);
  const xp = a.result?.xp[id] ?? [];
  const gws = a.result?.gws ?? [];
  const pStart = a.result?.pStart[id];
  const fdrRow = r ? a.result?.fdr.find((t) => t.team === row.team(r)) : undefined;
  const qAtt = useMemo(() => quintiles((a.result?.fdr ?? []).flatMap((t) => t.gws.flat().map((g) => g.xgFor))), [a.result]);
  const maxXp = Math.max(1, ...xp);
  const last = (sum6?.history ?? []).slice(-6).reverse();
  const per90 = (x: number) => (s && s.minutes > 0 ? r1((x / s.minutes) * 90) : '-');

  if (!id) return <main class="px-4 pt-safe">مفيش لاعب</main>;
  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-start justify-between gap-2">
        <div>
          <button class="text-sm text-mute" onClick={() => history.back()}>
            ‹ رجوع
          </button>
          <h1 class="text-xl font-bold">{r ? <Name>{row.name(r)}</Name> : '...'}</h1>
          {r && (
            <p class="text-sm text-mute">
              <bdi>{a.team(row.team(r))}</bdi> · {POS_AR[row.type(r)]} · <span class="ltr">£{price(row.price(r))}</span> · ملكية <span class="ltr">{row.owned(r).toFixed(1)}%</span>
            </p>
          )}
        </div>
        <Btn kind={cmp.includes(id) ? 'primary' : 'ghost'} onClick={() => setCmp(toggleCompare(id))}>
          {cmp.includes(id) ? '✓ في المقارنة' : '⇄ قارن'}
        </Btn>
      </header>
      {cmp.length >= 2 && cmp.includes(id) && (
        <button class="text-sm text-brand2" onClick={() => navigate(`/compare?ids=${cmp.join(',')}`)}>
          افتح المقارنة ({cmp.length}) ‹
        </button>
      )}

      {a.loading && <Skeleton h="h-64" />}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}
      {r && row.news(r) && (
        <Note kind="warn">
          {translateNews(row.news(r)) ?? <bdi>{row.news(r)}</bdi>}
          {translateNews(row.news(r)) && <span class="mt-1 block text-[13px] opacity-70"><bdi>{row.news(r)}</bdi></span>}
        </Note>
      )}

      {r && xp.length > 0 && (
        <Card title="توقعنا للجولات الجاية">
          <div class="flex items-end gap-1.5">
            {gws.map((g, i) => {
              const games = fdrRow?.gws[i] ?? [];
              return (
                <div key={g} class="flex flex-1 flex-col items-center gap-1">
                  <span class="text-xs font-semibold ltr">{r1(xp[i] ?? 0)}</span>
                  <div class="w-full rounded-t-md bg-brand/70" style={{ height: `${Math.max(4, ((xp[i] ?? 0) / maxXp) * 90)}px` }} />
                  <span class="text-[12px] text-mute">ج{g}</span>
                  <div class="flex w-full flex-col gap-[2px]">
                    {games.length === 0 ? (
                      <span class="rounded border border-dashed border-line text-center text-[12px] text-mute">-</span>
                    ) : (
                      games.map((x, j) => (
                        <span key={j} class="rounded text-center text-[12px] ltr" style={{ background: LEVEL_BG[level(x.xgFor, qAtt)] }}>
                          {x.home ? a.team(x.opp) : a.team(x.opp).toLowerCase()}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p class="mt-3 text-xs text-mute">
            المجموع {r1(sum(xp))} نقطة في {gws.length} جولات
            {pStart !== undefined && <> · احتمال يبدأ الجولة الجاية {Math.round(pStart * 100)}%</>}
            {a.result?.range?.[id] && (
              <>
                {' · الجولة الجاية '}
                <Range r={a.result.range[id]} label={rangeLabel} />
              </>
            )}
            {row.epNext(r) > 0 && <> · توقع FPL الرسمي للجاية {r1(row.epNext(r))}</>}
          </p>
        </Card>
      )}

      {s && (
        <Card title="الموسم">
          <div class="grid grid-cols-4 gap-2">
            <Stat label="نقط" value={row.points(r!)} />
            <Stat label="لكل ماتش" value={s.ppg.toFixed(1)} />
            <Stat label="دقايق" value={s.minutes} hint={`${s.starts} أساسي`} />
            <Stat label="بونص" value={s.bonus} />
            <Stat label="أهداف" value={s.goals} hint={`xG ${s.xg.toFixed(1)}`} />
            <Stat label="أسيست" value={s.assists} hint={`xA ${s.xa.toFixed(1)}`} />
            <Stat label="xGI/90" value={per90(s.xg + s.xa)} />
            <Stat label="كلين شيت" value={s.cs} />
            {row.type(r!) !== 1 && <Stat label="دفاع/90" value={s.dc90.toFixed(1)} hint="DC" />}
            <Stat label="بلنتيات" value={s.penOrder ? `#${s.penOrder}` : '-'} />
            <Stat label="كورنرات" value={s.cornerOrder ? `#${s.cornerOrder}` : '-'} />
            <Stat label="الفورمة" value={row.form(r!).toFixed(1)} />
          </div>
        </Card>
      )}

      {s && r && (
        <Card title="السعر والسوق">
          <div class="grid grid-cols-3 gap-2">
            <Stat label="من أول الموسم" value={`${s.costChangeStart >= 0 ? '+' : ''}${price(s.costChangeStart)}`} />
            <Stat label="داخلين الجولة دي" value={s.transfersIn.toLocaleString('en-US')} />
            <Stat label="خارجين الجولة دي" value={s.transfersOut.toLocaleString('en-US')} />
          </div>
          <p class="mt-3 text-sm">
            {s.pricePct >= 100
              ? '📈 غالبًا هيغلى الليلة'
              : s.pricePct <= -100
                ? '📉 غالبًا هيرخص الليلة'
                : s.pricePct >= 70
                  ? `📈 قرّب يغلى (${s.pricePct}%)`
                  : s.pricePct <= -70
                    ? `📉 قرّب يرخص (${Math.abs(s.pricePct)}%)`
                    : `السعر ثابت الليلة غالبًا (${s.pricePct}%)`}
          </p>
        </Card>
      )}

      <Card title="آخر الجولات">
        {err && <ErrorBox>{err}</ErrorBox>}
        {!sum6 && !err && <Skeleton h="h-32" />}
        {sum6 && (
          <table class="w-full text-center text-sm">
            <thead class="text-xs text-mute">
              <tr>
                <th class="font-normal">الجولة</th>
                <th class="font-normal">ضد</th>
                <th class="font-normal">دقايق</th>
                <th class="font-normal">G/A</th>
                <th class="font-normal">xGI</th>
                <th class="font-normal">نقط</th>
              </tr>
            </thead>
            <tbody>
              {last.map((h, i) => (
                <tr key={i} class="border-t border-line">
                  <td class="py-1.5">{h.round}</td>
                  <td class="ltr">{h.was_home ? a.team(h.opponent_team) : a.team(h.opponent_team).toLowerCase()}</td>
                  <td>{h.minutes}</td>
                  <td class="ltr">
                    {h.goals_scored}/{h.assists}
                  </td>
                  <td>{r1(Number(h.expected_goals) + Number(h.expected_assists))}</td>
                  <td class="font-semibold">{h.total_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </main>
  );
}
