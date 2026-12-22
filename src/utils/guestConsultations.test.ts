import { describe, expect, it } from 'vitest';
import { nextGuestConsultationId } from './guestConsultations';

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
