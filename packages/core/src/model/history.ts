/**
 * بيانات المواسم اللي فاتت (ريبو vaastav/Fantasy-Premier-League، رخصة MIT):
 * بنحوّل ملفات الـ CSV لنفس شكل ModelDataset اللي الموديل والـ backtest بيستخدموه للموسم الحالي.
 *  - merged_gw.csv: صف لكل لاعب في كل ماتش.
 *  - fixtures.csv: الماتشات بالنتيجة.
 *  - players_raw.csv: المركز والفريق (آخر الموسم) وترتيب البلنتيات.
 *  - teams.csv: strength (من 1 لـ 5) للـ prior.
 * الفريق في كل ماتش بيتاخد من الماتش نفسه (was_home)، مش من فريق اللاعب آخر الموسم، عشان المنتقلين.
 */
import { DEFAULT_DC_THRESHOLDS, POSITION_BY_TYPE } from '../scoring/points';
import type { ModelDataset } from './backtest';
import type { Fixture, PlayerGw, TeamMatch } from './data';

/** قراية CSV بسيطة بتفهم الخانات اللي بين علامات تنصيص (fixtures.csv فيها JSON) */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const head = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

const n = (v: string | undefined) => (v === undefined || v === '' ? 0 : Number(v) || 0);
const b = (v: string | undefined) => v === 'True' || v === 'true' || v === '1';

export interface SeasonFiles {
  mergedGw: string;
  fixtures: string;
  playersRaw: string;
  teams: string;
}

export interface HistorySeason extends ModelDataset {
  season: string;
  /** فريق كل لاعب في كل جولة لعب فيها (للمنتقلين في نص الموسم) */
  teamByGw: Record<number, Record<number, number>>;
  /** عدد اللي ماسكينه (selected) لكل لاعب في كل جولة، للفرق العشوائية الواقعية في الـ backtest */
  ownByGw: Record<number, Record<number, number>>;
  /** ترتيب البلنتيات والكورنرات والفري كيكس (آخر الموسم) */
  setPieces: Record<number, { pen: number | null; corner: number | null; dfk: number | null }>;
  /** سعر كل لاعب في كل جولة (now_cost بالعشرات)، لمحاكي الموسم (المرحلة 8) */
  priceByGw: Record<number, Record<number, number>>;
  /** هل فيه xG/xA في الموسم ده */
  hasXg: boolean;
  /** هل قاعدة الـ DC كانت شغالة (من 2025/26) */
  hasDc: boolean;
}

