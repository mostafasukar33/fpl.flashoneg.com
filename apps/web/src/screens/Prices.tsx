import { useEffect, useMemo, useState } from 'preact/hooks';
import { sellingPrice, type PlayerRow, type PlayerStats } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { POS_EN, price, row } from '../analysisUi';
import { navigate } from '../router';
import type { TeamView } from '../types';
import { cairo, Card, ErrorBox, Note, Skeleton, Updated } from '../ui';

/** ±100% = التغيير الليلة غالبًا، وبنعرض اللي عدّى 70% كمان (قرّب) */
const NEAR = 70;

function Row(p: { r: PlayerRow; s: PlayerStats; team: (id: number) => string; mine: boolean; extra?: string }) {
  const pct = p.s.pricePct;
  return (
    <li>
      <button class="flex w-full items-center gap-2 px-3 py-2 text-start" onClick={() => navigate(`/player?id=${row.id(p.r)}`)}>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">
            {p.mine && <span class="me-1">⭐</span>}
            <bdi>{row.name(p.r)}</bdi>
          </span>
          <span class="block text-xs text-mute ltr text-end">
            {p.team(row.team(p.r))} · {POS_EN[row.type(p.r)]} · £{price(row.price(p.r))} · {row.owned(p.r).toFixed(1)}%
          </span>
          {p.extra && <span class="block text-xs text-warn">{p.extra}</span>}
        </span>
        <span class={`w-16 text-center text-sm font-semibold ltr ${pct > 0 ? 'text-brand' : pct < 0 ? 'text-bad' : 'text-mute'}`}>
          {pct > 0 ? '+' : ''}
          {pct}%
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
    if (diff === 0) return s.pricePct > 0 ? 'لو غلي، فلوس بيعك مش هتزيد (محتاج يغلى مرتين)' : undefined;
    return `لو ${s.pricePct > 0 ? 'غلي' : 'رخص'}: فلوس بيعك تبقى ${price(after)} (\u2066${diff > 0 ? '+' : ''}${price(diff)}\u2069)`;
  };

  const List = (p: { title: string; items: { r: PlayerRow; s: PlayerStats }[]; empty: string; max?: number }) => (
    <Card title={`${p.title} (${p.items.length})`} class="!px-0 !pb-1">
      {p.items.length === 0 ? (
        <p class="px-4 pb-3 text-sm text-mute">{p.empty}</p>
      ) : (
        <ul class="divide-y divide-line">
          {p.items.slice(0, p.max ?? 15).map((x) => (
            <Row key={row.id(x.r)} r={x.r} s={x.s} team={a.team} mine={squad.has(row.id(x.r))} extra={effect(x.r, x.s)} />
          ))}
        </ul>
      )}
    </Card>
  );

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">الأسعار</h1>
        <p class="text-xs text-mute">
          توقع FPL نفسه للّيلة (100% = هيتغير). التغيير الجاي{' '}
          {tv?.priceDeadline ? cairo(tv.priceDeadline, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '-'} بتوقيت القاهرة.
        </p>
      </header>
      {a.loading && <Skeleton h="h-96" />}
      {a.error === 'pending' && <Note>البيانات لسه بتتحمل على السيرفر. ارجع بعد شوية.</Note>}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}
      {tv?.team && all.length > 0 && (
        <Card title="فريقك">
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-xl bg-card2 p-2">
              <div class="font-semibold ltr">£{price(tv.team.value)}</div>
              <div class="text-[13px] text-mute">قيمة الفريق</div>
            </div>
            <div class="rounded-xl bg-card2 p-2">
              <div class="font-semibold ltr">£{price(tv.team.sellValue)}</div>
              <div class="text-[13px] text-mute">لو بعت الكل + البنك</div>
            </div>
            <div class="rounded-xl bg-card2 p-2">
              <div class="font-semibold ltr">£{price(tv.team.bank)}</div>
              <div class="text-[13px] text-mute">البنك</div>
            </div>
          </div>
          {mineRows.some((x) => Math.abs(x.s.pricePct) >= NEAR) ? (
            <ul class="mt-2 divide-y divide-line">
              {mineRows
                .filter((x) => Math.abs(x.s.pricePct) >= NEAR)
                .map((x) => (
                  <Row key={row.id(x.r)} r={x.r} s={x.s} team={a.team} mine extra={effect(x.r, x.s)} />
                ))}
            </ul>
          ) : (
            <p class="mt-3 text-sm text-mute">مفيش حد من لعيبتك قريب من تغيير السعر الليلة.</p>
          )}
        </Card>
      )}
      {all.length > 0 && (
        <>
          <List title="📈 هيغلى أو قرّب" items={rising} empty="مفيش حد قريب يغلى الليلة." />
          <List title="📉 هيرخص أو قرّب" items={falling} empty="مفيش حد قريب يرخص الليلة." />
          <List title="اتغيروا من أول الجولة" items={changed} empty="مفيش تغييرات أسعار من أول الجولة." max={30} />
        </>
      )}
      {a.model && <Updated at={a.model.playersAt} offline={a.offline} />}
    </main>
  );
}
