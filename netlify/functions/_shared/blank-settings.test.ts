import { afterEach, describe, expect, it, vi } from 'vitest';
import { maxOutputTokensFromEnv } from './ai-config.ts';
import { liveSessionMinutes } from './live-token.ts';
import { dailyAiLimit, dailyLiveSessionLimit } from './usage-quota.ts';

/** Settings pages can save a name with a blank value. That must mean "not set", not zero. */
describe('settings saved as a blank', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['', '  '])('use the built-in value (%j)', (blank) => {
    for (const plan of ['GUEST', 'FREE', 'PREMIUM']) {
      vi.stubEnv(`AI_${plan}_DAILY_LIMIT`, blank);
      vi.stubEnv(`AI_${plan}_DAILY_LIVE_SESSIONS`, blank);
    }
    vi.stubEnv('AI_MAX_OUTPUT_TOKENS', blank);
    vi.stubEnv('AI_LIVE_SESSION_MINUTES', blank);

    expect([dailyAiLimit('guest'), dailyAiLimit('free'), dailyAiLimit('premium')]).toEqual([10, 100, 1000]);
    expect([
      dailyLiveSessionLimit('guest'),
      dailyLiveSessionLimit('free'),
      dailyLiveSessionLimit('premium'),
    ]).toEqual([1, 20, 200]);
    expect(maxOutputTokensFromEnv()).toBe(8192);
    expect(liveSessionMinutes()).toBe(15);
  });

  it('still follow a real value', () => {
    vi.stubEnv('AI_FREE_DAILY_LIMIT', '40');
    vi.stubEnv('AI_MAX_OUTPUT_TOKENS', '1000');
    vi.stubEnv('AI_LIVE_SESSION_MINUTES', '5');
    expect(dailyAiLimit('free')).toBe(40);
    expect(maxOutputTokensFromEnv()).toBe(1000);
    expect(liveSessionMinutes()).toBe(5);
  });
});
