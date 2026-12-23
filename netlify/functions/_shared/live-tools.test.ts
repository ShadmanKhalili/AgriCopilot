import { describe, expect, it, vi } from 'vitest';
import {
  LIVE_TOOL_DECLARATIONS,
  LIVE_TOOL_NAMES,
  MAX_LIVE_TOOL_ARGS_BYTES,
  countLiveToolCall,
  handleLiveToolRequest,
  liveToolNeedsFacts,
  validateLiveToolRequest,
  type LiveToolHandlerDeps,
} from './live-tools.ts';
import { TOOL_DECLARATIONS } from './assistant-tools.ts';
import type { ToolRunner } from './assistant-core.ts';

const NOW = Date.parse('2026-11-20T06:00:00Z');
const TODAY = '2026-11-20';

const seasonsBody = {
  documents: [
    {
      name: 'projects/p/databases/(default)/documents/users/u1/seasons/s1',
      fields: {
        crop: { stringValue: 'potato' },
        stage: { stringValue: 'growing' },
        sowingDate: { stringValue: '2026-10-25' },
        updatedAt: { timestampValue: '2026-11-19T10:00:00Z' },
      },
    },
  ],
};

const makeDeps = (over: Partial<LiveToolHandlerDeps> = {}) => {
  const adminFetch = vi.fn(async (path: string, _init?: RequestInit) =>
    /\/seasons/.test(path) ? new Response(JSON.stringify(seasonsBody), { status: 200 }) : new Response('{}', { status: 404 })
  );
  const loadFacts = vi.fn(async (_uid: string) => ({ today: TODAY }));
  const fetchWeatherFeed = vi.fn((_ip: string | null) => vi.fn(async (_lat: number, _lon: number): Promise<unknown> => {
    throw new Error('weather feed down: secret-host:443');
  }));
  const getBulletin = vi.fn(async () => {
    throw new Error('bulletin down');
  });
  const deps: LiveToolHandlerDeps = {
    authenticate: vi.fn(async (request: Request) =>
      request.headers.get('authorization') ? { user: { uid: 'u1', isGuest: false } } : { user: null, reason: 'missing_token' }
    ),
    verifyAppCheck: vi.fn(async () => ({ ok: true })),
    loadFacts,
    adminFetch,
    fetchWeatherFeed,
    getBulletin: getBulletin as any,
    now: () => NOW,
    ...over,
  };
  return { deps, adminFetch, loadFacts, fetchWeatherFeed };
};

