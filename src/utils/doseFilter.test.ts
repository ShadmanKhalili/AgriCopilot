import { describe, expect, it } from 'vitest';
import { withoutDoses, withoutDosesIn } from './doseFilter';
import { INVESTOR_DEMO_PRESETS } from '../data/investorDemoPresets';

describe('withoutDoses', () => {
  it.each([
    'প্রতি লিটার পানিতে ২ গ্রাম ম্যানকোজেব মিশিয়ে স্প্রে করুন।',
    'প্রতি ১০ লিটার পানিতে ২০ মিলি হারে স্প্রে করুন।',
    'প্রতি লিটারে ২.৫ মিলি ওষুধ দিন।',
    'এক ট্যাংকে দুই চামচ ওষুধ মেশান।',
    'প্রতি লিটারে আধা চা চামচ দিন।',
    'প্রতি লিটারে দেড় মি.লি. দিন।',
    'Mix 2 g per litre of water.',
    'Mancozeb @ 2.5g/L water.',
    'Use 20-25 ml in a 16 L tank.',
    'Add two teaspoons to the tank.',
    'Apply 2 ml of Neem oil.',
  ])('takes the amount out: %s', (text) => {
    const out = withoutDoses(text);
    expect(out).not.toBe(text);
    expect(out).toMatch(/লেবেলে লেখা মাত্রায়|the amount on the label/);
    expect(out).not.toMatch(/[0-9০-৯.]+\s*(গ্রাম|মিলি|ml|g)\b/);
    expect(out).not.toMatch(/(দুই|আধা|দেড়|two)\s/);
  });

  it('keeps the rest of the sentence, including the water', () => {
    expect(withoutDoses('প্রতি ১০ লিটার পানিতে ২০ মিলি হারে স্প্রে করুন। বিকেলে করুন।')).toBe(
      'প্রতি ১০ লিটার পানিতে লেবেলে লেখা মাত্রায় স্প্রে করুন। বিকেলে করুন।'
    );
    expect(withoutDoses('Mix 2.5 g per litre of water. Spray in the evening.')).toBe(
      'Mix the amount on the label per litre of water. Spray in the evening.'
    );
  });

  it('takes out fertiliser per area, but not a yield', () => {
    expect(withoutDoses('প্রতি বিঘায় ৫ কেজি পটাশ দিন।')).toBe('প্রতি বিঘায় কৃষি কর্মকর্তার বলা পরিমাণে পটাশ দিন।');
    expect(withoutDoses('Apply 5 kg MOP per bigha.')).toContain('agriculture officer advises');
    expect(withoutDoses('বিঘা প্রতি ২০০ কেজি ফলন কমতে পারে।')).toBe('বিঘা প্রতি ২০০ কেজি ফলন কমতে পারে।');
  });

  it('takes out an invented wait before harvest, but keeps other days', () => {
    expect(withoutDoses('স্প্রের ৭ দিন পর ফসল তুলুন।')).toBe('স্প্রের লেবেলে লেখা দিন পর ফসল তুলুন।');
    expect(withoutDoses('PHI: 14 days after the last spray.')).toBe('PHI: the days on the label after the last spray.');
    expect(withoutDoses('৭ দিন পর আবার দেখুন।')).toBe('৭ দিন পর আবার দেখুন।');
    expect(withoutDoses('Check the leaves again after 7 days.')).toBe('Check the leaves again after 7 days.');
  });

  it('takes out the strength of a spray', () => {
    expect(withoutDoses('Spray a 0.2% solution.')).not.toContain('0.2');
    expect(withoutDoses('০.২% হারে স্প্রে করুন।')).not.toContain('০.২');
  });

  it.each([
    'পাতায় ৩০% দাগ দেখা যাচ্ছে।',
    'তাপমাত্রা ২৫ ডিগ্রি, আর্দ্রতা ৯০%।',
    'জমিতে ২-৩ সেমি পানি রাখুন।',
    '১৬১২৩ নম্বরে ফোন করুন।',
    'চট্টগ্রাম ও কুড়িগ্রামে বেশি দেখা যায়।',
    'About 30% of the leaf is brown. Call 16123.',
    'A grower should check 10 plants.',
    'Leave 3 plants. A good sign.',
  ])('leaves ordinary numbers alone: %s', (text) => expect(withoutDoses(text)).toBe(text));

  it('works through a whole answer', () => {
    expect(withoutDosesIn({ score: 80, list: ['Use 2 ml.', { t: 'ok' }], none: null })).toEqual({
      score: 80, list: ['Use the amount on the label.', { t: 'ok' }], none: null,
    });
  });

  it('finds no amount in the example cases', () => {
    for (const p of INVESTOR_DEMO_PRESETS) {
      for (const step of [...p.culturalStepsBn, ...p.culturalStepsEn, ...p.organicStepsBn, ...p.organicStepsEn, ...p.chemicalStepsBn, ...p.chemicalStepsEn]) {
        expect(withoutDoses(step)).toBe(step);
      }
    }
  });
});
