/**
 * النقط اللايف: البونص المبدئي من الـ BPS، والتبديلات الأوتوماتيك، والكابتن والنايب، والشيبس.
 * كله بيتحسب على الموبايل من event/{gw}/live و fixtures?event={gw} (D1).
 */

export interface StatSide {
  element: number;
  value: number;
}
export interface FixtureStat {
  identifier: string;
  h: StatSide[];
  a: StatSide[];
}
/** ماتش زي ما بيرجع من fixtures/ (اللي محتاجينه بس) */
export interface LiveFixtureRaw {
  id: number;
  event: number | null;
  team_h: number;
  team_a: number;
  team_h_score: number | null;
  team_a_score: number | null;
  started: boolean | null;
  finished: boolean;
  finished_provisional: boolean;
  minutes: number;
  kickoff_time: string | null;
  stats: FixtureStat[];
}
export interface LiveElementRaw {
  id: number;
  stats: { minutes: number; total_points: number; bonus: number; bps: number; [k: string]: number | boolean };
  explain: { fixture: number; stats: { identifier: string; points: number; value: number }[] }[];
}

export type FixtureState = 'pending' | 'live' | 'done';

export function fixtureState(f: Pick<LiveFixtureRaw, 'started' | 'finished' | 'finished_provisional'>): FixtureState {
  if (f.finished || f.finished_provisional) return 'done';
  return f.started ? 'live' : 'pending';
}

const statOf = (f: LiveFixtureRaw, id: string): StatSide[] => {
  const s = f.stats?.find((x) => x.identifier === id);
  return s ? [...s.h, ...s.a] : [];
};

/** البونص اتضاف رسمي للماتش ده؟ */
export const bonusAdded = (f: LiveFixtureRaw) => statOf(f, 'bonus').length > 0;

/**
 * البونص المبدئي من الـ BPS بقواعد التعادل الرسمية:
 * ترتيب "1224" (اللي متعادلين ياخدوا نفس المركز واللي بعدهم ينط)، والنقط = 4 − المركز لو المركز ≤ 3.
 * تعادل على الأول: 3، 3، 1. تعادل على التاني: 3، 2، 2. تعادل على التالت: 3، 2، 1، 1.
 */
export function provisionalBonus(bps: StatSide[]): Map<number, number> {
  const sorted = [...bps].sort((a, b) => b.value - a.value);
  const out = new Map<number, number>();
  let rank = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i]!.value !== sorted[i - 1]!.value) rank = i + 1;
    if (rank > 3) break;
    out.set(sorted[i]!.element, 4 - rank);
  }
  return out;
}

export interface LivePlayer {
  id: number;
  /** النقط الرسمية لحد دلوقتي (من live) + البونص المبدئي لو لسه متضافش */
  points: number;
  /** البونص المبدئي اللي اتزود (مش رسمي) */
  provisional: number;
  minutes: number;
  bps: number;
  /** حالة ماتشات فرقته في الجولة */
  state: FixtureState;
  /** خلّص كل ماتشاته ومالعبش ولا دقيقة */
  didNotPlay: boolean;
  /** أحداث للعرض: جول، أسيست، كارت... */
  events: { goals: number; assists: number; yellow: number; red: number; saves: number; cs: boolean; og: number; pensMissed: number; pensSaved: number };
}

export interface LiveContext {
  gw: number;
  players: Map<number, LivePlayer>;
  fixtures: LiveFixtureRaw[];
  /** كل الماتشات خلصت والبونص اتضاف */
  final: boolean;
}

