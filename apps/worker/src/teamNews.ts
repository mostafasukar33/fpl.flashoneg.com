// مصدر ثابت، مفيش بيانات مستخدم بتخرج. عناوين وروابط وتواريخ بس.
const source = 'https://www.fantasyfootballscout.co.uk/feed/';
export function headlines(xml: string, now: number) {
  const rows: { title: string; link: string; at: number }[] = [];
  for (const item of xml.slice(0, 200000).split('<item>').slice(1, 31)) {
    const title = item
      .match(/<title>(.*?)<\/title>/s)?.[1]
      ?.replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&#821[67];|&#039;/g, "'")
      .replace(/&#8211;/g, '–')
      .slice(0, 180);
    const link = item.match(/<link>(.*?)<\/link>/)?.[1]?.trim();
    const at = Date.parse(item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] ?? '');
    if (
      !title ||
      !link?.startsWith('https://www.fantasyfootballscout.co.uk/') ||
      !Number.isFinite(at) ||
      at > now ||
      now - at > 7 * 86400000
    )
      continue;
    if (
      /team news|press conference|training|injur|fitnes|suspend|ban\b|misses|rotation|rested|line.?up|champions league|europa|conference league|european|cup|midweek|fpl notes/i.test(
        title,
      )
    )
      rows.push({ title, link, at });
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, 6);
}
export async function teamNews() {
  const response = await fetch(source, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    cf: { cacheEverything: true, cacheTtl: 1800 },
  });
  if (!response.ok) throw new Error('news_unavailable');
  return headlines(await response.text(), Date.now());
}
