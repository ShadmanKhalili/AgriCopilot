import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  ensureAiSession: vi.fn(),
  getAppCheckHeader: vi.fn(),
  getOrCreateMainThread: vi.fn(),
  appendMessage: vi.fn(),
  recordFarmerInteractionEvent: vi.fn(),
}));

vi.mock('../firebase', () => ({ ensureAiSession: m.ensureAiSession, getAppCheckHeader: m.getAppCheckHeader }));
vi.mock('./assistantThreads', () => ({ getOrCreateMainThread: m.getOrCreateMainThread, appendMessage: m.appendMessage }));
vi.mock('../utils/farmerProfiler', () => ({ recordFarmerInteractionEvent: m.recordFarmerInteractionEvent }));

import {
  LIVE_SUMMARY_MAX_BYTES,
  appendLiveAssistantMessage,
  buildLiveSummaryRequest,
  checkGivenSummary,
  fetchLiveSummary,
  liveSummaryChatText,
  liveTimelineEvent,
  parseLiveSummaryResponse,
  requestLiveSummary,
  resetLiveSummaryGuard,
  ruleLiveSummary,
  saveLiveSummary,
  summaryActions,
  summaryTurns,
  type LiveSummaryRequest,
} from './liveSummary';
import { cleanToolCalls } from '../../netlify/functions/_shared/assistant-memory-model';
import {
  actionLabel as serverActionLabel,
  ruleLiveSummary as serverRuleLiveSummary,
} from '../../netlify/functions/_shared/live-summary';
import { actionLabel } from './liveSummary';

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const turns = [
  { role: 'model', text: 'নমস্কার, ক্যামেরায় দেখান।' },
  { role: 'user', text: 'আমার আলুর পাতায় দাগ পড়েছে' },
  { role: 'model', text: 'পাতায় ধূসর দাগ দেখা যাচ্ছে। এটি নাড়ি পচা হতে পারে।' },
  { role: 'user', text: '৩ দিন পর আবার দেখতে মনে করিয়ে দিও' },
];
const actions = [{ name: 'propose_add_reminder', status: 'done' }];

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetLiveSummaryGuard();
  m.ensureAiSession.mockReset().mockResolvedValue('id-token');
  m.getAppCheckHeader.mockReset().mockResolvedValue({});
  m.getOrCreateMainThread.mockReset().mockResolvedValue('main');
  m.appendMessage.mockReset().mockResolvedValue('msg1');
  m.recordFarmerInteractionEvent.mockReset().mockResolvedValue({});
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('summaryTurns', () => {
  it('maps model to assistant, tidies, drops empties and joins the pieces of one speaker', () => {
    expect(
      summaryTurns([
        { role: 'user', text: 'আলুর' },
        { role: 'user', text: '  পাতায়\n দাগ ' },
        { role: 'model', text: '' },
        { role: 'model', text: 'দেখছি' },
        { role: 'assistant', text: 'ঠিক আছে' },
      ]),
    ).toEqual([
      { role: 'user', text: 'আলুর পাতায় দাগ' },
      { role: 'assistant', text: 'দেখছি ঠিক আছে' },
    ]);
  });

  it('cuts a turn to 1000 characters', () => {
    expect(summaryTurns([{ role: 'user', text: 'a'.repeat(1500) }])[0].text.length).toBe(1000);
  });

  it('keeps the first 8 and the last 32 of more than 40 turns', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'model', text: `t${i}` }));
    const out = summaryTurns(many);
    expect(out).toHaveLength(40);
    expect(out[0].text).toBe('t0');
    expect(out[7].text).toBe('t7');
    expect(out[8].text).toBe('t28');
    expect(out[39].text).toBe('t59');
  });

  it('copes with bad input', () => {
    expect(summaryTurns(null)).toEqual([]);
    expect(summaryTurns([null, { role: 'user' }, { role: 'user', text: 4 }] as any)).toEqual([]);
  });
});

