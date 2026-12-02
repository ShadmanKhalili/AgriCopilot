import { describe, expect, it } from 'vitest';
import {
  LIVE_TOOL_ARGS_MAX_BYTES,
  LIVE_TOOL_BODY_MAX_BYTES,
  MAX_LIVE_TOOL_CALLS,
  TOOL_UNAVAILABLE_RESPONSE,
  buildLiveToolRequest,
  failedToolResponse,
  isToolMessage,
  parseLiveToolResponse,
  planToolCalls,
  readCancelledIds,
  readToolCalls,
  recentFarmerTexts,
  requestPosition,
  tidyText,
  toFunctionResponses,
} from './liveToolCalls';

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

const cost = (over: Record<string, unknown> = {}) => ({
  id: 'abc123',
  kind: 'log_cost',
  seasonId: 's1',
  crop: 'potato',
  category: 'fertilizer',
  amount: 900,
  date: '2026-11-29',
  ...over,
});

describe('readToolCalls', () => {
  it('reads the calls of message.toolCall.functionCalls', () => {
    const calls = readToolCalls({
      toolCall: {
        functionCalls: [
          { id: 'c1', name: 'get_today_farm_actions', args: { crop: 'potato' } },
          { id: 'c2', name: 'propose_add_reminder', args: { title: 'দেখা', inDays: 3 } },
        ],
      },
    });
    expect(calls).toEqual([
      { id: 'c1', name: 'get_today_farm_actions', args: { crop: 'potato' } },
      { id: 'c2', name: 'propose_add_reminder', args: { title: 'দেখা', inDays: 3 } },
    ]);
  });

  it('gives {} for missing or non-object args, and keeps a call without an id', () => {
    const calls = readToolCalls({ toolCall: { functionCalls: [{ name: 'get_open_tasks' }, { id: 'x', name: 'get_my_money', args: [1] }] } });
    expect(calls).toEqual([
      { id: '', name: 'get_open_tasks', args: {} },
      { id: 'x', name: 'get_my_money', args: {} },
    ]);
  });

  it('drops calls with no usable name and repeated ids', () => {
    const calls = readToolCalls({
      toolCall: {
        functionCalls: [
          { id: 'a', name: '' },
          { id: 'b', name: 'has space' },
          { id: 'c', name: 5 },
          null,
          'x',
          { id: 'd', name: 'get_open_tasks' },
          { id: 'd', name: 'get_open_tasks' },
        ],
      },
    });
    expect(calls.map((c) => c.id)).toEqual(['d']);
  });

  it('is empty for anything that is not a tool message', () => {
    expect(readToolCalls(null)).toEqual([]);
    expect(readToolCalls(undefined)).toEqual([]);
    expect(readToolCalls('toolCall')).toEqual([]);
    expect(readToolCalls({})).toEqual([]);
    expect(readToolCalls({ serverContent: { turnComplete: true } })).toEqual([]);
    expect(readToolCalls({ toolCall: { functionCalls: 'nope' } })).toEqual([]);
    expect(readToolCalls({ toolCall: {} })).toEqual([]);
  });
});

describe('readCancelledIds / isToolMessage', () => {
  it('reads message.toolCallCancellation.ids', () => {
    expect(readCancelledIds({ toolCallCancellation: { ids: ['c1', 'c2'] } })).toEqual(['c1', 'c2']);
  });

  it('keeps only non-empty strings and ignores other messages', () => {
    expect(readCancelledIds({ toolCallCancellation: { ids: ['c1', 5, '', null] } })).toEqual(['c1']);
    expect(readCancelledIds({ toolCallCancellation: {} })).toEqual([]);
    expect(readCancelledIds({ toolCall: { functionCalls: [] } })).toEqual([]);
    expect(readCancelledIds(null)).toEqual([]);
  });

  it('knows a tool message even when it is empty, and nothing else', () => {
    expect(isToolMessage({ toolCall: { functionCalls: [{ id: '1', name: 'x' }] } })).toBe(true);
    expect(isToolMessage({ toolCall: {} })).toBe(true);
    expect(isToolMessage({ toolCallCancellation: { ids: [] } })).toBe(true);
    expect(isToolMessage({ serverContent: { modelTurn: { parts: [] } } })).toBe(false);
    expect(isToolMessage(null)).toBe(false);
    expect(isToolMessage('x')).toBe(false);
  });
});

