import { describe, expect, it } from 'vitest';
import { MAX_OPEN_SCREENS } from '../../constants/assistant';
import {
  IDLE_CARD,
  canRetryProposal,
  cardListenText,
  cardOutcome,
  cardStateFromResult,
  carryLiveExtras,
  expertSeedFrom,
  hasAnswerExtras,
  isCardClosed,
  localiseView,
  needsDismiss,
  needsSeason,
  openScreenLabel,
  openScreenTarget,
  proposalFailureText,
  proposalLabels,
  screensForHost,
  shouldRecordCardEnd,
  visibleOpenScreens,
  visibleProposals,
  withoutAnswerExtras,
  type ChatItem,
} from './assistantView';

const cost = (over: Record<string, unknown> = {}) =>
  ({ id: 'abc123', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'fertilizer', amount: 900, date: '2026-11-29', ...over }) as any;

const item = (over: Partial<ChatItem>): ChatItem => ({
  key: 'k',
  role: 'assistant',
  text: 't',
  channel: 'text',
  createdAt: null,
  saved: true,
  ...over,
});

describe('visibleProposals', () => {
  it('keeps well-formed cards, each id once, at most three', () => {
    const list = [
      cost({ id: 'aaaaaa' }),
      cost({ id: 'aaaaaa' }),
      cost({ id: 'bbbbbb' }),
      { id: 'cccccc', kind: 'remember_fact', text: 'আমার জমি ২ বিঘা', category: 'farm' },
      cost({ id: 'dddddd' }),
    ];
    expect(visibleProposals(list).map((p) => p.id)).toEqual(['aaaaaa', 'bbbbbb', 'cccccc']);
  });

  it('drops entries with no id or an unknown kind, and non-lists', () => {
    expect(visibleProposals([null, 5, { kind: 'log_cost' }, { id: 'abcdef', kind: 'delete_everything' }])).toEqual([]);
    expect(visibleProposals(undefined)).toEqual([]);
    expect(visibleProposals('x')).toEqual([]);
  });
});

describe('visibleOpenScreens', () => {
  it('keeps known screens, each once, at most two', () => {
    const list = [{ screen: 'weather' }, { screen: 'weather' }, { screen: 'profit' }, { screen: 'gov_schemes' }];
    expect(visibleOpenScreens(list).map((s) => s.screen)).toEqual(['weather', 'profit']);
    expect(visibleOpenScreens(list).length).toBeLessThanOrEqual(MAX_OPEN_SCREENS);
  });

  it('drops unknown screens and non-lists', () => {
    expect(visibleOpenScreens([{ screen: 'admin_panel' }, null, 'weather'])).toEqual([]);
    expect(visibleOpenScreens(null)).toEqual([]);
  });
});

describe('needsSeason', () => {
  it('is true for a cost, sale or sowing date with no season', () => {
    expect(needsSeason(cost({ seasonId: null }))).toBe(true);
    expect(needsSeason({ id: 'abcdef', kind: 'log_sale', seasonId: null, crop: null, quantityMon: 1, pricePerMon: 2, date: '2026-11-29' } as any)).toBe(true);
    expect(needsSeason({ id: 'abcdef', kind: 'set_sowing_date', seasonId: null, crop: null, sowingDate: '2026-11-29' } as any)).toBe(true);
  });

  it('is false with a season, and for kinds that need none', () => {
    expect(needsSeason(cost())).toBe(false);
    expect(needsSeason({ id: 'abcdef', kind: 'add_reminder', title: 'সেচ', dueDate: '2026-12-01' } as any)).toBe(false);
    expect(needsSeason({ id: 'abcdef', kind: 'remember_fact', text: 'abc', category: 'farm' } as any)).toBe(false);
  });
});

