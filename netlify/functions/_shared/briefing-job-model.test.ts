import { describe, expect, it, vi } from 'vitest';
import { briefingForRequest, findExistingBriefings, runBriefingJob, saveBriefingIfAbsent, type BriefingJobDeps } from './briefing-job.ts';
import { isBriefing } from './briefing-model.ts';
import { pushPayload } from './push-send.ts';

/**
 * The job and the endpoint core with the REAL briefing model (briefing-job.test.ts
 * fakes it to pin the orchestration). Checks the pieces fit: a guest's rule
 * briefing is a valid Briefing in Bangla, it is saved and pushed with the
 * briefing attached, and the stored copy is served back unchanged.
 */

const START = Date.parse('2026-11-30T23:30:00.000Z'); // 05:30 Dhaka, 1 Dec
const TODAY = '2026-12-01';

const rainyFeed = {
  current: { time: '2026-12-01T05:30', temperature_2m: 24, relative_humidity_2m: 90, wind_speed_10m: 6 },
  hourly: { time: ['2026-12-01T05:00', '2026-12-01T06:00'], precipitation_probability: [60, 90] },
  daily: { precipitation_probability_max: [90] },
};

describe('briefing job with the real model', () => {
  it("makes a guest's Bangla rule briefing, saves it, and pushes it attached", async () => {
    const saved: any[] = [];
    const pushed: any[] = [];
    const deps: BriefingJobDeps = {
      now: () => new Date(START),
      listFarmers: async () => [{ uid: 'g1', lang: 'bn' }],
      existingBriefings: async () => new Map(),
      loadFacts: async () => ({ today: TODAY, profile: { location: { latitude: 24, longitude: 89 } } }),
      fetchWeatherFeed: async () => rainyFeed,
      getBulletin: async () => Promise.reject(new Error('down')),
      registeredAccounts: async () => new Map([['g1', false]]),
      reserveAiBriefing: vi.fn(async () => true),
      generate: vi.fn(async () => ({ raw: '{}', model: 'm' })),
      saveBriefing: async (_uid, b) => (saved.push(b), true),
      sendPush: async (_uid, m) => (pushed.push(m), 1),
      markPushed: async () => true,
    };
    const r = await runBriefingJob(deps);
    expect(r).toMatchObject({ made: 1, rules: 1, ai: 0, pushed: 1 });
    expect(deps.generate).not.toHaveBeenCalled();
    const b = saved[0];
    expect(isBriefing(b)).toBe(true);
    expect(b).toMatchObject({ date: TODAY, lang: 'bn', source: 'rules' });
    // Rain is likely: the headline says not to spray, in Bangla.
    expect(b.headline).toMatch(/স্প্রে/);
    expect(pushed[0]).toMatchObject({ url: '/#home', tag: `briefing-${TODAY}` });
    const payload = JSON.parse(pushPayload(pushed[0], 'bn'));
    expect(payload.briefing).toEqual(b);
    expect(payload.briefingOwner).toBe('g1');
    // An English phone of the same farmer gets a valid English briefing and body.
    const en = JSON.parse(pushPayload(pushed[0], 'en'));
    expect(isBriefing(en.briefing)).toBe(true);
    expect(en.briefing).toMatchObject({ lang: 'en', source: 'rules', date: TODAY });
    // Its body is the English headline (no Bangla letters).
    expect(en.body.length).toBeGreaterThan(0);
    expect(en.body).not.toMatch(/[ঀ-৿]/);
  });

  it('a saved briefing reads back from Firestore as the same Briefing, not pushed yet, and is re-pushed', async () => {
    const docs = new Map<string, any>();
    const adminFetch = async (path: string, init?: RequestInit) => {
      if (path === '/documents:batchGet') {
        const names: string[] = JSON.parse(String(init?.body)).documents;
        return new Response(
          JSON.stringify(names.map((name) => (docs.has(name.replace(/^.*\/documents/, '')) ? { found: { name, fields: docs.get(name.replace(/^.*\/documents/, '')) } } : { missing: name })))
        );
      }
      docs.set(path.replace(/^\/documents/, '').replace(/\?.*$/, ''), JSON.parse(String(init?.body)).fields);
      return new Response('{}');
    };
    const saved: any[] = [];
    const first: BriefingJobDeps = {
      now: () => new Date(START),
      listFarmers: async () => [{ uid: 'g1', lang: 'bn' }],
      existingBriefings: (uids, date) => findExistingBriefings(adminFetch, uids, date),
      loadFacts: async () => ({ today: TODAY, profile: { location: { latitude: 24, longitude: 89 } } }),
      fetchWeatherFeed: async () => rainyFeed,
      getBulletin: async () => Promise.reject(new Error('down')),
      registeredAccounts: async () => new Map(),
      reserveAiBriefing: async () => false,
      generate: null,
      saveBriefing: async (uid, b, ms) => (saved.push(b), saveBriefingIfAbsent(adminFetch, uid, b, ms)),
      sendPush: async () => 0, // no phone answered
      markPushed: async () => true,
    };
    expect(await runBriefingJob(first)).toMatchObject({ made: 1, unpushed: 1 });
    const pushed: any[] = [];
    const second = { ...first, sendPush: async (_u: string, m: any) => (pushed.push(m), 1) };
    expect(await runBriefingJob(second)).toMatchObject({ made: 0, repushQueued: 1, repushed: 1 });
    expect(pushed[0].briefing.bn).toEqual(saved[0]);
  });

  it('falls back to the rule text when the AI answer invents a number', async () => {
    const saved: any[] = [];
    const deps: BriefingJobDeps = {
      now: () => new Date(START),
      listFarmers: async () => [{ uid: 'r1', lang: 'bn' }],
      existingBriefings: async () => new Map(),
      loadFacts: async () => ({ today: TODAY, profile: { location: { latitude: 24, longitude: 89 } } }),
      fetchWeatherFeed: async () => rainyFeed,
      getBulletin: async () => Promise.reject(new Error('down')),
      registeredAccounts: async (uids) => new Map(uids.map((u) => [u, true] as const)),
      reserveAiBriefing: async () => true,
      generate: async () => ({
        raw: JSON.stringify({ headline: 'আজ স্প্রে করবেন না।', lines: ['৯৯৯ টাকা লাভ হবে।'] }),
        model: 'gemini-test',
      }),
      saveBriefing: async (_uid, b) => (saved.push(b), true),
      sendPush: async () => 1,
      markPushed: async () => true,
    };
    const r = await runBriefingJob(deps);
    expect(r).toMatchObject({ made: 1, rules: 1, aiRefused: 1 });
    expect(saved[0].source).toBe('rules');
  });

  it('the endpoint core serves a fresh rule briefing as a valid Briefing', async () => {
    const out = await briefingForRequest(
      {
        now: () => new Date(START),
        readStored: async () => null,
        loadFacts: async () => ({ today: TODAY }),
        fetchWeatherFeed: async () => rainyFeed,
        getBulletin: async () => Promise.reject(new Error('down')),
      },
      'u1',
      { lang: 'en', location: { lat: 24, lon: 89 }, today: null }
    );
    expect(out.stored).toBe(false);
    expect(isBriefing(out.briefing)).toBe(true);
    expect(out.briefing).toMatchObject({ lang: 'en', source: 'rules', date: TODAY });
  });
});
