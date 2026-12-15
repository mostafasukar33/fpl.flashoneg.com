import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, POS_AR, reviewLine, teamLive, STATUS_AR, translateNews, type LedgerSummary, type PlanReview, type PlanSummary, type PlayerSlim, type SquadPlayer, type TeamIssue } from '@fpl/core';
import { ApiError, cachedGet, peekCache, setToken, type Cached } from '../api';
import { lastRatingSummary, recordedKey, useRating, type RatingSummary } from '../brain';
import type { TeamSummary } from '@fpl/core';
import { WEAK_LABEL } from '@fpl/core';
import { navigate } from '../router';
import { Pitch, Spot } from '../pitch';
import { useLive } from '../live';
import type { TeamView } from '../types';
import {
  Badge,
  cairo,
  CapBadge,
  Card,
  CardLink,
  Empty,
  ErrorBox,
  fmt,
  Icon,
  IconBtn,
  IconTile,
  Money,
  Name,
  Page,
  PageHeader,
  Row,
  Segmented,
  Signed,
  Skeleton,
  Stat,
  Stats,
  SubHead,
  TeamTag,
  Updated,
  type IconName,
  type Tone,
  ScoreRing,
} from '../ui';

/* ───────── خطة الجولة (ملخص) ───────── */

function PlanCard() {
  const [p, setP] = useState<PlanSummary | null>(null);
  useEffect(() => {
    cachedGet<{ server?: PlanSummary; device?: PlanSummary | null }>('/api/plan')
      .then((r) => {
        const s = r.data.server;
        const d = r.data.device;
        setP(d && s && d.gw === s.gw ? d : s ?? null);
      })
      .catch(() => {});
  }, []);
  if (!p) return null;
  return (
    <Card title={`خطة الجولة ${p.gw}`} sub={p.source === 'device' ? 'الخطة اللي اخترتها' : 'اقتراح المساعد'} action={<CardLink onClick={() => navigate('/plan')} />}>
      {p.moves.length ? (
        <>
          <div class="mb-1 flex items-center gap-2 text-xs font-semibold text-mute">
            <span class="flex-1">هيطلع</span>
            <span class="w-6" />
            <span class="flex-1">هيدخل</span>
          </div>
          <ul class="divide-y divide-line">
            {p.moves.map((m) => (
              <li key={m.in} class="flex items-center gap-2 py-2">
                <span class="flex min-w-0 flex-1 items-center gap-1.5 text-mute">
                  <Icon name="up" class="h-4 w-4 shrink-0 text-bad" stroke={2.2} />
                  <span class="truncate">
                    <Name>{m.outName}</Name>
                  </span>
                </span>
                <Icon name="chev" class="h-4 w-6 shrink-0 text-faint" />
                <span class="flex min-w-0 flex-1 items-center gap-1.5 font-semibold">
                  <Icon name="dn" class="h-4 w-4 shrink-0 text-brand" stroke={2.2} />
                  <span class="truncate">
                    <Name>{m.inName}</Name>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Row class="!px-0" icon={<IconTile icon="save" tone="info" />} title="خزّن التبديلة" sub="مفيش تبديلة تستحق الجولة دي" />
      )}
      <div class="mt-2 flex items-center gap-2 border-t border-line pt-3 text-sm">
        <CapBadge v="C" />
        <span class="font-semibold">
          <Name>{p.captain.name}</Name>
        </span>
        <span class="text-mute">
          ({p.captain.xp}) · النايب <Name>{p.vice.name}</Name>
        </span>
      </div>
      <Stats class="mt-3">
        <Stat label="المكسب على 6 جولات" value={<Signed v={p.gain} tone />} sub={p.hits ? `بعد خصم -${p.hits * 4}` : undefined} />
        <Stat label="المتوقع الجولة دي" value={p.nextPoints.toFixed(1)} sub="نقطة" />
      </Stats>
    </Card>
  );
}

/* ───────── تقييم الفريق ───────── */

/** بيحسب التقييم في الخلفية (الـ worker) لو آخر حساب أقدم من بيانات فريقك، ويحدّث الكارت */
function RatingRefresh(p: { onDone: () => void }) {
  const st = useRating(null);
  useEffect(() => {
    if (st.result) p.onDone();
  }, [st.result]);
  return null;
}

function RatingCard(p: { team: TeamSummary }) {
  const [s, setS] = useState<RatingSummary | null>(() => lastRatingSummary());
  const rec = recordedKey(p.team);
  const stale = !s || s.at < Date.parse(p.team.builtAt) || (s.rec ?? '') !== rec;
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!stale) return;
    // بعد ما الرئيسية تفتح بشوية، عشان متتقلش
    const t = setTimeout(() => setGo(true), 2500);
    return () => clearTimeout(t);
  }, [stale]);
  return (
    <Card title="تقييم الفريق" sub="من 100، قدام أحسن فريق بنفس فلوسك" action={<CardLink onClick={() => navigate('/rating')} />}>
      {go && stale && <RatingRefresh onDone={() => setS(lastRatingSummary())} />}
      {s ? (
        <div class="flex items-center gap-4">
          <ScoreRing score={s.score} />
          <div class="min-w-0 flex-1 space-y-1">
            {s.typicalDiff !== null && (
              <p class="font-semibold leading-snug">
                {s.typicalDiff >= 0 ? 'أحسن' : 'أقل'} من الفريق المتوسط بـ <span class={s.typicalDiff >= 0 ? 'text-brand' : 'text-bad'}>{Math.abs(s.typicalDiff)}</span> نقطة
              </p>
            )}
            {s.weak && (
              <p class="truncate text-xs text-mute">
                أكبر نقطة ضعف: <Name>{s.weak.name}</Name> · {WEAK_LABEL[s.weak.reason as keyof typeof WEAK_LABEL] ?? ''}
              </p>
            )}
            <div class="flex flex-wrap gap-1.5">
              {!s.exact && <Badge tone="warn">تقريبي</Badge>}
              {rec && <Badge>على تبديلاتك المسجلة ({rec.split(',').length})</Badge>}
            </div>
          </div>
        </div>
      ) : (
        <div class="flex items-center gap-4">
          <div class="skeleton h-16 w-16 shrink-0 rounded-full" />
          <p class="text-sm text-mute">بنحسب تقييم فريقك على موبايلك…</p>
        </div>
      )}
    </Card>
  );
}

