import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, provisionalBonus, teamLive, type LivePlayer, type TeamLivePlayer } from '@fpl/core';
import { cachedGet } from '../api';
import { STATE_AR, useLive } from '../live';
import { navigate } from '../router';
import type { TeamView } from '../types';
import type { ComponentChildren } from 'preact';
import { ago, Badge, Btn, cairo, CapBadge, Card, ErrorBox, Icon, IconBtn, Name, Note, Page, PageHeader, PageSkeleton, Segmented, Stat, Stats, TeamTag } from '../ui';
import { Pitch, Spot } from '../pitch';

const POS = ['', 'حارس', 'دفاع', 'وسط', 'هجوم'];

function Ev(p: { tone: 'brand' | 'info' | 'warn' | 'bad' | 'mute'; children: ComponentChildren }) {
  const t = { brand: 'bg-brand/12 text-brand', info: 'bg-info/12 text-info', warn: 'bg-warn/14 text-warn', bad: 'bg-bad/12 text-bad', mute: 'bg-card2 text-mute' }[p.tone];
  return <span class={`inline-flex items-center gap-0.5 rounded-md px-1.5 text-[12px] font-semibold leading-5 ${t}`}>{p.children}</span>;
}

/** أحداث اللاعب (أهداف، أسيست، كروت...) كشارات صغيرة */
function Events(p: { l: LivePlayer | undefined }) {
  const e = p.l?.events;
  if (!e) return null;
  const n = (k: number) => (k > 1 ? ` ×${k}` : '');
  const out: ComponentChildren[] = [];
  if (e.goals) out.push(<Ev tone="brand">هدف{n(e.goals)}</Ev>);
  if (e.assists) out.push(<Ev tone="info">أسيست{n(e.assists)}</Ev>);
  if (e.pensSaved) out.push(<Ev tone="brand">صد بلنتي</Ev>);
  if (e.cs && p.l!.minutes >= 60) out.push(<Ev tone="mute">كلين شيت</Ev>);
  if (e.og) out.push(<Ev tone="bad">عكسي</Ev>);
  if (e.pensMissed) out.push(<Ev tone="bad">ضيّع بلنتي</Ev>);
  if (e.yellow)
    out.push(
      <span class="inline-block h-3.5 w-2.5 rounded-[2px] bg-warn" title="إنذار" />,
    );
  if (e.red) out.push(<span class="inline-block h-3.5 w-2.5 rounded-[2px] bg-bad" title="طرد" />);
  return out.length ? <span class="flex flex-wrap items-center gap-1">{out}</span> : null;
}

function Row(p: { x: TeamLivePlayer; l: LivePlayer | undefined; name: string; team: string }) {
  const { x, l } = p;
  const pts = x.points * Math.max(1, x.mult);
  const live = x.state === 'live';
  return (
    <li class={`flex min-h-14 items-center gap-3 px-4 py-2 ${x.mult === 0 ? 'opacity-55' : ''}`}>
      <TeamTag class="w-11 text-center">{p.team}</TeamTag>
      <span class="min-w-0 flex-1">
        <span class="flex flex-wrap items-center gap-1.5">
          {x.subIn && <Icon name="dn" class="h-3.5 w-3.5 text-brand" stroke={2.6} />}
          {x.subOut && <Icon name="up" class="h-3.5 w-3.5 text-bad" stroke={2.6} />}
          <span class="truncate font-semibold">
            <Name>{p.name}</Name>
          </span>
          {x.captain && x.mult >= 2 && <CapBadge v={x.mult === 3 ? 'TC' : 'C'} />}
          {x.vice && x.mult >= 2 && <CapBadge v="C" />}
          {x.captain && x.mult < 2 && <CapBadge v="V" />}
          <Events l={l} />
        </span>
        <span class={`flex items-center gap-1 text-xs ${live ? 'text-brand' : 'text-mute'}`}>
          {live && <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />}
          {STATE_AR[x.state]}
          {l && l.minutes > 0 ? ` · ${l.minutes}'` : ''}
          {l && live ? ` · BPS ${l.bps}` : ''}
          {l?.provisional ? <span class="text-warn"> · بونص +{l.provisional} مبدئي</span> : ''}
        </span>
      </span>
      <span class={`w-9 shrink-0 text-center text-xl font-bold ${x.mult === 0 ? 'text-mute' : live ? 'text-brand' : ''}`}>{pts}</span>
    </li>
  );
}

const VIEW_KEY = 'fpl.liveView';