describe('summaryActions', () => {
  it('keeps the statuses and names the server accepts', () => {
    expect(
      summaryActions([
        { name: 'propose_log_cost', status: 'done' },
        { name: 'propose_log_sale', status: 'confirmed' },
        { name: 'propose_add_reminder', status: 'declined' },
        { name: 'propose_remember_fact', status: 'failed' },
        { name: 'propose_log_cost', status: 'proposed' },
        { name: 'bad name', status: 'done' },
        { name: 'propose_x', status: 'weird' },
        { name: '', status: 'done' },
      ]),
    ).toEqual([
      { name: 'propose_log_cost', status: 'done' },
      { name: 'propose_log_sale', status: 'done' },
      { name: 'propose_add_reminder', status: 'declined' },
      { name: 'propose_remember_fact', status: 'failed' },
      { name: 'propose_log_cost', status: 'proposed' },
    ]);
  });

  it('keeps at most the latest 10', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ name: `a${i}`, status: 'done' }));
    const out = summaryActions(many);
    expect(out).toHaveLength(10);
    expect(out[0].name).toBe('a4');
  });
});

describe('buildLiveSummaryRequest', () => {
  it('builds the body the server expects', () => {
    expect(buildLiveSummaryRequest({ lang: 'bn', kind: 'video', turns, actions })).toEqual({
      lang: 'bn',
      kind: 'video',
      turns: [
        { role: 'assistant', text: 'নমস্কার, ক্যামেরায় দেখান।' },
        { role: 'user', text: 'আমার আলুর পাতায় দাগ পড়েছে' },
        { role: 'assistant', text: 'পাতায় ধূসর দাগ দেখা যাচ্ছে। এটি নাড়ি পচা হতে পারে।' },
        { role: 'user', text: '৩ দিন পর আবার দেখতে মনে করিয়ে দিও' },
      ],
      actions: [{ name: 'propose_add_reminder', status: 'done' }],
    });
  });

  it('is null when the farmer said nothing', () => {
    expect(buildLiveSummaryRequest({ lang: 'bn', kind: 'video', turns: [{ role: 'model', text: 'নমস্কার' }], actions })).toBeNull();
    expect(buildLiveSummaryRequest({ lang: 'bn', kind: 'voice', turns: [], actions })).toBeNull();
    expect(buildLiveSummaryRequest({ lang: 'bn', kind: 'voice', turns: [{ role: 'user', text: '   ' }], actions })).toBeNull();
  });

  it('defaults an unknown language to Bangla and an unknown kind to video', () => {
    const req = buildLiveSummaryRequest({ lang: 'fr', kind: 'x', turns })!;
    expect(req.lang).toBe('bn');
    expect(req.kind).toBe('video');
    expect(req.actions).toEqual([]);
  });

  it('keeps a long Bangla transcript under the server limit, with the first question and the end still in it', () => {
    const long = Array.from({ length: 80 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'model',
      text: `${i === 0 ? 'প্রথম প্রশ্ন ' : i === 79 ? 'শেষ কথা ' : ''}${'ধানের পাতায় দাগ '.repeat(80)}`,
    }));
    const req = buildLiveSummaryRequest({ lang: 'bn', kind: 'video', turns: long, actions })!;
    expect(bytes(req)).toBeLessThanOrEqual(22 * 1024);
    expect(bytes(req)).toBeLessThan(LIVE_SUMMARY_MAX_BYTES);
    expect(req.turns.length).toBeLessThanOrEqual(40);
    expect(req.turns.some((t) => t.role === 'user')).toBe(true);
    expect(req.turns[0].text.startsWith('প্রথম প্রশ্ন')).toBe(true);
    expect(req.turns[req.turns.length - 1].text.startsWith('শেষ কথা')).toBe(true);
    expect(req.turns.every((t) => t.text.length <= 1000 && t.text.length > 0)).toBe(true);
  });
});

