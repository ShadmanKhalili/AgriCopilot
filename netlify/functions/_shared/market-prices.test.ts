import { describe, expect, it } from 'vitest';
import { matchCommodities, parseBulletinDate, type BulletinItem } from './market-prices';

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

describe('parseBulletinDate', () => {
  it('reads a labelled date, day first, in Bangla or ASCII digits', () => {
    expect(parseBulletinDate('<div>তারিখ: ০১/১২/২০২৬</div>')).toBe('2026-12-01');
    expect(parseBulletinDate('<p>Date: 30-11-2026</p>')).toBe('2026-11-30');
    expect(parseBulletinDate('<span>তারিখঃ 2026-12-01</span>')).toBe('2026-12-01');
  });

  it('reads a date written with a month name', () => {
    expect(parseBulletinDate('<h3>দৈনিক বাজারদর, ০১ ডিসেম্বর ২০২৬</h3>')).toBe('2026-12-01');
    expect(parseBulletinDate('<h3>Daily prices, 1 December 2026</h3>')).toBe('2026-12-01');
    expect(parseBulletinDate('<h3>29th Nov, 2026</h3>')).toBe('2026-11-29');
  });

  it('is null when the page prints no date (as the live page did on 1 Dec 2026), or only numbers that are not one', () => {
    const live =
      '<div class="input_label">তারিখ*</div><input type="text" id="date" name="date" readonly/>' +
      '<span class="stockbox"><a href="#x">পেঁয়াজ - দেশী</a>:&nbsp;৬০.০০ - ৬৪.০০ <span>&#x25B2;০.০০%</span></span>' +
      '<em>Need Help? Call Us +88 02 9114093</em>';
    expect(parseBulletinDate(live)).toBeNull();
    expect(parseBulletinDate('<p>Date: 31/02/2026</p>')).toBeNull();
    expect(parseBulletinDate('')).toBeNull();
  });
});