/** لاعب على الملعب اللايف (D61): نقطه تحت اسمه، والدقيقة أو "خلص" أو ميعاد الماتش في السطر التاني */
function LiveSpot(p: { x: TeamLivePlayer; l: LivePlayer | undefined; name: string; club: string; when: string }) {
  const { x, l } = p;
  const pts = x.points * Math.max(1, x.mult);
  // السطر التاني: الدقايق اللي لعبها (والنقطة الخضرا = شغال دلوقتي)، أو "مالعبش"، أو ميعاد ماتشه لو لسه
  const st = x.state === 'live' ? `● ${l?.minutes ?? 0}'` : x.state === 'done' ? (l && l.minutes > 0 ? `${l.minutes}'` : 'مالعبش') : p.when;
  return (
    <Spot
      key={x.id}
      name={p.name}
      club={p.club}
      sub={String(pts)}
      sub2={st}
      captain={x.mult >= 2}
      triple={x.mult === 3}
      vice={x.vice && x.mult < 2}
      moved={x.subIn}
      gone={x.subOut}
      dim={x.mult === 0 && !x.subOut}
      onTap={() => navigate(`/player?id=${x.id}`)}
      tapLabel={`افتح صفحة ${p.name}`}
    />
  );
}

export function Live() {
  const [tv, setTv] = useState<TeamView | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'pitch' | 'list'>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'pitch'));
  const choose = (x: 'pitch' | 'list') => {
    setView(x);
    localStorage.setItem(VIEW_KEY, x);
  };
  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setTv(r.data))
      .catch(() => setErr('حصلت مشكلة في تحميل فريقك'));
  }, []);
  const team = tv?.team;
  const gw = team?.event ?? null;
  const lv = useLive(gw);

  if (!team || !lv.ctx || !lv.meta)
    return err || lv.error ? (
      <Page>
        <PageHeader title="لايف" />
        <ErrorBox onRetry={lv.refresh}>{err || lv.error}</ErrorBox>
      </Page>
    ) : (
      <PageSkeleton title="لايف" />
    );

  const { ctx, meta } = lv;
  const picks = team.squad.map((p) => ({ element: p.id, position: p.position, is_captain: p.isCaptain, is_vice_captain: p.isVice }));
  const r = teamLive(picks, team.activeChip, ctx, meta.type);
  const sn = (t: number) => tv?.teams[String(t)] ?? '';
  const xi = r.players.filter((p) => p.position <= 11);
  const bench = r.players.filter((p) => p.position > 11);
  const shownXi = xi.map((p) => r.players.find((x) => x.id === (r.autoSubs.find((s) => s.out === p.id)?.in ?? p.id))!);
  const left = r.toPlay + r.playing;
  const benchShown = bench.map((p) => r.players.find((x) => x.id === (r.autoSubs.find((s) => s.in === p.id)?.out ?? p.id))!);
  // ميعاد ماتش اللاعب اللي لسه ملعبش (اليوم والساعة بتوقيت القاهرة)
  const when = (id: number) => {
    const t = meta.team.get(id);
    const f = ctx.fixtures.filter((x) => (x.team_h === t || x.team_a === t) && !x.started).sort((a, b) => (a.kickoff_time ?? '').localeCompare(b.kickoff_time ?? ''))[0];
    return f?.kickoff_time ? new Date(f.kickoff_time).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'short', hour: 'numeric' }) : 'لسه';
  };
  const spot = (x: TeamLivePlayer) => <LiveSpot key={x.id} x={x} l={ctx.players.get(x.id)} name={meta.name(x.id)} club={sn(meta.team.get(x.id) ?? 0)} when={when(x.id)} />;

  const running = !ctx.final && lv.running;
  return (
    <Page>
      <PageHeader
        title={`لايف الجولة ${gw}`}
        sub={lv.at ? `اتحدّث ${cairo(lv.at, { hour: 'numeric', minute: '2-digit' })} (${ago(lv.at)})` : undefined}
        actions={<IconBtn icon="refresh" label="تحديث" onClick={lv.refresh} />}
      />

      <section class="card relative overflow-hidden rounded-2xl border border-line bg-card">
        <div class="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand/12 to-transparent" />
        <div class="relative px-4 pt-4 pb-3 text-center">
          <div class="flex justify-center">
            {ctx.final ? (
              <Badge tone="brand">
                <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />
                نهائي
              </Badge>
            ) : running ? (
              <Badge tone="bad">
                <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-bad" />
                لايف
              </Badge>
            ) : (
              <Badge>نقطك لحد دلوقتي</Badge>
            )}
          </div>
          <div class="mt-1 text-[64px] font-bold leading-none tracking-tight">{r.total}</div>
          <p class="mt-1 text-sm text-mute">
            نقطة{r.provisional ? ` · منهم ${r.provisional} بونص مبدئي` : ''}
            {team.activeChip ? ` · ${CHIP_AR[team.activeChip] ?? team.activeChip}` : ''}
          </p>
        </div>
        <div class="relative border-t border-line">
          <Stats cols={2} class="!rounded-none !border-0">
            <Stat center label="لسه هيلعبوا" value={left ? `${left} ${left === 1 ? 'لاعب' : 'لاعبين'}` : 'كلهم لعبوا'} />
            <Stat center label="البنش" value={r.bench} sub="نقطة" />
          </Stats>
        </div>
      </section>

      {r.autoSubs.length > 0 && (
        <Note>
          <span class="font-semibold text-ink">تبديل تلقائي: </span>
          {r.autoSubs.map((s) => `${meta.name(s.in)} مكان ${meta.name(s.out)}`).join('، ')}
        </Note>
      )}

      <Btn kind="ghost" icon="trophy" class="w-full" onClick={() => navigate('/league')}>
        ترتيبك اللايف في الدوري
      </Btn>

      <Card
        title="التشكيلة"
        flush
        action={
          <Segmented
            class="!rounded-xl !p-0.5"
            value={view}
            onChange={choose}
            options={[
              { value: 'pitch', label: <span class="px-1 text-xs">الملعب</span> },
              { value: 'list', label: <span class="px-1 text-xs">قايمة</span> },
            ]}
          />
        }
      >
        {view === 'pitch' ? (
          <div class="px-3 pb-3">
            <Pitch rows={[1, 2, 3, 4].map((t) => shownXi.filter((p) => meta.type(p.id) === t).map(spot))} bench={benchShown.map(spot)} />
            <p class="mt-2 text-xs text-mute">
              الرقم تحت الاسم = نقطه لحد دلوقتي (مضروبة في 2 للكابتن)، وتحته الدقايق اللي لعبها
              {r.autoSubs.length > 0 && (
                <>
                  {' '}· <span class="text-brand">↑</span> دخل بتبديل تلقائي · <span class="text-bad">↓</span> خرج
                </>
              )}
            </p>
          </div>
        ) : (
          <>
            {[1, 2, 3, 4].map((t) => {
              const rows = shownXi.filter((p) => meta.type(p.id) === t);
              if (!rows.length) return null;
              return (
                <div key={t}>
                  <div class="border-t border-line bg-card2/60 px-4 py-1.5 text-xs font-semibold text-mute">{POS[t]}</div>
                  <ul class="divide-y divide-line border-t border-line">
                    {rows.map((x) => (
                      <Row key={x.id} x={x} l={ctx.players.get(x.id)} name={meta.name(x.id)} team={sn(meta.team.get(x.id) ?? 0)} />
                    ))}
                  </ul>
                </div>
              );
            })}
            <div class="border-t border-line bg-card2/60 px-4 py-1.5 text-xs font-semibold text-mute">البنش</div>
            <ul class="divide-y divide-line border-t border-line">
              {benchShown.map((x) => (
                <Row key={x.id} x={x} l={ctx.players.get(x.id)} name={meta.name(x.id)} team={sn(meta.team.get(x.id) ?? 0)} />
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title="الماتشات" flush>
        <ul class="divide-y divide-line border-t border-line">
          {[...ctx.fixtures]
            .sort((a, b) => (a.kickoff_time ?? '').localeCompare(b.kickoff_time ?? ''))
            .map((f) => {
              const bps = f.stats.find((s) => s.identifier === 'bps');
              const bonus = f.stats.find((s) => s.identifier === 'bonus');
              const top = bonus && bonus.h.length + bonus.a.length ? [...bonus.h, ...bonus.a].sort((a, b) => b.value - a.value) : bps ? [...provisionalBonus([...bps.h, ...bps.a])].map(([element, value]) => ({ element, value })) : [];
              const done = f.finished || f.finished_provisional;
              const on = f.started && !done;
              const st = done ? 'خلص' : f.started ? `${f.minutes}'` : f.kickoff_time ? new Date(f.kickoff_time).toLocaleTimeString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '-';
              return (
                <li key={f.id} class="px-4 py-2.5">
                  <div class="ltr flex items-center gap-2">
                    <span class="flex-1 text-left font-bold">{sn(f.team_h)}</span>
                    <span class={`min-w-16 rounded-lg px-2 py-0.5 text-center font-bold ${on ? 'bg-brand/12 text-brand' : 'bg-card2'}`}>
                      {f.started ? `${f.team_h_score ?? 0} - ${f.team_a_score ?? 0}` : 'v'}
                    </span>
                    <span class="flex-1 text-right font-bold">{sn(f.team_a)}</span>
                  </div>
                  <div class={`mt-1 flex items-center justify-center gap-1 text-xs ${on ? 'font-semibold text-brand' : 'text-mute'}`}>
                    {on && <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />}
                    {st}
                  </div>
                  {top.length > 0 && (
                    <p class="mt-1 text-center text-xs text-mute">
                      <span class="font-semibold text-warn">بونص{bonus && bonus.h.length + bonus.a.length ? '' : ' (مبدئي)'}: </span>
                      {top.slice(0, 4).map((x) => `${meta.name(x.element)} ${x.value}`).join(' · ')}
                    </p>
                  )}
                </li>
              );
            })}
        </ul>
      </Card>
      {!lv.running && !ctx.final && <Note>مفيش ماتشات شغالة دلوقتي. الصفحة بتتحدث لوحدها كل دقيقة وقت الماتشات.</Note>}
    </Page>
  );
}