describe('ruleLiveSummary', () => {
  const base: LiveSummaryRequest = buildLiveSummaryRequest({ lang: 'bn', kind: 'video', turns, actions })!;

  it('says what was asked, what the assistant said, and what was saved', () => {
    const text = ruleLiveSummary(base);
    expect(text).toContain('আপনি জানতে চেয়েছিলেন: আমার আলুর পাতায় দাগ পড়েছে।');
    expect(text).toContain('কৃষি সাথী বলেছে: পাতায় ধূসর দাগ দেখা যাচ্ছে।');
    expect(text).toContain('সেভ হয়েছে: রিমাইন্ডার।');
    expect(text.length).toBeLessThanOrEqual(400);
  });

  it('never calls an offered card saved', () => {
    const text = ruleLiveSummary({ ...base, actions: [{ name: 'propose_log_cost', status: 'proposed' }] });
    expect(text).toContain('সেভের প্রস্তাব দেওয়া হয়েছে: খরচ।');
    expect(text).not.toContain('সেভ হয়েছে');
  });

  it('says it for each status in a fixed order, a label once', () => {
    const text = ruleLiveSummary({
      ...base,
      actions: [
        { name: 'propose_log_cost', status: 'failed' },
        { name: 'propose_log_sale', status: 'done' },
        { name: 'propose_log_sale', status: 'done' },
        { name: 'propose_add_reminder', status: 'declined' },
      ],
    });
    expect(text.indexOf('সেভ হয়েছে: বিক্রি।')).toBeGreaterThan(-1);
    expect(text.indexOf('সেভ হয়েছে: বিক্রি।')).toBeLessThan(text.indexOf('আপনি সেভ করেননি: রিমাইন্ডার।'));
    expect(text.indexOf('আপনি সেভ করেননি')).toBeLessThan(text.indexOf('সেভ করা যায়নি: খরচ।'));
  });

  it('is in English for an English farmer and stays within 400 characters for a long chat', () => {
    const en = ruleLiveSummary({
      lang: 'en',
      turns: [
        { role: 'user', text: 'Why are my potato leaves spotted?' },
        { role: 'assistant', text: 'It may be late blight. Keep the leaves dry.' },
      ],
      actions: [],
    });
    expect(en).toBe('You asked: Why are my potato leaves spotted. Krishi Sathi said: It may be late blight.');
    const long = ruleLiveSummary({
      lang: 'bn',
      turns: [
        { role: 'user', text: 'ধানের পাতায় দাগ '.repeat(60) },
        { role: 'assistant', text: 'পাতার দাগ '.repeat(60) },
      ],
      actions: [{ name: 'propose_log_cost', status: 'done' }],
    });
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long).toContain('সেভ হয়েছে: খরচ।');
  });
});

