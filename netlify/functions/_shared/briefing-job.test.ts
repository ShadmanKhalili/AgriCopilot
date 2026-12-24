import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The briefing model is another agent's pure module with its own tests; here it
// is replaced by small fakes so these tests pin the orchestration only.
vi.mock('./briefing-model.ts', () => {
  const briefing = (bf: any, lang: string, date: string, source: string, model?: string) => ({
    date,
    lang,
    headline: `${source}:${bf.facts.weather?.tempC ?? 'none'}:${bf.facts.price?.low ?? 'none'}`,
    lines: ['line'],
    source,
    ...(model ? { model } : {}),
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  return {
    BRIEFING_RESPONSE_SCHEMA: { type: 'OBJECT' },
    briefingFacts: (facts: any, opts: any) => ({ facts, lang: opts.lang }),
    ruleBriefing: (bf: any, lang: string, date: string) => briefing(bf, lang, date, 'rules'),
    briefingPrompt: (_bf: any, lang: string) => ({ system: `system-${lang}`, user: 'user' }),
    acceptAiBriefing: (raw: any, bf: any, lang: string, date: string, model: string) =>
      raw && raw.ok === true ? briefing(bf, lang, date, 'ai', model) : null,
    briefingPush: (b: any) => ({
      titleBn: 'আজকের খামার সারাংশ',
      titleEn: "Today's farm briefing",
      bodyBn: b.headline,
      bodyEn: b.headline,
      url: '/#home',
      tag: `briefing-${b.date}`,
    }),
    toFirestoreBriefing: (b: any) => ({ ...b, createdAt: new Date(b.createdAt) }),
    fromFirestoreBriefing: (d: any) =>
      d && typeof d.date === 'string' && typeof d.headline === 'string' && Array.isArray(d.lines) ? d : null,
  };
});

import {
  ACCOUNT_CHUNK,
  AI_TIMEOUT_MS,
  JOB_CONCURRENCY,
  JOB_HARD_LIMIT_MS,
  MAX_FARMERS_PER_DAY,
  MIN_PUSH_MS,
  SAVE_PUSH_RESERVE_MS,
  briefingAiDailyMax,
  briefingFields,
  briefingForRequest,
  briefingJobSummary,
  briefingLangFor,
  createAiReserver,
  findExistingBriefings,
  listPushFarmers,
  listStartFor,
  locationKey,
  markBriefingPushed,
  registeredAccountsFrom,
  runBriefingJob,
  saveBriefingIfAbsent,
  validateBriefingRequest,
  type BriefingJobDeps,
  type ExistingBriefing,
  type PushFarmer,
} from './briefing-job.ts';
import { firestoreDocumentName } from './service-account.ts';
import type { FarmerFacts } from './farmer-context.ts';

// 05:30 in Dhaka on 1 Dec 2026 is 23:30 UTC on 30 Nov.
const START = Date.parse('2026-11-30T23:30:00.000Z');
const TODAY = '2026-12-01';

/** A weather feed with a dry, calm current reading. */
const feed = (temp = 24) => ({
  current: { time: '2026-12-01T05:30', temperature_2m: temp, relative_humidity_2m: 70, wind_speed_10m: 5 },
  hourly: { time: ['2026-12-01T05:00', '2026-12-01T06:00'], precipitation_probability: [0, 5] },
  daily: { precipitation_probability_max: [5] },
  provider: 'Test Weather',
});

const bulletin = () => ({
  source: 'DAM',
  sourceUrl: 'https://example.test',
  fetchedAt: '2026-11-30T10:00:00.000Z',
  stale: false,
  bulletinDate: '2026-12-01',
  items: [{ name: 'পেঁয়াজ - দেশী', low: 30, high: 35, changePct: null, direction: 'flat' as const }],
  matched: [],
  missing: [],
  itemCount: 1,
});

const factsAt = (lat: number, lon: number, extra: Partial<FarmerFacts> = {}): FarmerFacts => ({
  today: TODAY,
  profile: { name: 'Rahim', location: { latitude: lat, longitude: lon }, mainCrop: 'onion' },
  ...extra,
});

const stored = (lang: 'bn' | 'en' = 'bn', headline = 'stored'): any => ({
  date: TODAY,
  lang,
  headline,
  lines: ['x'],
  source: 'ai',
  model: 'm',
  createdAt: '2026-11-30T23:31:00.000Z',
});

interface Harness {
  deps: BriefingJobDeps;
  clock: { ms: number };
  saved: Array<{ uid: string; briefing: any; timeoutMs: number }>;
  pushes: Array<{ uid: string; message: any; timeoutMs: number }>;
  marks: Array<{ uid: string; date: string }>;
  lookups: string[][];
  generateCalls: number;
  reserveCalls: number;
}

const harness = (farmers: PushFarmer[], over: Partial<BriefingJobDeps> = {}): Harness => {
  const h: Harness = {
    deps: null as any,
    clock: { ms: START },
    saved: [],
    pushes: [],
    marks: [],
    lookups: [],
    generateCalls: 0,
    reserveCalls: 0,
  };
  h.deps = {
    now: () => new Date(h.clock.ms),
    listFarmers: async () => farmers,
    existingBriefings: async () => new Map<string, ExistingBriefing>(),
    loadFacts: async () => factsAt(24.01, 89.02),
    fetchWeatherFeed: vi.fn(async () => feed()),
    getBulletin: vi.fn(async () => bulletin()),
    registeredAccounts: async (uids) => {
      h.lookups.push(uids);
      return new Map(uids.map((u) => [u, true] as const));
    },
    reserveAiBriefing: async () => {
      h.reserveCalls += 1;
      return true;
    },
    generate: async () => {
      h.generateCalls += 1;
      return { raw: { ok: true }, model: 'gemini-test' };
    },
    saveBriefing: async (uid, briefing, timeoutMs) => {
      h.saved.push({ uid, briefing, timeoutMs });
      return true;
    },
    sendPush: async (uid, message, timeoutMs) => {
      h.pushes.push({ uid, message, timeoutMs });
      return 1;
    },
    markPushed: async (uid, date) => {
      h.marks.push({ uid, date });
      return true;
    },
    ...over,
  };
  return h;
};

const farmersOf = (n: number, lang: 'bn' | 'en' | null = 'bn'): PushFarmer[] =>
  Array.from({ length: n }, (_, i) => ({ uid: `u${i}`, lang }));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('runBriefingJob', () => {
  it('makes, saves and pushes one AI briefing per registered farmer, for the Dhaka day, then marks it pushed', async () => {
    const h = harness(farmersOf(2));
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ date: TODAY, farmers: 2, existing: 0, made: 2, ai: 2, rules: 0, pushed: 2, unpushed: 0, notStarted: 0, failed: 0 });
    expect(h.saved.map((s) => s.uid).sort()).toEqual(['u0', 'u1']);
    const b = h.saved[0].briefing;
    expect(b).toMatchObject({ date: TODAY, lang: 'bn', source: 'ai', model: 'gemini-test' });
    // Weather and price reached the facts the briefing was built from.
    expect(b.headline).toBe('ai:24:30');
    // The push carries the briefing in its language, with the briefing's tag and Home url, and its owner.
    const msg = h.pushes.find((p) => p.uid === h.saved[0].uid)!.message;
    expect(msg).toMatchObject({ url: '/#home', tag: `briefing-${TODAY}`, briefingOwner: h.saved[0].uid });
    expect(msg.briefing.bn).toEqual(b);
    expect(h.marks.map((m) => m.uid).sort()).toEqual(['u0', 'u1']);
    expect(h.marks.every((m) => m.date === TODAY)).toBe(true);
  });

  it('attaches the other language too (rule text), each body from its own briefing', async () => {
    const h = harness([{ uid: 'u0', lang: 'en' }], {
      loadFacts: async () => factsAt(24, 89, { profile: { lang: 'bn', location: { latitude: 24, longitude: 89 }, mainCrop: 'onion' } }),
    });
    await runBriefingJob(h.deps);
    const msg = h.pushes[0].message;
    // The profile says Bangla: that is the saved (AI) one; English is the rule text for the English phone.
    expect(h.saved[0].briefing.lang).toBe('bn');
    expect(msg.briefing.bn).toEqual(h.saved[0].briefing);
    expect(msg.briefing.en).toMatchObject({ lang: 'en', source: 'rules', date: TODAY });
    expect(msg.bodyBn).toBe(msg.briefing.bn.headline);
    expect(msg.bodyEn).toBe(msg.briefing.en.headline);
    expect(msg.titleEn).toBe("Today's farm briefing");
  });

  it("judges the day by its highs: a 05:30 reading of 18 °C is briefed as the day's 34 °C", async () => {
    const dawn = {
      ...feed(18),
      daily: { time: [TODAY], precipitation_probability_max: [5], temperature_2m_max: [34], wind_speed_10m_max: [9] },
    };
    const h = harness(farmersOf(1), { fetchWeatherFeed: vi.fn(async () => dawn) });
    await runBriefingJob(h.deps);
    expect(h.saved[0].briefing.headline).toBe('ai:34:30');
  });

  it('skips farmers whose briefing for today is already pushed', async () => {
    const h = harness(farmersOf(3), {
      existingBriefings: async (uids, date) =>
        new Map(date === TODAY ? [[uids[1], { pushed: true, briefing: stored() }] as const] : []),
    });
    const r = await runBriefingJob(h.deps);
    expect(r.existing).toBe(1);
    expect(r.made).toBe(2);
    expect(h.saved.map((s) => s.uid).sort()).toEqual(['u0', 'u2']);
    expect(h.pushes.map((p) => p.uid)).not.toContain('u1');
  });

  it('pushes a saved-but-unpushed briefing again (first, no new save, no AI), then marks it', async () => {
    const h = harness(farmersOf(2), {
      existingBriefings: async () => new Map([['u1', { pushed: false, briefing: stored('bn', 'kept') }] as const]),
    });
    const r = await runBriefingJob(h.deps, { concurrency: 1 });
    expect(r).toMatchObject({ repushQueued: 1, repushed: 1, made: 1, pushed: 2, existing: 0 });
    expect(h.pushes[0].uid).toBe('u1');
    const msg = h.pushes[0].message;
    expect(msg.briefing.bn).toEqual(stored('bn', 'kept'));
    expect(msg.briefing.en).toMatchObject({ lang: 'en', source: 'rules' });
    expect(msg.briefingOwner).toBe('u1');
    expect(h.saved.map((s) => s.uid)).toEqual(['u0']);
    expect(h.generateCalls).toBe(1);
    expect(h.marks.map((m) => m.uid).sort()).toEqual(['u0', 'u1']);
    // Only the new farmer is looked up.
    expect(h.lookups).toEqual([['u0']]);
  });

  it('re-pushes only the stored one when the facts for the other language fail', async () => {
    const h = harness(farmersOf(1), {
      existingBriefings: async () => new Map([['u0', { pushed: false, briefing: stored('en') }] as const]),
      loadFacts: async () => Promise.reject(new Error('x')),
    });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ repushed: 1, failed: 0 });
    expect(h.pushes[0].message.briefing).toEqual({ en: stored('en') });
  });

  it('leaves a briefing unpushed (no mark) when no phone took the push, and a later pass tries again', async () => {
    const h = harness(farmersOf(1), { sendPush: async () => 0 });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 1, pushed: 0, unpushed: 1 });
    expect(h.marks).toEqual([]);
  });

  it('counts the push even when the mark fails', async () => {
    const h = harness(farmersOf(1), { markPushed: async () => Promise.reject(new Error('x')) });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 1, pushed: 1, unpushed: 0, failed: 0 });
  });

  it('does nothing when it cannot tell who already has one (next pass retries)', async () => {
    const h = harness(farmersOf(3), { existingBriefings: async () => null });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ aborted: true, made: 0, notStarted: 3 });
    expect(h.saved).toEqual([]);
    expect(h.generateCalls).toBe(0);
  });

  it('gives guests and unknown accounts the rule text and never calls or counts the AI', async () => {
    const h = harness(farmersOf(3), {
      registeredAccounts: async () => new Map([['u0', false]]), // u1, u2: no record
    });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 3, ai: 0, rules: 3 });
    expect(h.generateCalls).toBe(0);
    expect(h.reserveCalls).toBe(0);
    expect(h.saved.every((s) => s.briefing.source === 'rules')).toBe(true);
  });

  it('treats everyone as a guest when the account lookup fails', async () => {
    const h = harness(farmersOf(2), { registeredAccounts: async () => Promise.reject(new Error('403')) });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 2, ai: 0, rules: 2, failed: 0 });
    expect(h.generateCalls).toBe(0);
  });

  it(`looks accounts up ${ACCOUNT_CHUNK} at a time, only as the pass reaches them`, async () => {
    const h = harness(farmersOf(ACCOUNT_CHUNK + 20));
    let t = 0;
    h.deps.loadFacts = async () => {
      // Each farmer takes 0.15 s of the clock: about 130 are started in the budget.
      h.clock.ms = START + (t += 150);
      return factsAt(24, 89);
    };
    await runBriefingJob(h.deps, { concurrency: 1 });
    expect(h.lookups.map((l) => l.length)).toEqual([ACCOUNT_CHUNK, 20]);
    expect(h.lookups[1][0]).toBe(`u${ACCOUNT_CHUNK}`);
  });

  it('uses the rule text when the daily AI cap is reached, without calling the model', async () => {
    const h = harness(farmersOf(2), { reserveAiBriefing: async () => false });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 2, ai: 0, rules: 2, capped: 2 });
    expect(h.generateCalls).toBe(0);
  });

  it('counts the cap with the real reserver: the 501st AI briefing of the day falls back to rules', async () => {
    let count = 499;
    const commits: any[] = [];
    const adminFetch = async (path: string, init?: RequestInit) => {
      commits.push({ path, body: JSON.parse(String(init?.body)) });
      count += 1;
      return new Response(JSON.stringify({ writeResults: [{ transformResults: [{ integerValue: String(count) }] }] }));
    };
    const reserve = createAiReserver(adminFetch, 500);
    expect(await reserve(TODAY)).toBe(true); // 500
    expect(await reserve(TODAY)).toBe(false); // 501
    expect(await reserve(TODAY)).toBe(false); // remembered: no more writes today
    expect(commits).toHaveLength(2);
    expect(commits[0].path).toBe('/documents:commit');
    expect(commits[0].body.writes[0].update.name).toMatch(/\/documents\/briefing_usage\/2026-12-01$/);
    expect(commits[0].body.writes[0].updateTransforms[0]).toEqual({ fieldPath: 'aiBriefings', increment: { integerValue: '1' } });
  });

  it('fails closed when the AI counter cannot be reached, and never writes with a cap of 0', async () => {
    const failing = createAiReserver(async () => new Response('{}', { status: 500 }), 500);
    expect(await failing(TODAY)).toBe(false);
    const thrown = createAiReserver(async () => Promise.reject(new Error('down')), 500);
    expect(await thrown(TODAY)).toBe(false);
    const calls: string[] = [];
    const off = createAiReserver(async (p) => (calls.push(p), new Response('{}')), 0);
    expect(await off(TODAY)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('uses the rule text when the AI answer is refused or the model fails', async () => {
    let n = 0;
    const h = harness(farmersOf(2), {
      generate: async () => {
        n += 1;
        if (n === 1) return { raw: { headline: 'বানানো ৯৯ টাকা' }, model: 'gemini-test' };
        throw new Error('model_failed');
      },
    });
    const r = await runBriefingJob(h.deps, { concurrency: 1 });
    expect(r).toMatchObject({ made: 2, ai: 0, rules: 2, aiRefused: 2 });
    expect(h.saved.every((s) => s.briefing.source === 'rules')).toBe(true);
  });

  it('uses the rule text when AI is not configured', async () => {
    const h = harness(farmersOf(1), { generate: null });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ ai: 0, rules: 1 });
    expect(h.reserveCalls).toBe(0);
  });

  it('does not push when the save loses to another pass (or fails)', async () => {
    const h = harness(farmersOf(2), { saveBriefing: async (uid) => uid === 'u0' });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 1, saveConflicts: 1, pushed: 1 });
    expect(h.pushes.map((p) => p.uid)).toEqual(['u0']);
  });

  it('stops starting farmers when the time budget is used up and leaves them for the next pass', async () => {
    const h = harness(farmersOf(20));
    // Each farmer's facts take 4 s of the clock.
    h.deps.loadFacts = async () => {
      h.clock.ms += 4_000;
      return factsAt(24.01, 89.02);
    };
    const r = await runBriefingJob(h.deps, { concurrency: 1 });
    // 22 s budget, a farmer needs 3 s left to start: starts at 0, 4, 8, 12, 16 s; not at 20 s.
    expect(r.made).toBe(5);
    expect(r.notStarted).toBe(15);
    expect(r.made + r.notStarted).toBe(20);
    // The ones whose facts came at 16 s and 20 s: no time for a model call on top of the save and push.
    expect(r.aiSkippedForTime).toBe(2);
    expect(r.ai).toBe(3);
    expect(r.pushed).toBe(5);
  });

  it('skips the AI (rule text) when the model call would not leave time to save and push', async () => {
    const h = harness(farmersOf(1));
    h.deps.loadFacts = async () => {
      // Leaves 500 ms less than the model needs on top of the save-and-push reserve.
      h.clock.ms = START + JOB_HARD_LIMIT_MS - SAVE_PUSH_RESERVE_MS - (AI_TIMEOUT_MS + 500) + 500;
      return factsAt(24.01, 89.02);
    };
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 1, ai: 0, rules: 1, aiSkippedForTime: 1, pushed: 1 });
    expect(h.generateCalls).toBe(0);
    expect(h.reserveCalls).toBe(0);
  });

  it('bounds the save and the push by the time left before the hard limit', async () => {
    const h = harness(farmersOf(1), { generate: null });
    h.deps.loadFacts = async () => {
      h.clock.ms = START + JOB_HARD_LIMIT_MS - 4_000; // 4 s left
      return factsAt(24, 89);
    };
    await runBriefingJob(h.deps);
    expect(h.saved[0].timeoutMs).toBeLessThanOrEqual(4_000 - MIN_PUSH_MS);
    expect(h.pushes[0].timeoutMs).toBeLessThanOrEqual(4_000 - 500);
    expect(h.pushes[0].timeoutMs).toBeGreaterThan(0);
  });

  it('gives up on a save that hangs, and does not push it', async () => {
    const h = harness(farmersOf(1), { generate: null, saveBriefing: () => new Promise<boolean>(() => {}) });
    h.deps.loadFacts = async () => {
      h.clock.ms = START + JOB_HARD_LIMIT_MS - MIN_PUSH_MS - 400; // the save gets 400 ms
      return factsAt(24, 89);
    };
    const t0 = Date.now();
    const r = await runBriefingJob(h.deps);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(r).toMatchObject({ made: 0, saveConflicts: 1, pushed: 0 });
    expect(h.pushes).toEqual([]);
  });

  it('saves but does not start a push with too little time left (a later pass pushes it)', async () => {
    const h = harness(farmersOf(1), { generate: null });
    h.deps.saveBriefing = async (uid, briefing, timeoutMs) => {
      h.saved.push({ uid, briefing, timeoutMs });
      h.clock.ms = START + JOB_HARD_LIMIT_MS - MIN_PUSH_MS + 100;
      return true;
    };
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 1, pushed: 0, unpushed: 1 });
    expect(h.pushes).toEqual([]);
    expect(h.marks).toEqual([]);
  });

  it('fetches the weather once per 0.1° cell and the bulletin once per pass', async () => {
    const places: Record<string, [number, number]> = {
      u0: [24.01, 89.02],
      u1: [24.04, 89.04], // same 0.1° cell as u0
      u2: [23.71, 90.41],
      u3: [23.68, 90.36], // rounds to 23.7, 90.4 too
    };
    const h = harness(farmersOf(4), { loadFacts: async (uid) => factsAt(...places[uid]) });
    const r = await runBriefingJob(h.deps);
    expect(r.made).toBe(4);
    const weather = h.deps.fetchWeatherFeed as any;
    expect(weather).toHaveBeenCalledTimes(2);
    expect(weather.mock.calls.map((c: number[]) => c.join(',')).sort()).toEqual(['23.7,90.4', '24,89']);
    expect(h.deps.getBulletin).toHaveBeenCalledTimes(1);
  });

  it('builds without weather or price when the feeds fail, and without weather when there is no location', async () => {
    const h = harness(farmersOf(2), {
      loadFacts: async (uid) => (uid === 'u0' ? factsAt(24, 89) : { today: TODAY, profile: { name: 'X' } }),
      fetchWeatherFeed: vi.fn(async () => Promise.reject(new Error('weather_503'))),
      getBulletin: vi.fn(async () => Promise.reject(new Error('bulletin'))),
    });
    const r = await runBriefingJob(h.deps);
    expect(r.made).toBe(2);
    for (const s of h.saved) expect(s.briefing.headline).toBe('ai:none:none');
    expect(h.deps.fetchWeatherFeed).toHaveBeenCalledTimes(1);
  });

  it('counts a farmer whose facts throw as failed and carries on', async () => {
    const h = harness(farmersOf(3), {
      loadFacts: async (uid) => (uid === 'u1' ? Promise.reject(new Error('x')) : factsAt(24, 89)),
    });
    const r = await runBriefingJob(h.deps);
    expect(r).toMatchObject({ made: 2, failed: 1 });
  });

  it(`works ${JOB_CONCURRENCY} farmers at a time by default`, async () => {
    expect(JOB_CONCURRENCY).toBe(8);
    let active = 0;
    let peak = 0;
    const h = harness(farmersOf(20), {
      loadFacts: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
        return factsAt(24, 89);
      },
    });
    await runBriefingJob(h.deps);
    expect(peak).toBe(8);
  });

  it('caps the farmers per pass', async () => {
    const h = harness(farmersOf(MAX_FARMERS_PER_DAY + 5), {
      existingBriefings: async (uids) => new Map(uids.map((u) => [u, { pushed: true, briefing: null }] as const)),
    });
    const r = await runBriefingJob(h.deps);
    expect(r.farmers).toBe(MAX_FARMERS_PER_DAY);
  });

  it('writes in the profile language, else the subscription language, else Bangla', async () => {
    expect(briefingLangFor({ profile: { lang: 'en' } }, 'bn')).toBe('en');
    expect(briefingLangFor({ profile: {} }, 'en')).toBe('en');
    expect(briefingLangFor({}, null)).toBe('bn');
    const h = harness([{ uid: 'u0', lang: 'en' }]);
    await runBriefingJob(h.deps);
    expect(h.saved[0].briefing.lang).toBe('en');
    expect(h.pushes[0].message.briefing.en).toEqual(h.saved[0].briefing);
    expect(h.pushes[0].message.briefing.bn).toMatchObject({ lang: 'bn', source: 'rules' });
  });

  it('never logs a uid', async () => {
    const h = harness(farmersOf(2), { saveBriefing: async () => false });
    const r = await runBriefingJob(h.deps);
    const line = briefingJobSummary(r);
    const logged = [...(console.warn as any).mock.calls, ...(console.log as any).mock.calls].flat().join(' ') + line;
    expect(logged).not.toMatch(/\bu[01]\b/);
  });
});

