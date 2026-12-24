import { describe, expect, it } from 'vitest';
import { LEFT_SCREEN_MS, liveEndReason, NOBODY_TALKS_MS, PAGE_HIDDEN_MS } from './useLiveSessionGuard';

const T = 1_000_000;
const using = { leftAt: null, hiddenAt: null, lastTalkAt: T };

describe('liveEndReason', () => {
  it('lets a session in use go on', () => {
    expect(liveEndReason(T + 60_000, using)).toBeNull();
  });
  it('forgives a wrong tap, then ends', () => {
    expect(liveEndReason(T + LEFT_SCREEN_MS - 1, { ...using, leftAt: T })).toBeNull();
    expect(liveEndReason(T + LEFT_SCREEN_MS, { ...using, leftAt: T })).toBe('left');
  });
  it('ends when the app is not in front, or nobody talks', () => {
    expect(liveEndReason(T + PAGE_HIDDEN_MS, { ...using, hiddenAt: T })).toBe('hidden');
    expect(liveEndReason(T + NOBODY_TALKS_MS, using)).toBe('quiet');
  });
});
