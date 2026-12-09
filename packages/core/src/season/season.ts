/**
 * المرحلة 5: موسمي (الكابتن والنقط والترتيب جولة بجولة)، وتقويم الشيبس (الدبل والبلانك لآخر الموسم)، وترجمة أخبار اللعيبة.
 */
import type { EntryHistory } from '../fpl/types';
import type { Fixture } from '../model/data';

// ───────────── ترجمة الأخبار ─────────────

const INJURY: Record<string, string> = {
  knee: 'الركبة',
  hamstring: 'العضلة الخلفية',
  ankle: 'الكاحل',
  thigh: 'الفخد',
  calf: 'السمانة',
  achilles: 'وتر أكيليس',
  hip: 'الحوض',
  back: 'الضهر',
  groin: 'العانة',
  foot: 'القدم',
  shoulder: 'الكتف',
  head: 'الراس',
  muscular: 'عضلية',
  unspecified: 'مش محددة',
  toe: 'صباع الرجل',
  shin: 'القصبة',
  wrist: 'الرسغ',
  hand: 'الإيد',
  rib: 'الضلوع',
  neck: 'الرقبة',
  elbow: 'الكوع',
  leg: 'الرجل',
  face: 'الوش',
  facial: 'الوش',
  chest: 'الصدر',
  abdominal: 'البطن',
  heel: 'الكعب',
  ligament: 'الأربطة',
};

const MONTHS: Record<string, string> = {
  jan: 'يناير', feb: 'فبراير', mar: 'مارس', apr: 'أبريل', may: 'مايو', jun: 'يونيو',
  jul: 'يوليو', aug: 'أغسطس', sep: 'سبتمبر', oct: 'أكتوبر', nov: 'نوفمبر', dec: 'ديسمبر',
};

const date = (d: string) => d.replace(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*/g, (_m, n: string, mon: string) => `${n} ${MONTHS[mon.toLowerCase()] ?? mon}`);

function reason(r: string): string | null {
  const t = r.trim().toLowerCase();
  if (t === 'illness') return 'عيان';
  if (t === 'lack of match fitness') return 'مش جاهز بدنيًا';
  if (t === 'knock') return 'خبطة';
  if (t === 'personal reasons') return 'ظروف شخصية';
  if (t === 'international duty') return 'مع المنتخب';
  if (t === 'suspended') return 'موقوف';
  if (t === 'concussion') return 'ارتجاج';
  if (t === 'fracture' || t === 'broken bone') return 'كسر';
  const m = /^([a-z ]+?) (injury|problem|strain|knock|issue)$/.exec(t);
  if (m) {
    const part = INJURY[m[1]!.trim()];
    if (part) return m[1]!.trim() === 'muscular' || m[1]!.trim() === 'unspecified' ? `إصابة ${part}` : `إصابة في ${part}`;
  }
  return null;
}

/**
 * ترجمة أخبار FPL لعربي بسيط بالقواعد (من غير خدمة ترجمة). اللي مش معروف بيرجع null والواجهة بتعرض الإنجليزي زي ما هو.
 */
export function translateNews(news: string | null | undefined): string | null {
  const n = (news ?? '').trim();
  if (!n) return null;
  let m = /^(.+?) - (\d{1,3})% chance of playing\.?$/i.exec(n);
  if (m) {
    const r = reason(m[1]!);
    return r ? `${r}، احتمال يلعب ${m[2]}%` : null;
  }
  m = /^(.+?) - Expected back (.+?)\.?$/i.exec(n);
  if (m) {
    const r = reason(m[1]!);
    return r ? `${r}، راجع ${date(m[2]!)}` : null;
  }
  m = /^(.+?) - Unknown return date\.?$/i.exec(n);
  if (m) {
    const r = reason(m[1]!);
    return r ? `${r}، ومعروفش هيرجع إمتى` : null;
  }
  m = /^Suspended until (.+?)\.?$/i.exec(n);
  if (m) return `موقوف لحد ${date(m[1]!)}`;
  m = /^Suspended for (\w+) matches?\.?$/i.exec(n);
  if (m) return `موقوف ${m[1]} ماتش`;
  m = /^Has joined (.+?) on (?:a )?loan for the rest of the sea?s?on\.?$/i.exec(n);
  if (m) return `راح ${m[1]} إعارة لآخر الموسم`;
  m = /^Has joined (.+?) on (?:a )?loan until (\w+)\.?$/i.exec(n);
  if (m) return `راح ${m[1]} إعارة لحد ${MONTHS[m[2]!.slice(0, 3).toLowerCase()] ?? m[2]}`;
  m = /^Has joined (.+?) on (?:a )?loan\.?$/i.exec(n);
  if (m) return `راح ${m[1]} إعارة`;
  m = /^Has joined (.+?) permanently\.?$/i.exec(n);
  if (m) return `اتباع لـ ${m[1]}`;
  if (/^has departed the club/i.test(n)) return 'ساب النادي';
  m = /^has returned to (.+?)\.?$/i.exec(n);
  if (m) return `رجع لـ ${m[1]}`;
  if (/^not included in squad\.?$/i.test(n)) return 'مش في القايمة';
  m = /^(.+?) - (\d{1,3})% chance\.?$/i.exec(n);
  if (m) {
    const r = reason(m[1]!);
    return r ? `${r}، احتمال يلعب ${m[2]}%` : null;
  }
  return null;
}

