import { describe, expect, it } from 'vitest';
import { CROP_SCHEDULES } from '../../../src/data/cropCalendars.ts';
import { isTransplanted, plantingWords } from './planting-words.ts';

describe('the day a crop calendar counts from', () => {
  it('matches the first stage of every calendar', () => {
    for (const [key, crop] of Object.entries(CROP_SCHEDULES)) {
      expect([key, isTransplanted(key)]).toEqual([key, /transplanting/i.test(crop.stages[0].stageNameEn)]);
    }
  });

  it('knows the season crop keys too', () => {
    expect(isTransplanted('paddy_boro')).toBe(true);
    expect(isTransplanted('paddy_aman')).toBe(true);
    expect(isTransplanted('potato')).toBe(false);
    expect(isTransplanted(null)).toBe(false);
    expect(plantingWords('paddy_boro').hint.bn).toContain('বীজতলার দিন নয়'.slice(0, 9));
  });
});