/** يجهّز نقط كل اللعيبة للجولة: الرسمي + البونص المبدئي */
export function buildLive(gw: number, live: LiveElementRaw[], fixtures: LiveFixtureRaw[], playerTeam: Map<number, number>): LiveContext {
  const fx = fixtures.filter((f) => f.event === gw);
  const byTeam = new Map<number, LiveFixtureRaw[]>();
  for (const f of fx) for (const t of [f.team_h, f.team_a]) byTeam.set(t, [...(byTeam.get(t) ?? []), f]);

  // البونص المبدئي لكل ماتش بدأ ولسه البونص بتاعه متضافش
  const prov = new Map<number, number>();
  for (const f of fx) {
    if (!f.started || bonusAdded(f)) continue;
    for (const [el, b] of provisionalBonus(statOf(f, 'bps'))) prov.set(el, (prov.get(el) ?? 0) + b);
  }

  const players = new Map<number, LivePlayer>();
  for (const e of live) {
    const team = playerTeam.get(e.id);
    const tf = team !== undefined ? byTeam.get(team) ?? [] : [];
    const states = tf.map(fixtureState);
    const state: FixtureState = states.length === 0 || states.every((s) => s === 'done') ? 'done' : states.some((s) => s !== 'pending') ? 'live' : 'pending';
    const st = e.stats;
    const ev = { goals: 0, assists: 0, yellow: 0, red: 0, saves: 0, cs: false, og: 0, pensMissed: 0, pensSaved: 0 };
    ev.goals = Number(st.goals_scored ?? 0);
    ev.assists = Number(st.assists ?? 0);
    ev.yellow = Number(st.yellow_cards ?? 0);
    ev.red = Number(st.red_cards ?? 0);
    ev.saves = Number(st.saves ?? 0);
    ev.cs = Number(st.clean_sheets ?? 0) > 0;
    ev.og = Number(st.own_goals ?? 0);
    ev.pensMissed = Number(st.penalties_missed ?? 0);
    ev.pensSaved = Number(st.penalties_saved ?? 0);
    const p = prov.get(e.id) ?? 0;
    players.set(e.id, {
      id: e.id,
      points: st.total_points + p,
      provisional: p,
      minutes: st.minutes,
      bps: st.bps,
      state,
      didNotPlay: state === 'done' && st.minutes === 0,
      events: ev,
    });
  }
  const final = fx.length > 0 && fx.every((f) => f.finished && bonusAdded(f));
  return { gw, players, fixtures: fx, final };
}

export interface PickIn {
  element: number;
  position: number;
  is_captain: boolean;
  is_vice_captain: boolean;
}

export interface TeamLivePlayer {
  id: number;
  position: number;
  /** المضاعف النهائي: 0 بنش، 1، 2 كابتن، 3 تريبل */
  mult: number;
  points: number;
  subIn: boolean;
  subOut: boolean;
  captain: boolean;
  vice: boolean;
  state: FixtureState;
}

export interface TeamLive {
  total: number;
  /** النقط من البونص المبدئي بس (عشان نقول "منهم X مبدئي") */
  provisional: number;
  bench: number;
  players: TeamLivePlayer[];
  autoSubs: { out: number; in: number }[];
  /** مين شايل الشارة فعلًا (ممكن يبقى النايب) */
  captainUsed: number | null;
  /** لسه في لعيبة ماتشاتهم مبدأتش أو شغالة */
  playing: number;
  toPlay: number;
}

const MIN_FORMATION: Record<number, number> = { 1: 1, 2: 3, 3: 2, 4: 1 };

/**
 * نقط فريق في الجولة بقواعد FPL:
 * - التبديلات الأوتوماتيك: أساسي خلّص ماتشاته ومالعبش، يدخل مكانه أول واحد من البنش بالترتيب
 *   لعب فعلًا، بشرط التشكيلة تفضل صحيحة (حارس واحد، 3 دفاع، 2 وسط، 1 هجوم على الأقل). الحارس بالحارس بس.
 *   لو لاعب بنش ماتشه لسه مخلصش ومالعبش، بنقف (ممكن يلعب) ومنعديهوش.
 * - الكابتن مالعبش ← النايب ياخد المضاعف.
 * - البنش بوست: الـ 15 بيتحسبوا ومفيش تبديلات.
 */