describe('Firestore and account helpers', () => {
  const doc = (name: string, fields: Record<string, string>) => ({
    document: { name, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) },
  });

  it('lists distinct farmers from push_subscriptions, paged by document name, with the first language seen', async () => {
    const rows = [
      doc('p/push_subscriptions/a', { uid: 'u1', lang: 'en' }),
      doc('p/push_subscriptions/b', { uid: 'u1', lang: 'bn' }),
      doc('p/push_subscriptions/c', { uid: 'u2', lang: 'bn' }),
      doc('p/push_subscriptions/d', { uid: 'bad uid!' }),
      doc('p/push_subscriptions/e', { uid: 'u3' }),
    ];
    const queries: any[] = [];
    const adminFetch = async (_path: string, init?: RequestInit) => {
      const q = JSON.parse(String(init?.body)).structuredQuery;
      queries.push(q);
      const after = q.startAt?.values?.[0]?.referenceValue;
      const from = after ? rows.findIndex((r) => r.document.name === after) + 1 : 0;
      const page = rows.slice(from, from + q.limit);
      return new Response(JSON.stringify(page.length ? page : [{ readTime: 'x' }]));
    };
    const farmers = await listPushFarmers(adminFetch);
    expect(farmers).toEqual([
      { uid: 'u1', lang: 'en' },
      { uid: 'u2', lang: 'bn' },
      { uid: 'u3', lang: null },
    ]);
    expect(queries[0].from).toEqual([{ collectionId: 'push_subscriptions' }]);
    expect(queries[0].select.fields.map((f: any) => f.fieldPath)).toEqual(['uid', 'lang']);
  });

  it('pages through more subscriptions than one query returns, continuing after the last name', async () => {
    const rows = Array.from({ length: 650 }, (_, i) =>
      doc(`p/push_subscriptions/${String(i).padStart(4, '0')}`, { uid: `u${Math.floor(i / 2)}`, lang: 'bn' })
    );
    const queries: any[] = [];
    const adminFetch = async (_path: string, init?: RequestInit) => {
      const q = JSON.parse(String(init?.body)).structuredQuery;
      queries.push(q);
      const after = q.startAt?.values?.[0]?.referenceValue;
      const from = after ? rows.findIndex((r) => r.document.name === after) + 1 : 0;
      const page = rows.slice(from, from + q.limit);
      return new Response(JSON.stringify(page.length ? page : [{ readTime: 'x' }]));
    };
    const farmers = await listPushFarmers(adminFetch);
    expect(farmers).toHaveLength(325);
    expect(queries).toHaveLength(3);
    expect(queries[1].startAt.values[0].referenceValue).toBe('p/push_subscriptions/0299');
    expect(queries[0].orderBy).toEqual([{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }]);
  });

  it('starts at a different place each day and still reaches everyone', async () => {
    const names = ['0a_0', 'Bb_0', 'Mm_0', 'aa_0', 'zz_0'].map((id) => firestoreDocumentName(`push_subscriptions/${id}`));
    const rows = names.map((name) => doc(name, { uid: name.split('/').pop()!.split('_')[0], lang: 'bn' }));
    const adminFetch = async (_path: string, init?: RequestInit) => {
      const q = JSON.parse(String(init?.body)).structuredQuery;
      const from = q.startAt?.values?.[0]?.referenceValue;
      const to = q.endAt?.values?.[0]?.referenceValue;
      const page = rows.filter(
        ({ document: { name } }) => (!from || (q.startAt.before ? name >= from : name > from)) && (!to || name < to)
      );
      return new Response(JSON.stringify(page.slice(0, q.limit)));
    };
    const orders = new Set<string>();
    for (let d = 1; d <= 28; d += 1) {
      const farmers = await listPushFarmers(adminFetch, 1000, `2026-12-${String(d).padStart(2, '0')}`);
      expect(farmers.map((f) => f.uid).sort()).toEqual(['0a', 'Bb', 'Mm', 'aa', 'zz']);
      orders.add(farmers[0].uid);
    }
    expect(orders.size).toBeGreaterThan(2);
    expect(listStartFor('2026-12-24')).toBe(listStartFor('2026-12-24'));
  });

  it('stops listing at the farmer cap', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => doc(`p/s/${i}`, { uid: `u${i}`, lang: 'bn' }));
    const adminFetch = async () => new Response(JSON.stringify(rows));
    expect(await listPushFarmers(adminFetch, 3)).toHaveLength(3);
  });

  it('throws when the first subscription page fails', async () => {
    await expect(listPushFarmers(async () => new Response('{}', { status: 500 }))).rejects.toThrow();
  });

  it('finds existing briefings with batchGet, 100 names at a time, with their pushed state', async () => {
    const uids = Array.from({ length: 150 }, (_, i) => `u${i}`);
    const bodies: any[] = [];
    const adminFetch = async (path: string, init?: RequestInit) => {
      expect(path).toBe('/documents:batchGet');
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      return new Response(
        JSON.stringify(
          body.documents.map((name: string) => {
            if (name.endsWith('/users/u7/briefings/2026-12-01')) return { found: { name, fields: {} } };
            if (name.endsWith('/users/u8/briefings/2026-12-01')) return { found: { name, fields: { pushed: { booleanValue: false } } } };
            if (name.endsWith('/users/u9/briefings/2026-12-01')) return { found: { name, fields: { pushed: { booleanValue: true } } } };
            return { missing: name };
          })
        )
      );
    };
    const found = await findExistingBriefings(adminFetch, uids, TODAY);
    expect([...found!.keys()].sort()).toEqual(['u7', 'u8', 'u9']);
    // Saved before the field existed: treated as pushed (never pushed twice).
    expect(found!.get('u7')!.pushed).toBe(true);
    expect(found!.get('u8')!.pushed).toBe(false);
    expect(found!.get('u9')!.pushed).toBe(true);
    expect(bodies.map((b) => b.documents.length)).toEqual([100, 50]);
  });

  it('gives null (unknown) when a batchGet fails', async () => {
    expect(await findExistingBriefings(async () => new Response('{}', { status: 503 }), ['u1'], TODAY)).toBeNull();
  });

  it("tells registered accounts from guests with the API's own isGuestAccount rule", async () => {
    const records = new Map<string, any>([
      ['google', { localId: 'google', email: 'a@gmail.com', providerUserInfo: [{ providerId: 'google.com' }] }],
      ['phone', { localId: 'phone', phoneNumber: '+8801700000000', providerUserInfo: [{ providerId: 'phone' }] }],
      ['verified', { localId: 'verified', email: 'a@b.com', emailVerified: true, providerUserInfo: [{ providerId: 'password' }] }],
      ['unverified', { localId: 'unverified', email: 'a@b.com', emailVerified: false, providerUserInfo: [{ providerId: 'password' }] }],
      ['localguest', { localId: 'localguest', email: 'guest-1@agri.local', emailVerified: true }],
      ['anonymous', { localId: 'anonymous' }],
      ['disabled', { localId: 'disabled', email: 'a@gmail.com', providerUserInfo: [{ providerId: 'google.com' }], disabled: true }],
    ]);
    const asked: string[][] = [];
    const out = await registeredAccountsFrom(async (uids) => (asked.push(uids), records), [...records.keys(), 'missing']);
    expect(Object.fromEntries(out)).toEqual({
      google: true,
      phone: true,
      verified: true,
      unverified: false,
      localguest: false,
      anonymous: false,
      disabled: false,
      missing: false,
    });
    expect(asked).toHaveLength(1);
    await expect(registeredAccountsFrom(async () => Promise.reject(new Error('403')), ['x'])).rejects.toThrow();
  });

  it('saves only when the day has no briefing yet (exists=false precondition), as not pushed yet, within its time', async () => {
    const calls: any[] = [];
    const ok = async (path: string, init?: RequestInit) => (calls.push({ path, init }), new Response('{}'));
    const b: any = { date: TODAY, lang: 'bn', headline: 'h', lines: ['l'], source: 'rules', createdAt: '2026-12-01T00:00:00.000Z' };
    expect(await saveBriefingIfAbsent(ok, 'u1', b, 2_000)).toBe(true);
    expect(calls[0].path).toBe('/documents/users/u1/briefings/2026-12-01?currentDocument.exists=false');
    expect(calls[0].init.method).toBe('PATCH');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    const fields = JSON.parse(calls[0].init.body).fields;
    expect(fields.headline).toEqual({ stringValue: 'h' });
    expect(fields.createdAt).toEqual({ timestampValue: '2026-12-01T00:00:00.000Z' });
    expect(fields.pushed).toEqual({ booleanValue: false });
    expect(await saveBriefingIfAbsent(async () => new Response('{}', { status: 400 }), 'u1', b)).toBe(false);
    expect(await saveBriefingIfAbsent(async () => new Response('{}', { status: 409 }), 'u1', b)).toBe(false);
    expect(briefingFields(b).lines).toEqual({ arrayValue: { values: [{ stringValue: 'l' }] } });
    expect(briefingFields(b).pushed).toBeUndefined();
  });

  it('marks a briefing pushed: that one field, on an existing document only', async () => {
    const calls: any[] = [];
    const ok = async (path: string, init?: RequestInit) => (calls.push({ path, init }), new Response('{}'));
    expect(await markBriefingPushed(ok, 'u 1', TODAY, 1_000)).toBe(true);
    expect(calls[0].path).toBe('/documents/users/u%201/briefings/2026-12-01?updateMask.fieldPaths=pushed&currentDocument.exists=true');
    expect(calls[0].init.method).toBe('PATCH');
    expect(JSON.parse(calls[0].init.body)).toEqual({ fields: { pushed: { booleanValue: true } } });
    expect(await markBriefingPushed(async () => new Response('{}', { status: 404 }), 'u1', TODAY)).toBe(false);
    expect(await markBriefingPushed(async () => Promise.reject(new Error('x')), 'u1', TODAY)).toBe(false);
  });

  it('reads BRIEFING_AI_DAILY_MAX with a default of 500', () => {
    expect(briefingAiDailyMax(undefined)).toBe(500);
    expect(briefingAiDailyMax('')).toBe(500);
    expect(briefingAiDailyMax('abc')).toBe(500);
    expect(briefingAiDailyMax('-1')).toBe(500);
    expect(briefingAiDailyMax('0')).toBe(0);
    expect(briefingAiDailyMax('120')).toBe(120);
  });

  it('rounds locations to 0.1°', () => {
    expect(locationKey(24.04, 89.04)).toBe('24.0,89.0');
    expect(locationKey(23.68, 90.36)).toBe('23.7,90.4');
    expect(locationKey(-0.04, 0)).toBe('0.0,0.0');
  });
});