/* ───────── حاسب المساعد ───────── */

/** رقم "الأبلكيشن زوّدك أو نقّصك كام نقطة" من حاسب المساعد (بيظهر بعد أول جولة تخلص) */
function LedgerCard() {
  const [s, setS] = useState<LedgerSummary | null>(null);
  useEffect(() => {
    cachedGet<{ summary?: LedgerSummary }>('/api/ledger')
      .then((r) => setS(r.data.summary ?? null))
      .catch(() => {});
  }, []);
  if (!s || !s.gws) return null;
  const d = s.delta;
  const head = s.captainOnly ? 'فرق القرارات اللي قدرنا نقارنها · ' + (d > 0 ? '+' : '') + d : d > 0 ? `الخطة كانت هتزوّدك ${d} نقطة` : d < 0 ? `قراراتك جابت ${-d} نقطة أكتر من الخطة` : 'قراراتك والخطة جابوا نفس النقط';
  return (
    <Card title="حاسب المساعد" action={<CardLink onClick={() => navigate('/ledger')} />}>
      <Row
        class="!px-0 !py-0"
        icon={<IconTile icon={d > 0 ? 'trendDown' : 'trendUp'} tone={d > 0 ? 'warn' : 'brand'} />}
        title={<span class="font-semibold">{head}</span>}
        sub={
          <>
            في {s.gws} {s.gws === 1 ? 'جولة' : 'جولات'} · {s.captainOnly ? 'منهم ' + s.captainOnly + ' الكابتن بس' : <>فرق اللعيبة اللي بدّلتهم حسب الخطة قبل الخصم <Signed v={s.followedGain} digits={0} tone /></>}
          </>
        }
      />
    </Card>
  );
}

