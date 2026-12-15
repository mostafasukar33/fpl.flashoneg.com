import { autoSubs } from '../plan/seasonSim';
import type { Position } from '../scoring/points';
import type { LedgerEntry, SquadSnapshot, GwPoints } from './ledger';

// إعادة لعب التشكيلة السابقة بنفس ترتيبها وشارتها، من غير شيبس أو خصم جديد.
export function unchanged(prev: SquadSnapshot | null, gw: number, points: GwPoints, positions: Map<number, Position>) {
  if (!prev || prev.gw !== gw - 1 || prev.chip === 'freehit') return null;
  const ids = prev.picks.map((p) => p[0]);
  if (ids.length !== 15 || new Set(ids).size !== 15 || ids.some((id) => !positions.has(id))) return null;
  const captain = prev.picks.find((p) => p[2])?.[0],
    vice = prev.picks.find((p) => p[3])?.[0];
  if (!captain || !vice || !ids.slice(0, 11).includes(captain) || !ids.slice(0, 11).includes(vice)) return null;
  const played = (id: number) => (points.get(id)?.min ?? 0) > 0;
  const pts = (id: number) => points.get(id)?.pts ?? 0;
  const xi = autoSubs(ids.slice(0, 11), ids.slice(11), played, (id) => positions.get(id)!);
  const extra = played(captain) ? pts(captain) : played(vice) ? pts(vice) : 0;
  return xi.reduce((s, id) => s + pts(id), extra);
}

export function auditTransfers(e: LedgerEntry, read: (gw: number) => GwPoints | null) {
  if (e.status !== 'done' || e.transfers.skipReason) return [];
  return [1, 3, 6].flatMap((span) => {
    const rounds = Array.from({ length: span }, (_, k) => read(e.gw + k));
    if (rounds.some((r) => !r)) return [];
    const moves = e.transfers.planned.map((m) => ({
      out: m.outName || '#' + m.out,
      in: m.inName || '#' + m.in,
      diff: rounds.reduce((v, r) => v + (r!.get(m.in)?.pts ?? 0) - (r!.get(m.out)?.pts ?? 0), 0),
    }));
    return [{ span, moves, net: moves.reduce((v, m) => v + m.diff, -4 * e.transfers.plannedHits) }];
  });
}
