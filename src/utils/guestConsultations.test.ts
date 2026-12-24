import { describe, expect, it } from 'vitest';
import { CONSULTATION_LIMIT, nextApplicationId, nextConsultationId, nextGuestConsultationId } from './guestConsultations';

describe('nextGuestConsultationId', () => {
  it('gives the two fixed ids in turn, then none', () => {
    expect(nextGuestConsultationId('u1', [])).toBe('u1_g1');
    expect(nextGuestConsultationId('u1', ['u1_g1'])).toBe('u1_g2');
    expect(nextGuestConsultationId('u1', ['u1_g2'])).toBe('u1_g1');
    expect(nextGuestConsultationId('u1', ['u1_g1', 'u1_g2'])).toBeNull();
  });
  it('counts older requests with random ids', () => {
    expect(nextGuestConsultationId('u1', ['abc'])).toBe('u1_g1');
    expect(nextGuestConsultationId('u1', ['abc', 'def'])).toBeNull();
  });
});

describe('nextConsultationId', () => {
  it('uses fixed ids the rules can check, skipping used ones and older random ids', () => {
    expect(nextConsultationId('u1', [])).toBe('u1_r00');
    expect(nextConsultationId('u1', ['u1_r00', 'abc', 'u1_g1'])).toBe('u1_r01');
    const all = Array.from({ length: CONSULTATION_LIMIT }, (_, n) => `u1_r${String(n).padStart(2, '0')}`);
    expect(nextConsultationId('u1', all.slice(0, -1))).toBe('u1_r39');
    expect(nextConsultationId('u1', all)).toBeNull();
    expect(all.every((id) => /^u1_r[0-3][0-9]$/.test(id))).toBe(true);
  });

  it('lets an expert application be sent three times', () => {
    expect(nextApplicationId('u1', ['abc'])).toBe('u1_a1');
    expect(nextApplicationId('u1', ['u1_a1', 'u1_a2'])).toBe('u1_a3');
    expect(nextApplicationId('u1', ['u1_a1', 'u1_a2', 'u1_a3'])).toBeNull();
  });
});