describe('card state', () => {
  it('turns a result into a card state', () => {
    expect(cardStateFromResult({ ok: true })).toEqual({ status: 'saved' });
    expect(cardStateFromResult({ ok: true, queued: true })).toEqual({ status: 'saved', queued: true });
    expect(cardStateFromResult({ ok: false, reason: 'offline' })).toEqual({ status: 'failed', reason: 'offline' });
    expect(cardStateFromResult(undefined)).toEqual({ status: 'failed', reason: 'error' });
  });

  it('closes a card once it is saved or declined, not while it can still be answered', () => {
    expect(isCardClosed({ status: 'saved' })).toBe(true);
    expect(isCardClosed({ status: 'declined' })).toBe(true);
    expect(isCardClosed(IDLE_CARD)).toBe(false);
    expect(isCardClosed({ status: 'saving' })).toBe(false);
    expect(isCardClosed({ status: 'failed', reason: 'offline' })).toBe(false);
  });

  it('offers another try only for offline and error', () => {
    expect(canRetryProposal('offline')).toBe(true);
    expect(canRetryProposal('error')).toBe(true);
    (['no_season', 'invalid', 'denied'] as const).forEach((reason) => expect(canRetryProposal(reason)).toBe(false));
  });

  it('maps a card end to the outcome the conversation records', () => {
    expect(cardOutcome({ status: 'saved' })).toBe('done');
    expect(cardOutcome({ status: 'declined' })).toBe('declined');
    expect(cardOutcome({ status: 'failed', reason: 'denied' })).toBe('denied');
    expect(cardOutcome(IDLE_CARD)).toBeNull();
    expect(cardOutcome({ status: 'saving' })).toBeNull();
  });

  it('writes a failure into the conversation once, but every save and "no"', () => {
    expect(shouldRecordCardEnd({ status: 'saved' }, false)).toBe(true);
    expect(shouldRecordCardEnd({ status: 'declined' }, true)).toBe(true);
    expect(shouldRecordCardEnd({ status: 'failed', reason: 'offline' }, false)).toBe(true);
    expect(shouldRecordCardEnd({ status: 'failed', reason: 'offline' }, true)).toBe(false);
    expect(shouldRecordCardEnd({ status: 'saving' }, false)).toBe(false);
  });
});

describe('words', () => {
  it('gives a reason text for every failure, in both languages', () => {
    (['no_season', 'invalid', 'offline', 'denied', 'error'] as const).forEach((reason) => {
      expect(proposalFailureText(reason, 'bn')).toMatch(/[ঀ-৿]/);
      expect(proposalFailureText(reason, 'en')).not.toMatch(/[ঀ-৿]/);
    });
    expect(proposalFailureText('no_season', 'bn')).toBe('কোনো চালু মৌসুম নেই');
  });

  it('has the buttons the farmer sees', () => {
    expect(proposalLabels('bn').yes).toBe('হ্যাঁ, সেভ করুন');
    expect(proposalLabels('bn').no).toBe('না');
    expect(proposalLabels('en').yes).toBe('Yes, save it');
  });

  it('reads a card as the question, the title and each line', () => {
    const text = cardListenText({ title: 'সার খরচ', lines: ['পরিমাণ: ৳৯০০।', 'তারিখ: ২৯ নভেম্বর ২০২৬'] }, 'bn');
    expect(text).toBe('সেভ করব? সার খরচ। পরিমাণ: ৳৯০০। তারিখ: ২৯ নভেম্বর ২০২৬');
    expect(cardListenText({ title: 'Cost', lines: ['Amount: ৳900'] }, 'en')).toBe('Save this? Cost. Amount: ৳900');
  });

  it('writes any digit in a Bangla card in Bangla numerals', () => {
    expect(localiseView({ title: 'খরচ ৳900', lines: ['তারিখ: 2026-11-29', 'নোট'] }, 'bn')).toEqual({
      title: 'খরচ ৳৯০০',
      lines: ['তারিখ: ২০২৬-১১-২৯', 'নোট'],
    });
    expect(localiseView({ title: 'Cost 900', lines: ['x'] }, 'en')).toEqual({ title: 'Cost 900', lines: ['x'] });
  });
});

describe('open screens', () => {
  it('maps each screen to its tab', () => {
    expect(openScreenTarget({ screen: 'crop_doctor_camera' }).tab).toBe('agri-copilot');
    expect(openScreenTarget({ screen: 'dose_calculator', product: 'x' }).tab).toBe('agri-copilot');
    expect(openScreenTarget({ screen: 'profit' })).toEqual({ tab: 'krishi-profit' });
    expect(openScreenTarget({ screen: 'gov_schemes' }).tab).toBe('gov-schemes');
    expect(openScreenTarget({ screen: 'weather' }).tab).toBe('weather-advisory');
    expect(openScreenTarget({ screen: 'expert_request', seed: {} }).tab).toBe('expert-hub');
  });

  it('hands the crop to the profit tab', () => {
    expect(openScreenTarget({ screen: 'profit', crop: ' potato ' })).toEqual({ tab: 'krishi-profit', payload: { crop: 'potato' } });
    expect(openScreenTarget({ screen: 'profit', crop: '   ' })).toEqual({ tab: 'krishi-profit' });
  });

  it('labels every screen in both languages', () => {
    (['crop_doctor_camera', 'dose_calculator', 'profit', 'gov_schemes', 'weather', 'expert_request'] as const).forEach((screen) => {
      expect(openScreenLabel(screen, 'bn')).toMatch(/[ঀ-৿]/);
      expect(openScreenLabel(screen, 'en')).not.toMatch(/[ঀ-৿]/);
    });
  });

  it('leaves out the camera and the dose calculator in the crop doctor', () => {
    const all = [{ screen: 'crop_doctor_camera' }, { screen: 'dose_calculator' }, { screen: 'weather' }] as any[];
    expect(screensForHost(all, 'crop_doctor').map((s) => s.screen)).toEqual(['weather']);
    expect(screensForHost(all, 'assistant').map((s) => s.screen)).toEqual(['crop_doctor_camera', 'dose_calculator', 'weather']);
  });

  it('passes only the three seed fields the assistant may set, tidied', () => {
    expect(
      expertSeedFrom({ category: 'rice', crop: ' ধান ', diagnosisSummary: 'পাতায়   দাগ', severity: 'high', photosCount: 9 })
    ).toEqual({ category: 'rice', crop: 'ধান', diagnosisSummary: 'পাতায় দাগ' });
  });

  it('drops a category that is not one of the expert categories, and bad input', () => {
    expect(expertSeedFrom({ category: 'hacking', crop: 5 })).toEqual({});
    expect(expertSeedFrom(null)).toEqual({});
  });
});

