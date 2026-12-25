import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlacedText } from './price-sheet.ts';
import { parseShopSheet, parseShopSheetList } from './shop-sheet.ts';

/** Rows around the three crops from the department's real sheets, as the PDF gives them. */
const RAW: Record<string, Array<Array<[string, number, number, number]>>> = JSON.parse(
  readFileSync(new URL('./__fixtures__/dam-shop-sheets.json', import.meta.url), 'utf8')
);
const sheet = (name: string): PlacedText[][] =>
  RAW[name].map((page) => page.map(([text, x, y, width]) => ({ text, x, y, width })));

describe('parseShopSheet, on real sheets', () => {
  it('reads Khulna, 24 December 2026, as printed', () => {
    expect(parseShopSheet(sheet('2026-12-24_khulna'))).toMatchObject({
      date: '2026-12-24',
      prices: { chili: { low: 80, high: 100 }, tomato: { low: 80, high: 90 }, brinjal: { low: 100, high: 120 } },
      refused: [],
    });
  });

  it('reads Dhaka, with a week column, its table on page two and no decimals', () => {
    expect(parseShopSheet(sheet('2026-12-22_dhaka'))).toMatchObject({
      date: '2026-12-22',
      prices: { chili: { low: 60, high: 120 }, tomato: { low: 80, high: 120 }, brinjal: { low: 80, high: 120 } },
    });
  });

  it('reads a day whose letters came out scrambled differently', () => {
    expect(parseShopSheet(sheet('2026-11-19_chattogram')).prices).toEqual({
      chili: { low: 40, high: 45 },
      tomato: { low: 100, high: 120 },
      brinjal: { low: 55, high: 60 },
    });
  });

  it('gives no tomato price where the division prints none', () => {
    const { prices } = parseShopSheet(sheet('2026-12-24_rajshahi'));
    expect(prices).toEqual({ chili: { low: 60, high: 80 }, brinjal: { low: 80, high: 90 } });
  });

  it('never takes green papaya or dried chilli for green chilli', () => {
    const pages = sheet('2026-12-24_khulna').map((page) => {
      const y = page.find((t) => /মনরচ/.test(t.text) && /ঁ/.test(t.text))!?.y;
      return page.filter((t) => Math.abs(t.y - y) > 5);
    });
    expect(parseShopSheet(pages).prices.chili).toBeUndefined();
  });
});

describe('parseShopSheet refuses what it cannot be sure of', () => {
  const change = (name: string, edit: (t: PlacedText) => PlacedText | null) =>
    sheet(name).map((page) => page.flatMap((t) => edit(t) ?? []));
  const rowY = sheet('2026-12-24_khulna')[0].find((t) => /^টর/.test(t.text))!.y;
  const inRow = (t: PlacedText) => Math.abs(t.y - rowY) < 4;

  it('a sheet whose sums do not work out as read', () => {
    const shifted = change('2026-12-24_khulna', (t) => (t.x > 270 && /^[\d০-৯.]+$/.test(t.text) ? { ...t, text: '55.00' } : t));
    const read = parseShopSheet(shifted);
    expect(read.prices).toEqual({});
    expect(read.refused[0]).toContain('does not prove');
  });

  it('a row whose first price is missing, so the next column moves up', () => {
    const firstPrice = sheet('2026-12-24_khulna')[0].filter((t) => inRow(t) && t.x > 190 && /\d|[০-৯]/.test(t.text)).sort((a, b) => a.x - b.x)[0];
    const read = parseShopSheet(change('2026-12-24_khulna', (t) => (inRow(t) && t.x === firstPrice.x ? null : t)));
    expect(read.prices.tomato).toBeUndefined();
    expect(read.prices.chili).toEqual({ low: 80, high: 100 });
  });

  it('two rows with the same crop, a zero price, and a low above the high', () => {
    const twice = sheet('2026-12-24_khulna');
    twice[0].push(...twice[0].filter(inRow).map((t) => ({ ...t, y: t.y - 400 })));
    expect(parseShopSheet(twice).prices.tomato).toBeUndefined();
    const today = (value: string) =>
      parseShopSheet(change('2026-12-24_khulna', (t) => (inRow(t) && t.x > 190 && t.x < 230 ? { ...t, text: value } : t))).prices.tomato;
    expect(today('0.00')).toBeUndefined();
    expect(today('200.00')).toBeUndefined();
    expect(today('9.00')).toBeUndefined();
  });

  it('an empty page and a scan without text', () => {
    expect(parseShopSheet([])).toEqual({ date: null, prices: {}, proof: { agree: 0, of: 0 }, refused: [] });
    expect(parseShopSheet([[]]).prices).toEqual({});
  });
});

describe('parseShopSheetList', () => {
  const row = (...cells: string[]) => `<tr class="r">${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  const link = (name: string) => `<a href="https://files.test/${name}.pdf">ডাউনলোড</a>`;

  it('takes each column from the table heading, not from its place', () => {
    const html = `<table>${row('তারিখ', 'খুলনা', 'ঢাকা', 'ময়মনসিংহ', 'সিলেট')}${row('২৩-১২-২০২৬', link('k23'), link('d23'), '', link('s23'))}${row('২৪-১২-২০২৬', link('k24'), link('d24'), link('m24'), link('s24'))}</table>`;
    expect(parseShopSheetList(html)).toEqual([
      { date: '2026-12-24', urls: { khulna: 'https://files.test/k24.pdf', dhaka: 'https://files.test/d24.pdf', mymensingh: 'https://files.test/m24.pdf', sylhet: 'https://files.test/s24.pdf' } },
      { date: '2026-12-23', urls: { khulna: 'https://files.test/k23.pdf', dhaka: 'https://files.test/d23.pdf', sylhet: 'https://files.test/s23.pdf' } },
    ]);
  });

  it('gives no sheet when the heading is gone', () => {
    expect(parseShopSheetList(`<table>${row('২৪-১২-২০২৬', link('a'))}</table>`)).toEqual([{ date: '2026-12-24', urls: {} }]);
    expect(parseShopSheetList('<p>নেই</p>')).toEqual([]);
  });
});