// ───────────── موسمي ─────────────

export interface GwPicks {
  active_chip: string | null;
  picks: { element: number; position: number; multiplier: number; is_captain: boolean; is_vice_captain: boolean }[];
}

export interface SeasonGw {
  gw: number;
  points: number;
  avg: number;
  rank: number | null;
  overallRank: number | null;
  hits: number;
  transfers: number;
  bench: number;
  chip: string | null;
  /** الكابتن اللي اتحسب فعلًا (النايب لو الكابتن ملعبش) */
  captain: { id: number; pts: number; mult: number } | null;
  /** أحسن واحد في التشكيلة كان ممكن يبقى كابتن */
  best: { id: number; pts: number } | null;
  /** النقط اللي ضاعت في اختيار الكابتن */
  lost: number;
}

export interface SeasonSummary {
  gws: SeasonGw[];
  total: number;
  overallRank: number | null;
  bestRank: { gw: number; rank: number } | null;
  bestGw: SeasonGw | null;
  worstGw: SeasonGw | null;
  aboveAvg: number;
  captainPts: number;
  captainLost: number;
  hits: number;
  transfers: number;
  bench: number;
  chips: { name: string; gw: number; points: number }[];
}

/**
 * history = entry/{id}/history، و picks لكل جولة، و pts[gw][id] = [نقط، دقايق] من صفوف الجولات.
 */
export function seasonSummary(
  history: EntryHistory,
  events: { id: number; avg: number }[],
  picks: Record<number, GwPicks | undefined>,
  pts: Record<number, Record<number, [number, number]> | undefined>,
): SeasonSummary {
  const avg = new Map(events.map((e) => [e.id, e.avg]));
  const chipAt = new Map(history.chips.map((c) => [c.event, c.name]));
  const gws: SeasonGw[] = history.current.map((h) => {
    const p = picks[h.event];
    const rows = pts[h.event] ?? {};
    const get = (id: number) => rows[id]?.[0] ?? 0;
    const played = (id: number) => (rows[id]?.[1] ?? 0) > 0;
    let captain: SeasonGw['captain'] = null;
    let best: SeasonGw['best'] = null;
    let lost = 0;
    if (p) {
      const mult = p.active_chip === '3xc' ? 3 : 2;
      const cap = p.picks.find((x) => x.is_captain);
      const vice = p.picks.find((x) => x.is_vice_captain);
      const used = cap && played(cap.element) ? cap : vice && played(vice.element) ? vice : null;
      if (used) captain = { id: used.element, pts: get(used.element) * mult, mult };
      for (const x of p.picks.filter((x) => x.position <= 11)) if (!best || get(x.element) > best.pts) best = { id: x.element, pts: get(x.element) };
      if (best) lost = Math.max(0, (best.pts - (captain ? captain.pts / mult : 0)) * (mult - 1));
    }
    return {
      gw: h.event,
      points: h.points,
      avg: avg.get(h.event) ?? 0,
      rank: h.rank,
      overallRank: h.overall_rank,
      hits: h.event_transfers_cost,
      transfers: h.event_transfers,
      bench: h.points_on_bench,
      chip: chipAt.get(h.event) ?? null,
      captain,
      best,
      lost,
    };
  });
  const net = (g: SeasonGw) => g.points - g.hits;
  const ranked = gws.filter((g) => g.overallRank);
  const bestR = ranked.reduce<SeasonGw | null>((a, g) => (!a || g.overallRank! < a.overallRank! ? g : a), null);
  const last = gws[gws.length - 1];
  return {
    gws,
    total: history.current[history.current.length - 1]?.total_points ?? 0,
    overallRank: last?.overallRank ?? null,
    bestRank: bestR ? { gw: bestR.gw, rank: bestR.overallRank! } : null,
    bestGw: gws.reduce<SeasonGw | null>((a, g) => (!a || net(g) > net(a) ? g : a), null),
    worstGw: gws.reduce<SeasonGw | null>((a, g) => (!a || net(g) < net(a) ? g : a), null),
    aboveAvg: gws.filter((g) => g.avg && g.points - g.hits > g.avg).length,
    captainPts: gws.reduce((a, g) => a + (g.captain?.pts ?? 0), 0),
    captainLost: gws.reduce((a, g) => a + g.lost, 0),
    hits: gws.reduce((a, g) => a + g.hits, 0),
    transfers: gws.reduce((a, g) => a + g.transfers, 0),
    bench: gws.reduce((a, g) => a + g.bench, 0),
    chips: history.chips.map((c) => ({ name: c.name, gw: c.event, points: gws.find((g) => g.gw === c.event)?.points ?? 0 })),
  };
}

