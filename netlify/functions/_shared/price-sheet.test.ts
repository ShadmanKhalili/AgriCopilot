import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePriceSheet, parseSheetList, sheetItems, type PlacedText } from './price-sheet.ts';

/** The tables of the department's real sheet of 24 December 2026, as the PDF reader gives them. */
const REAL: PlacedText[] = JSON.parse(
  readFileSync(new URL('./__fixtures__/dam-sheet-2026-12-24.json', import.meta.url), 'utf8')
).map(([text, x, y, width]: [string, number, number, number]) => ({ text, x, y, width }));

/** The real sheet with one table row (by its height on the page) retyped as whole cells. */
const withRow = (y: number, name: string, cells: string[]): PlacedText[] => [
  ...REAL.filter((t) => Math.abs(t.y - y) > 4),
  { text: name, x: 30, y, width: 90 },
  ...cells.map((text, i) => ({ text, x: 160 + i * 62, y, width: 30 })),
];
const OLD_ONION = 543;
const rowY = (y: number) => REAL.map((t) => t.y).find((v) => Math.abs(v - y) < 4)!;

describe('parsePriceSheet on the real sheet', () => {
  it('reads every price as printed, with its day', () => {
    const sheet = parsePriceSheet(REAL);
    expect(sheet.date).toBe('2026-12-24');
    expect(sheet.refused).toEqual([]);
    expect(sheet.prices).toEqual([
      { crop: 'onion', kind: 'old', wholesale: { low: 25, high: 45 }, retail: { low: 40, high: 60 }, weekChangePct: -22 },
      { crop: 'onion', kind: 'new', wholesale: { low: 26, high: 35 }, retail: { low: 35, high: 50 }, weekChangePct: null },
      { crop: 'potato', kind: 'old', wholesale: { low: 14, high: 18 }, retail: { low: 22, high: 30 }, weekChangePct: -18 },
      { crop: 'potato', kind: 'new', wholesale: { low: 20, high: 30 }, retail: { low: 30, high: 50 }, weekChangePct: -18 },
    ]);
  });

  it('gives the app wholesale prices, new harvest first', () => {
    expect(sheetItems(parsePriceSheet(REAL)).map((i) => [i.nameEn, i.low, i.high, i.changePct, i.direction])).toEqual([
      ['New onion', 26, 35, null, 'flat'],
      ['Old onion', 25, 45, 22, 'down'],
      ['New potato', 20, 30, 18, 'down'],
      ['Old potato', 14, 18, 18, 'down'],
    ]);
  });
});

describe('parsePriceSheet refuses what it cannot prove', () => {
  const name = '০১। পেঁয়াজ (দেশি পুরাতন)';
  const old = (cells: string[]) => {
    const sheet = parsePriceSheet(withRow(rowY(OLD_ONION), name, cells));
    return { price: sheet.prices.find((p) => p.crop === 'onion' && p.kind === 'old')?.wholesale ?? null, refused: sheet.refused };
  };

  it('accepts the row when the sum works out', () => {
    expect(old(['২৫-৪৫/-', '৩৮-৫২/-', '-22.22']).price).toEqual({ low: 25, high: 45 });
  });

  it('refuses a price that is one taka off', () => {
    for (const wrong of ['২৪-৪৫/-', '২৬-৪৫/-', '২৫-৪৪/-', '২৫-৪৬/-']) {
      const { price, refused } = old([wrong, '৩৮-৫২/-', '-22.22']);
      expect(price, wrong).toBeNull();
      expect(refused).toHaveLength(1);
    }
  });

  it('forgives a slip in the percentage that still points to this price only', () => {
    // As printed on 24 December: -28.42 where the sum gives -28.24.
    expect(old(['২৬-৩৫/-', '-', '-', '-', '-', '৩৫-৫০/-', '-28.42']).price).toEqual({ low: 26, high: 35 });
  });

  it('refuses a price with nothing to check it against, or that is not a price', () => {
    expect(old(['৬০-৮০/-', '-', '-']).price).toBeNull();
    expect(old(['৪৫-২৫/-', '৩৮-৫২/-', '-22.22']).price).toBeNull();
    expect(old(['২৫-৪৫/-']).price).toBeNull();
  });

  it('does not guess which goods a plain row prices when old and new have their own', () => {
    const plain = parsePriceSheet(withRow(rowY(OLD_ONION), '০১। পেঁয়াজ (আমদানিকৃত)', ['২৫-৪৫/-', '৩৮-৫২/-', '-22.22']));
    expect(plain.prices.find((p) => p.crop === 'onion' && p.kind === 'any')).toBeUndefined();
    expect(plain.prices.find((p) => p.crop === 'onion' && p.kind === 'new')?.wholesale).toEqual({ low: 26, high: 35 });
  });

  it('gives nothing for a scan or a page that is not a price sheet', () => {
    expect(parsePriceSheet([])).toEqual({ date: null, prices: [], refused: [] });
    expect(parsePriceSheet([{ text: 'ofsqlsfr 1-2/-', x: 10, y: 10, width: 50 }]).prices).toEqual([]);
  });
});

describe('parseSheetList', () => {
  const row = (day: string, href: string) => `<tr><td><p>১</p></td><td><p>${day}</p></td><td><a href="${href}">দেখুন</a></td></tr>`;
  it('reads day and link, newest first, the latest posting of a day, real days only', () => {
    const html = `<table>${row('২৩-১২-২০২৬', 'https://a.test/23.pdf')}${row('২৪-১২-২০২৬', 'https://a.test/24b.pdf')}${row('২৪-১২-২০২৬', 'https://a.test/24a.pdf')}${row('৩১-০২-২০২৬', 'https://a.test/x.pdf')}${row('তারিখ', 'https://a.test/y.pdf')}</table>`;
    expect(parseSheetList(html)).toEqual([
      { date: '2026-12-24', url: 'https://a.test/24b.pdf' },
      { date: '2026-12-23', url: 'https://a.test/23.pdf' },
    ]);
    expect(parseSheetList('')).toEqual([]);
  });
});
