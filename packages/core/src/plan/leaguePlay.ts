/**
 * اللعب على الدوري (المرحلة 8، D38):
 *  - انت متقدم ← المساعد يميل للأمان: الكابتن اللي معظم منافسينك ماسكينه (لو جاب، مبتخسرش أرض).
 *  - بتطارد ← يميل للديفرنشال: كابتن سقفه عالي ومحدش ماسكه (لو جاب، بتقرب).
 *  - في النص ← الأعلى في المتوقع وبس.
 * الحسبة: الـ EO (الملكية الفعلية عند المنافسين، الكابتن = 2) من تشكيلاتهم في آخر ديدلاين.
 * لو اللاعب X جاب P نقطة: انت بتاخد (مضاعفك) × P، ومتوسط منافسينك EO × P، فالفرق = (مضاعفك − EO) × P.
 */

export type LeagueMode = 'lead' | 'chase' | 'mid';

export interface StandingRow {
  entry: number;
  total: number;
  rank: number;
}

export interface LeagueStance {
  mode: LeagueMode;
  rank: number;
  members: number;
  /** متأخر عن الأول بكام (0 لو انت الأول) */
  behind: number;
  /** متقدم على التاني بكام (لو انت الأول) */
  ahead: number | null;
  gwsLeft: number;
}

/**
 * انت فين: الأول = متقدم. متأخر عن الأول بأكتر من max(8، نص عدد الجولات الفاضلة) = بتطارد. غير كده في النص.
 * (مثلًا: فاضل 24 جولة ← بتطارد لو متأخر 12 نقطة أو أكتر. فاضل 4 ← 8 نقط أو أكتر.)
 */
/** صفحة الترتيب في FPL فيها 50 */
export const STANDINGS_PAGE = 50;

/**
 * المرحلة 9 (هـ): صفحات الترتيب اللي محتاجينها لدوري كبير. الأولى (فيها الأول والتاني)، وصفحتك لو انت بعد الـ 50.
 * يعني طلبين بالكتير لأي دوري مهما كان حجمه.
 */
export function standingsPages(myRank: number | null | undefined): number[] {
  if (!myRank || myRank <= STANDINGS_PAGE) return [1];
  return [1, Math.ceil(myRank / STANDINGS_PAGE)];
}

export function leagueStance(rows: StandingRow[], me: number, nextGw: number): LeagueStance | null {
  const mine = rows.find((r) => r.entry === me);
  if (!mine || rows.length < 2) return null;
  const sorted = [...rows].sort((a, b) => a.rank - b.rank || b.total - a.total);
  const leader = sorted[0]!;
  const gwsLeft = Math.max(1, 38 - nextGw + 1);
  if (leader.entry === me || mine.total >= leader.total) {
    const second = sorted.find((r) => r.entry !== me)!;
    return { mode: 'lead', rank: mine.rank, members: rows.length, behind: 0, ahead: mine.total - second.total, gwsLeft };
  }
  const behind = leader.total - mine.total;
  const mode: LeagueMode = behind >= Math.max(8, gwsLeft / 2) ? 'chase' : 'mid';
  return { mode, rank: mine.rank, members: rows.length, behind, ahead: null, gwsLeft };
}

export interface CaptainCand {
  id: number;
  xp: number;
  /** سقف المدى (النسبة 85 من الـ Monte Carlo)، ولو مش موجود: ضعف المتوقع تقريبًا */
  hi?: number | null;
}

export interface LeagueCaptainOption {
  id: number;
  xp: number;
  eo: number;
  hi: number;
  /** لو جاب السقف وانت كابتنه: بتكسب كام على متوسط منافسينك */
  swingIfCaptain: number;
  /** لو جاب السقف وانت مش كابتنه: بتكسب (موجب) أو بتخسر (سالب) كام */
  swingIfNot: number;
  label: 'protect' | 'close' | null;
}

export interface LeagueCaptain {
  mode: LeagueMode;
  pick: LeagueCaptainOption;
  /** الأعلى في المتوقع (لو غير اللي المساعد اختاره) */
  best: LeagueCaptainOption;
  /** بتتنازل عن كام نقطة متوقعة عشان الأمان أو المطاردة */
  cost: number;
  options: LeagueCaptainOption[];
}

/** كام نقطة متوقعة ممكن نتنازل عنها: الأمان لحد 0.6، والمطاردة لحد 0.8 */
export const LEAGUE_SLACK = { lead: 0.6, chase: 0.8, mid: 0 } as const;

export function leagueCaptain(cands: CaptainCand[], eo: Map<number, number>, mode: LeagueMode, myMult: Map<number, number> = new Map()): LeagueCaptain | null {
  if (!cands.length) return null;
  const opts: LeagueCaptainOption[] = cands.map((c) => {
    const e = eo.get(c.id) ?? 0;
    const hi = c.hi ?? Math.round(c.xp * 2);
    // انت ماسكه في الملعب (×1) ولا مش ماسكه خالص (0)؛ الكابتن ×2
    const mult = myMult.get(c.id) ?? 1;
    return {
      id: c.id, xp: c.xp, eo: e, hi,
      swingIfCaptain: Math.round((2 - e) * hi * 10) / 10,
      swingIfNot: Math.round((mult - e) * hi * 10) / 10,
      label: e >= 1 ? 'protect' : e < 0.5 ? 'close' : null,
    };
  });
  const best = opts.reduce((a, b) => (b.xp > a.xp ? b : a));
  const pool = opts.filter((o) => o.xp >= best.xp - LEAGUE_SLACK[mode]);
  let pick = best;
  if (mode === 'lead') pick = pool.reduce((a, b) => (b.eo > a.eo + 1e-9 || (Math.abs(b.eo - a.eo) < 1e-9 && b.xp > a.xp) ? b : a));
  else if (mode === 'chase') {
    // المطاردة: أقل EO، بشرط سقفه مش أقل من 85% من سقف الأعلى في المتوقع
    const ok = pool.filter((o) => o.hi >= best.hi * 0.85);
    pick = (ok.length ? ok : pool).reduce((a, b) => (b.eo < a.eo - 1e-9 || (Math.abs(b.eo - a.eo) < 1e-9 && b.xp > a.xp) ? b : a));
  }
  return { mode, pick, best, cost: Math.round((best.xp - pick.xp) * 10) / 10, options: opts };
}

/** الداخلين في الخطة: "ده بيحميك" (معظمهم ماسكينه) ولا "ده بيقرّبك" (قليل ماسكينه) */
export function transferLeagueLabel(id: number, eo: Map<number, number>): { label: 'protect' | 'close' | null; eo: number } {
  const e = eo.get(id) ?? 0;
  return { label: e >= 0.5 ? 'protect' : e < 0.2 ? 'close' : null, eo: e };
}