describe('the copy of the server rule summary', () => {
  // src/services/liveSummary.ts keeps its own copy for when the request fails; the two must give the same text.
  const long = (word: string, n: number) => Array.from({ length: n }, () => word).join(' ');
  const cases: { lang: 'bn' | 'en'; turns: { role: 'user' | 'assistant'; text: string }[]; actions: { name: string; status: any }[] }[] = [
    { lang: 'bn', turns: [{ role: 'user', text: 'আমার আলুর পাতায় দাগ পড়েছে' }, { role: 'assistant', text: 'পাতায় ধূসর দাগ দেখা যাচ্ছে। এটি নাড়ি পচা হতে পারে।' }], actions: [] },
    { lang: 'bn', turns: [{ role: 'user', text: 'সার কিনলাম' }], actions: [{ name: 'propose_log_cost', status: 'done' }, { name: 'propose_add_reminder', status: 'proposed' }, { name: 'open_screen', status: 'failed' }] },
    { lang: 'en', turns: [{ role: 'user', text: 'Why are my potato leaves spotted?' }, { role: 'assistant', text: 'It may be late blight. Keep the leaves dry.' }], actions: [{ name: 'propose_log_sale', status: 'declined' }] },
    { lang: 'bn', turns: [{ role: 'user', text: long('ধানের পাতায় দাগ', 70) }, { role: 'assistant', text: long('পাতার দাগ', 70) }], actions: [{ name: 'propose_log_cost', status: 'done' }] },
    { lang: 'bn', turns: [{ role: 'assistant', text: 'নমস্কার' }, { role: 'user', text: '৯০০ টাকা' }], actions: [] },
  ];

  it('gives the same text as the server for the same chat', () => {
    for (const c of cases) {
      expect(ruleLiveSummary(c)).toBe(serverRuleLiveSummary(c));
    }
  });

  it('names the actions the same way', () => {
    for (const name of ['propose_add_reminder', 'log_cost', 'propose_log_sale', 'propose_set_sowing_date', 'propose_remember_fact', 'open_screen', '']) {
      expect(actionLabel(name, 'bn')).toBe(serverActionLabel(name, 'bn'));
      expect(actionLabel(name, 'en')).toBe(serverActionLabel(name, 'en'));
    }
  });
});

describe('parseLiveSummaryResponse', () => {
  it('accepts an AI or a rules summary', () => {
    expect(parseLiveSummaryResponse({ summary: ' আলুর রোগ নিয়ে জানতে চেয়েছিলেন। ', source: 'ai' })).toEqual({
      summary: 'আলুর রোগ নিয়ে জানতে চেয়েছিলেন।',
      source: 'ai',
    });
    expect(parseLiveSummaryResponse({ summary: 'x', source: 'rules' })?.source).toBe('rules');
  });

  it('refuses anything not shaped like an answer', () => {
    for (const bad of [null, 'x', {}, { summary: '', source: 'ai' }, { summary: 'a', source: 'other' }, { summary: 5, source: 'ai' }, { summary: 'a'.repeat(401), source: 'ai' }]) {
      expect(parseLiveSummaryResponse(bad)).toBeNull();
    }
  });

  it('refuses an AI text that says something was saved when no card was saved', () => {
    const claim = { summary: 'আপনার খরচ সেভ হয়েছে।', source: 'ai' };
    expect(parseLiveSummaryResponse(claim, [{ name: 'propose_log_cost', status: 'proposed' }])).toBeNull();
    expect(parseLiveSummaryResponse(claim, [])).toBeNull();
    expect(parseLiveSummaryResponse({ summary: 'Your cost has been saved.', source: 'ai' }, [])).toBeNull();
    // The farmer did tap yes: the sentence is true.
    expect(parseLiveSummaryResponse(claim, [{ name: 'propose_log_cost', status: 'done' }])?.summary).toBe('আপনার খরচ সেভ হয়েছে।');
    // A sentence that says nothing was saved is fine.
    expect(parseLiveSummaryResponse({ summary: 'কিছু সেভ হয়নি।', source: 'ai' }, [])?.summary).toBe('কিছু সেভ হয়নি।');
  });

  it('keeps the rule summary of the server as it is (it says "offered" for a card nobody tapped)', () => {
    const rules = { summary: 'সেভের প্রস্তাব দেওয়া হয়েছে: খরচ।', source: 'rules' };
    expect(parseLiveSummaryResponse(rules, [{ name: 'propose_log_cost', status: 'proposed' }])).not.toBeNull();
  });
});

