import { describe, expect, it } from 'vitest';
import { screenGuide, type ScreenGuideId } from './screenGuides';

const IDS: ScreenGuideId[] = ['assistantStart', 'assistant', 'cropDoctor', 'weather', 'areaNeeded', 'profitCrop', 'profitLand', 'profitPrice', 'expertStart', 'expert', 'profile'];

describe('screen guides', () => {
  it.each(IDS)('%s is short enough to listen to, in both languages', (id) => {
    expect(screenGuide(id, 'bn').length).toBeLessThanOrEqual(260);
    expect(screenGuide(id, 'en').length).toBeLessThanOrEqual(260);
    expect(screenGuide(id, 'bn')).toMatch(/।$/);
    expect(screenGuide(id, 'bn')).not.toMatch(/[A-Za-z]/);
  });
});