/* ───────── مراجعة الجولة اللي فاتت ───────── */

function Done(p: { ok: boolean; children: ComponentChildren }) {
  return (
    <li class="flex items-start gap-2.5 py-1.5 text-sm">
      <span class={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${p.ok ? 'bg-brand/15 text-brand' : 'bg-warn/15 text-warn'}`}>
        <Icon name={p.ok ? 'check' : 'x'} class="h-3.5 w-3.5" stroke={3} />
      </span>
      <span class="flex-1">{p.children}</span>
    </li>
  );
}

function ReviewCard(p: { r: PlanReview }) {
  const r = p.r;
  return (
    <Card title={`مراجعة الجولة ${r.gw}`} action={<CardLink onClick={() => navigate('/live')}>لايف</CardLink>}>
      <p class="text-sm leading-relaxed">{reviewLine(r).replace(/^[^\p{L}\p{N}]+/u, '').replace(/ ✓$/, '')}</p>
      {!r.followed && (
        <ul class="mt-1">
          {r.moves.map((m) => (
            <Done key={m.in} ok={m.done}>
              <Name>{m.inName}</Name> مكان <Name>{m.outName}</Name>
            </Done>
          ))}
          {r.extra.map((x) => (
            <li key={x.in} class="flex items-center gap-2.5 py-1.5 text-sm">
              <span class="grid h-5 w-5 place-items-center rounded-full bg-info/15 text-info">
                <Icon name="plus" class="h-3.5 w-3.5" stroke={3} />
              </span>
              <span>
                <Name>{x.name}</Name> <span class="text-mute">(مش من الخطة)</span>
              </span>
            </li>
          ))}
          <Done ok={r.captain.ok}>
            الكابتن <Name>{r.captain.actualName ?? '-'}</Name>
            {!r.captain.ok && (
              <span class="text-mute">
                {' '}
                (الخطة: <Name>{r.captain.plannedName}</Name>)
              </span>
            )}
          </Done>
        </ul>
      )}
    </Card>
  );
}

/* ───────── لايف (وقت الماتشات، D61) ───────── */

/** نقطك لايف في أول الرئيسية وقت الماتشات، ولينك للملعب اللايف */
function LiveCard(p: { v: TeamView }) {
  const t = p.v.team;
  const lv = useLive(t.event);
  if (!lv.ctx || !lv.meta) return <Skeleton h="h-32" />;
  const picks = t.squad.map((x) => ({ element: x.id, position: x.position, is_captain: x.isCaptain, is_vice_captain: x.isVice }));
  const r = teamLive(picks, t.activeChip, lv.ctx, lv.meta.type);
  const left = r.toPlay + r.playing;
  const running = !lv.ctx.final && lv.running;
  const cap = r.players.find((x) => x.mult >= 2);
  return (
    <section class="card relative overflow-hidden rounded-2xl border border-line bg-card">
      <div class="pointer-events-none absolute inset-0 bg-gradient-to-bl from-brand/14 to-transparent" />
      <button type="button" class="row-press relative flex w-full items-center gap-4 p-4 text-start" onClick={() => navigate('/live')}>
        <span class="min-w-0 flex-1">
          <span class="flex items-center gap-2 text-xs font-semibold text-mute">
            لايف الجولة {t.event}
            {lv.ctx.final ? (
              <Badge tone="brand">نهائي</Badge>
            ) : running ? (
              <Badge tone="bad">
                <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-bad" />
                شغال
              </Badge>
            ) : null}
          </span>
          <span class="mt-1 block text-5xl font-bold leading-none tracking-tight">{r.total}</span>
          <span class="mt-1 block text-xs text-mute">
            نقطة{r.provisional ? ` · منهم ${r.provisional} بونص مبدئي` : ''}
            {cap ? ` · الكابتن ${lv.meta.name(cap.id)} ${cap.points * cap.mult}` : ''}
          </span>
        </span>
        <span class="shrink-0 text-end text-sm">
          <span class="block font-semibold">{left ? `باقي ${left} ${left === 1 ? 'لاعب' : 'لاعبين'}` : 'كل لاعبينك لعبوا'}</span>
          <span class="mt-1 inline-flex items-center gap-0.5 font-semibold text-brand">
            الملعب
            <Icon name="chev" class="h-4 w-4" stroke={2.2} />
          </span>
        </span>
      </button>
    </section>
  );
}

/* ───────── العداد ───────── */

function useCountdown(target: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!target) return null;
  const s = Math.max(0, Math.floor((target - now) / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, total: s };
}

function Countdown(p: { gw: number; at: string }) {
  const at = Date.parse(p.at);
  const c = useCountdown(at)!;
  const urgent = c.total < 6 * 3600;
  const cells: [number, string][] = [
    [c.d, 'يوم'],
    [c.h, 'ساعة'],
    [c.m, 'دقيقة'],
    [c.s, 'ثانية'],
  ];
  return (
    <section class={`card relative overflow-hidden rounded-2xl border p-4 ${urgent ? 'border-warn/40 bg-card' : 'border-line bg-card'}`}>
      <div class={`pointer-events-none absolute inset-0 bg-gradient-to-bl ${urgent ? 'from-warn/18 to-transparent' : 'from-brand/16 via-brand2/4 to-transparent'}`} />
      <div class="relative flex items-start justify-between gap-2">
        <div>
          <p class="text-xs font-semibold text-mute">ديدلاين الجولة {p.gw}</p>
          <p class="font-semibold">{cairo(at)}</p>
        </div>
        <Badge tone={urgent ? 'warn' : 'brand'}>
          <Icon name="clock" class="h-3.5 w-3.5" stroke={2.2} />
          {urgent ? 'الوقت قرّب' : 'باقي'}
        </Badge>
      </div>
      <div class="relative mt-3 flex items-start">
        {cells.map(([v, l], i) => (
          <Fragment key={l}>
            {i > 0 && <span class="pt-0.5 text-2xl font-bold text-faint">:</span>}
            <div class="flex-1 text-center">
              <div class={`text-3xl font-bold tabular-nums ${urgent ? 'text-warn' : ''}`}>{String(v).padStart(2, '0')}</div>
              <div class="text-xs text-mute">{l}</div>
            </div>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

/* ───────── التنبيهات ───────── */

const ISSUE: Record<TeamIssue['kind'], [IconName, Tone, boolean?]> = {
  doubt: ['cross', 'bad'],
  suspended: ['card', 'bad', true],
  suspension_risk: ['card', 'warn', true],
  unavailable_gw: ['ban', 'bad'],
  price_down: ['trendDown', 'warn'],
  chip_expiring: ['ticket', 'info'],
  risk: ['alert', 'warn'],
};
const LVL = { high: 0, medium: 1, low: 2 } as const;

function IssueIcon(p: { kind: TeamIssue['kind']; level: TeamIssue['level'] }) {
  const [icon, tone, fill] = ISSUE[p.kind];
  const t: Tone = p.kind === 'doubt' && p.level !== 'high' ? 'warn' : tone;
  const tint = { bad: 'bg-bad/12 text-bad', warn: 'bg-warn/14 text-warn', info: 'bg-info/12 text-info', brand: 'bg-brand/12 text-brand', mute: 'bg-card2 text-mute', cyan: 'bg-brand2/12 text-brand2' }[t];
  return (
    <span class={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tint}`}>
      <Icon name={icon} class={fill ? 'h-4 w-4' : 'h-[18px] w-[18px]'} fill={fill} stroke={fill ? 0 : 2} />
    </span>
  );
}