export function teamLive(picks: PickIn[], chip: string | null, ctx: LiveContext, typeOf: (id: number) => number): TeamLive {
  const sorted = [...picks].sort((a, b) => a.position - b.position);
  const lp = (id: number) => ctx.players.get(id);
  const xi = sorted.filter((p) => p.position <= 11).map((p) => p.element);
  const bench = sorted.filter((p) => p.position > 11).map((p) => p.element);
  const autoSubs: { out: number; in: number }[] = [];
  const bb = chip === 'bboost';

  if (!bb) {
    const used = new Set<number>();
    let blocked = false;
    for (let i = 0; i < xi.length && !blocked; i++) {
      const out = xi[i]!;
      if (!lp(out)?.didNotPlay) continue;
      const isGk = typeOf(out) === 1;
      for (const cand of bench) {
        if (used.has(cand)) continue;
        if ((typeOf(cand) === 1) !== isGk) continue;
        const c = lp(cand);
        if (!c || c.didNotPlay) continue;
        if (c.minutes === 0) {
          // لسه ممكن يلعب: منعدّيهوش، ومنكملش تبديلات لحد ما يبان
          blocked = true;
          break;
        }
        const next = xi.map((x, k) => (k === i ? cand : x));
        const count: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
        for (const x of next) count[typeOf(x)]!++;
        if (Object.entries(MIN_FORMATION).some(([t, n]) => count[Number(t)]! < n)) continue;
        xi[i] = cand;
        used.add(cand);
        autoSubs.push({ out, in: cand });
        break;
      }
    }
  }

  const counting = new Set(bb ? sorted.map((p) => p.element) : xi);
  const cap = sorted.find((p) => p.is_captain)?.element ?? null;
  const vice = sorted.find((p) => p.is_vice_captain)?.element ?? null;
  let captainUsed: number | null = cap;
  if (cap !== null && lp(cap)?.didNotPlay) captainUsed = vice !== null && !lp(vice)?.didNotPlay && counting.has(vice) ? vice : null;
  const capMult = chip === '3xc' ? 3 : 2;

  const subIn = new Set(autoSubs.map((s) => s.in));
  const subOut = new Set(autoSubs.map((s) => s.out));
  let total = 0;
  let provisional = 0;
  let benchPts = 0;
  let playing = 0;
  let toPlay = 0;
  const players: TeamLivePlayer[] = sorted.map((p) => {
    const l = lp(p.element);
    const pts = l?.points ?? 0;
    const mult = counting.has(p.element) ? (p.element === captainUsed ? capMult : 1) : 0;
    if (mult) {
      total += pts * mult;
      provisional += (l?.provisional ?? 0) * mult;
      if (l?.state === 'live') playing++;
      if (l?.state === 'pending') toPlay++;
    } else benchPts += pts;
    return {
      id: p.element,
      position: p.position,
      mult,
      points: pts,
      subIn: subIn.has(p.element),
      subOut: subOut.has(p.element),
      captain: p.element === cap,
      vice: p.element === vice,
      state: l?.state ?? 'pending',
    };
  });
  return { total, provisional, bench: benchPts, players, autoSubs, captainUsed, playing, toPlay };
}

/** الملكية الفعلية (EO) في مجموعة فرق: مجموع المضاعفات ÷ عدد الفرق */
export function effectiveOwnership(teams: { picks: PickIn[]; chip: string | null }[], ctx: LiveContext, typeOf: (id: number) => number): Map<number, number> {
  const eo = new Map<number, number>();
  for (const t of teams) {
    const r = teamLive(t.picks, t.chip, ctx, typeOf);
    for (const p of r.players) if (p.mult) eo.set(p.id, (eo.get(p.id) ?? 0) + p.mult);
  }
  for (const [k, v] of eo) eo.set(k, v / Math.max(1, teams.length));
  return eo;
}