describe('planToolCalls', () => {
  const calls = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: 'get_open_tasks', args: {} }));

  it('caps a session at 20 calls', () => {
    expect(MAX_LIVE_TOOL_CALLS).toBe(20);
    const first = planToolCalls(calls(5), 0);
    expect(first.run).toHaveLength(5);
    expect(first.rejected).toHaveLength(0);
    expect(first.used).toBe(5);

    const second = planToolCalls(calls(5), 18);
    expect(second.run).toHaveLength(2);
    expect(second.rejected.map((c) => c.id)).toEqual(['c2', 'c3', 'c4']);
    expect(second.used).toBe(20);

    const third = planToolCalls(calls(2), 20);
    expect(third.run).toHaveLength(0);
    expect(third.rejected).toHaveLength(2);
    expect(third.used).toBe(20);
  });

  it('treats a bad count as zero', () => {
    expect(planToolCalls(calls(1), Number.NaN).run).toHaveLength(1);
    expect(planToolCalls(calls(1), -4).used).toBe(1);
  });
});

describe('recentFarmerTexts', () => {
  const u = (text: string) => ({ role: 'user', text });
  const m = (text: string) => ({ role: 'model', text });

  it('joins the pieces of one utterance (live transcription comes in small chunks)', () => {
    expect(recentFarmerTexts([u('আজ'), u('৯০০ টাকার'), u('ইউরিয়া কিনলাম')])).toEqual(['আজ ৯০০ টাকার ইউরিয়া কিনলাম']);
  });

  it('never tears a number apart: a digit piece that continues a digit piece is joined without a space', () => {
    // "৫০" + "০ টাকা" must read ৫০০ টাকা, not "৫০ ০ টাকা" (the server's amount check looks for ৫০০).
    expect(recentFarmerTexts([u('সার কিনেছি ৫০'), u('০ টাকার')])).toEqual(['সার কিনেছি ৫০০ টাকার']);
    expect(recentFarmerTexts([u('১,'), u('০০০ টাকা')])).toEqual(['১,০০০ টাকা']);
    expect(recentFarmerTexts([u('1'), u('500 taka')])).toEqual(['1500 taka']);
    // Two separate numbers with a word between them keep their space.
    expect(recentFarmerTexts([u('৫০'), u('টাকা'), u('৩০')])).toEqual(['৫০ টাকা ৩০']);
  });

  it('keeps the spaces the pieces carry (live transcription pieces bring their own)', () => {
    expect(recentFarmerTexts([u('আজ'), u(' ৫০'), u('০ টাকার'), u(' সার')])).toEqual(['আজ ৫০০ টাকার সার']);
    // A space at the joint is a real word break, even between two digits.
    expect(recentFarmerTexts([u('৫০'), u(' ০০')])).toEqual(['৫০ ০০']);
  });

  it('a turn the screen already merged with appendTranscriptChunk comes through whole', () => {
    expect(recentFarmerTexts([m('ঠিক আছে'), u('আজ ৫০০ টাকার সার কিনলাম')])).toEqual(['আজ ৫০০ টাকার সার কিনলাম']);
  });

  it('starts a new utterance after the assistant spoke', () => {
    const texts = recentFarmerTexts([u('এক'), m('আচ্ছা'), u('দুই'), u('তিন'), m('ঠিক'), u('চার')]);
    expect(texts).toEqual(['এক', 'দুই তিন', 'চার']);
  });

  it('returns the last 3 utterances, newest last', () => {
    const turns = [u('a'), m('x'), u('b'), m('x'), u('c'), m('x'), u('d')];
    expect(recentFarmerTexts(turns)).toEqual(['b', 'c', 'd']);
    expect(recentFarmerTexts(turns, 1)).toEqual(['d']);
    expect(recentFarmerTexts(turns, 10)).toEqual(['b', 'c', 'd']);
    expect(recentFarmerTexts(turns, 0)).toEqual([]);
  });

  it('treats any role but user (or farmer) as the assistant', () => {
    expect(recentFarmerTexts([{ role: 'assistant', text: 'hi' }, { role: 'farmer', text: 'ok' }])).toEqual(['ok']);
  });

  it('does not let an empty assistant piece split an utterance', () => {
    expect(recentFarmerTexts([u('এক'), m('   '), u('দুই')])).toEqual(['এক দুই']);
  });

  it('tidies the text, skips empty ones and cuts a very long one to its last 2000 characters', () => {
    expect(recentFarmerTexts([u('  সার \n\t কিনলাম  '), u('')])).toEqual(['সার কিনলাম']);
    const long = recentFarmerTexts([u('x'.repeat(2500) + 'END')])[0];
    expect(long.length).toBe(2000);
    expect(long.endsWith('END')).toBe(true);
  });

  it('survives bad input', () => {
    expect(recentFarmerTexts(null)).toEqual([]);
    expect(recentFarmerTexts(undefined)).toEqual([]);
    expect(recentFarmerTexts([null, 5, { role: 'user' }, { role: 'user', text: 7 }] as any)).toEqual([]);
  });
});