/** التنبيهات متجمعة لكل لاعب: سطر واحد للاعب، وتحته كل اللي عليه */
function Alerts(p: { v: TeamView }) {
  const [open, setOpen] = useState(false);
  const groups: { key: string; name: string | null; team: string; kind: TeamIssue['kind']; level: TeamIssue['level']; lines: string[]; id?: number }[] = [];
  for (const i of p.v.issues) {
    const pl = i.playerId ? p.v.players[i.playerId] : undefined;
    const nm = pl?.web_name ?? null;
    const text = nm && i.text.startsWith(nm) ? i.text.slice(nm.length).trim() : i.text;
    const g = nm ? groups.find((x) => x.name === nm) : undefined;
    if (g) {
      g.lines.push(text);
      if (LVL[i.level] < LVL[g.level]) Object.assign(g, { level: i.level, kind: i.kind });
    } else groups.push({ key: `${i.kind}:${i.playerId ?? groups.length}`, name: nm, team: pl ? p.v.teams[pl.team] ?? '' : '', kind: i.kind, level: i.level, lines: [text], id: i.playerId });
  }
  groups.sort((a, b) => LVL[a.level] - LVL[b.level]);
  const N = 4;
  const shown = open ? groups : groups.slice(0, N);
  const high = groups.filter((g) => g.level === 'high').length;
  return (
    <Card
      id="alerts"
      flush
      title="تنبيهات فريقي"
      sub={groups.length ? `${groups.length} ${groups.length <= 10 ? 'تنبيهات' : 'تنبيه'}${high ? ` · ${high} مهم` : ''}` : undefined}
    >
      {groups.length ? (
        <>
          <ul class="divide-y divide-line border-t border-line">
            {shown.map((g) => (
              <li key={g.key}>
                <Row
                  icon={<IssueIcon kind={g.kind} level={g.level} />}
                  onClick={g.id ? () => navigate(`/player?id=${g.id}`) : undefined}
                  title={
                    g.name ? (
                      <span class="flex items-center gap-1.5 font-semibold">
                        <Name>{g.name}</Name>
                        {g.team && <TeamTag>{g.team}</TeamTag>}
                      </span>
                    ) : (
                      <span class="text-sm font-semibold">{g.lines[0]}</span>
                    )
                  }
                  sub={g.name ? g.lines.map((l, i) => <span key={i} class="block">{l}</span>) : undefined}
                />
              </li>
            ))}
          </ul>
          {groups.length > N && (
            <button type="button" class="row-press flex min-h-12 w-full items-center justify-center gap-1 border-t border-line text-sm font-semibold text-brand" onClick={() => setOpen(!open)}>
              {open ? 'أقل' : `اعرض الكل (${groups.length})`}
              <Icon name="down" class={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} stroke={2.2} />
            </button>
          )}
        </>
      ) : (
        <Empty title="كله تمام" sub="مفيش إصابات ولا إنذارات ولا أسعار نازلة في فريقك" />
      )}
    </Card>
  );
}