describe('the words saved in the conversation and the timeline', () => {
  it('prefixes the line by kind and language', () => {
    expect(liveSummaryChatText('video', 'bn', 'আলু')).toBe('লাইভ ভিডিও: আলু');
    expect(liveSummaryChatText('voice', 'bn', 'আলু')).toBe('লাইভ কল: আলু');
    expect(liveSummaryChatText('video', 'en', 'Potato')).toBe('Live video: Potato');
    expect(liveSummaryChatText('voice', 'en', 'Potato')).toBe('Live call: Potato');
  });

  it('builds a timeline event that lists only what the farmer saved', () => {
    const event = liveTimelineEvent({
      kind: 'video',
      lang: 'bn',
      summary: 'সারাংশ',
      actions: [
        { name: 'propose_log_cost', status: 'done' },
        { name: 'propose_add_reminder', status: 'proposed' },
      ],
    });
    expect(event.title).toBe('লাইভ ভিডিও পরামর্শ');
    expect(event.summary).toBe('সারাংশ');
    expect(event.keyFacts).toEqual(['পদ্ধতি: লাইভ ভিডিও [AI-generated, unverified]', 'সেভ হয়েছে: খরচ [Farmer-confirmed]']);
  });
});

describe('fetchLiveSummary', () => {
  const request = buildLiveSummaryRequest({ lang: 'bn', kind: 'video', turns, actions })!;

  it('posts the request with the ID token and returns the summary', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'আলুর দাগ নিয়ে কথা হয়েছে।', source: 'ai' }));
    const result = await fetchLiveSummary(request);
    expect(result).toEqual({ summary: 'আলুর দাগ নিয়ে কথা হয়েছে।', source: 'ai' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/live-summary');
    expect(init.headers.Authorization).toBe('Bearer id-token');
    expect(JSON.parse(init.body)).toEqual(request);
  });

  it('is null on the daily limit, no capacity, a safety block, a bad answer or no network', async () => {
    for (const status of [400, 413, 429, 500, 503]) {
      fetchMock.mockResolvedValue(json({ error: 'x', code: 'daily_capacity' }, status));
      expect(await fetchLiveSummary(request)).toBeNull();
    }
    fetchMock.mockResolvedValue(json({ nope: true }));
    expect(await fetchLiveSummary(request)).toBeNull();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await fetchLiveSummary(request)).toBeNull();
    m.ensureAiSession.mockRejectedValue(new Error('no session'));
    expect(await fetchLiveSummary(request)).toBeNull();
  });

  it('does not call when the phone is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(await fetchLiveSummary(request)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('requestLiveSummary', () => {
  const request = buildLiveSummaryRequest({ lang: 'bn', kind: 'voice', turns, actions })!;

  it('says "blocked" for the safety refusal (400, SAFETY_BLOCK) and for nothing else', async () => {
    fetchMock.mockResolvedValue(json({ error: 'blocked', code: 'SAFETY_BLOCK' }, 400));
    expect(await requestLiveSummary(request)).toEqual({ result: null, blocked: true });
    fetchMock.mockResolvedValue(json({ error: 'x', code: 'daily_capacity' }, 503));
    expect(await requestLiveSummary(request)).toEqual({ result: null, blocked: false });
    fetchMock.mockResolvedValue(json({ error: 'x' }, 400));
    expect(await requestLiveSummary(request)).toEqual({ result: null, blocked: false });
    fetchMock.mockResolvedValue(new Response('<html>', { status: 400 }));
    expect(await requestLiveSummary(request)).toEqual({ result: null, blocked: false });
  });
});