describe('tidyText / requestPosition', () => {
  it('removes control characters and extra spaces', () => {
    expect(tidyText('a\u0000b\n\nc   d')).toBe('a b c d');
    expect(tidyText(5)).toBe('');
  });

  it('accepts {lat, lon} and {latitude, longitude}, rounded to 2 decimals', () => {
    expect(requestPosition({ lat: 21.45678, lon: 91.98765 })).toEqual({ lat: 21.46, lon: 91.99 });
    expect(requestPosition({ latitude: 21.4, longitude: 91.9 })).toEqual({ lat: 21.4, lon: 91.9 });
  });

  it('rejects anything unusable', () => {
    expect(requestPosition(null)).toBeUndefined();
    expect(requestPosition({ lat: 'a', lon: 1 })).toBeUndefined();
    expect(requestPosition({ lat: 91, lon: 1 })).toBeUndefined();
    expect(requestPosition({ lat: 1, lon: Number.NaN })).toBeUndefined();
    expect(requestPosition({})).toBeUndefined();
  });
});

describe('buildLiveToolRequest', () => {
  const call = { name: 'propose_log_cost', args: { amount: 900, category: 'fertilizer' } };

  it('builds the request the server expects', () => {
    const today = { readingAt: '2026-11-29T05:00:00.000Z', temp: 27 };
    const req = buildLiveToolRequest({ call, lang: 'bn', farmerTexts: ['আজ ৯০০ টাকার সার'], location: { latitude: 21.456, longitude: 91.97 }, today });
    expect(req).toEqual({
      name: 'propose_log_cost',
      args: { amount: 900, category: 'fertilizer' },
      lang: 'bn',
      farmerTexts: ['আজ ৯০০ টাকার সার'],
      location: { lat: 21.46, lon: 91.97 },
      today,
    });
  });

  it('leaves out location and today when there are none', () => {
    const req = buildLiveToolRequest({ call, lang: 'en', farmerTexts: [] })!;
    expect(Object.keys(req).sort()).toEqual(['args', 'farmerTexts', 'lang', 'name']);
    expect(req.lang).toBe('en');
  });

  it('keeps at most the last 3 texts', () => {
    const req = buildLiveToolRequest({ call, lang: 'bn', farmerTexts: ['a', 'b', 'c', 'd'] })!;
    expect(req.farmerTexts).toEqual(['b', 'c', 'd']);
  });

  it('refuses arguments over 4 KB or that are not JSON', () => {
    const big = { name: 'propose_remember_fact', args: { text: 'ক'.repeat(LIVE_TOOL_ARGS_MAX_BYTES) } };
    expect(buildLiveToolRequest({ call: big, lang: 'bn' })).toBeNull();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(buildLiveToolRequest({ call: { name: 'x', args: circular }, lang: 'bn' })).toBeNull();
  });

  it('keeps the body under the limit by dropping the oldest texts first, then cutting the last', () => {
    // 3 Bangla texts of 2000 characters are about 18 KB: more than the server takes.
    const t = (ch: string) => ch.repeat(2000);
    const req = buildLiveToolRequest({ call, lang: 'bn', farmerTexts: [t('ক'), t('খ'), t('গ')] })!;
    expect(bytes(req)).toBeLessThanOrEqual(LIVE_TOOL_BODY_MAX_BYTES);
    // The newest words survive.
    expect(req.farmerTexts[req.farmerTexts.length - 1].startsWith('গ')).toBe(true);
    expect(req.farmerTexts).not.toContain(t('ক'));
  });

  it('cuts a single huge text from its start when the rest of the body leaves too little room', () => {
    // Not reachable with the real limits (4 KB of arguments and one 6 KB text fit), so the rest is padded.
    const padded = { readingAt: '2026-11-29T05:00:00.000Z', temp: 27, pad: 'x'.repeat(11_000) } as any;
    const req = buildLiveToolRequest({ call, lang: 'bn', farmerTexts: ['খ'.repeat(2000)], today: padded })!;
    expect(bytes(req)).toBeLessThanOrEqual(LIVE_TOOL_BODY_MAX_BYTES);
    expect(req.farmerTexts).toHaveLength(1);
    expect(req.farmerTexts[0].length).toBeLessThan(2000);
    expect(req.farmerTexts[0].length).toBeGreaterThan(100);
  });

  it('gives up (null) when the body cannot be made to fit', () => {
    const padded = { readingAt: '2026-11-29T05:00:00.000Z', temp: 27, pad: 'x'.repeat(20_000) } as any;
    expect(buildLiveToolRequest({ call, lang: 'bn', farmerTexts: ['খ'], today: padded })).toBeNull();
  });
});

