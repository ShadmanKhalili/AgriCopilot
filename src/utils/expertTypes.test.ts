import { describe, expect, it } from 'vitest';
import { shownStatus, statusLabel } from './expertTypes';

const NOW = Date.parse('2026-12-24T06:00:00Z');

describe('shownStatus', () => {
  it('an open request whose time ran out is shown as expired', () => {
    for (const status of ['requested', 'accepted', 'in_progress', 'awaiting_farmer', 'escalated'] as const) {
      expect(shownStatus({ status, consentExpiresAtMs: NOW - 1 }, NOW), status).toBe('expired');
      expect(shownStatus({ status, consentExpiresAtMs: NOW + 1000 }, NOW), status).toBe(status);
    }
    expect(statusLabel(shownStatus({ status: 'requested', consentExpiresAtMs: NOW - 1 }, NOW), 'bn')).toBe('সময় শেষ');
  });

  it('a finished one keeps its own status, and a record with no end time is left as it is', () => {
    expect(shownStatus({ status: 'resolved', consentExpiresAtMs: NOW - 1 }, NOW)).toBe('resolved');
    expect(shownStatus({ status: 'requested', consentExpiresAtMs: 0 }, NOW)).toBe('requested');
  });
});
