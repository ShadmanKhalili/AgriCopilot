import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Identity Toolkit lookup the morning briefing uses to tell guests from
 * registered farmers: its own token (scope identitytoolkit), cached apart
 * from the Firestore token, and 100 uids per call.
 */

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACCOUNT = {
  client_email: 'job@example-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  project_id: 'example-project',
};

const scopeOf = (body: unknown): string => {
  const assertion = new URLSearchParams(String(body)).get('assertion') ?? '';
  return JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString('utf8')).scope;
};

let calls: Array<{ url: string; init: any }>;

beforeEach(() => {
  vi.resetModules();
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(ACCOUNT);
  delete process.env.FIREBASE_PROJECT_ID;
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      calls.push({ url, init });
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: `token-for-${scopeOf(init.body).split('/').pop()}`, expires_in: 3600 }));
      }
      if (url.includes('accounts:lookup')) {
        const ids: string[] = JSON.parse(init.body).localId;
        // Only even-numbered uids have an account.
        return new Response(JSON.stringify({ users: ids.filter((id) => Number(id.slice(1)) % 2 === 0).map((localId) => ({ localId })) }));
      }
      return new Response('{}');
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
});

describe('lookupAuthAccounts', () => {
  it('looks uids up 100 at a time with an identitytoolkit token of its own', async () => {
    const { lookupAuthAccounts } = await import('./service-account.ts');
    const uids = Array.from({ length: 150 }, (_, i) => `u${i}`);
    const found = await lookupAuthAccounts([...uids, 'u0']);
    expect(found.size).toBe(75);
    expect(found.get('u2')).toEqual({ localId: 'u2' });
    expect(found.has('u1')).toBe(false);

    const lookups = calls.filter((c) => c.url.includes('accounts:lookup'));
    expect(lookups.map((c) => c.url)).toEqual([
      'https://identitytoolkit.googleapis.com/v1/projects/example-project/accounts:lookup',
      'https://identitytoolkit.googleapis.com/v1/projects/example-project/accounts:lookup',
    ]);
    expect(lookups.map((c) => JSON.parse(c.init.body).localId.length)).toEqual([100, 50]);
    expect(lookups[0].init.headers.Authorization).toBe('Bearer token-for-identitytoolkit');
    const tokens = calls.filter((c) => c.url === 'https://oauth2.googleapis.com/token');
    expect(tokens.map((c) => scopeOf(c.init.body))).toEqual(['https://www.googleapis.com/auth/identitytoolkit']);
  });

  it('keeps the Firestore token on its own scope, each cached separately', async () => {
    const { adminFetch, lookupAuthAccounts } = await import('./service-account.ts');
    await adminFetch('/documents/x');
    await lookupAuthAccounts(['u2']);
    await adminFetch('/documents/y');
    await lookupAuthAccounts(['u4']);
    const tokens = calls.filter((c) => c.url === 'https://oauth2.googleapis.com/token');
    expect(tokens.map((c) => scopeOf(c.init.body))).toEqual([
      'https://www.googleapis.com/auth/datastore',
      'https://www.googleapis.com/auth/identitytoolkit',
    ]);
    const firestore = calls.filter((c) => c.url.startsWith('https://firestore.googleapis.com/'));
    expect(firestore.every((c) => c.init.headers.Authorization === 'Bearer token-for-datastore')).toBe(true);
  });

  it('throws when the lookup is refused (the job then treats everyone as a guest)', async () => {
    (globalThis.fetch as any).mockImplementation(async (url: string) =>
      url.includes('accounts:lookup')
        ? new Response('{}', { status: 403 })
        : new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }))
    );
    const { lookupAuthAccounts } = await import('./service-account.ts');
    await expect(lookupAuthAccounts(['u2'])).rejects.toThrow(/accounts_lookup_403/);
    expect((await lookupAuthAccounts([])).size).toBe(0);
  });
});
