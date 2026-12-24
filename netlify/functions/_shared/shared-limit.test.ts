import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ configured: true, count: 1 as number | null, bodies: [] as any[] }));
vi.mock('./service-account.ts', async (importOriginal) => ({
  ...((await importOriginal()) as any),
  serviceAccountConfigured: () => state.configured,
  anonymousId: (value: string) => `hash${value.length}`,
  firestoreDocumentName: (path: string) => path,
  adminFetch: async (path: string, init: any) => {
    if (!init.body) {
      if (state.count === null) return new Response('{}', { status: 500 });
      return Response.json({ fields: { [path.split('mask.fieldPaths=')[1]]: { integerValue: String(state.count) } } });
    }
    state.bodies.push(JSON.parse(init.body));
    if (state.count === null) return new Response('{}', { status: 500 });
    return Response.json({ writeResults: [{ transformResults: [{ integerValue: String(state.count) }] }] });
  },
}));

import { countGuestAddress, countThisHour, guestAddressFull, guestCallsPerIpPerHour } from './shared-limit.ts';

beforeEach(() => {
  state.configured = true;
  state.count = 1;
  state.bodies = [];
});

describe('countGuestAddress', () => {
  it('counts guests only, and never stores the address itself', async () => {
    expect(await countGuestAddress(false, '203.0.113.9')).toBe('ok');
    expect(await countGuestAddress(true, null)).toBe('ok');
    expect(state.bodies).toHaveLength(0);
    expect(await countGuestAddress(true, '203.0.113.9')).toBe('ok');
    expect(state.bodies).toHaveLength(1);
    expect(JSON.stringify(state.bodies)).not.toContain('203.0.113.9');
  });
  it('limits after the hourly allowance and refuses when the count is unknown', async () => {
    state.count = guestCallsPerIpPerHour();
    expect(await countGuestAddress(true, '203.0.113.9')).toBe('ok');
    state.count += 1;
    expect(await countGuestAddress(true, '203.0.113.9')).toBe('limited');
    state.count = null;
    expect(await countGuestAddress(true, '203.0.113.9')).toBe('unavailable');
  });
  it('does nothing without a service account', async () => {
    state.configured = false;
    state.count = null;
    expect(await countGuestAddress(true, '203.0.113.9')).toBe('ok');
  });
});

describe('guestAddressFull', () => {
  it('looks without adding, for guests only, and is not full when it cannot be read', async () => {
    state.count = guestCallsPerIpPerHour() - 1;
    expect(await guestAddressFull(true, '203.0.113.9')).toBe(false);
    state.count += 1;
    expect(await guestAddressFull(true, '203.0.113.9')).toBe(true);
    expect(await guestAddressFull(false, '203.0.113.9')).toBe(false);
    state.count = null;
    expect(await guestAddressFull(true, '203.0.113.9')).toBe(false);
    expect(state.bodies).toHaveLength(0);
  });
});

describe('countThisHour', () => {
  it('uses one field per hour in the day document', async () => {
    const calls: any[] = [];
    const fetcher = async (_p: string, init: any) => {
      calls.push(JSON.parse(init.body));
      return Response.json({ writeResults: [{ transformResults: [{ integerValue: '4' }] }] });
    };
    expect(await countThisHour(fetcher as any, 'u1', 'expertAlert', new Date('2026-12-22T09:30:00Z'))).toBe(4);
    const write = calls[0].writes[0];
    expect(write.update.name).toBe('liveUsage/u1_20261222');
    expect(write.updateTransforms[0].fieldPath).toBe('expertAlertH09');
  });
});
