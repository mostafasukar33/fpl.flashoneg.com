/**
 * ملخص الفريق: النقط والترتيب والقيمة والبنك وفلوس البيع الحقيقية والتبديلات المجانية وحالة كل لاعب.
 * نفس الكود بيشتغل على السيرفر (الإشعارات) وعلى الموبايل (الـ Dashboard).
 */
import { computeFreeTransfers, purchasePrices, sellingPrice, type TransferRecord } from '../rules/transfers';
import type { BootstrapSummary, Entry, EntryHistory, EntryPicks, PlayerSlim } from './types';

export interface SquadPlayer {
  id: number;
  name: string;
  team: number;
  elementType: number;
  position: number;
  multiplier: number;
  isCaptain: boolean;
  isVice: boolean;
  purchase: number;
  now: number;
  sell: number;
  status: string;
  chance: number | null;
  news: string;
  eventPoints: number;
}

export interface TeamSummary {
  teamId: number;
  name: string;
  manager: string;
  /** آخر جولة ليها picks */
  event: number;
  eventPoints: number;
  totalPoints: number;
  overallRank: number | null;
  lastOverallRank: number | null;
  eventRank: number | null;
  bank: number;
  value: number;
  /** قيمة الفريق لو بعت كل اللعيبة النهارده + البنك */
  sellValue: number;
  freeTransfers: { computed: number; override: number | null; effective: number; forEvent: number };
  activeChip: string | null;
  chipsUsed: { name: string; event: number }[];
  chipsLeft: { name: string; stopEvent: number }[];
  pointsOnBench: number;
  squad: SquadPlayer[];
  leagues: { id: number; name: string; rank: number | null; lastRank: number | null; size: number | null }[];
  builtAt: string;
}

export interface TeamSummaryInput {
  entry: Entry;
  history: EntryHistory;
  transfers: TransferRecord[];
  picks: EntryPicks;
  players: Map<number, PlayerSlim>;
  boot: BootstrapSummary;
  /** override يدوي للتبديلات المجانية للجولة الجاية */
  ftOverride?: { event: number; value: number } | null;
  now?: Date;
}

/** الدوريات الخاصة الصغيرة (≤ 100) هي الافتراضي للمتابعة */
export function defaultLeagues(entry: Entry): number[] {
  return entry.leagues.classic.filter((l) => l.league_type === 'x' && (l.rank_count ?? 0) > 0 && (l.rank_count ?? 0) <= 100).map((l) => l.id);
}

export function buildTeamSummary(i: TeamSummaryInput): TeamSummary {
  const { entry, history, picks, players, boot } = i;
  const freeHitEvents = history.chips.filter((c) => c.name === 'freehit').map((c) => c.event);
  const squadIds = picks.picks.map((p) => p.element);
  const priceAtStart = (el: number) => {
    const p = players.get(el);
    // اللاعب اللي في الفريق من أول الموسم: سعره وقت البداية = السعر دلوقتي - التغيير من البداية
    return p ? p.now_cost - p.cost_change_start : 0;
  };
  const purchase = purchasePrices(squadIds, i.transfers, freeHitEvents, priceAtStart);
  const fee = boot.rules.transfers_sell_on_fee;

  const squad: SquadPlayer[] = picks.picks.map((pk) => {
    const p = players.get(pk.element);
    const now = p?.now_cost ?? 0;
    const buy = purchase.get(pk.element) ?? now;
    return {
      id: pk.element,
      name: p?.web_name ?? `#${pk.element}`,
      team: p?.team ?? 0,
      elementType: p?.element_type ?? pk.element_type ?? 0,
      position: pk.position,
      multiplier: pk.multiplier,
      isCaptain: pk.is_captain,
      isVice: pk.is_vice_captain,
      purchase: buy,
      now,
      sell: sellingPrice(buy, now, fee),
      status: p?.status ?? 'a',
      chance: p?.chance_of_playing_next_round ?? null,
      news: p?.news ?? '',
      eventPoints: p?.event_points ?? 0,
    };
  });

  const ft = computeFreeTransfers({
    current: history.current,
    chips: history.chips,
    startedEvent: entry.started_event,
    maxExtraFreeTransfers: boot.rules.max_extra_free_transfers,
  });
  const next = boot.events.find((e) => e.is_next)?.id ?? (picks.entry_history.event + 1);
  const override = i.ftOverride && i.ftOverride.event === next ? i.ftOverride.value : null;

  const rows = [...history.current].sort((a, b) => a.event - b.event);
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];

  const used = history.chips.map((c) => ({ name: c.name, event: c.event }));
  // الشيبس نسختين (نص أول ونص تاني): الشيب المتاح = نسخة الجولة الجاية ولسه متلعبتش جوه مداها
  const chipsLeft: TeamSummary['chipsLeft'] = boot.chips
    .filter((c) => c.start_event <= next && c.stop_event >= next)
    .filter((c) => !used.some((u) => u.name === c.name && u.event >= c.start_event && u.event <= c.stop_event))
    .map((c) => ({ name: c.name, stopEvent: c.stop_event }));

  return {
    teamId: entry.id,
    name: entry.name,
    manager: `${entry.player_first_name} ${entry.player_last_name}`.trim(),
    event: picks.entry_history.event,
    eventPoints: picks.entry_history.points,
    totalPoints: picks.entry_history.total_points,
    overallRank: last?.overall_rank ?? entry.summary_overall_rank,
    lastOverallRank: prev?.overall_rank ?? null,
    eventRank: picks.entry_history.rank,
    bank: picks.entry_history.bank,
    value: picks.entry_history.value,
    sellValue: squad.reduce((s, p) => s + p.sell, 0) + picks.entry_history.bank,
    freeTransfers: { computed: ft.next, override, effective: override ?? ft.next, forEvent: next },
    activeChip: picks.active_chip,
    chipsUsed: used,
    chipsLeft,
    pointsOnBench: picks.entry_history.points_on_bench,
    squad,
    leagues: entry.leagues.classic
      .filter((l) => l.league_type === 'x')
      .map((l) => ({ id: l.id, name: l.name, rank: l.entry_rank, lastRank: l.entry_last_rank, size: l.rank_count ?? null })),
    builtAt: (i.now ?? new Date()).toISOString(),
  };
}

/** ترتيب الحالة: أ = متاح، d = مشكوك، i = مصاب، s = موقوف، u = مش متاح، n = مش مؤهل (إعارة) */
export const STATUS_AR: Record<string, string> = {
  a: 'متاح',
  d: 'مشكوك فيه',
  i: 'مصاب',
  s: 'موقوف',
  u: 'مش متاح',
  n: 'مش مؤهل',
};

export const POS_AR: Record<number, string> = { 1: 'حارس', 2: 'دفاع', 3: 'وسط', 4: 'هجوم' };

/** جنيه/مليون: 102 → "10.2" */
export const money = (tenths: number) => (tenths / 10).toFixed(1);
