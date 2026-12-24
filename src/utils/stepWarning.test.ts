import { describe, expect, it } from 'vitest';
import { stepKinds } from '../../netlify/functions/_shared/step-kinds';
import { stepWarning } from './stepWarning';
import { todaySignals } from './todaySignals';

describe('stepKinds', () => {
  it('finds the work a line speaks of, in either spelling', () => {
    expect(stepKinds('ইউরিয়ার প্রথম কিস্তি দিন')).toEqual(['fertilise']);
    expect(stepKinds('ইউরিয়ার প্রথম কিস্তি দিন'.normalize('NFC'))).toEqual(['fertilise']);
    expect(stepKinds('পোকা দেখলে স্প্রে করুন, পরে সেচ দিন')).toEqual(['spray', 'irrigate']);
    expect(stepKinds('Top-dress with urea and irrigate')).toEqual(['fertilise', 'irrigate']);
  });
  it('does not take other words for them', () => {
    expect(stepKinds('সারি ধরে আগাছা তুলুন, সারা দিন')).toEqual([]);
    expect(stepKinds('Mop up standing water')).toEqual([]);
    expect(stepKinds('')).toEqual([]);
  });
});

describe('stepWarning', () => {
  const rain = todaySignals({ temp: 28, windSpeed: 5, rainChanceToday: 80 });
  const maybe = todaySignals({ temp: 28, windSpeed: 5, rainChanceToday: 30 });
  const fine = todaySignals({ temp: 28, windSpeed: 5, rainChanceToday: 0 });

  it('warns by the words of a step, not only by its mark', () => {
    expect(stepWarning('irrigation', 'সেচের পর ইউরিয়া দিন', maybe)?.kind).toBe('fertilise');
    expect(stepWarning(undefined, 'আলুতে ওষুধ দেব', rain)?.title.bn).toBe('আজ স্প্রে করবেন না');
    expect(stepWarning('pesticide', '', maybe)?.kind).toBe('spray');
  });
  it('is quiet when the weather is fine or the work has nothing to do with it', () => {
    expect(stepWarning('fertilizer', 'ইউরিয়া দিন', fine)).toBeNull();
    expect(stepWarning('harvest', 'আলু তুলুন', rain)).toBeNull();
    expect(stepWarning('irrigation', 'সেচ দিন', maybe)).toBeNull(); // "look at the soil" is no reason to stop
  });
});
