import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  ensureAiSession: vi.fn(),
  getAppCheckHeader: vi.fn(),
}));

vi.mock('../firebase', () => ({
  ensureAiSession: m.ensureAiSession,
  getAppCheckHeader: m.getAppCheckHeader,
}));

import { LIVE_TOOL_TIMEOUT_MS, callLiveTool } from './liveTools';
import type { LiveToolRequest } from '../utils/liveToolCalls';

const req: LiveToolRequest = {
  name: 'propose_log_cost',
  args: { amount: 900, category: 'fertilizer' },
  lang: 'bn',
  farmerTexts: ['আজ ৯০০ টাকার সার কিনলাম'],
};

const UNAVAILABLE = { status: 'failed', response: { error: 'tool_unavailable' }, sources: [] };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  m.ensureAiSession.mockReset().mockResolvedValue('id-token');
  m.getAppCheckHeader.mockReset().mockResolvedValue({ 'X-Firebase-AppCheck': 'ac-token' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('callLiveTool', () => {
  it('posts the request to /api/live-tool with the ID token and the App Check header', async () => {
    fetchMock.mockResolvedValue(
      json({
        status: 'done',
        response: { shown: true },
        proposal: { id: 'abc123', kind: 'remember_fact', text: 'আলু চাষ করি', category: 'crop' },
        sources: ['app_data'],
      }),
    );
    const res = await callLiveTool(req);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/live-tool');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer id-token');
    expect(init.headers['X-Firebase-AppCheck']).toBe('ac-token');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual(req);
    expect(res.status).toBe('done');
    expect(res.response).toEqual({ shown: true });
    expect(res.proposal?.kind).toBe('remember_fact');
    expect(res.sources).toEqual(['app_data']);
  });

  it('passes a failed answer from the server on, with what the model should hear', async () => {
    fetchMock.mockResolvedValue(
      json({ status: 'failed', response: { error: 'invalid_arguments', reason: 'amount_not_in_message' }, sources: [] }),
    );
    expect(await callLiveTool(req)).toEqual({
      status: 'failed',
      response: { error: 'invalid_arguments', reason: 'amount_not_in_message' },
      sources: [],
    });
  });

  it('never throws: an error status is tool_unavailable', async () => {
    for (const status of [400, 401, 403, 413, 429, 500, 503]) {
      fetchMock.mockResolvedValue(json({ error: 'x' }, status));
      expect(await callLiveTool(req)).toEqual(UNAVAILABLE);
    }
  });

  it('never throws: a network failure, a bad body or a missing token', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await callLiveTool(req)).toEqual(UNAVAILABLE);

    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));
    expect(await callLiveTool(req)).toEqual(UNAVAILABLE);

    fetchMock.mockResolvedValue(json({ nonsense: true }));
    expect(await callLiveTool(req)).toEqual(UNAVAILABLE);

    m.ensureAiSession.mockRejectedValue(new Error('no session'));
    fetchMock.mockClear();
    expect(await callLiveTool(req)).toEqual(UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('makes no request when the phone is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(await callLiveTool(req)).toEqual(UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('makes no request when the caller already cancelled, and stops when it cancels', async () => {
    const done = new AbortController();
    done.abort();
    expect(await callLiveTool(req, done.signal)).toEqual(UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const later = new AbortController();
    const pending = callLiveTool(req, later.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    later.abort();
    expect(await pending).toEqual(UNAVAILABLE);
  });

  it('gives up after 8 seconds, even while the token is still being made', async () => {
    vi.useFakeTimers();
    expect(LIVE_TOOL_TIMEOUT_MS).toBe(8000);
    m.ensureAiSession.mockReturnValue(new Promise(() => undefined));
    const pending = callLiveTool(req);
    await vi.advanceTimersByTimeAsync(8100);
    expect(await pending).toEqual(UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives up when the server never answers', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const pending = callLiveTool(req);
    await vi.advanceTimersByTimeAsync(8100);
    expect(await pending).toEqual(UNAVAILABLE);
  });

  it('does not send a body over the server limit', async () => {
    const huge: LiveToolRequest = { ...req, farmerTexts: ['ক'.repeat(2000), 'খ'.repeat(2000), 'গ'.repeat(2000)] };
    expect(await callLiveTool(huge)).toEqual(UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
