import { useEffect, useMemo, useState } from 'preact/hooks';
import { sellingPrice, type PlayerRow, type PlayerStats } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { POS_SHORT, price, row } from '../analysisUi';
import { navigate } from '../router';
import type { TeamView } from '../types';
import { Badge, cairo, Card, ErrorBox, Icon, Money, Note, Page, PageHeader, Skeleton, Stat, Stats, TeamTag, Updated } from '../ui';

/** ±100% = التغيير الليلة غالبًا، وبنعرض اللي عدّى 70% كمان (قرّب) */
const NEAR = 70;

function PRow(p: { r: PlayerRow; s: PlayerStats; team: (id: number) => string; mine: boolean; extra?: string }) {
  const pct = p.s.pricePct;
  const up = pct > 0;
  const tone = up ? 'text-brand' : pct < 0 ? 'text-bad' : 'text-mute';
  return (
    <li>
      <button type="button" class="row-press flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start" onClick={() => navigate(`/player?id=${row.id(p.r)}`)}>
        <TeamTag class="w-11 shrink-0 text-center">{p.team(row.team(p.r))}</TeamTag>
        <span class="min-w-0 flex-1">
          <span class="flex items-center gap-1.5 font-semibold">
            <bdi class="truncate">{row.name(p.r)}</bdi>
            {p.mine && <Icon name="star" fill class="h-3.5 w-3.5 shrink-0 text-warn" />}
          </span>
          <span class="block text-xs text-mute">
            <span>{POS_SHORT[row.type(p.r)]}</span> · <Money v={row.price(p.r)} /> · <bdi class="ltr">{row.owned(p.r).toFixed(1)}%</bdi>
          </span>
          {p.extra && <span class="mt-0.5 block text-xs text-warn">{p.extra}</span>}
        </span>
        <span class={`flex shrink-0 items-center gap-1 text-sm font-bold ${tone}`}>
          {pct !== 0 && <Icon name={up ? 'trendUp' : 'trendDown'} class="h-4 w-4" stroke={2.2} />}
          <bdi class="ltr">{pct > 0 ? '+' : pct < 0 ? '−' : ''}{Math.abs(pct)}%</bdi>
        </span>
      </button>
    </li>
  );
}

export function Prices() {
  const a = useAnalysis();
  const [tv, setTv] = useState<TeamView | null>(null);
  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setTv(r.data))
      .catch(() => {});
  }, []);
  const squad = new Map((tv?.team?.squad ?? []).map((p) => [p.id, p]));

  const all = useMemo(
    () =>
      (a.model?.players ?? [])
        .map((r) => ({ r, s: a.stats.get(row.id(r)) }))
        .filter((x): x is { r: PlayerRow; s: PlayerStats } => !!x.s && row.status(x.r) !== 'u'),
    [a.model, a.stats],
  );
  const rising = all.filter((x) => x.s.pricePct >= NEAR).sort((x, y) => y.s.pricePct - x.s.pricePct);
  const falling = all.filter((x) => x.s.pricePct <= -NEAR).sort((x, y) => x.s.pricePct - y.s.pricePct);
  const changed = all.filter((x) => x.s.costChangeEvent !== 0).sort((x, y) => y.s.costChangeEvent - x.s.costChangeEvent);
  const mineRows = all.filter((x) => squad.has(row.id(x.r))).sort((x, y) => Math.abs(y.s.pricePct) - Math.abs(x.s.pricePct));

  /** أثر التغيير على فلوس بيعك */
  const effect = (r: PlayerRow, s: PlayerStats) => {
    const p = squad.get(row.id(r));
    if (!p || Math.abs(s.pricePct) < NEAR) return undefined;
    const now = row.price(r);
    const after = sellingPrice(p.purchase, now + (s.pricePct > 0 ? 1 : -1));
    const diff = after - p.sell;
    if (diff === 0) return s.pricePct > 0 ? 'لو سعره زاد، فلوس بيعك مش هتزيد (لازم يزيد مرتين)' : undefined;
    return `لو ${s.pricePct > 0 ? 'غلي' : 'رخص'}: فلوس بيعك تبقى \u2066£${price(after)}\u2069 (\u2066${diff > 0 ? '+' : '−'}${price(Math.abs(diff))}\u2069)`;
  };

  const List = (p: { title: string; icon: 'trendUp' | 'trendDown' | 'swap'; tone: string; items: { r: PlayerRow; s: PlayerStats }[]; empty: string; max?: number }) => (
    <Card
      flush
      title={
        <span class="flex items-center gap-2">
          <Icon name={p.icon} class={`h-5 w-5 ${p.tone}`} stroke={2.2} />
          {p.title}
        </span>
      }
      action={<Badge>{p.items.length}</Badge>}
    >
      {p.items.length === 0 ? (
        <p class="px-4 pb-4 text-sm text-mute">{p.empty}</p>
      ) : (
        <ul class="divide-y divide-line border-t border-line">
          {p.items.slice(0, p.max ?? 15).map((x) => (
            <PRow key={row.id(x.r)} r={x.r} s={x.s} team={a.team} mine={squad.has(row.id(x.r))} extra={effect(x.r, x.s)} />
          ))}
        </ul>
      )}
    </Card>
  );

  const mineNear = mineRows.filter((x) => Math.abs(x.s.pricePct) >= NEAR);
  return (
    <Page>
      <PageHeader
        title="الأسعار"
        sub={<>التغيير الجاي: {tv?.priceDeadline ? cairo(tv.priceDeadline, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '-'}</>}
        back
      />
      {a.loading && <Skeleton h="h-96" />}
      {a.error === 'pending' && <Note>البيانات لسه بتتحمل على السيرفر. ارجع بعد شوية.</Note>}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}
      {tv?.team && all.length > 0 && (
        <Card title="فريقك" flush>
          <div class="px-4 pb-3">
            <Stats cols={3}>
              <Stat label="قيمة الفريق" value={<Money v={tv.team.value} />} center />
              <Stat label="لو بعت الكل" value={<Money v={tv.team.sellValue} />} sub="مع البنك" center />
              <Stat label="البنك" value={<Money v={tv.team.bank} />} center />
            </Stats>
          </div>
          {mineNear.length ? (
            <ul class="divide-y divide-line border-t border-line">
              {mineNear.map((x) => (
                <PRow key={row.id(x.r)} r={x.r} s={x.s} team={a.team} mine extra={effect(x.r, x.s)} />
              ))}
            </ul>
          ) : (
            <p class="flex items-center gap-2 border-t border-line px-4 py-3 text-sm text-mute">
              <Icon name="check" class="h-4 w-4 text-brand" stroke={2.4} />
              مفيش حد من لعيبتك قريب من تغيير السعر الليلة.
            </p>
          )}
        </Card>
      )}
      {all.length > 0 && (
        <>
          <List title="سعرهم هيزيد (أو قرّب)" icon="trendUp" tone="text-brand" items={rising} empty="مفيش لاعب سعره قرّب يزيد الليلة." />
          <List title="سعرهم هيقل (أو قرّب)" icon="trendDown" tone="text-bad" items={falling} empty="مفيش لاعب سعره قرّب يقل الليلة." />
          <List title="اتغيروا من أول الجولة" icon="swap" tone="text-mute" items={changed} empty="مفيش تغييرات أسعار من أول الجولة." max={30} />
        </>
      )}
      <p class="text-center text-xs text-faint">النسبة = توقع FPL نفسه للّيلة (100% يعني هيتغير).</p>
      {a.model && <Updated at={a.model.playersAt} offline={a.offline} />}
    </Page>
  );
}
