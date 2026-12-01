/**
 * The one-or-two-word verdicts on the compact "today" lights row on Home.
 * The full sentence (title and reason) is still what Listen reads and what a
 * screen reader hears; this is only the short text under each icon.
 */

import type { SignalKind, SignalStatus } from '../../utils/todaySignals';

type Text = { bn: string; en: string };

export const LIGHT_WORD: Record<SignalKind, Record<SignalStatus, Text>> = {
  spray: {
    go: { bn: 'করা যাবে', en: 'OK to spray' },
    wait: { bn: 'ভোরে বা বিকেলে', en: 'Early or late' },
    stop: { bn: 'করবেন না', en: 'Do not spray' },
  },
  irrigate: {
    go: { bn: 'আজ দিন', en: 'Irrigate' },
    wait: { bn: 'মাটি দেখুন', en: 'Check soil' },
    stop: { bn: 'লাগবে না', en: 'Not needed' },
  },
  fertilise: {
    go: { bn: 'দেওয়া যাবে', en: 'OK to apply' },
    wait: { bn: 'এক দিন অপেক্ষা', en: 'Wait a day' },
    stop: { bn: 'দেবেন না', en: 'Do not apply' },
  },
};

export const lightWord = (kind: SignalKind, status: SignalStatus, lang: 'bn' | 'en'): string =>
  LIGHT_WORD[kind][status][lang];