describe('POST /api/briefing core', () => {
  const NOW = Date.parse('2026-12-01T03:00:00.000Z');

  it('checks the body: language, location, size; a bad today reading is ignored', () => {
    expect(validateBriefingRequest('{"lang":"bn"}', NOW)).toEqual({ ok: true, value: { lang: 'bn', location: null, today: null } });
    expect(validateBriefingRequest('{"lang":"fr"}', NOW).ok).toBe(false);
    expect(validateBriefingRequest('nope', NOW).ok).toBe(false);
    expect(validateBriefingRequest('[]', NOW).ok).toBe(false);
    expect(validateBriefingRequest('{"lang":"en","location":{"lat":"x","lon":1}}', NOW).ok).toBe(false);
    expect(validateBriefingRequest('{"lang":"en","location":{"lat":95,"lon":1}}', NOW).ok).toBe(false);
    const big = JSON.stringify({ lang: 'bn', pad: 'x'.repeat(5000) });
    expect(validateBriefingRequest(big, NOW)).toEqual({ ok: false, error: 'Request is too large.' });
    const loc = validateBriefingRequest('{"lang":"en","location":{"lat":24.0123,"lon":89.0456}}', NOW);
    expect(loc.ok && loc.value.location).toEqual({ lat: 24.01, lon: 89.05 });
    const old = { readingAt: new Date(NOW - 2 * 3600_000).toISOString(), temp: 20 };
    const r1 = validateBriefingRequest(JSON.stringify({ lang: 'bn', today: old }), NOW);
    expect(r1.ok && r1.value.today).toBeNull();
    const fresh = { readingAt: new Date(NOW - 60_000).toISOString(), temp: 20, rainChanceToday: 80 };
    const r2 = validateBriefingRequest(JSON.stringify({ lang: 'bn', today: fresh }), NOW);
    expect(r2.ok && r2.value.today).toMatchObject({ temp: 20, rainChanceToday: 80 });
  });

  const endpointDeps = (over: Record<string, unknown> = {}) => ({
    now: () => new Date(NOW),
    readStored: vi.fn(async () => null),
    loadFacts: vi.fn(async () => factsAt(24.01, 89.02)),
    fetchWeatherFeed: vi.fn(async () => feed(18)),
    getBulletin: vi.fn(async () => bulletin()),
    ...over,
  });

  it("returns today's stored briefing when it is in the asked language", async () => {
    const stored: any = { date: TODAY, lang: 'bn', headline: 'stored', lines: ['x'], source: 'ai', model: 'm', createdAt: 'c' };
    const deps = endpointDeps({ readStored: vi.fn(async () => stored) });
    const out = await briefingForRequest(deps as any, 'u1', { lang: 'bn', location: null, today: null });
    expect(out).toEqual({ briefing: stored, stored: true });
    expect(deps.readStored).toHaveBeenCalledWith('u1', TODAY);
    expect(deps.loadFacts).not.toHaveBeenCalled();
  });

  it('builds a rule briefing now (not stored) when the stored one is in the other language or missing', async () => {
    const stored: any = { date: TODAY, lang: 'bn', headline: 'stored', lines: ['x'], source: 'ai', createdAt: 'c' };
    const deps = endpointDeps({ readStored: vi.fn(async () => stored) });
    const out = await briefingForRequest(deps as any, 'u1', { lang: 'en', location: null, today: null });
    expect(out.stored).toBe(false);
    expect(out.briefing).toMatchObject({ source: 'rules', lang: 'en', date: TODAY, headline: 'rules:18:30' });
    // The profile location, rounded like the assistant does it.
    expect(deps.fetchWeatherFeed).toHaveBeenCalledWith(24.01, 89.02);
  });

  it("uses the phone's own reading instead of the feed, and the request location over the profile", async () => {
    const deps = endpointDeps();
    const reading = { readingAt: new Date(NOW - 60_000).toISOString(), temp: 31 };
    const out = await briefingForRequest(deps as any, 'u1', { lang: 'bn', location: { lat: 23.7, lon: 90.4 }, today: reading });
    expect(out.briefing.headline).toBe('rules:31:30');
    expect(deps.fetchWeatherFeed).not.toHaveBeenCalled();
    const deps2 = endpointDeps();
    await briefingForRequest(deps2 as any, 'u1', { lang: 'bn', location: { lat: 23.7, lon: 90.4 }, today: null });
    expect(deps2.fetchWeatherFeed).toHaveBeenCalledWith(23.7, 90.4);
  });

  it('still answers when the facts, the weather and the bulletin all fail', async () => {
    const deps = endpointDeps({
      readStored: vi.fn(async () => Promise.reject(new Error('x'))),
      loadFacts: vi.fn(async () => Promise.reject(new Error('x'))),
      fetchWeatherFeed: vi.fn(async () => Promise.reject(new Error('x'))),
      getBulletin: vi.fn(async () => Promise.reject(new Error('x'))),
    });
    const out = await briefingForRequest(deps as any, 'u1', { lang: 'bn', location: { lat: 23.7, lon: 90.4 }, today: null });
    expect(out).toMatchObject({ stored: false, briefing: { source: 'rules', headline: 'rules:none:none' } });
  });
});

describe('firestore.rules for the briefing', () => {
  const rules = readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const block = (header: string) => {
    const at = rules.indexOf(header);
    expect(at, header).toBeGreaterThan(-1);
    return rules.slice(at, rules.indexOf('\n    }', at) + 6);
  };

  it('lets the owner get and list their briefings and nobody write them', () => {
    const b = block('match /users/{userId}/briefings/{day} {');
    expect(b).toContain('allow get, list: if isOwner(userId);');
    expect(b).toContain('allow create, update, delete: if false;');
    expect(b).not.toMatch(/allow (read|write)\b/);
  });

  it('keeps briefing_usage server-only', () => {
    expect(block('match /briefing_usage/{date} {')).toContain('allow read, write: if false;');
  });

  it('has balanced braces', () => {
    expect(rules.split('{').length).toBe(rules.split('}').length);
  });
});
