/**
 * تحويل بيانات FPL الخام (event/{gw}/live و fixtures) لصفوف صغيرة يقدر الموديل يتعلم منها.
 * نفس الكود بيشتغل في الـ backtest (Node) وعلى السيرفر (جوه الـ DO، جولة واحدة في التشغيلة).
 */
import { DEFAULT_DC_THRESHOLDS, POSITION_BY_TYPE } from '../scoring/points';

/** ماتش واحد (من /fixtures) بالحقول اللي بنحتاجها */
export interface Fixture {
  id: number;
  event: number | null;
  kickoff: string | null;
  home: number;
  away: number;
  hs: number | null;
  as: number | null;
  finished: boolean;
}

export function slimFixture(f: Record<string, any>): Fixture {
  return {
    id: f.id,
    event: f.event ?? null,
    kickoff: f.kickoff_time ?? null,
    home: f.team_h,
    away: f.team_a,
    hs: f.team_h_score ?? null,
    as: f.team_a_score ?? null,
    finished: !!(f.finished || f.finished_provisional),
  };
}

/** صف لاعب في جولة: مجموع الماتشات اللي لعبها فريقه في الجولة دي */
export interface PlayerGw {
  id: number;
  gw: number;
  /** عدد ماتشات فريقه في الجولة (0 لو جولة فاضية، 2 لو مزدوجة) */
  fx: number;
  min: number;
  st: number;
  /** عدد الماتشات اللي لعب فيها دقيقة أو أكتر */
  app: number;
  /** عدد الماتشات اللي لعب فيها 60 دقيقة أو أكتر */
  m60: number;
  gs: number;
  ast: number;
  cs: number;
  gc: number;
  sv: number;
  bn: number;
  bps: number;
  /** عدد الماتشات اللي وصل فيها لحد الـ DC */
  dch: number;
  yc: number;
  rc: number;
  xg: number;
  xa: number;
  pts: number;
}

/** صف فريق في ماتش: الأهداف والـ xG له وعليه */
export interface TeamMatch {
  fixture: number;
  gw: number;
  team: number;
  opp: number;
  home: boolean;
  gf: number;
  ga: number;
  xgf: number;
  xga: number;
}

interface LiveElementRaw {
  id: number;
  stats: Record<string, number | string | boolean>;
  explain?: { fixture: number; stats: { identifier: string; value: number; points: number }[] }[];
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) || 0 : 0);

/**
 * يطلّع صفوف اللعيبة والفرق من live جولة واحدة.
 * playerInfo: فريق ومركز كل لاعب (من bootstrap). اللاعب اللي اتنقل في نص الموسم بيتحسب على فريقه الحالي.
 */
export function extractGameweek(
  gw: number,
  live: { elements: LiveElementRaw[] },
  fixtures: Fixture[],
  playerInfo: Map<number, { team: number; type: number }>,
): { players: PlayerGw[]; teams: TeamMatch[] } {
  const gwFix = fixtures.filter((f) => f.event === gw);
  const fxCount = new Map<number, number>();
  for (const f of gwFix) {
    fxCount.set(f.home, (fxCount.get(f.home) ?? 0) + 1);
    fxCount.set(f.away, (fxCount.get(f.away) ?? 0) + 1);
  }
  // xG لكل فريق في كل ماتش: مجموع xG اللعيبة، ولو الجولة مزدوجة بيتقسم على الماتشات بالدقايق
  const xgByTeamFixture = new Map<string, number>();
  const players: PlayerGw[] = [];
  for (const el of live.elements) {
    const info = playerInfo.get(el.id);
    if (!info) continue;
    const s = el.stats;
    const pos = POSITION_BY_TYPE[info.type] ?? 'MID';
    const thr = DEFAULT_DC_THRESHOLDS[pos];
    const ex = el.explain ?? [];
    let app = 0;
    let m60 = 0;
    let dch = 0;
    const minsByFixture: [number, number][] = [];
    for (const e of ex) {
      const m = e.stats.find((x) => x.identifier === 'minutes')?.value ?? 0;
      if (m > 0) app++;
      if (m >= 60) m60++;
      if (thr !== undefined && e.stats.some((x) => x.identifier === 'defensive_contribution' && x.points > 0)) dch++;
      minsByFixture.push([e.fixture, m]);
    }
    const min = num(s.minutes);
    const xg = num(s.expected_goals);
    const row: PlayerGw = {
      id: el.id,
      gw,
      fx: fxCount.get(info.team) ?? 0,
      min,
      st: num(s.starts),
      app,
      m60,
      gs: num(s.goals_scored),
      ast: num(s.assists),
      cs: num(s.clean_sheets),
      gc: num(s.goals_conceded),
      sv: num(s.saves),
      bn: num(s.bonus),
      bps: num(s.bps),
      dch,
      yc: num(s.yellow_cards),
      rc: num(s.red_cards),
      xg,
      xa: num(s.expected_assists),
      pts: num(s.total_points),
    };
    if (row.fx === 0 && min === 0 && row.pts === 0) continue;
    players.push(row);
    if (xg > 0 && min > 0) {
      for (const [fixture, m] of minsByFixture) {
        if (m <= 0) continue;
        const f = gwFix.find((x) => x.id === fixture);
        if (!f) continue;
        // اللاعب بيتحسب على الفريق اللي في الماتش (لو اتنقل، الفريق التاني في الماتش)
        const team = f.home === info.team || f.away === info.team ? info.team : null;
        if (team === null) continue;
        const k = `${fixture}:${team}`;
        xgByTeamFixture.set(k, (xgByTeamFixture.get(k) ?? 0) + (xg * m) / min);
      }
    }
  }
  const teams: TeamMatch[] = [];
  for (const f of gwFix) {
    if (!f.finished || f.hs === null || f.as === null) continue;
    const xh = xgByTeamFixture.get(`${f.id}:${f.home}`) ?? 0;
    const xa = xgByTeamFixture.get(`${f.id}:${f.away}`) ?? 0;
    teams.push({ fixture: f.id, gw, team: f.home, opp: f.away, home: true, gf: f.hs, ga: f.as, xgf: xh, xga: xa });
    teams.push({ fixture: f.id, gw, team: f.away, opp: f.home, home: false, gf: f.as, ga: f.hs, xgf: xa, xga: xh });
  }
  return { players, teams };
}