describe('checkGivenSummary', () => {
  const said = [
    { role: 'user' as const, text: '৩ দিন পর আবার দেখতে মনে করিয়ে দিও' },
    { role: 'assistant' as const, text: 'পাতায় দাগ দেখা যাচ্ছে, ১২০০ টাকার ওষুধ লাগতে পারে' },
  ];

  it('keeps a tidy text whose numbers all come from the chat', () => {
    expect(checkGivenSummary('  আলুর পাতায় দাগ। ৩ দিন পর মনে করানো হবে। ', said)).toBe('আলুর পাতায় দাগ। ৩ দিন পর মনে করানো হবে।');
    // Bangla and Arabic digits are the same number; a thousands comma is ignored.
    expect(checkGivenSummary('ওষুধে 1,200 টাকা লাগতে পারে', said)).toBe('ওষুধে 1,200 টাকা লাগতে পারে');
  });

  it('refuses a number the chat never said', () => {
    expect(checkGivenSummary('ওষুধে ১৫০০ টাকা লাগবে', said)).toBeNull();
    expect(checkGivenSummary('সেশন ৪৫ সেকেন্ডের ছিল', said)).toBeNull();
  });

  it('refuses a text that says something was saved when no card was saved', () => {
    expect(checkGivenSummary('আপনার খরচ সেভ হয়েছে।', said, [{ name: 'propose_log_cost', status: 'proposed' }])).toBeNull();
    expect(checkGivenSummary('আপনার খরচ সেভ হয়েছে।', said, [{ name: 'propose_log_cost', status: 'done' }])).toBe('আপনার খরচ সেভ হয়েছে।');
  });

  it('is null for nothing, and cuts a long text to 400 characters', () => {
    expect(checkGivenSummary('   ', said)).toBeNull();
    expect(checkGivenSummary(undefined, said)).toBeNull();
    const cut = checkGivenSummary('আলুর পাতা '.repeat(100), said)!;
    expect(cut.length).toBeLessThanOrEqual(400);
    expect(cut.endsWith('…')).toBe(true);
  });
});

describe('appendLiveAssistantMessage', () => {
  it('appends an assistant message with channel live and the tool calls', async () => {
    const ok = await appendLiveAssistantMessage('u1', 'bn', { text: '  ✓ সেভ হয়েছে: সার খরচ ৳৯০০ ', toolCalls: [{ name: 'propose_log_cost', status: 'done' }] });
    expect(ok).toBe(true);
    expect(m.getOrCreateMainThread).toHaveBeenCalledWith('u1', 'bn');
    expect(m.appendMessage).toHaveBeenCalledWith('u1', 'main', {
      role: 'assistant',
      text: '✓ সেভ হয়েছে: সার খরচ ৳৯০০',
      channel: 'live',
      toolCalls: [{ name: 'propose_log_cost', status: 'done' }],
    });
  });

  it('leaves toolCalls out when there are none', async () => {
    await appendLiveAssistantMessage('u1', 'bn', { text: 'x' });
    expect(m.appendMessage.mock.calls[0][2]).not.toHaveProperty('toolCalls');
  });

  it('is false, not an error, when there is no account, no text, or the write fails', async () => {
    expect(await appendLiveAssistantMessage(null, 'bn', { text: 'x' })).toBe(false);
    expect(await appendLiveAssistantMessage('u1', 'bn', { text: '   ' })).toBe(false);
    m.appendMessage.mockRejectedValue(new Error('permission-denied'));
    expect(await appendLiveAssistantMessage('u1', 'bn', { text: 'x' })).toBe(false);
    m.getOrCreateMainThread.mockRejectedValue(new Error('thread_id_invalid'));
    expect(await appendLiveAssistantMessage('u1', 'bn', { text: 'x' })).toBe(false);
  });
});