// ───────────── تقويم الشيبس ─────────────

export interface CalendarGw {
  gw: number;
  fixtures: number;
  doubles: number[];
  blanks: number[];
}

/** لكل جولة من from لـ 38: الفرق اللي عندها دبل أو بلانك (من كل ماتشات الموسم) */
export function chipCalendar(fixtures: Fixture[], teamIds: number[], from: number, to = 38): CalendarGw[] {
  const out: CalendarGw[] = [];
  for (let gw = from; gw <= to; gw++) {
    const fx = fixtures.filter((f) => f.event === gw);
    const count = new Map<number, number>();
    for (const f of fx) for (const t of [f.home, f.away]) count.set(t, (count.get(t) ?? 0) + 1);
    out.push({
      gw,
      fixtures: fx.length,
      doubles: teamIds.filter((t) => (count.get(t) ?? 0) >= 2),
      blanks: fx.length ? teamIds.filter((t) => !count.get(t)) : [],
    });
  }
  return out;
}

export interface ChipIdea {
  chip: string;
  gw: number | null;
  why: string;
}

/**
 * اقتراح بسيط من التقويم: البنش بوست والتريبل كابتن في أكبر دبل، والفري هيت في أكبر بلانك.
 * لو مفيش دبل أو بلانك معلن، الاقتراح "استنى" (FPL بتعلن الدبل والبلانك متأخر، بعد الكاس).
 */
export function chipIdeas(cal: CalendarGw[], left: { name: string; stopEvent: number; startEvent?: number }[]): ChipIdea[] {
  return left.map((c) => {
    const window = cal.filter((g) => g.gw <= c.stopEvent && g.gw >= (c.startEvent ?? 1));
    if (c.name === 'bboost' || c.name === '3xc') {
      const d = [...window].sort((a, b) => b.doubles.length - a.doubles.length)[0];
      if (d && d.doubles.length) return { chip: c.name, gw: d.gw, why: `الجولة ${d.gw} فيها ${d.doubles.length} فريق عندهم دبل` };
      return { chip: c.name, gw: null, why: 'مفيش دبل معلن لسه في المدة بتاعتها. استنى، أو استخدمها في أسهل ماتش للكابتن قبل ما تنتهي' };
    }
    if (c.name === 'freehit') {
      const b = [...window].sort((a, b) => b.blanks.length - a.blanks.length)[0];
      if (b && b.blanks.length >= 4) return { chip: c.name, gw: b.gw, why: `الجولة ${b.gw} فيها ${b.blanks.length} فريق من غير ماتش` };
      const d = [...window].sort((a, b) => b.doubles.length - a.doubles.length)[0];
      if (d && d.doubles.length >= 4) return { chip: c.name, gw: d.gw, why: `مفيش بلانك كبير، بس الجولة ${d.gw} فيها ${d.doubles.length} فريق دبل` };
      return { chip: c.name, gw: null, why: 'مفيش بلانك أو دبل كبير معلن لسه' };
    }
    return { chip: c.name, gw: null, why: 'الوايلد كارد وقت ما فريقك يحتاج تغيير كبير، أو قبل دبل كبير' };
  });
}
