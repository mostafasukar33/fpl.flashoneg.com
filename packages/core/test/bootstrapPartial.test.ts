import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseBootstrapPartial } from '../src/fpl/bootstrapPartial';

const el = (id: number, extra: Record<string, unknown> = {}) => ({ can_transact: true, id, web_name: `P${id}`, news: 'knee {injury}, "75%"', ...extra });
const sample = JSON.stringify({
  events: [{ id: 15, deadline_time: '2026-12-12T13:30:00Z' }],
  teams: [{ id: 1 }],
  elements: [el(1), el(12, { price_change_projections: [{ offset: 0 }] }), el(123), el(411)],
});

describe('partial bootstrap parse', () => {
  it('extracts only the requested players and the head', () => {
    const r = parseBootstrapPartial<{ events: { id: number }[] }, { id: number; web_name: string }>(sample, [12, 411, 999]);
    expect(r).not.toBeNull();
    expect(r!.head.events[0]!.id).toBe(15);
    expect([...r!.elements.keys()].sort((a, b) => a - b)).toEqual([12, 411]);
    expect(r!.elements.get(12)!.web_name).toBe('P12');
    expect(r!.elements.get(411)!.web_name).toBe('P411');
  });

  it('returns null when the layout changes (caller falls back to full parse)', () => {
    expect(parseBootstrapPartial('{"elements":[{"id":1}]}', [1])).toBeNull();
    expect(parseBootstrapPartial('{"x":1}', [1])).toBeNull();
  });

  const real = process.env.FPL_BOOTSTRAP_FILE;
  it.skipIf(!real || !existsSync(real))('matches full JSON.parse on the real 1.8MB file', () => {
    const text = readFileSync(real!, 'utf8');
    const full = JSON.parse(text);
    const ids = full.elements.slice(0, 700).filter((_: unknown, i: number) => i % 45 === 0).map((e: { id: number }) => e.id);
    const r = parseBootstrapPartial(text, ids)!;
    for (const id of ids) expect(r.elements.get(id)).toEqual(full.elements.find((e: { id: number }) => e.id === id));
    const { elements: _omit, ...head } = full;
    expect(r.head).toEqual(head);
  });
});
