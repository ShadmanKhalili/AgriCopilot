import { describe, expect, it } from 'vitest';
import {
  buildAdminUpdate,
  buildCorrectionDoc,
  countOpen,
  dhakaDay,
  MESSAGE_MAX,
  OPEN_CORRECTION_LIMIT,
  parseCorrection,
  REF_ID_MAX,
  sortForAdmin,
  sortNewestFirst,
  validateCorrectionInput,
  type Correction,
} from './recordCorrections';

const NOW = '2026-12-05T04:00:00.000Z';

describe('validateCorrectionInput', () => {
  it('accepts a valid request and trims the message', () => {
    const r = validateCorrectionInput({ topic: 'sale', message: '  বিক্রির দাম ভুল  ' });
    expect(r).toEqual({ ok: true, value: { topic: 'sale', message: 'বিক্রির দাম ভুল' } });
  });

  it('keeps a trimmed refId and drops an empty one', () => {
    const a = validateCorrectionInput({ topic: 'season', refId: ' abc123 ', message: 'x' });
    expect(a.ok && a.value.refId).toBe('abc123');
    const b = validateCorrectionInput({ topic: 'season', refId: '   ', message: 'x' });
    expect(b.ok && 'refId' in b.value).toBe(false);
    const c = validateCorrectionInput({ topic: 'season', refId: null, message: 'x' });
    expect(c.ok).toBe(true);
  });

  it('rejects an unknown topic', () => {
    expect(validateCorrectionInput({ topic: 'loan', message: 'x' })).toEqual({ ok: false, error: 'topic' });
  });

  it('rejects an empty or blank message', () => {
    expect(validateCorrectionInput({ topic: 'other', message: '   ' })).toEqual({ ok: false, error: 'message_empty' });
  });

  it('allows exactly MESSAGE_MAX characters and rejects one more', () => {
    expect(validateCorrectionInput({ topic: 'other', message: 'ক'.repeat(MESSAGE_MAX) }).ok).toBe(true);
    expect(validateCorrectionInput({ topic: 'other', message: 'ক'.repeat(MESSAGE_MAX + 1) })).toEqual({
      ok: false,
      error: 'message_long',
    });
  });

  it('rejects a refId over the limit', () => {
    expect(validateCorrectionInput({ topic: 'plot', refId: 'a'.repeat(REF_ID_MAX + 1), message: 'x' })).toEqual({
      ok: false,
      error: 'ref_long',
    });
    expect(validateCorrectionInput({ topic: 'plot', refId: 'a'.repeat(REF_ID_MAX), message: 'x' }).ok).toBe(true);
  });

  it('stops a farmer at the open-request limit', () => {
    expect(validateCorrectionInput({ topic: 'other', message: 'x' }, OPEN_CORRECTION_LIMIT - 1).ok).toBe(true);
    expect(validateCorrectionInput({ topic: 'other', message: 'x' }, OPEN_CORRECTION_LIMIT)).toEqual({
      ok: false,
      error: 'too_many_open',
    });
  });
});

describe('buildCorrectionDoc', () => {
  it('builds only the fields the rules allow, with status open', () => {
    const d = buildCorrectionDoc('u1', { topic: 'expense', refId: 's1', message: 'খরচ দুবার' }, NOW);
    expect(d).toEqual({ uid: 'u1', createdAt: NOW, topic: 'expense', refId: 's1', message: 'খরচ দুবার', status: 'open' });
    expect(Object.keys(d).sort()).toEqual(['createdAt', 'message', 'refId', 'status', 'topic', 'uid']);
  });

  it('omits refId when none is given', () => {
    expect('refId' in buildCorrectionDoc('u1', { topic: 'score', message: 'x' }, NOW)).toBe(false);
  });

  it('throws on invalid input or a missing uid', () => {
    expect(() => buildCorrectionDoc('u1', { topic: 'nope', message: 'x' }, NOW)).toThrow();
    expect(() => buildCorrectionDoc('', { topic: 'other', message: 'x' }, NOW)).toThrow();
    expect(() => buildCorrectionDoc('u1', { topic: 'other', message: 'x' }, NOW, 5)).toThrow();
  });
});

describe('buildAdminUpdate', () => {
  it('writes only status, adminNote, resolvedAt and resolvedBy', () => {
    const u = buildAdminUpdate('resolved', '  ঠিক করা হয়েছে ', 'admin1', NOW);
    expect(u).toEqual({ status: 'resolved', adminNote: 'ঠিক করা হয়েছে', resolvedAt: NOW, resolvedBy: 'admin1' });
  });

  it('caps the note at 1000 characters', () => {
    expect(buildAdminUpdate('rejected', 'a'.repeat(1500), 'a1', NOW).adminNote).toHaveLength(1000);
  });

  it('rejects an unknown status', () => {
    expect(() => buildAdminUpdate('done' as never, '', 'a1', NOW)).toThrow();
  });
});

describe('parseCorrection', () => {
  it('reads a valid document', () => {
    const c = parseCorrection('id1', { uid: 'u', createdAt: NOW, topic: 'plot', message: 'm', status: 'resolved', adminNote: 'n' });
    expect(c).toEqual({ id: 'id1', uid: 'u', createdAt: NOW, topic: 'plot', message: 'm', status: 'resolved', adminNote: 'n' });
  });

  it('returns null for a broken document', () => {
    expect(parseCorrection('x', undefined)).toBeNull();
    expect(parseCorrection('x', { uid: 'u', createdAt: NOW, topic: 'bad', message: 'm', status: 'open' })).toBeNull();
    expect(parseCorrection('x', { uid: 'u', createdAt: NOW, topic: 'plot', message: 'm', status: 'gone' })).toBeNull();
  });
});

describe('sorting and counting', () => {
  const mk = (id: string, status: Correction['status'], createdAt: string): Correction => ({
    id, uid: 'u', topic: 'other', message: 'm', status, createdAt,
  });
  const items = [
    mk('a', 'resolved', '2026-12-01T00:00:00Z'),
    mk('b', 'open', '2026-12-03T00:00:00Z'),
    mk('c', 'open', '2026-12-02T00:00:00Z'),
    mk('d', 'rejected', '2026-12-04T00:00:00Z'),
  ];

  it('counts open requests', () => {
    expect(countOpen(items)).toBe(2);
  });

  it('puts open requests first, oldest waiting first, then closed newest first', () => {
    expect(sortForAdmin(items).map((c) => c.id)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('sorts newest first for the farmer', () => {
    expect(sortNewestFirst(items).map((c) => c.id)).toEqual(['d', 'b', 'c', 'a']);
  });
});

describe('dhakaDay', () => {
  it('shifts to Dhaka time', () => {
    expect(dhakaDay('2026-12-04T19:00:00.000Z')).toBe('2026-12-05');
    expect(dhakaDay('nonsense')).toBe('');
  });
});

describe('matches the tightened rules (audit B5)', () => {
  it('drops a leading formula character', () => {
    const r = validateCorrectionInput({ topic: 'other', message: ' =SUM(A1) - ভুল' });
    expect(r.ok && r.value.message).toBe('SUM(A1) - ভুল');
    expect(validateCorrectionInput({ topic: 'other', message: '=-@+' })).toEqual({ ok: false, error: 'message_empty' });
  });
  it('reads a server timestamp as well as older ISO text', () => {
    const at = new Date('2026-12-22T04:00:00.000Z');
    const c = parseCorrection('x', { uid: 'u', createdAt: { toDate: () => at }, topic: 'plot', message: 'm', status: 'open' });
    expect(c?.createdAt).toBe('2026-12-22T04:00:00.000Z');
  });
});
