import { it, expect } from 'vitest';
import { headlines } from '../src/teamNews';
it('أخبار الفرق بس من المصدر المعروف خلال الأسبوع', () => {
  const item = (title: string, domain = 'www.fantasyfootballscout.co.uk') =>
    '<item><title>' +
    title +
    '</title><link>https://' +
    domain +
    '/a</link><pubDate>Tue, 15 Dec 2026 15:00:00 +0000</pubDate></item>';
  const xml = item('Team news &amp; training') + item('gossip') + item('injury', 'other.org');
  expect(headlines(xml, Date.UTC(2026, 11, 16)).map((x) => x.title)).toEqual(['Team news & training']);
  expect(headlines(xml, Date.UTC(2026, 11, 24))).toEqual([]);
});
