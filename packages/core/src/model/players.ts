/**
 * صفوف اللعيبة المضغوطة (من bootstrap الكامل): السيرفر بيخزنها، والموبايل بيستلمها في مدخلات الموديل.
 */
import type { PlayerSlim } from '../fpl/types';

/** صف لاعب مضغوط: [id, web_name, team, type, now_cost, status, chance, news, selected%, ep_next, form, total_points] */
export type PlayerRow = [number, string, number, number, number, string, number | null, string, string, string | null, string, number];

export function compactPlayers(elements: Record<string, any>[]): PlayerRow[] {
  return elements.map((e) => [
    e.id, e.web_name, e.team, e.element_type, e.now_cost, e.status, e.chance_of_playing_next_round ?? null, e.news ?? '',
    e.selected_by_percent ?? '0', e.ep_next ?? null, e.form ?? '0', e.total_points ?? 0,
  ]);
}

export function expandPlayers(rows: PlayerRow[]): PlayerSlim[] {
  return rows.map(([id, web_name, team, element_type, now_cost, status, chance, news, sel, ep, form, total]) => ({
    id, web_name, team, element_type, now_cost, status, chance_of_playing_next_round: chance, chance_of_playing_this_round: null, news,
    news_added: null, selected_by_percent: sel, form, ep_next: ep, event_points: 0, total_points: total, cost_change_start: 0, cost_change_event: 0,
  }));
}

