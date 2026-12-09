/** أشكال بيانات FPL اللي بنستخدمها (الحقول المهمة بس) */

export interface PriceProjection {
  offset: number;
  projected_percent: string;
  likelihood: number;
}

export interface ScoutRisk {
  property: string;
  notes: string;
  gameweek: number | null;
  url?: string | null;
}

/** لاعب مختصر: الحقول اللي المحرك والواجهة محتاجينها من bootstrap */
export interface PlayerSlim {
  id: number;
  web_name: string;
  team: number;
  element_type: number;
  now_cost: number;
  cost_change_start: number;
  cost_change_event: number;
  status: string;
  chance_of_playing_next_round: number | null;
  chance_of_playing_this_round: number | null;
  news: string;
  news_added: string | null;
  selected_by_percent: string;
  form: string;
  ep_next: string | null;
  event_points: number;
  total_points: number;
  price_change_percent?: string;
  price_change_projections?: PriceProjection[];
  price_change_locked_until?: string | null;
  scout_risks?: ScoutRisk[];
}

export const PLAYER_SLIM_KEYS: (keyof PlayerSlim)[] = [
  'id', 'web_name', 'team', 'element_type', 'now_cost', 'cost_change_start', 'cost_change_event', 'status',
  'chance_of_playing_next_round', 'chance_of_playing_this_round', 'news', 'news_added', 'selected_by_percent',
  'form', 'ep_next', 'event_points', 'total_points', 'price_change_percent', 'price_change_projections',
  'price_change_locked_until', 'scout_risks',
];

export function slimPlayer(p: Record<string, unknown>): PlayerSlim {
  const out: Record<string, unknown> = {};
  for (const k of PLAYER_SLIM_KEYS) if (k in p) out[k] = p[k];
  return out as unknown as PlayerSlim;
}

export interface EventInfo {
  id: number;
  deadline_time: string;
  finished: boolean;
  data_checked: boolean;
  is_current: boolean;
  is_next: boolean;
  is_previous: boolean;
  average_entry_score: number;
  highest_score: number | null;
}

export interface TeamInfo {
  id: number;
  name: string;
  short_name: string;
}

export interface ChipInfo {
  id: number;
  name: string;
  number: number;
  start_event: number;
  stop_event: number;
}

/** ملخص الراس بتاع bootstrap (كل حاجة قبل elements) بالحقول اللي بنستخدمها */
export interface BootstrapSummary {
  events: EventInfo[];
  teams: TeamInfo[];
  chips: ChipInfo[];
  priceChangeDeadlines: string[];
  rules: { max_extra_free_transfers: number; transfers_sell_on_fee: number };
  totalPlayers: number;
}

export function summarizeBootstrapHead(head: Record<string, any>): BootstrapSummary {
  const gc = head.game_config ?? {};
  return {
    events: (head.events ?? []).map((e: any) => ({
      id: e.id,
      deadline_time: e.deadline_time,
      finished: !!e.finished,
      data_checked: !!e.data_checked,
      is_current: !!e.is_current,
      is_next: !!e.is_next,
      is_previous: !!e.is_previous,
      average_entry_score: e.average_entry_score ?? 0,
      highest_score: e.highest_score ?? null,
    })),
    teams: (head.teams ?? []).map((t: any) => ({ id: t.id, name: t.name, short_name: t.short_name })),
    chips: (head.chips ?? []).map((c: any) => ({ id: c.id, name: c.name, number: c.number, start_event: c.start_event, stop_event: c.stop_event })),
    priceChangeDeadlines: gc.settings?.price_change_deadlines ?? [],
    rules: {
      max_extra_free_transfers: gc.rules?.max_extra_free_transfers ?? 4,
      transfers_sell_on_fee: gc.rules?.transfers_sell_on_fee ?? 0.5,
    },
    totalPlayers: head.total_players ?? 0,
  };
}

export function nextEvent(events: EventInfo[]): EventInfo | undefined {
  return events.find((e) => e.is_next) ?? events.find((e) => Date.parse(e.deadline_time) > Date.now());
}

export function currentEvent(events: EventInfo[]): EventInfo | undefined {
  return events.find((e) => e.is_current);
}

export interface EntryHistory {
  current: { event: number; points: number; total_points: number; rank: number | null; overall_rank: number | null; bank: number; value: number; event_transfers: number; event_transfers_cost: number; points_on_bench: number }[];
  chips: { name: string; event: number; time?: string }[];
}

export interface Pick {
  element: number;
  position: number;
  multiplier: number;
  is_captain: boolean;
  is_vice_captain: boolean;
  element_type?: number;
}

export interface EntryPicks {
  active_chip: string | null;
  entry_history: { event: number; points: number; total_points: number; rank: number | null; overall_rank: number | null; bank: number; value: number; event_transfers: number; event_transfers_cost: number; points_on_bench: number };
  picks: Pick[];
}

export interface ClassicLeague {
  id: number;
  name: string;
  league_type: string;
  entry_rank: number | null;
  entry_last_rank: number | null;
  rank_count?: number | null;
}

export interface Entry {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  started_event: number;
  current_event: number | null;
  summary_overall_points: number | null;
  summary_overall_rank: number | null;
  summary_event_points: number | null;
  summary_event_rank: number | null;
  last_deadline_bank: number | null;
  last_deadline_value: number | null;
  leagues: { classic: ClassicLeague[] };
}