export function buildSeason(season: string, f: SeasonFiles): HistorySeason {
  const fixtures: Fixture[] = parseCsv(f.fixtures)
    .map((r) => ({
      id: n(r.id),
      event: r.event === '' ? null : n(r.event),
      kickoff: r.kickoff_time || null,
      home: n(r.team_h),
      away: n(r.team_a),
      hs: r.team_h_score === '' ? null : n(r.team_h_score),
      as: r.team_a_score === '' ? null : n(r.team_a_score),
      finished: b(r.finished) || b(r.finished_provisional),
    }))
    .filter((x) => x.id > 0);
  const fxById = new Map(fixtures.map((x) => [x.id, x]));
  const raw = parseCsv(f.playersRaw).filter((r) => n(r.element_type) >= 1 && n(r.element_type) <= 4);
  const typeOf = new Map(raw.map((r) => [n(r.id), n(r.element_type)]));
  const teamsCsv = parseCsv(f.teams);
  const teamIds = teamsCsv.map((t) => n(t.id)).sort((a, c) => a - c);
  // الـ prior: strength (من 1 لـ 5) بنفس مقياس priorFromBootstrap للموسم الحالي
  const vals = teamsCsv.map((t) => n(t.strength) || 3);
  const mean = vals.reduce((a, c) => a + c, 0) / Math.max(1, vals.length);
  const prior: Record<number, { att: number; def: number }> = {};
  teamsCsv.forEach((t, i) => {
    const z = vals[i]! - mean;
    prior[n(t.id)] = { att: 0.1 * z, def: 0.1 * z };
  });

  const lines = parseCsv(f.mergedGw);
  const hasXg = lines.length > 0 && 'expected_goals' in lines[0]!;
  const hasStarts = lines.length > 0 && 'starts' in lines[0]!;
  const hasDc = lines.length > 0 && 'defensive_contribution' in lines[0]!;
  const fxCount = new Map<string, number>();
  for (const x of fixtures) {
    if (x.event === null) continue;
    for (const t of [x.home, x.away]) fxCount.set(`${x.event}:${t}`, (fxCount.get(`${x.event}:${t}`) ?? 0) + 1);
  }
  const acc = new Map<string, PlayerGw>();
  const teamByGw: Record<number, Record<number, number>> = {};
  const ownByGw: Record<number, Record<number, number>> = {};
  const priceByGw: Record<number, Record<number, number>> = {};
  const xgByTeamFixture = new Map<string, number>();
  for (const r of lines) {
    const id = n(r.element);
    const type = typeOf.get(id);
    if (!type) continue;
    const fx = fxById.get(n(r.fixture));
    if (!fx || fx.event === null) continue;
    const gw = fx.event;
    const team = b(r.was_home) ? fx.home : fx.away;
    (teamByGw[gw] ??= {})[id] = team;
    (ownByGw[gw] ??= {})[id] = n(r.selected);
    if (r.value) (priceByGw[gw] ??= {})[id] = n(r.value);
    const min = n(r.minutes);
    const pos = POSITION_BY_TYPE[type]!;
    const thr = DEFAULT_DC_THRESHOLDS[pos];
    const st = hasStarts ? n(r.starts) : min >= 60 ? 1 : 0;
    const xg = hasXg ? n(r.expected_goals) : 0;
    const k = `${gw}:${id}`;
    const row = acc.get(k) ?? {
      id, gw, fx: fxCount.get(`${gw}:${team}`) ?? 0, min: 0, st: 0, app: 0, m60: 0, gs: 0, ast: 0, cs: 0, gc: 0, sv: 0, bn: 0, bps: 0,
      dch: 0, yc: 0, rc: 0, xg: 0, xa: 0, pts: 0,
    };
    row.min += min;
    row.st += st;
    if (min > 0) row.app++;
    if (min >= 60) row.m60++;
    row.gs += n(r.goals_scored);
    row.ast += n(r.assists);
    row.cs += n(r.clean_sheets);
    row.gc += n(r.goals_conceded);
    row.sv += n(r.saves);
    row.bn += n(r.bonus);
    row.bps += n(r.bps);
    if (hasDc && thr !== undefined && n(r.defensive_contribution) >= thr) row.dch++;
    row.yc += n(r.yellow_cards);
    row.rc += n(r.red_cards);
    row.xg += xg;
    row.xa += hasXg ? n(r.expected_assists) : 0;
    row.pts += n(r.total_points);
    acc.set(k, row);
    if (min > 0) {
      const tk = `${fx.id}:${team}`;
      xgByTeamFixture.set(tk, (xgByTeamFixture.get(tk) ?? 0) + xg);
    }
  }
  const gws: Record<number, PlayerGw[]> = {};
  for (const row of acc.values()) {
    row.xg = Math.round(row.xg * 100) / 100;
    row.xa = Math.round(row.xa * 100) / 100;
    (gws[row.gw] ??= []).push(row);
  }
  const teams: TeamMatch[] = [];
  for (const x of fixtures) {
    if (x.event === null || !x.finished || x.hs === null || x.as === null) continue;
    // من غير xG (2021/22) بنستخدم الأهداف مكانه
    const xh = hasXg ? xgByTeamFixture.get(`${x.id}:${x.home}`) ?? 0 : x.hs;
    const xa = hasXg ? xgByTeamFixture.get(`${x.id}:${x.away}`) ?? 0 : x.as;
    teams.push({ fixture: x.id, gw: x.event, team: x.home, opp: x.away, home: true, gf: x.hs, ga: x.as, xgf: xh, xga: xa });
    teams.push({ fixture: x.id, gw: x.event, team: x.away, opp: x.home, home: false, gf: x.as, ga: x.hs, xgf: xa, xga: xh });
  }
  const ord = (v: string | undefined) => (v === undefined || v === '' || v === 'None' ? null : n(v) || null);
  const setPieces: HistorySeason['setPieces'] = {};
  for (const r of raw) setPieces[n(r.id)] = { pen: ord(r.penalties_order), corner: ord(r.corners_and_indirect_freekicks_order), dfk: ord(r.direct_freekicks_order) };
  return {
    season,
    players: raw.map((r) => ({ id: n(r.id), team: n(r.team), type: n(r.element_type), name: r.web_name ?? '' })),
    fixtures,
    gws,
    teams,
    teamIds,
    prior,
    teamByGw,
    ownByGw,
    priceByGw,
    setPieces,
    teamNames: Object.fromEntries(teamsCsv.map((t) => [n(t.id), t.name ?? ''])),
    hasXg,
    hasDc,
  };
}
