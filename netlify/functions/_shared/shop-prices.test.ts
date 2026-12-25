import { beforeEach, describe, expect, it, vi } from 'vitest';

const damFetchMock = vi.fn();
const sheetOf = vi.fn();
let store: Record<string, unknown> = {};

vi.mock('./dam-fetch.ts', async (original) => ({ ...(await original<object>()), damFetch: (url: string) => damFetchMock(url) }));
vi.mock('./bulletin-store.ts', () => ({
  readSaved: async (key: string, readable: (v: unknown) => unknown) => readable(store[key]),
  writeSaved: async (key: string, value: unknown) => ((store[key] = JSON.parse(JSON.stringify(value))), true),
}));
vi.mock('./pdf-text.ts', () => ({
  readPages: async (pdf: Uint8Array) => {
    const name = new TextDecoder().decode(pdf);
    if (name === 'cut off') throw new Error('Invalid PDF');
    return name;
  },
}));
vi.mock('./shop-sheet.ts', async (original) => ({ ...(await original<object>()), parseShopSheet: (pages: unknown) => sheetOf(pages) }));

import { AREA_PLACES } from './area-catalog.ts';
import { DIVISION_IDS, DIVISIONS, divisionOfDistrict } from './divisions.ts';
import { CURRENT_PRICE_PAGE, isPriceSourcePausedError, priceSource } from './price-source.ts';
import { pickShopPrice, type ShopDivisions } from './shop-crops.ts';
import { getShopPrices, refreshShopPrices, resetShopPricesForTests, showableDivisions } from './shop-prices.ts';

const file = (name: string) => `https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/x/b/y/o/office-dam/${name}.pdf`;
const bangla = (day: string) => day.split('-').reverse().join('-').replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
/** The department's list; each sheet's file is named "division day". */
const listOf = (...days: string[]) =>
  `<table><tr><th>তারিখ</th>${DIVISION_IDS.map((id) => `<th>${DIVISIONS[id].bn}</th>`).join('')}</tr>${days
    .map((day) => `<tr><td>${bangla(day)}</td>${DIVISION_IDS.map((id) => `<td><a href="${file(`${id}_${day}`)}">x</a></td>`).join('')}</tr>`)
    .join('')}</table>`;
const PRICES = { chili: { low: 60, high: 80 }, tomato: { low: 80, high: 100 }, brinjal: { low: 80, high: 90 } };

let list = '';
let broken = new Set<string>();
const opened = () => damFetchMock.mock.calls.map(([url]) => url as string).filter((url) => url !== CURRENT_PRICE_PAGE).map((url) => url.split('/').pop()!.replace('.pdf', ''));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  priceSource.paused = false;
  resetShopPricesForTests();
  store = {};
  broken = new Set();
  list = listOf('2026-12-24', '2026-12-23');
  damFetchMock.mockReset().mockImplementation(async (url: string) => {
    if (url === CURRENT_PRICE_PAGE) return new Response(list);
    const name = url.split('/').pop()!.replace('.pdf', '');
    if (broken.has(name)) throw new Error('Request timed out');
    return new Response(name);
  });
  sheetOf.mockReset().mockImplementation((name: string) => ({ date: name.split('_')[1], prices: PRICES, proof: { agree: 9, of: 9 }, refused: [] }));
});

describe('refreshShopPrices', () => {
  it('opens one new sheet per division, then none until a new day is posted', async () => {
    expect((await refreshShopPrices(1000)).opened).toBe(8);
    expect(opened().sort()).toEqual(DIVISION_IDS.map((id) => `${id}_2026-12-24`).sort());
    // A new server instance knows it from the saved copy.
    resetShopPricesForTests();
    damFetchMock.mockClear();
    expect((await refreshShopPrices(1000)).opened).toBe(0);
    expect(opened()).toEqual([]);

    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
    list = listOf('2026-12-25', '2026-12-24', '2026-12-23');
    const { saved, opened: now } = await refreshShopPrices(1000);
    expect(now).toBe(8);
    expect(saved.divisions.khulna?.date).toBe('2026-12-25');
  });

  it('passes over a sheet dated differently inside, takes the day before, and never opens it again', async () => {
    sheetOf.mockImplementation((name: string) => ({ date: name === 'khulna_2026-12-24' ? '2026-12-20' : name.split('_')[1], prices: PRICES, proof: {}, refused: [] }));
    const { saved, opened: first } = await refreshShopPrices(1000);
    expect(first).toBe(9);
    expect(saved.divisions.khulna?.date).toBe('2026-12-23');
    expect((await refreshShopPrices(1000)).opened).toBe(0);
  });

  it('keeps the other divisions when one fails, and tries that one again next time', async () => {
    broken.add('sylhet_2026-12-24');
    const { saved } = await refreshShopPrices(1000);
    expect(Object.keys(saved.divisions)).toHaveLength(7);
    broken.clear();
    damFetchMock.mockClear();
    expect((await refreshShopPrices(1000)).saved.divisions.sylhet?.date).toBe('2026-12-24');
    expect(opened()).toEqual(['sylhet_2026-12-24']);
  });

  it('tries a half-downloaded sheet again next time, showing the day before meanwhile', async () => {
    const whole = damFetchMock.getMockImplementation()!;
    damFetchMock.mockImplementation(async (url: string) => (url.includes('dhaka_2026-12-24') ? new Response('cut off') : whole(url)));
    expect((await refreshShopPrices(1000)).saved.divisions.dhaka?.date).toBe('2026-12-23');
    damFetchMock.mockImplementation(whole);
    expect((await refreshShopPrices(1000)).saved.divisions.dhaka?.date).toBe('2026-12-24');
  });

  it('follows links to the government file store only', async () => {
    list = listOf('2026-12-24').replace(file('dhaka_2026-12-24'), 'https://elsewhere.test/office-dam/dhaka.pdf');
    expect((await refreshShopPrices(1000)).saved.divisions.dhaka).toBeUndefined();
    expect(damFetchMock.mock.calls.some(([url]) => url.includes('elsewhere'))).toBe(false);
  });

  it('fails without touching the saved copy when the list is empty', async () => {
    await refreshShopPrices(1000);
    const before = structuredClone(store);
    list = '<p>নেই</p>';
    await expect(refreshShopPrices(1000)).rejects.toThrow('No recent');
    expect(store).toEqual(before);
  });
});

