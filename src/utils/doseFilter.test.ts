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
    ['প্রতি লিটারে ২ মিঃলিঃ দিন।', '২'],
    ['প্রতি লিটারে ২ মিঃ লিঃ দিন।', '২'],
    ['২% ইউরিয়া পাতায় স্প্রে করুন।', '২'],
    ['Spray 2% urea on the leaves.', '2'],
    ['ওষুধ ১:৫০০ অনুপাতে মেশান।', '৫০০'],
    ['Dilute it 1:1000 in water.', '1000'],
    ['বোর্দো মিশ্রণ ১:১:১০০ করে নিন।', '১০০'],
    ['ট্যাংকে ২টি ট্যাবলেট মেশান।', '২'],
    ['Mix two sachets into the tank.', 'two'],
    ['Apply 5 kg MOP for each bigha.', '5'],
    ['Give 3 kg urea to every decimal.', '3'],
    ['শতকে ২ কেজি পটাশ দিন।', '২'],
    ['ফসল তোলার ১৪ দিন আগে বন্ধ করুন।', '১৪'],
    ['Stop 14 days before harvest.', '14'],
    ['Wait 7 days before you harvest.', '7'],
  ])('also takes the amount out of: %s', (text, amount) => {
    expect(withoutDoses(text)).not.toContain(amount);
  });

  it.each([
    'সকাল ৬:৩০ টায় মাঠে যান।',
    'Meet at 10:30 in the morning.',
    '2026-12-23T23:30:00Z',
    '১০০ গ্রাম মরিচের দাম ২০ টাকা।',
    'ফসল তোলার ১৫ দিন আগে সেচ বন্ধ করুন।',
    'একটি প্যাকেট বীজ রাখুন।',
    '৫% গাছে দাগ দেখলে কৃষি অফিসে জানান।',
    'ধান ১২০ দিনে কাটা যায়।',
  ])('does not touch: %s', (text) => expect(withoutDoses(text)).toBe(text));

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

  it.each([
    ['প্রতি বিঘায় ২০ কেজি ইউরিয়া দিন, ফলন বাড়বে।', '২০'],
    ['Apply 20 kg urea per bigha for a better yield.', '20'],
    ['Apply 20 kg urea now.', '20'],
    ['এখন ২০ কেজি ইউরিয়া দিন।', '২০'],
    ['৩৩ শতাংশ জমিতে ৮ কেজি ইউরিয়া দিন।', '৮ কেজি'],
    ['ত্রিশ কেজি পটাশ ছিটান।', 'ত্রিশ'],
    ['১০ লিটার পানিতে ২০ মিলি মিশিয়ে দিন, খরচ হবে ৫০ টাকা।', '২০'],
    ['Mix 20 ml in 10 litres of water; it costs about 50 taka.', '20'],
    ['দুইশ গ্রাম ওষুধ মেশান।', 'দুইশ'],
    ['২০ এম.এল. ওষুধ মেশান।', '২০'],
    ['ট্যাংকে ২ সি.সি. দিন।', '২'],
    ['এক কর্ক ওষুধ পানিতে মেশান।', 'এক'],
    ['দুই সপ্তাহ ফসল তুলবেন না।', 'দুই'],
    ['Do not harvest for 2 weeks after spraying.', '2'],
    ['ইউরিয়া ২০ কেজি বিঘায় দিলে খরচ কম হবে।', '২০'],
    ['বিঘায় ২০ কেজি সারের সাথে খরচ হিসাব করে ইউরিয়া ছড়ান।', '২০'],
    ['স্প্রে করার পর ১৪ দিন ফসল বিক্রি করবেন না।', '১৪'],
    ['স্প্রে করা হয়েছে, এখন ১৪ দিন আগে ফসল তুলবেন না।', '১৪'],
    ['PHI is 14.', '14'],
    ['ইউরিয়া ২০ কেজি ছড়ান।', '২০'],
    ['কীটনাশক দিন। ভেজা থাকলে ৭ দিন ফসল খাবেন না।', '৭'],
    ['৭ দিন ফসল খাবেন না।', '৭'],
  ])('also takes out: %s', (text, amount) => {
    expect(withoutDoses(text)).not.toContain(amount);
  });

  it.each([
    'বেগুন প্রতি গাছে ৩ কেজি পর্যন্ত হয়।',
    'Every plant gave about 2 kg of tomatoes.',
    '৩ দিন আগে আপনি ওষুধ স্প্রে করেছেন, তাই এখন ফসল তুলবেন না।',
    'You sprayed 3 days ago, so do not pick the crop yet.',
    'প্রতি গর্তে ২টি বীজ দিন, ৫ গ্রাম ওজনের।',
    'আপনি ২০ কেজি ইউরিয়া কিনেছেন ৫৪০ টাকায়।',
    'খাতায় ২০ কেজি ইউরিয়া লিখে দিন।',
    'বৃষ্টি হবে, তাই ৩ দিন ফসল কাটবেন না।',
    'বিঘায় ৫ কেজি বীজ দিন।',
    'আলু ৯০ দিন পর তুলুন।',
    'গত বছর বিঘায় ২০ মণ ধান হয়েছিল।',
    'গরু ২ দিন ধরে কিছু খাচ্ছে না, দ্রুত প্রাণী চিকিৎসক দেখান।',
    'খামারে মুরগি ২ দিন কিছু খায় না।',
    'পাতা ৩ দিন ধরে তুলছেন না কেন?',
    'গাছ প্রতি ৩ কেজি ফলন দিন দিন বাড়ছে।',
    'বিঘায় ২৫ মণ বা ৯০০ কেজি ফলন পেতে সময়মতো সার দিন।',
    'With enough urea, a plant can give 3 kg.',
    'গত মৌসুমে আপনি বিঘায় ২০ কেজি ইউরিয়া দিয়েছেন।',
    'তিন দিন পর আবার দেখুন।',
    'সেচ দিলে বিঘায় ৯০০ কেজি পর্যন্ত ধান হয়।',
    'বিঘায় ৩০০০ কেজি আলু পাওয়া যায়, রোদে ছড়ান।',
    'প্রতি গাছে ২ কেজি মরিচ তুলে রোদে ছড়ান।',
    'ভেজা ধান ২ দিন বস্তায় রেখে বিক্রি করবেন না।',
    'বাসি খাবার ১ দিন পর খাবেন না।',
    'গরমে ২ দিন পুরোনো ভাত গরুকে খাওয়াবেন না।',
    'জিংক ধান বিঘায় ৬০০ কেজি পর্যন্ত হয়।',
  ])('leaves an ordinary answer alone: %s', (text) => expect(withoutDoses(text)).toBe(text));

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