describe('hasAnswerExtras', () => {
  it('is true with a card or a button', () => {
    expect(hasAnswerExtras({ proposals: [cost()] })).toBe(true);
    expect(hasAnswerExtras({ openScreens: [{ screen: 'weather' }] })).toBe(true);
    expect(hasAnswerExtras({ proposals: [], openScreens: [] })).toBe(false);
    expect(hasAnswerExtras({})).toBe(false);
  });
});

describe('carryLiveExtras', () => {
  it('moves the cards of a saved answer onto its saved copy after a reload', () => {
    const live = item({ key: 'local-2', savedId: 'doc9', proposals: [cost()], openScreens: [{ screen: 'weather' }] });
    const merged = [item({ key: 'doc1' }), item({ key: 'doc9', text: 'saved copy' })];
    const out = carryLiveExtras(merged, [item({ key: 'doc1' }), live]);
    expect(out[0]).toBe(merged[0]);
    expect(out[1].text).toBe('saved copy');
    expect(out[1].proposals).toHaveLength(1);
    expect(out[1].openScreens).toEqual([{ screen: 'weather' }]);
  });

  it('leaves everything alone when no answer with cards was saved meanwhile', () => {
    const merged = [item({ key: 'doc1' }), item({ key: 'local-3', proposals: [cost()] })];
    const out = carryLiveExtras(merged, [item({ key: 'local-3', proposals: [cost()] })]);
    expect(out).toEqual(merged);
    expect(out[0].proposals).toBeUndefined();
  });

  it('does not copy cards onto an answer with a different id', () => {
    const live = item({ key: 'local-2', savedId: 'other', proposals: [cost()] });
    const out = carryLiveExtras([item({ key: 'doc9' })], [live]);
    expect(out[0].proposals).toBeUndefined();
  });
});

describe('withoutAnswerExtras', () => {
  it('drops the cards and the screen buttons and keeps the rest', () => {
    const message = {
      role: 'model' as const,
      text: 'আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?',
      sources: ['app_data'],
      proposals: [{ id: 'abc123', kind: 'remember_fact' }],
      openScreens: [{ screen: 'weather' }],
    };
    const out = withoutAnswerExtras(message);
    expect(out).toEqual({ role: 'model', text: message.text, sources: ['app_data'] });
    expect('proposals' in out).toBe(false);
    expect('openScreens' in out).toBe(false);
    // The original is not touched.
    expect(message.proposals).toHaveLength(1);
  });

  it('leaves a plain message as it is', () => {
    expect(withoutAnswerExtras({ role: 'user' as const, text: 'আলুর দাম কত?' })).toEqual({ role: 'user', text: 'আলুর দাম কত?' });
  });
});

describe('needsDismiss', () => {
  it('is for the failures that trying again cannot fix', () => {
    expect(needsDismiss('invalid')).toBe(true);
    expect(needsDismiss('denied')).toBe(true);
    expect(needsDismiss('offline')).toBe(false);
    expect(needsDismiss('error')).toBe(false);
    expect(needsDismiss('no_season')).toBe(false);
  });

  it('every failure has a way out: retry, dismiss, or the no-season leave button', () => {
    (['no_season', 'invalid', 'offline', 'denied', 'error'] as const).forEach((reason) => {
      expect(canRetryProposal(reason) || needsDismiss(reason) || reason === 'no_season').toBe(true);
    });
  });
});
