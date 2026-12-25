import { describe, expect, it } from 'vitest';
import { matchCommodities, type BulletinItem } from './market-prices';

const item = (name: string, low = 10, high = 20): BulletinItem => ({
  name,
  low,
  high,
  changePct: 0,
  direction: 'flat',
});

const find = (items: BulletinItem[], id: string) =>
  matchCommodities(items).matched.find((entry) => entry.id === id);

describe('matchCommodities', () => {
  it('finds onion when the bulletin writes য় as one code point', () => {
    const name = 'পেঁয়াজ - দেশী';
    expect(find([item(name)], 'faridpur_onion')?.found).toBe(true);
  });

  it('finds onion when the bulletin writes য় as a letter plus a dot', () => {
    const name = 'পেঁয়াজ - দেশী';
    expect(find([item(name)], 'faridpur_onion')?.found).toBe(true);
  });

  it('finds soybean oil in either spelling form', () => {
    expect(find([item('সয়াবিন তেল')], 'soybean_oil')?.found).toBe(true);
    expect(find([item('সয়াবিন তেল')], 'soybean_oil')?.found).toBe(true);
  });

  it('prefers the first name in the match list', () => {
    const items = [item('আদা - দেশী', 150, 170), item('আদা - আমদানিকৃত', 120, 140)];
    expect(find(items, 'ctg_ginger')?.item?.low).toBe(120);
  });

  it('reports a commodity the bulletin does not carry as not found', () => {
    const result = find([item('চিনি (দেশী)')], 'faridpur_onion');
    expect(result?.found).toBe(false);
    expect(result?.item).toBeNull();
  });
});

describe('old stock and the new harvest', () => {
  const both = [item('নতুন পেঁয়াজ', 26, 35), item('পুরোনো পেঁয়াজ', 25, 45), item('নতুন আলু', 20, 30), item('পুরোনো আলু', 14, 18)];

  it('gives the crop its first line, the new harvest, and the old stock its own id', () => {
    expect(find(both, 'faridpur_onion')?.item?.low).toBe(26);
    expect(find(both, 'onion_old')?.item?.low).toBe(25);
    expect(find(both, 'munshiganj_potato')?.item?.low).toBe(20);
    expect(find(both, 'potato_old')?.item?.low).toBe(14);
  });

  it('falls back to the only line there is', () => {
    expect(find([item('পেঁয়াজ', 32, 46)], 'faridpur_onion')?.item?.low).toBe(32);
    expect(find([item('পেঁয়াজ', 32, 46)], 'onion_old')?.found).toBe(false);
    expect(find([item('পুরোনো আলু', 14, 18)], 'munshiganj_potato')?.item?.low).toBe(14);
  });
});
