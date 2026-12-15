import { describe, it, expect } from 'vitest';
import { newsTags, rankNews, searchName } from '../src/newsMatch';

const mine = [
  { id: 1, name: 'Van Hecke', team: 5 },
  { id: 2, name: 'N.Jackson', team: 6 },
  { id: 3, name: 'Groß', team: 5 },
];
const buy = [{ id: 9, name: 'Hill', team: 3 }];
const teams = { 5: 'BHA', 6: 'CHE', 3: 'BOU' };

describe('أخبار الفرق: الخبر بيخص مين (D68)', () => {
  it('الاسم: الجزء بعد النقطة، ومن غير علامات، وأقل من 3 حروف مايتدورش عليه', () => {
    expect(searchName('N.Jackson')).toBe('Jackson');
    expect(searchName('Groß')).toBe('Gross');
    expect(searchName('Ki')).toBeNull();
  });

  it('لاعب في فريقك، ولاعب مرشح للشرا، والحروف الكبيرة مهمة', () => {
    expect(newsTags({ title: 'Van Hecke illness update', desc: 'Jackson back in training' }, mine, buy, teams)).toEqual([
      { kind: 'mine', label: 'Van Hecke' },
      { kind: 'mine', label: 'N.Jackson' },
    ]);
    expect(newsTags({ title: 'Hill fit for Bournemouth' }, mine, buy, teams)).toEqual([{ kind: 'buy', label: 'Hill' }]);
    expect(newsTags({ title: 'Walking up the hill' }, mine, buy, teams)).toEqual([]);
    expect(newsTags({ title: 'FPL notes: why van Hecke missed out' }, mine, buy, teams)).toEqual([{ kind: 'mine', label: 'Van Hecke' }]);
    expect(newsTags({ title: 'Gross ruled out' }, mine, buy, teams)[0]!.label).toBe('Groß');
  });

  it('النادي بس لو مفيش اسم لاعب، ومن غير ما الكلمة تطلع جوه كلمة تانية', () => {
    expect(newsTags({ title: 'Brighton team news' }, mine, buy, teams)).toEqual([{ kind: 'club', label: 'BHA' }]);
    expect(newsTags({ title: 'Chelseaside fans' }, mine, buy, teams)).toEqual([]);
  });

  it('الترتيب: فريقك، وبعدين الشرا، وبعدين النادي، وبعدين الباقي بالأحدث', () => {
    const items = [
      { title: 'General', at: 5 },
      { title: 'Brighton news', at: 4 },
      { title: 'Hill doubt', at: 3 },
      { title: 'Van Hecke out', at: 1 },
    ];
    expect(rankNews(items, (x) => newsTags(x, mine, buy, teams)).map((x) => x.title)).toEqual([
      'Van Hecke out',
      'Hill doubt',
      'Brighton news',
      'General',
    ]);
  });
});