/* ───────── الفريق ───────── */

function isOut(pl: PlayerSlim | undefined): 'warn' | 'bad' | undefined {
  if (!pl) return undefined;
  const chance = pl.chance_of_playing_next_round;
  if (pl.status === 'a' && (chance === null || chance === 100)) return undefined;
  return pl.status === 'd' && (chance ?? 0) >= 50 ? 'warn' : 'bad';
}

function statusBadge(p: PlayerSlim | undefined) {
  const f = isOut(p);
  if (!p || !f) return null;
  const chance = p.chance_of_playing_next_round;
  return (
    <Badge tone={f}>
      {STATUS_AR[p.status] ?? p.status}
      {chance !== null && chance < 100 ? ` ${chance}%` : ''}
    </Badge>
  );
}

function PlayerRow(p: { sp: SquadPlayer; pl: PlayerSlim | undefined; team: string }) {
  const { sp, pl } = p;
  const news = pl?.news ? translateNews(pl.news) ?? pl.news : null;
  return (
    <li>
      <button type="button" class="row-press flex w-full items-center gap-3 px-4 py-2.5 text-start" onClick={() => navigate(`/player?id=${sp.id}`)}>
        <TeamTag class="w-11 text-center">{p.team}</TeamTag>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-semibold">
              <Name>{sp.name}</Name>
            </span>
            {sp.isCaptain && <CapBadge v="C" />}
            {sp.isVice && <CapBadge v="V" />}
            {statusBadge(pl)}
          </div>
          <div class="text-xs text-mute">
            {POS_AR[sp.elementType]} · <Money v={sp.now} />
            {sp.sell < sp.now && (
              <span class="text-warn">
                {' '}
                · البيع <Money v={sp.sell} />
              </span>
            )}
          </div>
          {news && (
            <div class="mt-0.5 truncate text-xs text-warn">
              <bdi>{news}</bdi>
            </div>
          )}
        </div>
        <div class="w-10 shrink-0 text-center">
          <div class="text-lg font-bold leading-tight">{pl?.event_points ?? sp.eventPoints}</div>
          <div class="text-[11px] text-faint">نقطة</div>
        </div>
      </button>
    </li>
  );
}