describe('getShopPrices', () => {
  it('answers from the saved copy without asking the government site', async () => {
    await refreshShopPrices(1000);
    resetShopPricesForTests();
    damFetchMock.mockClear();
    expect((await getShopPrices(1000)).divisions.rangpur?.prices.chili).toEqual({ low: 60, high: 80 });
    expect(damFetchMock).not.toHaveBeenCalled();
  });

  it('shows nothing older than three days, whatever is saved', async () => {
    await refreshShopPrices(1000);
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    list = '';
    const work: Array<Promise<void>> = [];
    resetShopPricesForTests();
    expect((await getShopPrices(1000, (w) => work.push(w))).divisions).toEqual({});
    expect(work).toHaveLength(1);
    await Promise.all(work);
  });

  it('obeys the one price switch', async () => {
    priceSource.paused = true;
    await expect(getShopPrices(1000)).rejects.toSatisfy(isPriceSourcePausedError);
    await expect(refreshShopPrices(1000)).rejects.toSatisfy(isPriceSourcePausedError);
  });

  it('does not trust a damaged saved copy', async () => {
    store['shop-prices-v1'] = { checkedAt: '2026-12-24T11:00:00Z', divisions: { dhaka: { date: '2026-12-24', url: file('d'), prices: { chili: { low: -5, high: 9 }, tomato: { low: 70, high: 120 } } }, khulna: { date: 'yesterday', url: file('k'), prices: PRICES } } };
    expect((await getShopPrices(1000)).divisions).toEqual({ dhaka: { date: '2026-12-24', url: file('d'), prices: { tomato: { low: 70, high: 120 } } } });
  });
});

describe('showableDivisions', () => {
  it('leaves out a price more than three times the usual, and only that one', () => {
    const divisions = Object.fromEntries(
      DIVISION_IDS.map((id) => [id, { date: '2026-12-24', url: file(id), prices: id === 'sylhet' ? { ...PRICES, chili: { low: 600, high: 800 } } : PRICES }])
    ) as ShopDivisions;
    const shown = showableDivisions(divisions, '2026-12-24');
    expect(shown.sylhet?.prices).toEqual({ tomato: PRICES.tomato, brinjal: PRICES.brinjal });
    expect(shown.dhaka?.prices).toEqual(PRICES);
  });
});

describe('whose price a farmer sees', () => {
  const day = (prices: object) => ({ date: '2026-12-24', url: 'u', prices });
  const divisions = { dhaka: day({ tomato: { low: 70, high: 120 } }), khulna: day({ tomato: { low: 80, high: 90 } }), rajshahi: day({ chili: { low: 60, high: 80 } }) } as ShopDivisions;

  it('knows the division of every district in the app', () => {
    const districts = Object.keys(AREA_PLACES);
    expect(districts).toHaveLength(64);
    expect(districts.filter((d) => !divisionOfDistrict(d))).toEqual([]);
    expect(divisionOfDistrict("Cox's Bazar")).toBe('chattogram');
    expect(divisionOfDistrict('Barishal')).toBe('barishal');
    expect(divisionOfDistrict('Atlantis')).toBeNull();
  });

  it('is their own division, else Dhaka with the reason kept', () => {
    expect(pickShopPrice(divisions, 'tomato', 'Satkhira')).toMatchObject({ division: 'khulna', own: 'khulna', low: 80 });
    expect(pickShopPrice(divisions, 'tomato', 'Natore')).toMatchObject({ division: 'dhaka', own: 'rajshahi' });
    expect(pickShopPrice(divisions, 'tomato', null)).toMatchObject({ division: 'dhaka', own: null });
    expect(pickShopPrice(divisions, 'brinjal', 'Natore')).toBeNull();
    expect(pickShopPrice(null, 'tomato', 'Natore')).toBeNull();
  });
});
