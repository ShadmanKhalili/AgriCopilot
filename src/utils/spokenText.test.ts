import { describe, expect, it } from 'vitest';
import { spokenWords } from './spokenText';

const bn = (text: string) => spokenWords(text, 'bn');
const en = (text: string) => spokenWords(text, 'en');

describe('spokenWords in Bangla', () => {
  it.each([
    ['৳৮০–৯০/কেজি', 'প্রতি কেজি ৮০ থেকে ৯০ টাকা'],
    ['টমেটো, ৳৮০–৯০ প্রতি কেজি।', 'টমেটো, ৮০ থেকে ৯০ টাকা প্রতি কেজি।'],
    ['৳১,২০০', '১,২০০ টাকা'],
    ['খরচ ৳১২,০০০–১৫,০০০।', 'খরচ ১২,০০০ থেকে ১৫,০০০ টাকা।'],
    ['লিজ ৳৫হাজার/বিঘা', 'লিজ প্রতি বিঘা ৫হাজার টাকা'],
    ['ক্ষতি: -৳৫০০', 'ক্ষতি: মাইনাস ৫০০ টাকা'],
    ['৳-5,000', 'মাইনাস 5,000 টাকা'],
    ['৳২.৫', '২.৫ টাকা'],
    ['দাম (৳)', 'দাম (টাকা)'],
    ['দাম ৳৯০, পরে ৳৮০।', 'দাম ৯০ টাকা, পরে ৮০ টাকা।'],
  ])('says the money in %s', (written, spoken) => {
    expect(bn(written)).toBe(spoken);
  });

  it.each([
    ['১০–১২ দিন', '১০ থেকে ১২ দিন'],
    ['১০-১২ দিন', '১০ থেকে ১২ দিন'],
    ['সকাল ৬:০০–৯:০০', 'সকাল ৬:০০ থেকে ৯:০০'],
    ['২৪ ডিসে', '২৪ ডিসেম্বর'],
    ['২৪ ডিসেম্বর', '২৪ ডিসেম্বর'],
    ['৩ মার্চ', '৩ মার্চ'],
    ['তাপ ৩২°, আর্দ্রতা ৮০%', 'তাপ ৩২ ডিগ্রি, আর্দ্রতা ৮০ শতাংশ'],
    ['৩২°সে।', '৩২ ডিগ্রি।'],
    ['বৃষ্টি ১২ মিমি', 'বৃষ্টি ১২ মিলিমিটার'],
    ['বাতাস ১৫ কিমি/ঘণ্টা', 'বাতাস ১৫ কিলোমিটার প্রতি ঘণ্টা'],
    ['১৬১২৩ নম্বরে ফোন করুন', 'এক ছয় এক দুই তিন নম্বরে ফোন করুন'],
    ['🍅 টমেটো · ভালো', 'টমেটো, ভালো'],
  ])('says %s in words', (written, spoken) => {
    expect(bn(written)).toBe(spoken);
  });

  it.each(['সার ১০-২৬-২৬', '২০২৬-১২-২৫', '০১৭-১২৩', 'ব্রি ধান-২৮', '১/৩', 'মিমির জমি', '৪১৬১২৩'])('leaves %s alone', (text) => {
    expect(bn(text)).toBe(text);
  });

  it('never changes a number', () => {
    const text = 'টমেটো ৳৮০–৯০/কেজি, বৃষ্টি ১২ মিমি, ৮০%, ২৪ ডিসে, খরচ ৳১২,৫০০.৫০';
    const digits = (value: string) => (value.match(/[০-৯0-9,.]*[০-৯0-9]/g) ?? []).sort();
    expect(digits(bn(text))).toEqual(digits(text));
  });
});

describe('spokenWords in English', () => {
  it.each([
    ['৳80–90/kg', '80 to 90 taka per kg'],
    ['Loss: -৳500', 'Loss: minus 500 taka'],
    ['10–12 days, 32°C', '10 to 12 days, 32 degrees'],
    ['Call 16123', 'Call 1 6 1 2 3'],
    ['NPK 10-26-26', 'NPK 10-26-26'],
  ])('says %s in words', (written, spoken) => {
    expect(en(written)).toBe(spoken);
  });
});