describe('parseLiveToolResponse', () => {
  it('accepts a done answer with a proposal', () => {
    const res = parseLiveToolResponse({
      status: 'done',
      response: { shown: true },
      proposal: cost(),
      sources: ['rules', 'rules', 'bogus'],
    });
    expect(res.status).toBe('done');
    expect(res.response).toEqual({ shown: true });
    expect(res.proposal).toMatchObject({ id: 'abc123', kind: 'log_cost', amount: 900 });
    expect(res.sources).toEqual(['rules']);
  });

  it('accepts a done answer with a screen', () => {
    const res = parseLiveToolResponse({ status: 'done', response: { ok: 1 }, openScreen: { screen: 'weather' }, sources: [] });
    expect(res.openScreen).toEqual({ screen: 'weather' });
  });

  it('a failed answer keeps what the model should hear and carries no card', () => {
    const res = parseLiveToolResponse({
      status: 'failed',
      response: { error: 'invalid_arguments', reason: 'amount_not_in_message' },
      proposal: cost(),
      sources: [],
    });
    expect(res.status).toBe('failed');
    expect(res.response).toEqual({ error: 'invalid_arguments', reason: 'amount_not_in_message' });
    expect(res.proposal).toBeUndefined();
  });

  it('a malformed proposal or screen makes the call failed, so the model is not told a card is shown', () => {
    const badProposal = parseLiveToolResponse({ status: 'done', response: { shown: true }, proposal: cost({ amount: -5 }), sources: [] });
    expect(badProposal.status).toBe('failed');
    expect(badProposal.response).toEqual({ error: 'proposal_unavailable' });
    const badScreen = parseLiveToolResponse({ status: 'done', response: {}, openScreen: { screen: 'bank_transfer' }, sources: [] });
    expect(badScreen.status).toBe('failed');
    expect(badScreen.response).toEqual({ error: 'screen_unavailable' });
  });

  it('anything not shaped like an answer is tool_unavailable', () => {
    for (const bad of [null, undefined, 'x', 5, [], {}, { status: 'done' }, { status: 'done', response: 'text' }, { response: [] }]) {
      const res = parseLiveToolResponse(bad);
      expect(res.status).toBe('failed');
      expect(res.response).toEqual({ error: 'tool_unavailable' });
      expect(res.sources).toEqual([]);
    }
    expect(failedToolResponse().response).toEqual(TOOL_UNAVAILABLE_RESPONSE);
  });

  it('an unknown status is a failure', () => {
    expect(parseLiveToolResponse({ status: 'maybe', response: { a: 1 }, sources: [] }).status).toBe('failed');
  });
});

describe('toFunctionResponses', () => {
  it('makes one { id, name, response } per result, in order', () => {
    expect(
      toFunctionResponses([
        { id: 'c1', name: 'get_open_tasks', response: { tasks: [] } },
        { id: 'c2', name: 'propose_log_cost', response: { error: 'invalid_arguments' } },
      ]),
    ).toEqual([
      { id: 'c1', name: 'get_open_tasks', response: { tasks: [] } },
      { id: 'c2', name: 'propose_log_cost', response: { error: 'invalid_arguments' } },
    ]);
  });

  it('leaves out an empty id and drops a result without a name', () => {
    expect(toFunctionResponses([{ id: '', name: 'a', response: {} }, { id: 'x', name: '', response: {} }])).toEqual([{ name: 'a', response: {} }]);
  });

  it('turns a response that is not an object into tool_unavailable', () => {
    expect(toFunctionResponses([{ id: '1', name: 'a', response: 'oops' }, { id: '2', name: 'b', response: null }, { id: '3', name: 'c', response: [1] }])).toEqual([
      { id: '1', name: 'a', response: { error: 'tool_unavailable' } },
      { id: '2', name: 'b', response: { error: 'tool_unavailable' } },
      { id: '3', name: 'c', response: { error: 'tool_unavailable' } },
    ]);
  });

  it('handles an empty list', () => {
    expect(toFunctionResponses([])).toEqual([]);
  });
});
