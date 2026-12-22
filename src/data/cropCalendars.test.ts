import { describe, expect, it } from 'vitest';
import { CROP_SCHEDULES } from './cropCalendars';

describe('crop calendars never schedule a preventive pesticide (audit S7)', () => {
  it('names no pesticide in any stage', () => {
    const text = JSON.stringify(CROP_SCHEDULES);
    expect(text).not.toMatch(/tricyclazole|hexaconazole|mancozeb|cymoxanil|iprodione|carbendazim|prophylactic|preventive/i);
    expect(text).not.toMatch(/ট্রাইসাইক্লাজল|হেক্সাকোনাজল|ম্যানকোজেব|ইপ্রোডিয়ন|কার্বেনডাজিম/);
  });
});
