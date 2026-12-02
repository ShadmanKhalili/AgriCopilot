import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESUME_CONNECT_TIMEOUT_MS, RESUME_TOKEN_TIMEOUT_MS } from './liveSession';
import { canRetryWithoutTools, createToolsFallback } from './liveToolsFallback';

type Client = { id: string };
type Session = { id: string; close: ReturnType<typeof vi.fn> };

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const setup = (over: Partial<Parameters<typeof createToolsFallback<Client, Session>>[0]> = {}) => {
  const session: Session = { id: 's2', close: vi.fn() };
  const deps = {
    toolsOn: true,
    isCurrent: vi.fn(() => true),
    closeOld: vi.fn(),
    getFreshClient: vi.fn(async () => ({ id: 'c2' })),
    connect: vi.fn(async (_client: Client) => session),
    onConnected: vi.fn(),
    onFailed: vi.fn(),
    ...over,
  };
  const fallback = createToolsFallback<Client, Session>(deps);
  return { fallback, deps, session };
};

describe('canRetryWithoutTools', () => {
  it('retries once, only while tools are on, the socket opened and the server has said nothing', () => {
    expect(canRetryWithoutTools({ toolsOn: true, retried: false, opened: true, serverSpoke: false })).toBe(true);
    expect(canRetryWithoutTools({ toolsOn: false, retried: false, opened: true, serverSpoke: false })).toBe(false);
    expect(canRetryWithoutTools({ toolsOn: true, retried: true, opened: true, serverSpoke: false })).toBe(false);
    expect(canRetryWithoutTools({ toolsOn: true, retried: false, opened: true, serverSpoke: true })).toBe(false);
  });

  it('never retries a failure before the socket opened (a network error is not a refusal)', () => {
    expect(canRetryWithoutTools({ toolsOn: true, retried: false, opened: false, serverSpoke: false })).toBe(false);
  });
});

