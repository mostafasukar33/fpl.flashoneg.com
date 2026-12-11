import { useEffect, useMemo, useState } from 'preact/hooks';
import { rangeLabel, translateNews } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { getCompare, LEVEL_BG, level, POS_AR, price, quintiles, r1, row, sum, toggleCompare } from '../analysisUi';
import { navigate, useRoute } from '../router';
import { Badge, Btn, Card, ErrorBox, HeaderBtn, Help, Icon, Money, Name, Note, Page, PageHeader, Range, Skeleton, Stats, TeamTag } from '../ui';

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
  <div class="px-1.5 py-2.5 text-center">
    <div class="ltr text-lg font-bold leading-tight">{p.value}</div>
    <div class="text-[13px] text-mute">{p.label}</div>
    {p.hint && <div class="text-[12px] text-faint">{p.hint}</div>}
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
      .catch(() => setErr('حصلت مشكلة في تحميل تاريخ اللاعب من FPL'));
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

  if (!id)
    return (
      <Page>
        <PageHeader title="لاعب" back="/players" />
        <Note>مفيش لاعب</Note>
      </Page>
    );
  const inCmp = cmp.includes(id);
  return (
    <Page>
      <PageHeader
        back="/players"
        title={r ? <Name>{row.name(r)}</Name> : '...'}
        sub={r ? <>{POS_AR[row.type(r)]} · <bdi>{a.team(row.team(r))}</bdi></> : undefined}
        actions={
          <HeaderBtn icon={inCmp ? 'check' : 'swap'} on={inCmp} onClick={() => setCmp(toggleCompare(id))}>
            {inCmp ? 'في المقارنة' : 'قارن'}
          </HeaderBtn>
        }
      />

      {r && (
        <div class="flex flex-wrap items-center gap-1.5">
          <TeamTag class="!text-[13px] !leading-6">{a.team(row.team(r))}</TeamTag>
          <Badge tone="cyan">
            <Money v={row.price(r)} />
          </Badge>
          <Badge>ملكية <bdi class="ltr">{row.owned(r).toFixed(1)}%</bdi></Badge>
          {pStart !== undefined && <Badge tone={pStart >= 0.75 ? 'brand' : pStart >= 0.5 ? 'warn' : 'bad'}>يبدأ الجاية {Math.round(pStart * 100)}%</Badge>}
        </div>
      )}
      {cmp.length >= 2 && inCmp && (
        <Btn kind="soft" icon="swap" class="w-full" onClick={() => navigate(`/compare?ids=${cmp.join(',')}`)}>
          افتح المقارنة ({cmp.length})
        </Btn>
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
        <Card title="توقعنا للجولات الجاية" sub={`${r1(sum(xp))} نقطة في ${gws.length} جولات`}>
          <div class="flex items-end gap-1.5">
            {gws.map((g, i) => {
              const games = fdrRow?.gws[i] ?? [];
              return (
                <div key={g} class="flex flex-1 flex-col items-center gap-1">
                  <span class="text-xs font-semibold ltr">{r1(xp[i] ?? 0)}</span>
                  <div class={`w-full rounded-md ${i === 0 ? 'bg-brand' : 'bg-brand/45'}`} style={{ height: `${Math.max(4, ((xp[i] ?? 0) / maxXp) * 90)}px` }} />
                  <span class="text-[12px] text-mute">ج{g}</span>
                  <div class="flex w-full flex-col gap-[2px]">
                    {games.length === 0 ? (
                      <span class="rounded border border-dashed border-line text-center text-[12px] text-mute">-</span>
                    ) : (
                      games.map((x, j) => (
                        <span key={j} class="ltr rounded text-center text-[12px] font-semibold" style={{ background: LEVEL_BG[level(x.xgFor, qAtt)] }}>
                          {x.home ? a.team(x.opp) : a.team(x.opp).toLowerCase()}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div class="mt-3 space-y-1 border-t border-line pt-3 text-xs text-mute">
            {a.result?.range?.[id] && (
              <p class="flex items-center gap-1.5">
                الجولة الجاية: <Range r={a.result.range[id]} label={rangeLabel} />
              </p>
            )}
            {row.epNext(r) > 0 && <p>توقع FPL الرسمي للجاية {r1(row.epNext(r))}</p>}
          </div>
          <Help label="الألوان معناها إيه؟">
            <p>لون الخصم = سهولة الماتش للهجوم: أخضر سهل، وأحمر صعب. الحروف الكبيرة = في ملعبه، والصغيرة = خارج ملعبه.</p>
          </Help>
        </Card>
      )}

      {s && (
        <Card title="الموسم">
          <Stats cols={4}>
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
          </Stats>
        </Card>
      )}

      {s && r && (
        <Card title="السعر والسوق">
          <Stats cols={3}>
            <Stat label="من أول الموسم" value={`${s.costChangeStart >= 0 ? '+' : ''}${price(s.costChangeStart)}`} />
            <Stat label="داخلين الجولة دي" value={s.transfersIn.toLocaleString('en-US')} />
            <Stat label="خارجين الجولة دي" value={s.transfersOut.toLocaleString('en-US')} />
          </Stats>
          <p class={`mt-3 flex items-center gap-2 text-sm font-semibold ${s.pricePct >= 70 ? 'text-brand' : s.pricePct <= -70 ? 'text-bad' : 'text-mute'}`}>
            <Icon name={s.pricePct >= 70 ? 'trendUp' : s.pricePct <= -70 ? 'trendDown' : 'minus'} class="h-5 w-5" />
            {s.pricePct >= 100
              ? 'سعره غالبًا هيزيد الليلة'
              : s.pricePct <= -100
                ? 'سعره غالبًا هيقل الليلة'
                : s.pricePct >= 70
                  ? `سعره قرّب يزيد (${s.pricePct}%)`
                  : s.pricePct <= -70
                    ? `سعره قرّب يقل (${Math.abs(s.pricePct)}%)`
                    : `السعر ثابت الليلة غالبًا (${s.pricePct}%)`}
          </p>
        </Card>
      )}

      <Card title="آخر الجولات" flush>
        {err && <div class="px-4 pb-4"><ErrorBox>{err}</ErrorBox></div>}
        {!sum6 && !err && <div class="px-4 pb-4"><Skeleton h="h-32" /></div>}
        {sum6 && (
          <table class="w-full text-center text-sm">
            <thead class="border-t border-line bg-card2/60 text-xs text-mute">
              <tr class="[&>th]:py-2 [&>th]:font-semibold">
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
                <tr key={i} class="border-t border-line [&>td]:py-2.5">
                  <td class="font-semibold text-mute">{h.round}</td>
                  <td class="ltr">{h.was_home ? a.team(h.opponent_team) : a.team(h.opponent_team).toLowerCase()}</td>
                  <td>{h.minutes}</td>
                  <td class="ltr">
                    {h.goals_scored}/{h.assists}
                  </td>
                  <td>{r1(Number(h.expected_goals) + Number(h.expected_assists))}</td>
                  <td>
                    <span class={`inline-block min-w-8 rounded-lg px-1.5 font-bold ${h.total_points >= 6 ? 'bg-brand/15 text-brand' : h.total_points <= 1 ? 'text-mute' : ''}`}>{h.total_points}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </Page>
  );
}
