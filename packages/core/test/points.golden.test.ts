import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { POSITION_BY_TYPE, scoreLiveElement, scoreStatLine, type LiveElement, type ScoringConfig } from '../src/scoring/points';

/**
 * الاختبار الذهبي: محرك النقاط لازم يطلّع نفس total_points الرسمية لكل اللعيبة في الجولات من 1 لـ 14.
 * البيانات: نسخة مضغوطة من /api/event/{gw}/live/ (الإحصائيات + explain + total_points) و game_config.scoring.
 */
interface Golden {
  scoring: ScoringConfig;
  element_type: Record<string, number>;
  keys: string[];
  gws: Record<string, [number, ...unknown[]][]>;
}
const golden = JSON.parse(
  gunzipSync(readFileSync(new URL('./fixtures/golden-gw1-14.json.gz', import.meta.url))).toString('utf8'),
) as Golden;

function toLive(row: [number, ...unknown[]], keys: string[]): LiveElement {
  const [id, ...rest] = row;
  const stats: Record<string, number> = {};
  keys.forEach((k, i) => (stats[k] = rest[i] as number));
  stats.total_points = rest[keys.length] as number;
  const explain = (rest[keys.length + 1] as [number, [string, number, number][]][]).map(([fixture, s]) => ({
    fixture,
    stats: s.map(([identifier, value, points]) => ({ identifier, value, points })),
  }));
  return { id, stats: stats as LiveElement['stats'], explain };
}

describe('scoring engine — golden test (GW1–14, every player)', () => {
  const rules = { scoring: golden.scoring };
  for (let gw = 1; gw <= 14; gw++) {
    it(`GW${gw}: matches official total_points for every player`, () => {
      const rows = golden.gws[String(gw)]!;
      expect(rows.length).toBeGreaterThan(500);
      const mismatches: string[] = [];
      for (const row of rows) {
        const el = toLive(row, golden.keys);
        const pos = POSITION_BY_TYPE[golden.element_type[String(el.id)]!]!;
        const pts = scoreLiveElement(el, pos, rules);
        if (pts !== el.stats.total_points) mismatches.push(`#${el.id} ${pos}: ours ${pts} vs official ${el.stats.total_points}`);
        // وكمان التفصيل لازم يطابق explain بند ببند
        if (el.explain.length === 1) {
          const ours = scoreStatLine(el.stats, pos, rules).breakdown.map((b) => `${b.identifier}:${b.points}`).sort();
          const theirs = el.explain[0]!.stats.filter((s) => s.points !== 0).map((s) => `${s.identifier}:${s.points}`).sort();
          if (ours.join() !== theirs.join()) mismatches.push(`#${el.id} breakdown ${ours} vs ${theirs}`);
        }
      }
      expect(mismatches).toEqual([]);
    });
  }
});

describe('scoring engine — rules', () => {
  const scoring = golden.scoring;
  it('double gameweek scores each fixture separately', () => {
    const el: LiveElement = {
      id: 1,
      stats: { minutes: 120, clean_sheets: 1, goals_conceded: 2, total_points: 0 },
      explain: [
        { fixture: 1, stats: [{ identifier: 'minutes', value: 90, points: 2 }, { identifier: 'clean_sheets', value: 1, points: 4 }] },
        { fixture: 2, stats: [{ identifier: 'minutes', value: 30, points: 1 }, { identifier: 'goals_conceded', value: 2, points: -1 }] },
      ],
    };
    expect(scoreLiveElement(el, 'DEF', { scoring })).toBe(2 + 4 + 1 - 1);
  });
  it('applies per-gameweek overrides', async () => {
    const { mergeScoring } = await import('../src/scoring/points');
    const s = mergeScoring(scoring, { goals_scored: { MID: 7 } });
    expect(scoreStatLine({ minutes: 90, goals_scored: 1 }, 'MID', { scoring: s }).total).toBe(2 + 7);
    expect(scoreStatLine({ minutes: 90, goals_scored: 1 }, 'FWD', { scoring: s }).total).toBe(2 + 4);
  });
});
