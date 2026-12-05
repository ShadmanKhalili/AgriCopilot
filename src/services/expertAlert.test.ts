import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  auth: { currentUser: null as null | { getIdToken: () => Promise<string> } },
  getAppCheckHeader: vi.fn(),
}));

vi.mock('../firebase', () => ({
  auth: m.auth,
  getAppCheckHeader: m.getAppCheckHeader,
}));

import { alertExpertsOfRequest } from './expertAlert';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  m.auth.currentUser = { getIdToken: async () => 'id-token' };
  m.getAppCheckHeader.mockReset().mockResolvedValue({ 'X-Firebase-AppCheck': 'ac-token' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('alertExpertsOfRequest', () => {
  it('posts { requestId } with the ID token and App Check header', async () => {
    fetchMock.mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    await alertExpertsOfRequest('abc123');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/expert-alert');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer id-token');
    expect(init.headers['X-Firebase-AppCheck']).toBe('ac-token');
    expect(JSON.parse(init.body)).toEqual({ requestId: 'abc123' });
  });

  it('never throws: network failure, error status, no user', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(alertExpertsOfRequest('abc123')).resolves.toBeUndefined();
    fetchMock.mockResolvedValue(new Response('{"error":"x"}', { status: 500 }));
    await expect(alertExpertsOfRequest('abc123')).resolves.toBeUndefined();
    m.auth.currentUser = null;
    fetchMock.mockClear();
    await expect(alertExpertsOfRequest('abc123')).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
