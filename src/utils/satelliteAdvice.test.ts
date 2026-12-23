import { describe, expect, it } from 'vitest';
import {
  CROP_STAGES, GREEN_LABEL, WET_LABEL, WET_NOTE, fieldChecks, greenBand, noReadingText, stageAdvice, wetBand,
  type CropStage, type GreenBand,
} from './satelliteAdvice';

const bands: GreenBand[] = ['dense', 'medium', 'thin', 'bare'];
const stages: (CropStage | null)[] = [null, ...CROP_STAGES.map((s) => s.id)];

/** Every sentence this module can show a farmer. */
const everything = [
  ...bands.flatMap((b) => stages.map((s) => stageAdvice(b, s).text)),
  ...stages.flatMap(fieldChecks),
  ...Object.values(GREEN_LABEL),
  ...Object.values(WET_LABEL),
  ...CROP_STAGES.map((s) => s.label),
  ...['no_clear_image', 'busy', 'sign_in_refused', undefined].map(noReadingText),
  WET_NOTE,
];

describe('satellite bands', () => {
  it('splits the readings at the usual limits', () => {
    expect([0.76, 0.6, 0.31, 0.3, 0.1, -0.2].map(greenBand)).toEqual(['dense', 'medium', 'medium', 'thin', 'bare', 'bare']);
    expect([0.5, 0.4, 0.01, 0, -0.08].map(wetBand)).toEqual(['high', 'medium', 'medium', 'low', 'low']);
  });
});

describe('stageAdvice', () => {
  it('judges nothing until the farmer says what is in the field', () => {
    for (const band of bands) expect(stageAdvice(band, null).tone).toBe('neutral');
  });

  it('calls thin green normal in an empty, newly planted or ripe field', () => {
    for (const stage of ['empty', 'young', 'ripe'] as const) {
      expect(stageAdvice('thin', stage).tone).toBe('fine');
      expect(stageAdvice('bare', stage).tone).toBe('fine');
    }
  });

  it('asks for a visit only when a growing or flowering crop looks thin', () => {
    const look = bands.flatMap((b) => stages.filter((s) => stageAdvice(b, s).tone === 'look').map((s) => `${b}/${s}`));
    expect(look.sort()).toEqual(['bare/flowering', 'bare/growing', 'thin/flowering', 'thin/growing']);
  });

  it('does not call medium green good or bad', () => {
    expect(stageAdvice('medium', 'growing').tone).toBe('neutral');
    expect(stageAdvice('medium', 'growing').text.bn).toContain('বলা যায় না');
  });
});

describe('what the farmer is told', () => {
  it('never names a disease, asks for fertiliser or decides on irrigation', () => {
    for (const { bn, en } of everything) {
      expect(bn).not.toMatch(/অসুস্থ|ইউরিয়া|নাইট্রোজেন|সেচ দিন|সেচ দেওয়া|সেচ দেওয়ার|জরুরি|খরা|ছত্রাক/);
      expect(en).not.toMatch(/stress|urea|nitrogen|irrigation is|immediate|drought|fung|disease/i);
    }
    expect(WET_NOTE.bn).toContain('বলা যায় না');
  });

  it('is written in Bangla, without Latin letters or digits', () => {
    for (const { bn, en } of everything) {
      expect(bn).not.toMatch(/[A-Za-z0-9]/);
      expect(en).not.toMatch(/[ঀ-৿]/);
    }
  });

  it('only asks about soil and water when the field is empty', () => {
    expect(fieldChecks('empty')).toHaveLength(1);
    expect(fieldChecks('growing').length).toBeGreaterThan(3);
  });

  it('gives cloud, a busy service and a fault their own words', () => {
    const texts = ['no_clear_image', 'busy', 'sign_in_refused'].map((r) => noReadingText(r).bn);
    expect(new Set(texts).size).toBe(3);
    expect(noReadingText(undefined)).toEqual(noReadingText('sign_in_refused'));
  });
});