describe('createToolsFallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes over a drop after the socket opened and before any server message, and connects again with a new token', async () => {
    const { fallback, deps, session } = setup();
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(true);
    await flush();
    expect(deps.closeOld).toHaveBeenCalledTimes(1);
    expect(deps.getFreshClient).toHaveBeenCalledTimes(1);
    expect(deps.connect).toHaveBeenCalledWith({ id: 'c2' });
    expect(deps.onConnected).toHaveBeenCalledWith(session);
    expect(deps.onFailed).not.toHaveBeenCalled();
    expect(fallback.getState()).toMatchObject({ retried: true, toolsOn: false, opened: true, inFlight: false });
  });

  it('does not retry a drop before the socket opened (offline, DNS, a blocked WebSocket)', async () => {
    const { fallback, deps } = setup();
    expect(fallback.handleDrop()).toBe(false);
    await flush();
    expect(deps.closeOld).not.toHaveBeenCalled();
    expect(deps.getFreshClient).not.toHaveBeenCalled();
    expect(deps.connect).not.toHaveBeenCalled();
    expect(fallback.getState()).toMatchObject({ retried: false, opened: false });
  });

  it('retries after the socket opened even when the farmer is about to see an error (a refusal)', async () => {
    const { fallback, deps } = setup();
    fallback.markOpened();
    // onerror then onclose of the same socket: the first starts the retry, the second belongs to the retry's try.
    expect(fallback.handleDrop()).toBe(true);
    await flush();
    expect(deps.getFreshClient).toHaveBeenCalledTimes(1);
  });

  it('does not retry once the server has sent a message (the config was accepted)', () => {
    const { fallback, deps } = setup();
    fallback.markOpened();
    fallback.markServerMessage();
    expect(fallback.handleDrop()).toBe(false);
    expect(deps.getFreshClient).not.toHaveBeenCalled();
  });

  it('does not retry when the token had no tools anyway', () => {
    const { fallback, deps } = setup({ toolsOn: false });
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(false);
    expect(deps.getFreshClient).not.toHaveBeenCalled();
  });

  it('follows the token: setToolsOn(false) switches the retry off', () => {
    const { fallback, deps } = setup();
    fallback.markOpened();
    fallback.setToolsOn(false);
    expect(fallback.handleDrop()).toBe(false);
    expect(deps.closeOld).not.toHaveBeenCalled();
  });

  it('a new token (the model fallback) starts a new attempt: the earlier socket opening does not count', () => {
    const { fallback, deps } = setup();
    fallback.markOpened();
    fallback.setToolsOn(true);
    expect(fallback.handleDrop()).toBe(false);
    expect(deps.getFreshClient).not.toHaveBeenCalled();
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(true);
  });

  it('retries only once: after a working retry a later drop is left to the reconnector', async () => {
    const { fallback } = setup();
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(true);
    await flush();
    expect(fallback.handleDrop()).toBe(false);
  });

  it('does nothing when the session already ended', () => {
    const { fallback, deps } = setup({ isCurrent: vi.fn(() => false) });
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(false);
    expect(deps.getFreshClient).not.toHaveBeenCalled();
  });

  it('fails the retry when its own socket drops before it opens', async () => {
    let release: (s: Session) => void = () => {};
    const { fallback, deps } = setup({
      connect: vi.fn(() => new Promise<Session>((resolve) => (release = resolve))),
    });
    fallback.markOpened();
    expect(fallback.handleDrop()).toBe(true);
    await flush();
    expect(deps.connect).toHaveBeenCalledTimes(1);
    // onerror then onclose of the retry's socket: both are taken, the try fails once.
    expect(fallback.handleDrop()).toBe(true);
    expect(fallback.handleDrop()).toBe(true);
    await flush();
    expect(deps.onFailed).toHaveBeenCalledTimes(1);
    expect(deps.onConnected).not.toHaveBeenCalled();
    // The socket that opens after the try was given up is closed, not used.
    const late: Session = { id: 'late', close: vi.fn() };
    release(late);
    await flush();
    expect(late.close).toHaveBeenCalled();
  });

  it('fails the retry when the token takes too long', async () => {
    const { fallback, deps } = setup({ getFreshClient: vi.fn(() => new Promise<Client>(() => {})) });
    fallback.markOpened();
    fallback.handleDrop();
    await flush();
    vi.advanceTimersByTime(RESUME_TOKEN_TIMEOUT_MS + 1);
    await flush();
    expect(deps.connect).not.toHaveBeenCalled();
    expect(deps.onFailed).toHaveBeenCalledTimes(1);
  });

  it('fails the retry when the socket never opens (the SDK never rejects)', async () => {
    const { fallback, deps } = setup({ connect: vi.fn(() => new Promise<Session>(() => {})) });
    fallback.markOpened();
    fallback.handleDrop();
    await flush();
    vi.advanceTimersByTime(RESUME_CONNECT_TIMEOUT_MS + 1);
    await flush();
    expect(deps.onFailed).toHaveBeenCalledTimes(1);
  });

  it('passes a token error (for example the daily limit) to onFailed', async () => {
    const limit = Object.assign(new Error('limit'), { status: 429 });
    const { fallback, deps } = setup({ getFreshClient: vi.fn(async () => Promise.reject(limit)) });
    fallback.markOpened();
    fallback.handleDrop();
    await flush();
    expect(deps.onFailed).toHaveBeenCalledWith(limit);
  });

  it('closes a retry that opened after the farmer stopped the session', async () => {
    let current = true;
    const { fallback, deps, session } = setup({ isCurrent: vi.fn(() => current) });
    fallback.markOpened();
    fallback.handleDrop();
    current = false;
    await flush();
    expect(deps.onConnected).not.toHaveBeenCalled();
    expect(deps.onFailed).not.toHaveBeenCalled();
    expect(session.close).not.toHaveBeenCalled(); // never connected: the token step stopped it
  });
});
