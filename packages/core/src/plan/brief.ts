import type { Fixture } from '../model/data';
import { evaluateManual, type PlanInput, type PlanPlayer, type PlanOption } from './solver';

export interface ScoutXI {
  club: string;
  opponent: string;
  home: boolean;
  day: number;
  codes: number[];
}
export interface PlayerFacts {
  code: number;
  club: string;
  pen: number | null;
  corners: number | null;
  direct: number | null;
  changed?: { from: number | null; at: number };
}
export type Facts = Record<number, PlayerFacts>;
export function playerFacts(elements: Record<string, any>[], teams: Record<number, string>, prev: Facts, at: number) {
  const facts: Facts = {};
  for (const p of elements) {
    if (!Number.isSafeInteger(p.code) || !teams[p.team]) continue;
    const club = teams[p.team]!;
    const pen = p.penalties_order ?? null;
    const old = prev[p.id];
    const row: PlayerFacts = { code: p.code, club, pen, corners: p.corners_and_indirect_freekicks_order ?? null, direct: p.direct_freekicks_order ?? null };
    if (old && old.code === p.code && old.club === club && 'penalties_order' in p) {
      if (pen !== old.pen) row.changed = { from: old.pen, at };
      else if (old.changed && at - old.changed.at < 7 * 86400000) row.changed = old.changed;
    }
    facts[p.id] = row;
  }
  return facts;
}

export function nextMatches(fixtures: Fixture[], gw: number, clubs: Record<number,string>) {
  const result: Record<string,{ opponent: string; home: boolean; kickoff: number }> = {};
  for (const [id, club] of Object.entries(clubs)) {
    const games = fixtures.filter(f => f.event === gw && (f.home === +id || f.away === +id));
    const g = games[0];
    if (games.length !== 1 || !g?.kickoff) continue;
    const home = g.home === +id;
    const opponent = clubs[home ? g.away : g.home];
    if (opponent) result[club] = { opponent, home, kickoff: Date.parse(g.kickoff) };
  }
  return result;
}

// نرفض الصف كله لو فيه لاعب اتنقل أو كود مش معروف في داتا فانتازي.
export function verifiedRows(rows: ScoutXI[], facts: Facts) {
  const clubs = new Map(Object.values(facts).map(f => [f.code, f.club]));
  return rows.filter(r => Array.isArray(r?.codes) && r.codes.every(code => clubs.get(code) === r.club));
}

export function scoutStart(fact: PlayerFacts | undefined, matches: ReturnType<typeof nextMatches>, rows: ScoutXI[], now: number) {
  if (!fact || !fact.code) return null;
  const game = matches[fact.club];
  if (!game || !(game.kickoff > now)) return null;
  const found = rows.filter(x => x.club === fact.club && x.home === game.home && x.opponent === game.opponent);
  const row = found[0];
  if (found.length !== 1 || !row || row.codes.length !== 11 || new Set(row.codes).size !== 11 ||
      !(row.day <= now && now - row.day < 72 * 3600000)) return null;
  return { starts: row.codes.includes(fact.code), day: row.day };
}

// مقارنة للعرض فقط. مفيش تحويل لخبر صحفي أو غياب عن التشكيل المتوقع لخصم نقط تلقائي.
export function moveBrief(out: PlanPlayer, buy: PlanPlayer, sell: number) {
  const n = Math.min(3, out.xp.length, buy.xp.length);
  const span = (p: PlanPlayer) => p.xp.slice(0, n).reduce((a,b) => a+b, 0);
  return { n, gain: span(buy) - span(out), bank: sell - buy.price, buyBack: Math.max(0, out.price - sell) };
}

export function checkChoice(o: PlanOption, roll: PlanOption, risks: Set<number>) {
  const net = o.nextPoints - roll.nextPoints - 4 * o.hits;
  const uncertain = o.moves.filter(m => risks.has(m.in)).map(m => m.in);
  return { net, uncertain, pause: uncertain.length > 0 };
}

export function singleMoves(input: PlanInput, option: PlanOption) {
  if (option.moves.length < 2) return [];
  return option.moves.flatMap(move => {
    const player = input.players.find(p => p.id === move.in);
    const sell = input.squad.find(p => p.id === move.out)?.sell;
    if (!player || sell == null || input.bank + sell - player.price < (input.reserve ?? 0) ||
        input.locked?.includes(move.out) || input.banned?.includes(move.in)) return [];
    const trial = evaluateManual(input, [[move]]);
    if (!trial.valid) return [];
    return [{ ...move, points: trial.perGw[0]!.points, hits: trial.perGw[0]!.hits }];
  });
}

// لو تبديلة واحدة من الخطة بتجيب نفس صافي الجولة تقريبًا، وضّح إن الباقي هدفه الجولات الجاية.
export function simplerMove(option: PlanOption, singles: ReturnType<typeof singleMoves>, risks: Set<number>) {
  return singles.filter(m => !risks.has(m.in) && m.points >= option.nextPoints - 4 * option.hits - 0.05)
    .sort((a,b) => b.points - a.points)[0];
}
