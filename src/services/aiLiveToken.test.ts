import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  ensureAiSession: vi.fn(),
  getAppCheckHeader: vi.fn(),
}));

vi.mock('../firebase', () => ({
  ensureAiSession: m.ensureAiSession,
  getAppCheckHeader: m.getAppCheckHeader,
  auth: { currentUser: null },
}));
vi.mock('../firestore', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  writeBatch: vi.fn(),
  getDocs: vi.fn(),
}));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    apiKey: string;
    httpOptions?: { apiVersion?: string };
    constructor(options: { apiKey: string; httpOptions?: { apiVersion?: string } }) {
      this.apiKey = options.apiKey;
      this.httpOptions = options.httpOptions;
    }
  },
}));

import { buildLiveTokenBody, getEphemeralLiveToken, getLiveAiClient, liveClientHasTools, type LiveSessionOptions } from './ai';

const options: LiveSessionOptions = { kind: 'video', mode: 'quick', lang: 'bn', locationContext: 'Dhaka, Bangladesh' };

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the live token request', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    m.ensureAiSession.mockResolvedValue('id-token');
    m.getAppCheckHeader.mockResolvedValue({});
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('leaves `tools` out of the body unless it is false', () => {
    expect(Object.keys(buildLiveTokenBody('m', options))).not.toContain('tools');
    expect(Object.keys(buildLiveTokenBody('m', { ...options, tools: true }))).not.toContain('tools');
    expect(buildLiveTokenBody('m', { ...options, tools: false })).toMatchObject({ tools: false, kind: 'video', model: 'm' });
  });

  it('flags the one retry without tools as { tools: false, retry: true }, and only then', () => {
    expect(buildLiveTokenBody('m', { ...options, tools: false, retry: true })).toMatchObject({ tools: false, retry: true });
    // A resume asks for the same tools setting but is not a free retry.
    expect(Object.keys(buildLiveTokenBody('m', { ...options, tools: false }))).not.toContain('retry');
    // `retry` alone (tools on) is meaningless and is not sent.
    expect(Object.keys(buildLiveTokenBody('m', { ...options, retry: true }))).not.toContain('retry');
    expect(Object.keys(buildLiveTokenBody('m', { ...options, tools: true, retry: true }))).not.toContain('retry');
  });

  it('never sends instructions or a tool list of its own', () => {
    const keys = Object.keys(buildLiveTokenBody('m', { ...options, tools: false }));
    expect(keys.sort()).toEqual(
      ['diagnosisContext', 'farmContext', 'kind', 'lang', 'locationContext', 'mode', 'model', 'thinkingLevel', 'tools'].sort(),
    );
  });

  it('posts the body and returns the token', async () => {
    fetchMock.mockResolvedValue(respond({ token: 'tok-1', tools: true }));
    await expect(getEphemeralLiveToken('m', { ...options, tools: false })).resolves.toBe('tok-1');
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toMatchObject({ model: 'm', tools: false });
  });

  it('remembers whether the token behind a client carries tools and sets v1alpha', async () => {
    fetchMock.mockResolvedValueOnce(respond({ token: 't1', tools: true }));
    const withTools = await getLiveAiClient('m', options);
    expect((withTools as any).httpOptions).toEqual({ apiVersion: 'v1alpha' });
    expect(liveClientHasTools(withTools)).toBe(true);

    fetchMock.mockResolvedValueOnce(respond({ token: 't2', tools: false }));
    const without = await getLiveAiClient('m', options);
    expect(liveClientHasTools(without)).toBe(false);
  });

  it('assumes the setting that was asked for when the server does not say', async () => {
    fetchMock.mockResolvedValueOnce(respond({ token: 't3' }));
    expect(liveClientHasTools(await getLiveAiClient('m', options))).toBe(true);
    fetchMock.mockResolvedValueOnce(respond({ token: 't4' }));
    expect(liveClientHasTools(await getLiveAiClient('m', { ...options, tools: false }))).toBe(false);
  });

  it('posts the retry flag to the token endpoint', async () => {
    fetchMock.mockResolvedValue(respond({ token: 'tok-r', tools: false }));
    await getEphemeralLiveToken('m', { ...options, tools: false, retry: true });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ tools: false, retry: true });
  });

  it('keeps the status of a refused token request (429 = limit)', async () => {
    fetchMock.mockResolvedValue(respond({ error: 'limit' }, 429));
    await expect(getEphemeralLiveToken('m', options)).rejects.toMatchObject({ status: 429 });
  });

  it('treats an unknown client as one with tools', () => {
    expect(liveClientHasTools({})).toBe(true);
    expect(liveClientHasTools(null)).toBe(true);
  });
});