const post = (body: unknown, headers: Record<string, string> = { authorization: 'Bearer id-token' }) =>
  new Request('https://x.local/api/live-tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const reading = { readingAt: new Date(NOW - 10 * 60_000).toISOString(), temp: 24, humidity: 60, windSpeed: 5, rainChanceToday: 5, rainChanceNext12h: 5 };

describe('LIVE_TOOL_DECLARATIONS', () => {
  it('is the assistant tool list marked NON_BLOCKING, as a separate copy', () => {
    expect(LIVE_TOOL_DECLARATIONS).toEqual(TOOL_DECLARATIONS.map((d) => ({ ...d, behavior: 'NON_BLOCKING' })));
    expect(LIVE_TOOL_DECLARATIONS).not.toBe(TOOL_DECLARATIONS);
    expect(LIVE_TOOL_NAMES).toEqual(TOOL_DECLARATIONS.map((d) => d.name));
  });
});

describe('validateLiveToolRequest', () => {
  const ok = { name: 'get_my_season', args: {}, lang: 'bn', farmerTexts: [] };

  it('accepts a minimal request, rounds the location and drops a bad reading', () => {
    const r = validateLiveToolRequest(
      JSON.stringify({ ...ok, location: { lat: 23.81234, lon: 90.41249 }, today: { readingAt: 'nope', temp: 20 } }),
      NOW
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.location).toEqual({ lat: 23.81, lon: 90.41 });
      expect(r.value.today).toBeNull();
    }
  });

  it('keeps a valid reading', () => {
    const r = validateLiveToolRequest(JSON.stringify({ ...ok, today: reading }), NOW);
    expect(r.ok && r.value.today?.temp).toBe(24);
  });

  it.each([
    ['not json', '{x'],
    ['no lang', JSON.stringify({ ...ok, lang: 'fr' })],
    ['args not an object', JSON.stringify({ ...ok, args: [1] })],
    ['args too big', JSON.stringify({ ...ok, args: { note: 'x'.repeat(MAX_LIVE_TOOL_ARGS_BYTES) } })],
    ['too many farmer texts', JSON.stringify({ ...ok, farmerTexts: ['a', 'b', 'c', 'd'] })],
    ['farmer text too long', JSON.stringify({ ...ok, farmerTexts: ['x'.repeat(2001)] })],
    ['farmer text not a string', JSON.stringify({ ...ok, farmerTexts: [5] })],
    ['bad location', JSON.stringify({ ...ok, location: { lat: 99, lon: 0 } })],
  ])('refuses %s with 400', (_label, raw) => {
    const r = validateLiveToolRequest(raw, NOW);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it('refuses an unknown tool with 400 unknown_tool', () => {
    expect(validateLiveToolRequest(JSON.stringify({ ...ok, name: 'delete_everything' }), NOW)).toMatchObject({
      ok: false,
      status: 400,
      code: 'unknown_tool',
    });
    // Prototype names are not tools either.
    expect(validateLiveToolRequest(JSON.stringify({ ...ok, name: 'constructor' }), NOW)).toMatchObject({ ok: false, status: 400 });
  });

  it('refuses a body over 16 KB with 413', () => {
    const r = validateLiveToolRequest(JSON.stringify({ ...ok, pad: 'x'.repeat(17_000) }), NOW);
    expect(r).toMatchObject({ ok: false, status: 413 });
  });
});

describe('handleLiveToolRequest', () => {
  it('answers 401 without a token, before reading anything', async () => {
    const { deps, loadFacts } = makeDeps();
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', lang: 'bn' }, {}), deps);
    expect(res.status).toBe(401);
    expect(loadFacts).not.toHaveBeenCalled();
  });

  it('answers 401 when App Check refuses', async () => {
    const { deps, loadFacts } = makeDeps({ verifyAppCheck: async () => ({ ok: false }) });
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', lang: 'bn' }), deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'app_check' });
    expect(loadFacts).not.toHaveBeenCalled();
  });

  it('refuses a non-POST', async () => {
    const { deps } = makeDeps();
    const res = await handleLiveToolRequest(new Request('https://x.local/api/live-tool'), deps);
    expect(res.status).toBe(405);
  });

  it('answers 400 for a bad body and for an unknown tool, without running anything', async () => {
    const { deps, loadFacts } = makeDeps();
    expect((await handleLiveToolRequest(post('{bad'), deps)).status).toBe(400);
    const unknown = await handleLiveToolRequest(post({ name: 'write_anything', args: {}, lang: 'bn' }), deps);
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).code).toBe('unknown_tool');
    expect(loadFacts).not.toHaveBeenCalled();
  });

  it('runs a read tool for the verified uid on the client reading (rules, no weather fetch)', async () => {
    const { deps, loadFacts, fetchWeatherFeed } = makeDeps();
    const res = await handleLiveToolRequest(
      post({ name: 'get_today_farm_actions', args: {}, lang: 'bn', farmerTexts: [], location: { lat: 24.85, lon: 89.37 }, today: reading }),
      deps
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('done');
    expect(body.response.source).toBe('rules');
    expect(Array.isArray(body.response.actions)).toBe(true);
    expect(body.sources).toEqual(['rules']);
    expect(body.proposal).toBeUndefined();
    // The request has a location, so the farm profile (facts) is not needed.
    expect(loadFacts).not.toHaveBeenCalled();
    // A valid reading means no feed was started.
    const feed = fetchWeatherFeed.mock.results[0]?.value;
    expect(feed).toHaveBeenCalledTimes(0);
  });

  it('proposes a cost when the amount is in the farmer texts; the model never sees the proposal id', async () => {
    const { deps, adminFetch } = makeDeps();
    const res = await handleLiveToolRequest(
      post({
        name: 'propose_log_cost',
        args: { amount: 900, category: 'fertilizer' },
        lang: 'bn',
        farmerTexts: ['আলুর জমিতে', 'আজ ৯০০ টাকার ইউরিয়া কিনলাম'],
      }),
      deps
    );
    const body = await res.json();
    expect(body.status).toBe('done');
    expect(body.proposal).toMatchObject({ kind: 'log_cost', amount: 900, category: 'fertilizer', seasonId: 's1', date: TODAY });
    expect(body.proposal.id).toMatch(/^[A-Za-z0-9_-]{6,40}$/);
    expect(JSON.stringify(body.response)).not.toContain(body.proposal.id);
    expect(body.response.saved).toBe(false);
    // Proposals add no source label.
    expect(body.sources).toEqual([]);
    // Only GETs of this uid's own data.
    for (const [path, init] of adminFetch.mock.calls) {
      expect(path).toContain('/users/u1/');
      expect(String((init as RequestInit | undefined)?.method ?? 'GET').toUpperCase()).toBe('GET');
    }
  });

  it('refuses a cost whose amount the farmer did not say, with the reason for the model', async () => {
    const { deps } = makeDeps();
    const res = await handleLiveToolRequest(
      post({ name: 'propose_log_cost', args: { amount: 900, category: 'fertilizer' }, lang: 'bn', farmerTexts: ['ইউরিয়া কিনলাম'] }),
      deps
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.status).toBe('failed');
    expect(body.response.error).toBe('invalid_arguments');
    expect(body.response.reason).toMatch(/^amount_not_in_message/);
    expect(body.proposal).toBeUndefined();
  });

  it('returns the screen for open_screen', async () => {
    const { deps } = makeDeps();
    const res = await handleLiveToolRequest(post({ name: 'open_screen', args: { screen: 'weather' }, lang: 'en', farmerTexts: [] }), deps);
    const body = await res.json();
    expect(body.status).toBe('done');
    expect(body.openScreen).toEqual({ screen: 'weather' });
    expect(body.proposal).toBeUndefined();
  });

  it('answers failed (timeout) when the tool takes too long', async () => {
    const hang: ToolRunner = {
      declarations: [],
      run: () => new Promise(() => {}),
      actions: () => ({ proposals: [], openScreens: [] }),
    };
    const { deps } = makeDeps({ createTools: () => hang, timeoutMs: 20 });
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'bn' }), deps);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'failed', response: { error: 'timeout' }, sources: [] });
  });

  it('never leaks an error from a tool or the facts', async () => {
    const { deps } = makeDeps({
      loadFacts: async () => {
        throw new Error('firestore token secret-abc');
      },
    });
    const res = await handleLiveToolRequest(
      post({ name: 'get_week_forecast', args: {}, lang: 'bn', location: { lat: 24.85, lon: 89.37 } }),
      deps
    );
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toMatch(/secret|firestore|443/);
    expect(JSON.parse(text).status).toBe('failed');
  });

  it('loads the farmer facts only for the tools that read them', async () => {
    expect(liveToolNeedsFacts({ name: 'get_my_season', location: null })).toBe(true);
    expect(liveToolNeedsFacts({ name: 'get_open_tasks', location: { lat: 1, lon: 1 } })).toBe(true);
    expect(liveToolNeedsFacts({ name: 'get_week_forecast', location: null })).toBe(true);
    expect(liveToolNeedsFacts({ name: 'get_week_forecast', location: { lat: 1, lon: 1 } })).toBe(false);
    for (const name of ['get_market_price', 'lookup_disease', 'open_screen', 'propose_log_cost', 'propose_add_reminder']) {
      expect(liveToolNeedsFacts({ name, location: null })).toBe(false);
    }
    const { deps, loadFacts } = makeDeps();
    await handleLiveToolRequest(post({ name: 'open_screen', args: { screen: 'weather' }, lang: 'en' }), deps);
    expect(loadFacts).not.toHaveBeenCalled();
    await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'en' }), deps);
    expect(loadFacts).toHaveBeenCalledWith('u1');
  });

  it('counts the facts inside the tool budget', async () => {
    const seen: number[] = [];
    const slowFacts = vi.fn(() => new Promise<any>(() => {}));
    const runner: ToolRunner = {
      declarations: [],
      run: () => new Promise(() => {}),
      actions: () => ({ proposals: [], openScreens: [] }),
    };
    const { deps } = makeDeps({
      loadFacts: slowFacts,
      createTools: (ctx) => {
        seen.push(Object.keys(ctx.facts).length);
        return runner;
      },
      timeoutMs: 400,
      factsTimeoutMs: 300,
    });
    const started = Date.now();
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'bn' }), deps);
    const took = Date.now() - started;
    expect(await res.json()).toMatchObject({ status: 'failed', response: { error: 'timeout' } });
    // Facts gave up at ~300 ms (no facts but the day), the tool got the rest: ~400 ms in all, not 700.
    expect(seen).toEqual([1]);
    expect(took).toBeLessThan(650);
  });

  it('caps calls per uid per day with a localized 429, and fails open when the counter is down', async () => {
    const countToolCall = vi.fn(async (_uid: string): Promise<number | null> => 151);
    const { deps, loadFacts } = makeDeps({ countToolCall });
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'bn' }), deps);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('daily_limit');
    expect(body.error).toMatch(/[ঀ-৿]/);
    expect(countToolCall).toHaveBeenCalledWith('u1');
    expect(loadFacts).not.toHaveBeenCalled();

    countToolCall.mockResolvedValueOnce(150);
    expect((await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'en' }), deps)).status).toBe(200);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    countToolCall.mockResolvedValueOnce(null);
    expect((await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'en' }), deps)).status).toBe(200);
    warn.mockRestore();
  });

  it('refuses a guest when the counter is down', async () => {
    const { deps, loadFacts } = makeDeps({
      authenticate: async () => ({ user: { uid: 'g1', isGuest: true } }),
      countToolCall: async () => null,
    });
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', args: {}, lang: 'bn' }), deps);
    expect(res.status).toBe(503);
    expect(loadFacts).not.toHaveBeenCalled();
  });

  it('limits calls per IP a minute', async () => {
    const { deps } = makeDeps({ clientIp: () => '203.0.113.77' });
    let last: Response | null = null;
    for (let i = 0; i < 61; i++) {
      last = await handleLiveToolRequest(post({ name: 'open_screen', args: { screen: 'weather' }, lang: 'en' }), deps);
    }
    expect(last!.status).toBe(429);
    expect((await last!.json()).code).toBe('rate_limited');
  });

  it('countLiveToolCall increments the uid counter for today', async () => {
    const adminFetch = vi.fn(async (_path: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ writeResults: [{ transformResults: [{ integerValue: '7' }] }] }), { status: 200 })
    );
    expect(await countLiveToolCall(adminFetch, 'u1', new Date('2026-12-01T10:00:00Z'))).toBe(7);
    const [path, init] = adminFetch.mock.calls[0];
    expect(path).toBe('/documents:commit');
    const write = JSON.parse(String(init?.body)).writes[0];
    expect(write.update.name).toMatch(/\/documents\/liveUsage\/u1_20261201$/);
    expect(write.updateTransforms[0]).toEqual({ fieldPath: 'toolCalls', increment: { integerValue: '1' } });
    const down = vi.fn(async (_path: string, _init?: RequestInit) => new Response('no', { status: 500 }));
    expect(await countLiveToolCall(down, 'u1')).toBeNull();
  });

  it('answers 500 without details when authentication itself throws', async () => {
    const { deps } = makeDeps({
      authenticate: async () => {
        throw new Error('jwks secret');
      },
    });
    const res = await handleLiveToolRequest(post({ name: 'get_my_season', lang: 'bn' }), deps);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/secret/);
  });
});