const VIEW_KEY = 'fpl.squadView';

function Squad(p: { v: TeamView }) {
  const t = p.v.team;
  const [view, setView] = useState<'pitch' | 'list'>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'pitch'));
  const choose = (x: 'pitch' | 'list') => {
    setView(x);
    localStorage.setItem(VIEW_KEY, x);
  };
  const starters = t.squad.filter((s) => s.position <= 11);
  const bench = t.squad.filter((s) => s.position > 11);
  const spot = (s: SquadPlayer) => {
    const pl = p.v.players[s.id];
    const club = p.v.teams[s.team] ?? '';
    return (
      <Spot
        key={s.id}
        name={s.name}
        club={club}
        sub={`${club} ${pl?.event_points ?? s.eventPoints}`}
        captain={s.isCaptain}
        triple={s.multiplier === 3}
        vice={s.isVice}
        flag={isOut(pl)}
        onTap={() => navigate(`/player?id=${s.id}`)}
        tapLabel={`افتح صفحة ${s.name}`}
      />
    );
  };
  return (
    <Card
      id="team"
      flush
      title="الفريق"
      sub={`تشكيلة الجولة ${t.event} · ${t.eventPoints} نقطة`}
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
          <Pitch rows={[1, 2, 3, 4].map((et) => starters.filter((s) => s.elementType === et).map(spot))} bench={bench.map(spot)} />
          <p class="mt-2 text-xs text-mute">الرقم تحت الاسم = نقطه في الجولة {t.event} · اضغط على أي لاعب عشان تفتح صفحته</p>
        </div>
      ) : (
        <>
          <ul class="divide-y divide-line border-t border-line">
            {starters.map((sp) => (
              <PlayerRow key={sp.id} sp={sp} pl={p.v.players[sp.id]} team={p.v.teams[sp.team] ?? ''} />
            ))}
          </ul>
          <div class="border-t border-line bg-card2/60 px-4 py-2">
            <SubHead>البنش</SubHead>
          </div>
          <ul class="divide-y divide-line border-t border-line">
            {bench.map((sp) => (
              <PlayerRow key={sp.id} sp={sp} pl={p.v.players[sp.id]} team={p.v.teams[sp.team] ?? ''} />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/* ───────── الشاشة ───────── */

type Phase = 'before' | 'live' | 'after';
type Block = 'countdown' | 'live' | 'stats' | 'review' | 'plan' | 'alerts' | 'rating' | 'ledger' | 'squad' | 'money' | 'leagues' | 'watch';
/** ترتيب الكروت في كل وقت. اللي مش موجود (زي المراجعة قبل أول جولة) بيتشال لوحده */
const ORDER: Record<Phase, Block[]> = {
  before: ['countdown', 'stats', 'plan', 'alerts', 'review', 'rating', 'squad', 'ledger', 'money', 'leagues', 'watch'],
  live: ['live', 'squad', 'leagues', 'alerts', 'stats', 'countdown', 'plan', 'review', 'rating', 'ledger', 'money', 'watch'],
  after: ['stats', 'review', 'ledger', 'countdown', 'plan', 'alerts', 'rating', 'squad', 'money', 'leagues', 'watch'],
};

export function Home() {
  const [res, setRes] = useState<Cached<TeamView> | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const r = await cachedGet<TeamView>('/api/team');
      setRes(r);
      setErr('');
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setToken(null);
        navigate('/onboarding', true);
      } else setErr('حصلت مشكلة في تحميل البيانات');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    peekCache<TeamView>('/api/team').then((c) => c && setRes((r) => r ?? { ...c, offline: false }));
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await load();
      // فريق جديد: السيرفر بيجهز البيانات في ثواني
      if (r?.data.pending && tries++ < 15) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => clearTimeout(timer);
  }, []);

  const v = res?.data;
  if (!v || v.pending) {
    return (
      <Page>
        <PageHeader title="FPL Pro" sub={err ? undefined : 'بنجهّز بيانات فريقك… ثواني'} />
        {v?.next && <Countdown gw={v.next.id} at={v.next.deadline_time} />}
        {err && <ErrorBox onRetry={load}>{err}</ErrorBox>}
        <Skeleton h="h-20" />
        <Skeleton h="h-44" />
        <Skeleton h="h-72" />
      </Page>
    );
  }

  const t = v.team;
  const rankDelta = t.lastOverallRank && t.overallRank ? t.lastOverallRank - t.overallRank : null;
  const ft = t.freeTransfers;
  const leagues = t.leagues.filter((l) => !v.followed || v.followed.includes(l.id));
  const avg = v.current?.average_entry_score;

  // الرئيسية بتتغير مع الوقت (D61): قبل الديدلاين الخطة والعداد فوق، ووقت الماتشات نقطك لايف، وبعد الجولة النتيجة والسجل
  const nextAt = v.next ? Date.parse(v.next.deadline_time) : null;
  const auto: Phase = v.current && !v.current.finished ? 'live' : v.current?.finished && nextAt && nextAt - Date.now() > 48 * 3600_000 ? 'after' : 'before';
  // للتجربة بس: localStorage fpl.phase = live/after/before
  const forced = localStorage.getItem('fpl.phase');
  const phase: Phase = forced === 'live' || forced === 'after' || forced === 'before' ? forced : auto;
  const blocks: Record<Block, ComponentChildren> = {
    countdown: v.next && <Countdown gw={v.next.id} at={v.next.deadline_time} />,
    live: phase === 'live' && <LiveCard v={v} />,
    stats: (
      <Stats cols={3} class="card">
        <Stat
          label={`الجولة ${t.event}`}
          value={fmt(t.eventPoints)}
          sub={avg !== undefined ? `المتوسط ${avg}` : undefined}
          tone={avg !== undefined ? (t.eventPoints >= avg ? 'up' : 'down') : undefined}
        />
        <Stat label="المجموع" value={fmt(t.totalPoints)} sub="نقطة" />
        <Stat
          label="الترتيب العام"
          value={<span class="text-base">{fmt(t.overallRank)}</span>}
          sub={
            rankDelta ? (
              <span class="inline-flex items-center gap-0.5">
                <Icon name={rankDelta > 0 ? 'up' : 'dn'} class="h-3 w-3" stroke={2.6} />
                {fmt(Math.abs(rankDelta))}
              </span>
            ) : undefined
          }
          tone={rankDelta ? (rankDelta > 0 ? 'up' : 'down') : undefined}
        />
      </Stats>
    ),
    review: v.review && <ReviewCard r={v.review} />,
    plan: <PlanCard />,
    alerts: <Alerts v={v} />,
    rating: <RatingCard team={t} />,
    ledger: <LedgerCard />,
    squad: <Squad v={v} />,
    money: (
      <Card title="فلوسك وتبديلاتك">
        <Stats>
          <Stat label={`تبديلات مجانية (ج${ft.forEvent})`} value={String(ft.effective)} sub={ft.override !== null ? `يدوي (المحسوب ${ft.computed})` : 'محسوبة من سجلّك'} />
          <Stat label="البنك" value={<Money v={t.bank} />} />
          <Stat label="قيمة الفريق" value={<Money v={t.value} />} />
          <Stat label="فلوس البيع الحقيقية" value={<Money v={t.sellValue} />} sub="لو بعت الكل + البنك" />
        </Stats>
        <SubHead class="mt-4 mb-2">الشيبس</SubHead>
        <div class="flex flex-wrap gap-1.5">
          {t.chipsLeft.map((c) => (
            <Badge key={c.name} tone="brand">
              <Icon name="ticket" class="h-3.5 w-3.5" stroke={2.2} />
              {CHIP_AR[c.name] ?? c.name}
              <span class="font-normal opacity-80">· لحد ج{c.stopEvent}</span>
            </Badge>
          ))}
          {t.chipsUsed.map((c) => (
            <Badge key={`${c.name}${c.event}`}>
              <Icon name="check" class="h-3.5 w-3.5" stroke={2.4} />
              {CHIP_AR[c.name] ?? c.name} (ج{c.event})
            </Badge>
          ))}
          {!t.chipsLeft.length && !t.chipsUsed.length && <span class="text-sm text-mute">مفيش</span>}
        </div>
      </Card>
    ),
    leagues: (
      <>
        {leagues.length > 0 && (
          <Card title="دورياتي" flush action={<CardLink onClick={() => navigate('/league')}>الترتيب لايف</CardLink>}>
            <ul class="divide-y divide-line border-t border-line">
              {leagues.map((l) => {
                const moved = l.lastRank && l.rank && l.lastRank !== l.rank ? (l.rank < l.lastRank ? 'up' : 'dn') : null;
                return (
                  <li key={l.id}>
                    <Row
                      onClick={() => navigate(`/league?id=${l.id}`)}
                      icon={<IconTile icon="trophy" tone="cyan" />}
                      title={
                        <span class="block truncate font-semibold">
                          <bdi>{l.name}</bdi>
                        </span>
                      }
                      sub={l.size ? `${fmt(l.size)} فريق` : undefined}
                      end={
                        <span class="flex items-center gap-1 font-bold">
                          {moved && <Icon name={moved} class={`h-3.5 w-3.5 ${moved === 'up' ? 'text-brand' : 'text-bad'}`} stroke={2.6} />}
                          <bdi class="ltr">
                            {fmt(l.rank)}
                            <span class="text-sm font-normal text-mute">/{fmt(l.size)}</span>
                          </bdi>
                        </span>
                      }
                      chevron
                    />
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </>
    ),
    watch: (
      <>
        {v.watchlist.length > 0 && (
          <Card title="قايمة المتابعة" flush>
            <ul class="divide-y divide-line border-t border-line">
              {v.watchlist.map((p) => (
                <li key={p.id}>
                  <Row
                    onClick={() => navigate(`/player?id=${p.id}`)}
                    title={
                      <span class="flex items-center gap-1.5 font-semibold">
                        <Name>{p.web_name}</Name>
                        <TeamTag>{v.teams[p.team] ?? ''}</TeamTag>
                      </span>
                    }
                    end={
                      <span class="flex items-center gap-2">
                        {statusBadge(p)}
                        <Money v={p.now_cost} class="font-semibold" />
                      </span>
                    }
                    chevron
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </>
    ),
  };
  const order = ORDER[phase];

  return (
    <Page>
      <PageHeader
        title={t.name}
        sub={
          <>
            <bdi>{t.manager}</bdi> · الجولة {t.event}
          </>
        }
        actions={<IconBtn icon="refresh" label="تحديث" onClick={load} busy={busy} />}
      />

      {err && <ErrorBox onRetry={load}>{err}</ErrorBox>}
      {order.map((k) => (
        <Fragment key={k}>{blocks[k]}</Fragment>
      ))}

      <Updated at={res.at} offline={res.offline} />
    </Page>
  );
}
