import { useEffect, useMemo, useState } from 'preact/hooks';
import { CHIP_AR, leagueInsight, leagueLive, unpackPicks, type PickRow, type Rival } from '@fpl/core';
import { api, cachedGet } from '../api';
import { useLive } from '../live';
import { navigate, useRoute } from '../router';
import type { TeamView } from '../types';
import { Fragment } from 'preact';
import { Badge, Card, Empty, ErrorBox, Fold, Help, Icon, Name, Note, Page, PageHeader, Pill, ScrollRow, Skeleton, Stat, Stats, SubHead, ago, cairo } from '../ui';

interface LeagueResp {
  gw: number;
  league: { id: number; name: string; size: number | null };
  ready: boolean;
  done: boolean;
  rivals: (Omit<Rival, 'picks'> & { picks: PickRow[] })[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const CHIP_SHORT: Record<string, string> = { wildcard: 'WC', freehit: 'FH', bboost: 'BB', '3xc': 'TC' };

export function League() {
  const { search } = useRoute();
  const [tv, setTv] = useState<TeamView | null>(null);
  const [data, setData] = useState<LeagueResp | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  // الجدول (D61): أول 10، وانت واللي حواليك، والباقي ورا "اعرض كل الفرق"
  const [all, setAll] = useState(false);

  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setTv(r.data))
      .catch(() => setErr('حصلت مشكلة في تحميل فريقك'));
  }, []);
  const team = tv?.team;
  const leagues = (team?.leagues ?? []).filter((l) => (tv?.followed?.length ? tv.followed.includes(l.id) : (l.size ?? 0) <= 100));
  const id = Number(new URLSearchParams(search).get('id')) || leagues[0]?.id || null;

  useEffect(() => {
    if (!id) return;
    setData(null);
    api<LeagueResp>('GET', `/api/league?id=${id}`)
      .then(setData)
      .catch(() => setErr('حصلت مشكلة في تحميل الدوري'));
  }, [id]);

  const lv = useLive(data?.ready ? data.gw : null);
  const rivals = useMemo<Rival[]>(() => (data?.rivals ?? []).map((r) => ({ ...r, picks: unpackPicks(r.picks) })), [data]);
  const table = useMemo(() => (lv.ctx && lv.meta && rivals.length ? leagueLive(rivals, lv.ctx, lv.meta.type) : []), [lv.ctx, lv.meta, rivals]);
  const me = rivals.find((r) => r.entry === team?.teamId) ?? null;
  const ins = useMemo(() => (rivals.length && data ? leagueInsight(rivals.filter((r) => r.entry !== team?.teamId), me, data.gw) : null), [rivals, data, me, team]);
  const name = lv.meta?.name ?? ((x: number) => `#${x}`);

  const mine = table.find((x) => x.entry === team?.teamId) ?? null;
  const myIdx = table.findIndex((x) => x.entry === team?.teamId);
  const short = !all && table.length > 15;
  const shownRows = table.map((r, i) => ({ r, i })).filter(({ i }) => !short || i < 10 || (myIdx >= 0 && Math.abs(i - myIdx) <= 2));
  return (
    <Page>
      <PageHeader
        title="الدوري لايف"
        sub={data?.ready && lv.at ? `الجولة ${data.gw} · اتحدّث ${cairo(lv.at, { hour: 'numeric', minute: '2-digit' })} (${ago(lv.at)})` : data ? `الجولة ${data.gw}` : undefined}
      />

      {leagues.length > 1 && (
        <ScrollRow>
          {leagues.map((l) => (
            <Pill key={l.id} on={l.id === id} onClick={() => navigate(`/league?id=${l.id}`, true)}>
              <Name>{l.name}</Name>
            </Pill>
          ))}
        </ScrollRow>
      )}

      {err && <ErrorBox>{err}</ErrorBox>}
      {!team && !err && <Skeleton h="h-72" />}
      {team && !leagues.length && <Empty icon="trophy" title="مفيش دوريات متابَعة" sub="اختارها من الإعدادات ← الدوريات" />}
      {data && !data.ready && <Note>تشكيلات المنافسين بتظهر بعد الديدلاين بحوالي 45 دقيقة. جرّب تاني بعدها.</Note>}
      {data?.ready && !table.length && <Skeleton h="h-72" />}

      {mine && (
        <Stats cols={3} class="card">
          <Stat
            label="مركزك"
            value={
              <bdi class="ltr">
                {mine.rank}
                <span class="text-sm font-normal text-mute">/{table.length}</span>
              </bdi>
            }
            sub={
              mine.startRank !== mine.rank ? (
                <span class="inline-flex items-center gap-0.5">
                  <Icon name={mine.startRank > mine.rank ? 'up' : 'dn'} class="h-3 w-3" stroke={2.6} />
                  {Math.abs(mine.startRank - mine.rank)} من وقت الديدلاين
                </span>
              ) : (
                'نفس مركز الديدلاين'
              )
            }
            tone={mine.startRank > mine.rank ? 'up' : mine.startRank < mine.rank ? 'down' : undefined}
          />
          <Stat label="نقط الجولة" value={mine.gwPoints} />
          <Stat
            label={table[0] && table[0].entry !== mine.entry ? 'الفرق عن المتصدر' : 'أنت المتصدر'}
            value={table[0] && table[0].entry !== mine.entry ? table[0].total - mine.total : <Icon name="trophy" class="h-6 w-6 text-warn" />}
            sub={table[0] && table[0].entry !== mine.entry ? 'نقطة' : undefined}
          />
        </Stats>
      )}

      {table.length > 0 && (
        <Card title={<bdi>{data!.league.name}</bdi>} sub={`${table.length} فريق · اضغط على أي فريق عشان تقارنه بفريقك`} flush>
          <div class="flex items-center gap-2 border-t border-line bg-card2/60 px-4 py-2 text-xs font-semibold text-mute">
            <span class="w-9">#</span>
            <span class="flex-1">الفريق</span>
            <span class="w-11 text-center">الجولة</span>
            <span class="w-12 text-center">المجموع</span>
          </div>
          <ul class="divide-y divide-line border-t border-line">
            {shownRows.map(({ r, i }, k) => {
              const gap = k > 0 ? i - shownRows[k - 1]!.i - 1 : 0;
              const isMe = r.entry === team?.teamId;
              const d = r.startRank - r.rank;
              const isOpen = open === r.entry;
              return (
                <Fragment key={r.entry}>
                  {gap > 0 && (
                    <li class="bg-card2/40 px-4 py-1 text-center text-xs text-faint" aria-hidden>
                      ⋯ {gap} {gap === 1 ? 'فريق' : 'فرق'} ⋯
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      class={`row-press flex w-full items-center gap-2 px-4 py-2.5 text-start ${isMe ? 'bg-brand/8 shadow-[inset_-3px_0_0_var(--color-brand)]' : ''}`}
                      onClick={() => setOpen(isOpen ? null : r.entry)}
                      aria-expanded={isOpen}
                    >
                      <span class="w-9 shrink-0">
                        <span class="block font-bold leading-tight">{r.rank}</span>
                        {d !== 0 && (
                          <span class={`flex items-center text-[11px] font-semibold ${d > 0 ? 'text-brand' : 'text-bad'}`}>
                            <Icon name={d > 0 ? 'up' : 'dn'} class="h-2.5 w-2.5" stroke={3} />
                            {Math.abs(d)}
                          </span>
                        )}
                      </span>
                      <span class="min-w-0 flex-1">
                        <span class="flex items-center gap-1.5">
                          <span class={`truncate ${isMe ? 'font-bold' : 'font-semibold'}`}>
                            <Name>{r.name}</Name>
                          </span>
                          {r.chip && (
                            <Badge tone="cyan" class="!leading-5">
                              {CHIP_SHORT[r.chip] ?? r.chip}
                            </Badge>
                          )}
                        </span>
                        <span class="flex items-center gap-1 truncate text-xs text-mute">
                          <span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-raise text-[9px] font-bold text-ink">C</span>
                          <Name>{r.captain ? name(r.captain) : '-'}</Name>
                          {r.toPlay ? ` · باقي ${r.toPlay} ${r.toPlay === 1 ? 'لاعب' : 'لاعبين'}` : ''}
                          {r.hits ? ` · -${r.hits}` : ''}
                        </span>
                      </span>
                      <span class="w-11 shrink-0 text-center text-lg font-bold">{r.gwPoints}</span>
                      <span class="w-12 shrink-0 text-center text-mute">{r.total}</span>
                    </button>
                  </li>
                  {isOpen && (
                    <li class="fade-in bg-card2/50 px-4 py-3">
                      <Compare rival={r.live.players} mine={mine?.live.players ?? []} name={name} />
                    </li>
                  )}
                </Fragment>
              );
            })}
          </ul>
          {table.length > 15 && (
            <button type="button" class="row-press flex min-h-11 w-full items-center justify-center gap-1 border-t border-line text-sm font-semibold text-brand" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? 'اعرض أقل' : `اعرض كل الفرق (${table.length})`}
              <Icon name="down" class={`h-4 w-4 transition-transform ${all ? 'rotate-180' : ''}`} />
            </button>
          )}
          <p class="border-t border-line px-4 py-2.5 text-xs text-faint">الترتيب بقاعدة FPL: المجموع، وبعده الأقل في خصم التبديلات.</p>
        </Card>
      )}

      {ins && (
        <>
          <Card title="الكباتن في الدوري">
            <ul class="space-y-2.5">
              {ins.captains.slice(0, 5).map((c, i) => (
                <li key={c.id} class="text-sm">
                  <div class="mb-1 flex items-center justify-between">
                    <span class="font-semibold">
                      <Name>{name(c.id)}</Name>
                    </span>
                    <span class="font-bold">{pct(c.pct)}</span>
                  </div>
                  <div class="h-2 rounded-full bg-card2">
                    <div class={`h-2 rounded-full ${i === 0 ? 'bg-brand' : 'bg-brand/50'}`} style={{ width: pct(c.pct) }} />
                  </div>
                </li>
              ))}
            </ul>
            {ins.chips.length > 0 && (
              <p class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-mute">
                الشيبس الجولة دي:
                {ins.chips.map((c) => (
                  <Badge key={c.chip} tone="cyan">
                    {CHIP_AR[c.chip] ?? c.chip} ×{c.n}
                  </Badge>
                ))}
              </p>
            )}
          </Card>

          <Card title="لاعبين بيأثروا على ترتيبك" sub="على حسب امتلاكهم عند منافسيك (EO)">
            {ins.threats.length > 0 && (
              <div class="mb-4">
                <SubHead class="mb-0.5">
                  <span class="inline-flex items-center gap-1.5 text-sm text-ink">
                    <Icon name="alert" class="h-4 w-4 text-bad" />
                    عند منافسيك ومش عندك
                  </span>
                </SubHead>
                <p class="mb-2 text-xs text-mute">لو جابوا نقط، ترتيبك بينزل.</p>
                <ul class="flex flex-wrap gap-1.5">
                  {ins.threats.map((t) => (
                    <li key={t.id}>
                      <Badge tone="bad" class="!px-2.5 !text-sm !leading-7">
                        <Name>{name(t.id)}</Name>
                        <span class="font-normal opacity-80">{pct(t.eo)}</span>
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {ins.differentials.length > 0 && (
              <div>
                <SubHead class="mb-0.5">
                  <span class="inline-flex items-center gap-1.5 text-sm text-ink">
                    <Icon name="zap" class="h-4 w-4 text-brand" />
                    عندك وقليل عند منافسيك
                  </span>
                </SubHead>
                <p class="mb-2 text-xs text-mute">لو جابوا نقط، ترتيبك بيطلع.</p>
                <ul class="flex flex-wrap gap-1.5">
                  {ins.differentials.map((t) => (
                    <li key={t.id}>
                      <Badge tone="brand" class="!px-2.5 !text-sm !leading-7">
                        <Name>{name(t.id)}</Name>
                        <span class="font-normal opacity-80">{pct(t.eo)}</span>
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Fold id="league-chips" title="الشيبس المتبقية مع منافسيك" sub={`${ins.chipsLeft.filter((c) => c.chips.length).length} فريق لسه معاهم شيبس`}>
            <ul class="divide-y divide-line text-sm">
              {ins.chipsLeft
                .filter((c) => c.chips.length)
                .map((c) => (
                  <li key={c.entry} class="flex items-center justify-between gap-2 px-4 py-2">
                    <span class="truncate">
                      <Name>{c.name}</Name>
                    </span>
                    <span class="flex shrink-0 gap-1">
                      {c.chips.map((x) => (
                        <Badge key={x} class="!leading-5">
                          {CHIP_SHORT[x]}
                        </Badge>
                      ))}
                    </span>
                  </li>
                ))}
            </ul>
            <div class="px-4 pb-3">
              <Help label="الحروف دي معناها إيه؟">
                <p>WC وايلد كارد · FH فري هيت · BB بنش بوست · TC تريبل كابتن.</p>
                <p>شيبس النصف الأول بتنتهي بعد الجولة 19.</p>
              </Help>
            </div>
          </Fold>
        </>
      )}
    </Page>
  );
}

function Compare(p: { rival: { id: number; mult: number; points: number }[]; mine: { id: number; mult: number }[]; name: (id: number) => string }) {
  const mineIds = new Set(p.mine.filter((x) => x.mult > 0).map((x) => x.id));
  const xi = p.rival.filter((x) => x.mult > 0);
  return (
    <div>
      <ul class="flex flex-wrap gap-1.5">
        {xi.map((x) => (
          <li key={x.id} class={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs ${mineIds.has(x.id) ? 'bg-card text-mute' : 'bg-bad/12 font-semibold text-ink'}`}>
            <Name>{p.name(x.id)}</Name>
            <span class="font-bold">{x.points * x.mult}</span>
            {x.mult >= 2 && <span class="grid h-4 w-4 place-items-center rounded-full bg-brand text-[9px] font-bold text-onbrand">C</span>}
          </li>
        ))}
      </ul>
      <p class="mt-2 flex items-center gap-3 text-xs text-mute">
        <span class="inline-flex items-center gap-1">
          <span class="h-2.5 w-2.5 rounded-sm bg-bad/40" />
          مش عندك
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="h-2.5 w-2.5 rounded-sm bg-card ring-1 ring-line2" />
          عند الفريقين
        </span>
      </p>
    </div>
  );
}
