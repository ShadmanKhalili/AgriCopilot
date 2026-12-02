import { describe, expect, it } from 'vitest';
import { MAX_CALL_TURNS, MAX_CALL_TURN_CHARS, appendTranscriptChunk, type LiveCallTurn } from './liveTranscript';
import { recentFarmerTexts } from './liveToolCalls';

const add = (turns: LiveCallTurn[], role: LiveCallTurn['role'], ...chunks: string[]) => chunks.forEach((c) => appendTranscriptChunk(turns, role, c));

describe('appendTranscriptChunk', () => {
  it('joins pieces of the same speaker as they came, with their own spaces', () => {
    const turns: LiveCallTurn[] = [];
    add(turns, 'user', 'আমার ধানে', ' পোকা', ' লেগেছে');
    expect(turns).toEqual([{ role: 'user', text: 'আমার ধানে পোকা লেগেছে' }]);
  });

  it('starts a new turn when the speaker changes', () => {
    const turns: LiveCallTurn[] = [];
    add(turns, 'user', 'কত', ' দিন?');
    add(turns, 'model', 'তিন দিন', ' পর।');
    add(turns, 'user', 'ঠিক আছে');
    expect(turns.map((t) => [t.role, t.text])).toEqual([
      ['user', 'কত দিন?'],
      ['model', 'তিন দিন পর।'],
      ['user', 'ঠিক আছে'],
    ]);
  });

  it('ignores empty pieces and does not start a turn from whitespace alone', () => {
    const turns: LiveCallTurn[] = [];
    add(turns, 'user', '', ' ', '   ');
    add(turns, 'model', undefined as unknown as string);
    expect(turns).toEqual([]);
    add(turns, 'user', 'এক');
    add(turns, 'user', ' ');
    add(turns, 'user', 'দুই');
    expect(turns[0].text).toBe('এক দুই');
  });

  it('drops the oldest turns after the opening ones past the limit, and cuts a very long turn', () => {
    const turns: LiveCallTurn[] = [];
    for (let i = 0; i < MAX_CALL_TURNS + 30; i += 1) add(turns, i % 2 === 0 ? 'user' : 'model', `turn ${i}`);
    expect(turns.length).toBe(MAX_CALL_TURNS);
    expect(turns[0].text).toBe('turn 0');
    expect(turns[turns.length - 1].text).toBe(`turn ${MAX_CALL_TURNS + 29}`);

    const long: LiveCallTurn[] = [];
    add(long, 'user', 'x'.repeat(MAX_CALL_TURN_CHARS), 'END');
    expect(long[0].text.length).toBe(MAX_CALL_TURN_CHARS);
    expect(long[0].text.endsWith('END')).toBe(true);
  });

  it('gives the live tools the farmer own last words (the amount check reads them)', () => {
    const turns: LiveCallTurn[] = [];
    add(turns, 'user', 'আজ ৯০০', ' টাকার সার', ' কিনলাম');
    add(turns, 'model', 'লিখে রাখব?');
    add(turns, 'user', 'হ্যাঁ');
    expect(recentFarmerTexts(turns)).toEqual(['আজ ৯০০ টাকার সার কিনলাম', 'হ্যাঁ']);
  });
});