describe('saveLiveSummary', () => {
  const input = { uid: 'u1', lang: 'bn' as const, kind: 'video' as const, turns, actions };

  it('saves the server summary to the conversation and the timeline', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'আলুর পাতার দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।', source: 'ai' }));
    const result = await saveLiveSummary(input);
    expect(result).toEqual({
      summary: 'আলুর পাতার দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।',
      source: 'ai',
      chat: true,
      timeline: true,
    });
    expect(m.appendMessage).toHaveBeenCalledWith('u1', 'main', {
      role: 'assistant',
      text: 'লাইভ ভিডিও: আলুর পাতার দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।',
      channel: 'live',
      toolCalls: [{ name: 'propose_add_reminder', status: 'done' }],
    });
    expect(cleanToolCalls(m.appendMessage.mock.calls[0][2].toolCalls)).toHaveLength(1);
    expect(m.recordFarmerInteractionEvent).toHaveBeenCalledTimes(1);
    expect(m.recordFarmerInteractionEvent.mock.calls[0][0]).toMatchObject({
      userId: 'u1',
      eventType: 'voice_consultation',
      title: 'লাইভ ভিডিও পরামর্শ',
      summary: 'আলুর পাতার দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।',
      origin: 'ai_unverified',
      evidenceStatus: 'AI-generated, unverified',
    });
  });

  it('builds the rule summary itself when the request fails', async () => {
    fetchMock.mockResolvedValue(json({ error: 'limit' }, 429));
    const result = await saveLiveSummary(input);
    expect(result?.source).toBe('rules');
    expect(result?.chat).toBe(true);
    const text = m.appendMessage.mock.calls[0][2].text as string;
    expect(text.startsWith('লাইভ ভিডিও: আপনি জানতে চেয়েছিলেন: আমার আলুর পাতায় দাগ পড়েছে।')).toBe(true);
    expect(text).toContain('সেভ হয়েছে: রিমাইন্ডার।');
    expect(m.recordFarmerInteractionEvent).toHaveBeenCalledTimes(1);
  });

  it('uses "লাইভ কল" for a voice call', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'সারাংশ', source: 'ai' }));
    await saveLiveSummary({ ...input, kind: 'voice' });
    expect(m.appendMessage.mock.calls[0][2].text).toBe('লাইভ কল: সারাংশ');
    expect(m.recordFarmerInteractionEvent.mock.calls[0][0].title).toBe('লাইভ ভয়েস কল');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).kind).toBe('voice');
  });

  it('skips the timeline when the screen records its own event', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'সারাংশ', source: 'ai' }));
    const result = await saveLiveSummary({ ...input, timeline: false });
    expect(result?.timeline).toBe(false);
    expect(m.recordFarmerInteractionEvent).not.toHaveBeenCalled();
    expect(m.appendMessage).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a farmer turn (no request, no charge, no write)', async () => {
    expect(await saveLiveSummary({ ...input, turns: [{ role: 'model', text: 'নমস্কার' }] })).toBeNull();
    expect(await saveLiveSummary({ ...input, turns: [] })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.appendMessage).not.toHaveBeenCalled();
    expect(m.recordFarmerInteractionEvent).not.toHaveBeenCalled();
  });

  it('does nothing without an account', async () => {
    expect(await saveLiveSummary({ ...input, uid: null })).toBeNull();
    expect(await saveLiveSummary({ ...input, uid: '' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves the same session once, even if it is handed over twice', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'সারাংশ', source: 'ai' }));
    expect(await saveLiveSummary(input)).not.toBeNull();
    expect(await saveLiveSummary(input)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.appendMessage).toHaveBeenCalledTimes(1);
    // Another session is saved.
    expect(await saveLiveSummary({ ...input, turns: [...turns, { role: 'user', text: 'আরেকটা কথা' }] })).not.toBeNull();
  });

  it('a failing chat write does not stop the timeline, and a failing timeline does not stop the chat', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'সারাংশ', source: 'ai' }));
    m.appendMessage.mockRejectedValue(new Error('denied'));
    const a = await saveLiveSummary(input);
    expect(a).toMatchObject({ chat: false, timeline: true });

    resetLiveSummaryGuard();
    m.appendMessage.mockResolvedValue('m');
    m.recordFarmerInteractionEvent.mockRejectedValue(new Error('denied'));
    const b = await saveLiveSummary(input);
    expect(b).toMatchObject({ chat: true, timeline: false });
  });

  describe("with the screen's own summary (the video dossier): one AI call per session", () => {
    const video = { ...input, kind: 'video' as const, timeline: false };

    it('uses that text and never asks the server', async () => {
      const result = await saveLiveSummary({ ...video, summary: 'আলুর পাতায় দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(result).toMatchObject({ summary: 'আলুর পাতায় দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।', source: 'ai', chat: true });
      expect(m.appendMessage).toHaveBeenCalledWith('u1', 'main', {
        role: 'assistant',
        text: 'লাইভ ভিডিও: আলুর পাতায় দাগ নিয়ে কথা হয়েছে। ৩ দিন পর মনে করানো হবে।',
        channel: 'live',
        toolCalls: [{ name: 'propose_add_reminder', status: 'done' }],
      });
      expect(m.recordFarmerInteractionEvent).not.toHaveBeenCalled();
    });

    it('endpoint: false with no text is the local rule summary, no request', async () => {
      const result = await saveLiveSummary({ ...video, endpoint: false });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(result?.source).toBe('rules');
      expect(m.appendMessage.mock.calls[0][2].text.startsWith('লাইভ ভিডিও: আপনি জানতে চেয়েছিলেন:')).toBe(true);
    });

    it('a text that is not fit (a number the chat never said) falls back to the rule summary, still no request', async () => {
      const result = await saveLiveSummary({ ...video, summary: 'ওষুধে ৯৯৯ টাকা লাগবে', endpoint: false });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(result?.source).toBe('rules');
      expect(m.appendMessage.mock.calls[0][2].text).not.toContain('৯৯৯');
    });

    it('an empty text is not sent to the server either', async () => {
      const result = await saveLiveSummary({ ...video, summary: '  ' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(result?.source).toBe('rules');
    });

    it('the voice call (no summary, no endpoint flag) still asks the server', async () => {
      fetchMock.mockResolvedValue(json({ summary: 'সারাংশ', source: 'ai' }));
      await saveLiveSummary({ ...input, kind: 'voice' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('after a safety block from the server', () => {
    const blocked = () => fetchMock.mockResolvedValue(json({ error: 'blocked', code: 'SAFETY_BLOCK' }, 400));

    it('does not quote the farmer or the assistant: only the fixed wording about the actions', async () => {
      blocked();
      const result = await saveLiveSummary({ ...input, kind: 'voice' });
      expect(result?.source).toBe('rules');
      const text = m.appendMessage.mock.calls[0][2].text as string;
      expect(text).toBe('লাইভ কল: সেভ হয়েছে: রিমাইন্ডার।');
      expect(text).not.toContain('আলু');
      expect(text).not.toContain('আপনি জানতে চেয়েছিলেন');
      expect(m.recordFarmerInteractionEvent.mock.calls[0][0].summary).toBe('সেভ হয়েছে: রিমাইন্ডার।');
    });

    it('saves nothing when there were no actions either', async () => {
      blocked();
      expect(await saveLiveSummary({ ...input, kind: 'voice', actions: [] })).toBeNull();
      expect(m.appendMessage).not.toHaveBeenCalled();
      expect(m.recordFarmerInteractionEvent).not.toHaveBeenCalled();
    });

    it('any other failure still builds the full rule summary from the chat', async () => {
      fetchMock.mockResolvedValue(json({ error: 'limit' }, 429));
      await saveLiveSummary({ ...input, kind: 'voice' });
      expect(m.appendMessage.mock.calls[0][2].text).toContain('আমার আলুর পাতায় দাগ পড়েছে');
    });
  });

  it('never throws, whatever it is given', async () => {
    await expect(saveLiveSummary(undefined as any)).resolves.toBeNull();
    await expect(saveLiveSummary({ uid: 'u1', lang: 'bn', kind: 'video', turns: 'oops' } as any)).resolves.toBeNull();
    fetchMock.mockRejectedValue(new Error('x'));
    m.getOrCreateMainThread.mockRejectedValue(new Error('x'));
    m.recordFarmerInteractionEvent.mockRejectedValue(new Error('x'));
    await expect(saveLiveSummary(input)).resolves.toMatchObject({ source: 'rules', chat: false, timeline: false });
  });
});
