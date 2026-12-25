import { saidNumbers } from './said-numbers';
import { describe, expect, it, vi } from 'vitest';
import {
  ACTION_DECLARATIONS,
  MAX_OPEN_SCREENS,
  MAX_PROPOSALS,
  PROPOSAL_ID_RE,
  addDays,
  createActionCollector,
  farmerSaid,
  isRealDay,
  memoryTextProblem,
  parseDay,
  pastDay,
  proposalsSentence,
  randomProposalId,
  reminderDay,
  resolveSeason,
  stripSavedClaims,
  toNumber,
  type SeasonDoc,
} from './assistant-actions.ts';
import { canonicalCrop, createAssistantTools, type AssistantToolDeps } from './assistant-tools.ts';
import { farmerTextsOf, runAssistantTurn, type AssistantRequest, type GenerateResult } from './assistant-core.ts';
import type { FarmerFacts } from './farmer-context.ts';
import { EXPENSE_CATEGORIES } from '../../../src/utils/seasonMath.ts';
import { MEMORY_CATEGORIES } from './assistant-memory-model.ts';

const signal = new AbortController().signal;
const TODAY = '2026-11-28';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const seasonDoc = (id: string, fields: Record<string, string>) => ({
  name: `projects/p/databases/(default)/documents/users/farmer-1/seasons/${id}`,
  fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])),
});

const SEASONS = [
  seasonDoc('s_potato', { crop: 'potato', stage: 'growing', updatedAt: '2026-11-20T00:00:00Z' }),
  seasonDoc('s_onion_old', { crop: 'onion', stage: 'harvested', harvestDate: '2026-05-01', updatedAt: '2026-05-02T00:00:00Z' }),
  seasonDoc('s_paddy', { crop: 'paddy_boro', stage: 'planned', updatedAt: '2026-10-01T00:00:00Z' }),
];

const FACTS: FarmerFacts = {
  today: TODAY,
  season: { source: 'season_record', crop: 'potato', cropName: 'Potato', sowingDate: '2026-11-01' },
};

type Call = { path: string; init?: RequestInit };

/** What the farmer "said" in most tests: every number the tests below pass to a tool. */
const SAID_MOST = '৯০০ ১২০০.৬ ১২০১ ৩০০ ৪০০ ৫০০ ৯০১ ১০০০০০০০ ৩ ১০০০ ১০.৫৫৫ ১১৯৯.৬ ২০ ১৫০০ ৫ ২৭ ১ ১০ ১২ ২৮';

const setup = (opts: { seasons?: unknown[]; facts?: FarmerFacts; now?: string; ids?: string[]; said?: string[] } = {}) => {
  const calls: Call[] = [];
  const adminFetch = vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    if (/\/seasons\?/.test(path)) return json(200, { documents: opts.seasons ?? SEASONS });
    return json(200, { documents: [] });
  });
  let n = 0;
  const deps: AssistantToolDeps = {
    fetchWeatherFeed: async () => {
      throw new Error('no weather in these tests');
    },
    getBulletin: async () => {
      throw new Error('no bulletin in these tests');
    },
    getShopPrices: async () => ({}),
    adminFetch,
    now: () => new Date(opts.now ?? '2026-11-28T04:00:00Z'),
    ...(opts.ids ? { randomId: () => opts.ids![n++ % opts.ids!.length] } : {}),
  };
  const runner = createAssistantTools({
    uid: 'farmer-1',
    lang: 'bn',
    facts: opts.facts ?? FACTS,
    location: null,
    farmerTexts: opts.said ?? [SAID_MOST],
    deps,
  });
  return { runner, calls, adminFetch };
};

const reject = (p: Promise<unknown>, reason: RegExp) =>
  expect(p).rejects.toMatchObject({ name: 'ToolArgError', reason: expect.stringMatching(reason) });

// ---------------------------------------------------------------------------

describe('declarations', () => {
  it('declares the five write tools and open_screen, with no uid / path / url argument', () => {
    expect(ACTION_DECLARATIONS.map((d) => d.name)).toEqual([
      'propose_add_reminder',
      'propose_log_cost',
      'propose_log_sale',
      'propose_set_sowing_date',
      'propose_remember_fact',
      'open_screen',
    ]);
    for (const d of ACTION_DECLARATIONS) {
      expect(Object.keys((d.parameters as any).properties)).not.toEqual(expect.arrayContaining(['uid', 'seasonId', 'id']));
      expect(d.description).toMatch(/NOT save|Nothing|button/i);
    }
    const cost = ACTION_DECLARATIONS.find((d) => d.name === 'propose_log_cost')!.parameters as any;
    expect(cost.properties.category.enum).toEqual([...EXPENSE_CATEGORIES]);
    const fact = ACTION_DECLARATIONS.find((d) => d.name === 'propose_remember_fact')!.parameters as any;
    expect(fact.properties.category.enum).toEqual([...MEMORY_CATEGORIES]);
  });
});

describe('Dhaka dates', () => {
  it('reads day words, Bangla digits and real calendar days only', () => {
    expect(parseDay('today', TODAY)).toBe(TODAY);
    expect(parseDay('আজ', TODAY)).toBe(TODAY);
    expect(parseDay('গতকাল', TODAY)).toBe('2026-11-27');
    expect(parseDay('Yesterday', TODAY)).toBe('2026-11-27');
    expect(parseDay('আগামীকাল', TODAY)).toBe('2026-11-29');
    expect(parseDay('২০২৬-১১-২০', TODAY)).toBe('2026-11-20');
    expect(parseDay('2026-11-20T10:00:00Z', TODAY)).toBeNull(); // only exactly YYYY-MM-DD
    expect(parseDay('2026-11-20T', TODAY)).toBeNull();
    expect(parseDay('2026-11-20 10:00', TODAY)).toBeNull();
    expect(parseDay('2026/11/20', TODAY)).toBeNull();
    expect(parseDay('constructor', TODAY)).toBeNull();
    expect(parseDay('2026-02-30', TODAY)).toBeNull();
    expect(parseDay('কাল', TODAY)).toBeNull(); // yesterday or tomorrow: ambiguous
    expect(parseDay('next week', TODAY)).toBeNull();
    expect(isRealDay('2028-02-29')).toBe(true);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('past days: default today, never the future, not older than 730 days', () => {
    expect(pastDay(undefined, TODAY, false)).toBe(TODAY);
    expect(pastDay('', TODAY, false)).toBe(TODAY);
    expect(pastDay('yesterday', TODAY, false)).toBe('2026-11-27');
    expect(() => pastDay('tomorrow', TODAY, false)).toThrow(/date_in_future/);
    expect(() => pastDay('2026-11-29', TODAY, false)).toThrow(/date_in_future/);
    expect(() => pastDay('2024-11-27', TODAY, false)).toThrow(/date_too_old/);
    expect(pastDay('2024-11-28', TODAY, false)).toBe('2024-11-28');
    expect(() => pastDay(undefined, TODAY, true)).toThrow(/date_missing/);
    expect(() => pastDay('soon', TODAY, false)).toThrow(/date_unclear/);
  });

  it('reminders: inDays or a date, today up to 365 days ahead', () => {
    expect(reminderDay({ inDays: 3 }, TODAY)).toBe('2026-12-01');
    expect(reminderDay({ inDays: '৭' }, TODAY)).toBe('2026-12-05');
    expect(reminderDay({ inDays: 0 }, TODAY)).toBe(TODAY);
    expect(reminderDay({ date: 'tomorrow' }, TODAY)).toBe('2026-11-29');
    expect(reminderDay({ date: '2027-11-28' }, TODAY)).toBe('2027-11-28');
    expect(reminderDay({ date: '2026-12-01', inDays: 3 }, TODAY)).toBe('2026-12-01');
    expect(() => reminderDay({}, TODAY)).toThrow(/day_missing/);
    expect(() => reminderDay({ inDays: 366 }, TODAY)).toThrow(/reminder_too_far/);
    expect(() => reminderDay({ date: '2027-11-29' }, TODAY)).toThrow(/reminder_too_far/);
    expect(() => reminderDay({ inDays: -1 }, TODAY)).toThrow(/reminder_in_past/);
    expect(() => reminderDay({ date: 'yesterday' }, TODAY)).toThrow(/reminder_in_past/);
    expect(() => reminderDay({ inDays: 1.5 }, TODAY)).toThrow(/inDays_invalid/);
    expect(() => reminderDay({ date: '2026-12-02', inDays: 3 }, TODAY)).toThrow(/days_conflict/);
  });

  it('"today" is the Dhaka day, also just after midnight Dhaka time', async () => {
    // 18:30 UTC on the 28th is 00:30 on the 29th in Dhaka (UTC+6).
    const { runner } = setup({ facts: { season: FACTS.season }, now: '2026-11-28T18:30:00Z' });
    const out: any = await runner.run('propose_log_cost', { amount: 500, category: 'labor', date: 'today' }, signal);
    expect(out.proposal.date).toBe('2026-11-29');
    const r: any = await runner.run('propose_add_reminder', { title: 'সেচ', inDays: 1 }, signal);
    expect(r.proposal.dueDate).toBe('2026-11-30');
  });
});

describe('numbers', () => {
  it('reads numbers and digit strings, refuses words', () => {
    expect(toNumber(900)).toBe(900);
    expect(toNumber('৯০০')).toBe(900);
    expect(toNumber('1,200')).toBe(1200);
    expect(toNumber('৳ ৯০০')).toBe(900);
    expect(toNumber('900 টাকা')).toBe(900);
    expect(toNumber('nine hundred')).toBeNull();
    expect(toNumber(Number.NaN)).toBeNull();
    expect(toNumber(undefined)).toBeNull();
  });
});

describe('season resolution', () => {
  const docs: SeasonDoc[] = [
    { id: 'pot_old', data: { crop: 'potato', stage: 'harvested', updatedAt: '2026-11-25' } },
    { id: 'pot_open', data: { crop: 'potato', stage: 'growing', updatedAt: '2026-11-01' } },
    { id: 'pot_done_by_date', data: { crop: 'potato', harvestDate: '2026-04-01', updatedAt: '2026-11-26' } },
    { id: 'onion_done', data: { crop: 'onion', stage: 'harvested', updatedAt: '2026-05-01' } },
    { id: 'rice', data: { crop: 'paddy_aman', stage: 'growing', updatedAt: '2026-11-27' } },
  ];

  it('named crop (bn or en): the newest open season of it, never a harvested one', () => {
    for (const crop of ['potato', 'Potato', 'আলু']) {
      expect(resolveSeason(docs, crop, canonicalCrop)).toEqual({ seasonId: 'pot_open', crop: 'potato', match: 'crop_open' });
    }
    expect(resolveSeason(docs, 'ধান', canonicalCrop)).toMatchObject({ seasonId: 'rice', crop: 'paddy_aman' });
    expect(resolveSeason(docs, 'rice', canonicalCrop)).toMatchObject({ seasonId: 'rice' });
  });

  it('no crop named: the active season (newest open)', () => {
    expect(resolveSeason(docs, '', canonicalCrop)).toEqual({ seasonId: 'rice', crop: 'paddy_aman', match: 'active' });
  });

  it('a named crop with no open season is null, not another crop\'s season; a sale may use its harvested season', () => {
    expect(resolveSeason(docs, 'পেঁয়াজ', canonicalCrop)).toEqual({ seasonId: null, crop: 'onion', match: 'none' });
    expect(resolveSeason(docs, 'onion', canonicalCrop, { allowHarvested: true })).toEqual({
      seasonId: 'onion_done',
      crop: 'onion',
      match: 'crop_harvested',
    });
    expect(resolveSeason(docs, 'maize', canonicalCrop, { allowHarvested: true })).toEqual({ seasonId: null, crop: 'maize', match: 'none' });
  });

  it('no seasons at all: null', () => {
    expect(resolveSeason([], '', canonicalCrop)).toEqual({ seasonId: null, crop: null, match: 'none' });
    expect(resolveSeason(docs.filter((d) => d.data.stage === 'harvested'), '', canonicalCrop).seasonId).toBeNull();
  });
});

describe('propose_log_cost', () => {
  it('"আজ ৯০০ টাকার ইউরিয়া কিনলাম": ৳900 fertiliser today in the active potato season', async () => {
    const { runner } = setup({ ids: ['p_abcdef123'] });
    const out: any = await runner.run('propose_log_cost', { amount: 900, category: 'fertilizer', date: 'today' }, signal);
    expect(out).toMatchObject({
      status: 'proposed_not_saved',
      saved: false,
      noSourceLabel: true,
      categoryNameBn: 'সার',
      season: { found: true, cropNameBn: 'আলু' },
    });
    expect(out.note).toMatch(/NOT saved until they tap/);
    expect(out.proposal.id).toBeUndefined(); // the model never sees ids
    expect(runner.actions!().proposals).toEqual([
      { id: 'p_abcdef123', kind: 'log_cost', seasonId: 's_potato', crop: 'potato', category: 'fertilizer', amount: 900, date: TODAY },
    ]);
  });

  it('normalises: Bangla digits, rounding to whole taka, category spellings, a tidy note ≤ 200', async () => {
    const { runner } = setup();
    await runner.run('propose_log_cost', { amount: '৯০০', category: 'Fertiliser', note: '  ইউরিয়া\n ২০ কেজি  ' }, signal);
    await runner.run('propose_log_cost', { amount: 1200.6, category: 'labour', date: 'গতকাল', note: 'x'.repeat(300) }, signal);
    const [a, b] = runner.actions!().proposals as any[];
    expect(a).toMatchObject({ amount: 900, category: 'fertilizer', date: TODAY, note: 'ইউরিয়া ২০ কেজি' });
    expect(b).toMatchObject({ amount: 1201, category: 'labor', date: '2026-11-27' });
    expect(b.note).toHaveLength(200);
  });

  it('refuses a missing / out-of-range amount, an unknown category and future dates', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_log_cost', { category: 'fertilizer' }, signal), /^amount_missing/);
    await reject(runner.run('propose_log_cost', { amount: 'a lot', category: 'fertilizer' }, signal), /^amount_missing/);
    await reject(runner.run('propose_log_cost', { amount: 0, category: 'fertilizer' }, signal), /^amount_out_of_range/);
    await reject(runner.run('propose_log_cost', { amount: 0.4, category: 'fertilizer' }, signal), /^amount_out_of_range/);
    await reject(runner.run('propose_log_cost', { amount: -50, category: 'fertilizer' }, signal), /^amount_out_of_range/);
    await reject(runner.run('propose_log_cost', { amount: 10_000_001, category: 'fertilizer' }, signal), /^amount_out_of_range/);
    await reject(runner.run('propose_log_cost', { amount: 900, category: 'urea' }, signal), /^category_invalid/);
    await reject(runner.run('propose_log_cost', { amount: 900 }, signal), /^category_invalid/);
    await reject(runner.run('propose_log_cost', { amount: 900, category: 'seeds', date: 'tomorrow' }, signal), /^date_in_future/);
    expect(runner.actions!().proposals).toEqual([]);
    expect(await runner.run('propose_log_cost', { amount: 10_000_000, category: 'lease' }, signal)).toMatchObject({ status: 'proposed_not_saved' });
  });

  it('a named crop with no open season: seasonId null, and the model is told', async () => {
    const { runner } = setup();
    const out: any = await runner.run('propose_log_cost', { amount: 300, category: 'pesticide', crop: 'পেঁয়াজ' }, signal);
    expect(out.season).toMatchObject({ found: false });
    expect(out.season.note).toMatch(/no open crop season/);
    expect(runner.actions!().proposals[0]).toMatchObject({ seasonId: null, crop: 'onion' });
  });

  it('no saved seasons: seasonId null and crop null', async () => {
    const { runner } = setup({ seasons: [] });
    await runner.run('propose_log_cost', { amount: 300, category: 'other' }, signal);
    expect(runner.actions!().proposals[0]).toMatchObject({ seasonId: null, crop: null });
  });

  it('a crop named in English or Bangla finds its open season', async () => {
    const { runner } = setup();
    await runner.run('propose_log_cost', { amount: 300, category: 'irrigation', crop: 'ধান' }, signal);
    await runner.run('propose_log_cost', { amount: 400, category: 'irrigation', crop: 'Rice' }, signal);
    expect(runner.actions!().proposals.map((p: any) => [p.seasonId, p.crop])).toEqual([
      ['s_paddy', 'paddy_boro'],
      ['s_paddy', 'paddy_boro'],
    ]);
  });
});

describe('propose_log_sale', () => {
  it('rounds quantity to 2 decimals and price to whole taka; drops an unknown buyer type', async () => {
    const { runner } = setup();
    const out: any = await runner.run('propose_log_sale', { quantityMon: '১০.৫৫৫', pricePerMon: 1199.6, buyerType: 'neighbour' }, signal);
    expect(out.totalTaka).toBe(Math.round(10.56 * 1200));
    expect(runner.actions!().proposals[0]).toEqual({
      id: expect.stringMatching(PROPOSAL_ID_RE),
      kind: 'log_sale',
      seasonId: 's_potato',
      crop: 'potato',
      quantityMon: 10.56,
      pricePerMon: 1200,
      date: TODAY,
    });
  });

  it('keeps a known buyer type and puts a named, harvested crop\'s sale on its harvested season', async () => {
    const { runner } = setup();
    await runner.run('propose_log_sale', { quantityMon: 20, pricePerMon: 1500, buyerType: 'Trader', crop: 'onion', date: '2026-11-27' }, signal);
    expect(runner.actions!().proposals[0]).toMatchObject({ seasonId: 's_onion_old', crop: 'onion', buyerType: 'trader', date: '2026-11-27' });
  });

  it('refuses missing or out-of-range numbers and future dates', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_log_sale', { pricePerMon: 1000 }, signal), /^quantity_missing/);
    await reject(runner.run('propose_log_sale', { quantityMon: 0, pricePerMon: 1000 }, signal), /^quantity_out_of_range/);
    await reject(runner.run('propose_log_sale', { quantityMon: 100_001, pricePerMon: 1000 }, signal), /^quantity_out_of_range/);
    await reject(runner.run('propose_log_sale', { quantityMon: 5 }, signal), /^price_missing/);
    await reject(runner.run('propose_log_sale', { quantityMon: 5, pricePerMon: 0.4 }, signal), /^price_out_of_range/);
    await reject(runner.run('propose_log_sale', { quantityMon: 5, pricePerMon: 100_001 }, signal), /^price_out_of_range/);
    await reject(runner.run('propose_log_sale', { quantityMon: 5, pricePerMon: 900, date: '2026-12-01' }, signal), /^date_in_future/);
  });
});

describe('propose_set_sowing_date', () => {
  it('needs a day, not in the future; resolves the season', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_set_sowing_date', {}, signal), /^date_missing/);
    await reject(runner.run('propose_set_sowing_date', { date: 'tomorrow' }, signal), /^date_in_future/);
    await runner.run('propose_set_sowing_date', { date: '২০২৬-১১-০১' }, signal);
    await runner.run('propose_set_sowing_date', { date: 'yesterday', crop: 'boro paddy' }, signal);
    expect(runner.actions!().proposals).toEqual([
      { id: expect.any(String), kind: 'set_sowing_date', seasonId: 's_potato', crop: 'potato', sowingDate: '2026-11-01' },
      { id: expect.any(String), kind: 'set_sowing_date', seasonId: 's_paddy', crop: 'paddy_boro', sowingDate: '2026-11-27' },
    ]);
  });
});

describe('propose_add_reminder', () => {
  it('title + day, optional crop key; never touches the seasons', async () => {
    const { runner, calls } = setup();
    await runner.run('propose_add_reminder', { title: '  আলুর জমিতে\nসেচ দিন ', inDays: 3, crop: 'আলু' }, signal);
    await runner.run('propose_add_reminder', { title: 'x'.repeat(250), date: '2026-12-10' }, signal);
    const [a, b] = runner.actions!().proposals as any[];
    expect(a).toEqual({ id: expect.any(String), kind: 'add_reminder', title: 'আলুর জমিতে সেচ দিন', dueDate: '2026-12-01', crop: 'potato' });
    expect(b.title).toHaveLength(200);
    expect(b).not.toHaveProperty('crop');
    expect(calls).toEqual([]);
  });

  it('refuses a missing title or day', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_add_reminder', { inDays: 2 }, signal), /^title_missing/);
    await reject(runner.run('propose_add_reminder', { title: '   ', inDays: 2 }, signal), /^title_missing/);
    await reject(runner.run('propose_add_reminder', { title: 'সার দিন' }, signal), /^day_missing/);
  });
});

describe('propose_remember_fact', () => {
  it('keeps a lasting farm fact with a known category', async () => {
    const { runner } = setup();
    const out: any = await runner.run('propose_remember_fact', { text: ' আমার জমি নদীর পাশে,\n বর্ষায় পানি ওঠে ', category: 'farm' }, signal);
    expect(out.categoryNameBn).toBe('খামার ও জমি');
    expect(runner.actions!().proposals[0]).toEqual({
      id: expect.any(String),
      kind: 'remember_fact',
      text: 'আমার জমি নদীর পাশে, বর্ষায় পানি ওঠে',
      category: 'farm',
    });
  });

  it('refuses short / long text (never cut), unknown categories, numbers like phones or IDs, and secrets', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_remember_fact', { text: 'ab', category: 'farm' }, signal), /^text_length/);
    await reject(runner.run('propose_remember_fact', { text: 'ক'.repeat(201), category: 'farm' }, signal), /^text_length/);
    await reject(runner.run('propose_remember_fact', { category: 'farm' }, signal), /^text_missing/);
    await reject(runner.run('propose_remember_fact', { text: 'I grow potato', category: 'secret' }, signal), /^category_invalid/);
    await reject(runner.run('propose_remember_fact', { text: 'আমার নম্বর ০১৭১২-৩৪৫৬৭৮', category: 'other' }, signal), /^looks_like_a_phone/);
    await reject(runner.run('propose_remember_fact', { text: 'call me on +880 1712 345678', category: 'other' }, signal), /^looks_like_a_phone/);
    await reject(runner.run('propose_remember_fact', { text: 'আমার এনআইডি জানা আছে', category: 'other' }, signal), /^looks_like_a_secret/);
    await reject(runner.run('propose_remember_fact', { text: 'my bkash pin is easy', category: 'money' }, signal), /^looks_like_a_secret/);
    await reject(runner.run('propose_remember_fact', { text: 'mail me at a@b.com', category: 'other' }, signal), /^looks_like_an_email/);
    expect(runner.actions!().proposals).toEqual([]);
  });

  it('does not mistake ordinary farm numbers for an ID', () => {
    expect(memoryTextProblem('আমার ২ বিঘা জমি, ২০১৯ থেকে আলু চাষ করি')).toBeNull();
    expect(memoryTextProblem('I have 3 bigha and 12 cows')).toBeNull();
  });
});

describe('open_screen', () => {
  it('builds each screen with only its own fields', async () => {
    const { runner } = setup();
    const out: any = await runner.run('open_screen', { screen: 'dose_calculator', product: ' Mancozeb 80 WP ', crop: 'আলু', summary: 'ignored' }, signal);
    expect(out).toMatchObject({ status: 'button_shown', screen: 'dose_calculator', noSourceLabel: true });
    await runner.run('open_screen', { screen: 'expert_request', crop: 'potato', summary: 'পাতায় কালো দাগ', category: 'crop_disease', product: 'x' }, signal);
    expect(runner.actions!().openScreens).toEqual([
      { screen: 'dose_calculator', product: 'Mancozeb 80 WP', crop: 'potato' },
      { screen: 'expert_request', seed: { category: 'crop_disease', crop: 'potato', diagnosisSummary: 'পাতায় কালো দাগ' } },
    ]);
  });

  it('plain screens, an unknown expert category is dropped, an unknown screen fails', async () => {
    for (const screen of ['crop_doctor_camera', 'gov_schemes', 'weather', 'profit'] as const) {
      const { runner } = setup();
      await runner.run('open_screen', { screen, product: 'x' }, signal);
      expect(runner.actions!().openScreens).toEqual([{ screen }]);
    }
    const { runner } = setup();
    await runner.run('open_screen', { screen: 'expert_request', category: 'astrology' }, signal);
    expect(runner.actions!().openScreens).toEqual([{ screen: 'expert_request', seed: {} }]);
    await reject(runner.run('open_screen', { screen: 'settings' }, signal), /^screen_invalid/);
    await reject(runner.run('open_screen', {}, signal), /^screen_invalid/);
  });

  it('at most 2 screens, the same screen once', async () => {
    const { runner } = setup();
    await runner.run('open_screen', { screen: 'weather' }, signal);
    const again: any = await runner.run('open_screen', { screen: 'weather' }, signal);
    expect(again.status).toBe('already_shown');
    await runner.run('open_screen', { screen: 'profit' }, signal);
    await reject(runner.run('open_screen', { screen: 'gov_schemes' }, signal), /^too_many_screens/);
    expect(runner.actions!().openScreens.map((s) => s.screen)).toEqual(['weather', 'profit']);
    expect(MAX_OPEN_SCREENS).toBe(2);
  });
});

describe('caps, dedupe and ids', () => {
  it('at most 3 proposals; an identical one is not added twice', async () => {
    const { runner } = setup();
    await runner.run('propose_log_cost', { amount: 900, category: 'fertilizer' }, signal);
    const dup: any = await runner.run('propose_log_cost', { amount: '900', category: 'fertilizer', date: 'today' }, signal);
    expect(dup.status).toBe('already_proposed');
    await runner.run('propose_log_cost', { amount: 901, category: 'fertilizer' }, signal);
    await runner.run('propose_remember_fact', { text: 'আমি জৈব সার পছন্দ করি', category: 'preference' }, signal);
    await reject(runner.run('propose_add_reminder', { title: 'সেচ', inDays: 1 }, signal), /^too_many_proposals/);
    const { proposals } = runner.actions!();
    expect(proposals).toHaveLength(MAX_PROPOSALS);
    expect(new Set(proposals.map((p) => p.id)).size).toBe(3);
  });

  it('random ids match the contract and differ', () => {
    const ids = new Set(Array.from({ length: 200 }, () => randomProposalId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(PROPOSAL_ID_RE);
  });

  it('a bad or repeated injected id is replaced by a random one', () => {
    const c = createActionCollector(() => 'bad id!');
    const a = c.propose({ kind: 'remember_fact', text: 'abc', category: 'farm' });
    const c2 = createActionCollector(() => 'same_id_1');
    const b1 = c2.propose({ kind: 'remember_fact', text: 'abc', category: 'farm' });
    const b2 = c2.propose({ kind: 'remember_fact', text: 'abcd', category: 'farm' });
    expect(a.proposal.id).toMatch(PROPOSAL_ID_RE);
    expect(b1.proposal.id).toBe('same_id_1');
    expect(b2.proposal.id).not.toBe('same_id_1');
  });

  it('collected() returns copies', () => {
    const c = createActionCollector();
    c.propose({ kind: 'remember_fact', text: 'abc', category: 'farm' });
    (c.collected().proposals[0] as any).text = 'changed';
    expect((c.collected().proposals[0] as any).text).toBe('abc');
  });
});

describe('no writes', () => {
  it('every Firestore call from every tool is a GET of this uid (or a runQuery)', async () => {
    const { runner, adminFetch } = setup();
    const runs: Array<[string, Record<string, unknown>]> = [
      ['propose_log_cost', { amount: 900, category: 'fertilizer' }],
      ['propose_log_sale', { quantityMon: 3, pricePerMon: 1000, crop: 'onion' }],
      ['propose_set_sowing_date', { date: 'today' }],
      ['propose_add_reminder', { title: 'সেচ', inDays: 2 }],
      ['propose_remember_fact', { text: 'আমার জমি উঁচু', category: 'farm' }],
      ['open_screen', { screen: 'profit' }],
      ['get_my_money', { crop: 'onion' }],
      ['propose_log_cost', { amount: 0, category: 'fertilizer' }],
    ];
    for (const [name, args] of runs) await runner.run(name, args, signal).catch(() => null);
    expect(adminFetch).toHaveBeenCalled();
    for (const [path, init] of adminFetch.mock.calls) {
      const method = String((init as RequestInit | undefined)?.method ?? 'GET').toUpperCase();
      const ok = method === 'GET' || (method === 'POST' && /:runQuery$/.test(path.split('?')[0]));
      expect(ok, `${method} ${path}`).toBe(true);
      expect(path.startsWith('/documents/users/farmer-1/')).toBe(true);
      expect((init as any)?.body).toBeUndefined();
    }
    // The season list is read once per turn, shared by all tools.
    expect(adminFetch.mock.calls.filter(([p]) => /\/seasons\?/.test(p))).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Through the turn
// ---------------------------------------------------------------------------

const req = (extra: Partial<AssistantRequest> = {}): AssistantRequest => ({
  message: 'আজ ৯০০ টাকার ইউরিয়া কিনলাম',
  lang: 'bn',
  channel: 'voice',
  history: [],
  location: null,
  attachment: null,
  today: null,
  ...extra,
});

const call = (name: string, args: Record<string, unknown>, id = 'c0'): GenerateResult => ({
  text: '',
  functionCalls: [{ id, name, args }],
  content: { role: 'model', parts: [{ functionCall: { id, name, args } }] },
  model: 'm',
});
const text = (t: string): GenerateResult => ({ text: t, functionCalls: [], content: { role: 'model', parts: [{ text: t }] }, model: 'm' });

const scripted = (...steps: Array<GenerateResult | Error>) => {
  const seen: any[] = [];
  let i = 0;
  const fn = vi.fn(async (r: any) => {
    seen.push(JSON.parse(JSON.stringify(r.contents)));
    const step = steps[Math.min(i++, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  });
  return Object.assign(fn, { seen });
};

describe('runAssistantTurn with the proposal tools', () => {
  it('the Bangla cost example ends with one proposal and a yes/no sentence', async () => {
    const { runner } = setup();
    const gen = scripted(
      call('propose_log_cost', { amount: 900, category: 'fertilizer', date: 'today' }),
      text('আলুর মৌসুমে সার খরচ হিসেবে ৳900 লিখব?')
    );
    const out = await runAssistantTurn(req(), { generate: gen, tools: runner, charge: async () => ({ ok: true }), systemInstruction: 'S' });
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(out.response.text).toBe('আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?');
    expect(out.response.toolCalls).toEqual([{ name: 'propose_log_cost', status: 'done' }]);
    expect(out.response.sources).toEqual([]); // a proposal is not a fact source
    expect(out.response.openScreens).toEqual([]);
    expect(out.response.proposals).toEqual([
      { id: expect.stringMatching(PROPOSAL_ID_RE), kind: 'log_cost', seasonId: 's_potato', crop: 'potato', category: 'fertilizer', amount: 900, date: TODAY },
    ]);
    const fr = gen.seen[1][2].parts[0].functionResponse.response;
    expect(fr).toMatchObject({ status: 'proposed_not_saved', saved: false });
  });

  it('invalid arguments: the call is failed, the model gets the reason, no proposal', async () => {
    const { runner } = setup();
    const gen = scripted(call('propose_log_cost', { category: 'fertilizer' }), text('কত টাকার সার কিনেছেন?'));
    const out = await runAssistantTurn(req({ message: 'সার কিনলাম' }), {
      generate: gen,
      tools: runner,
      charge: async () => ({ ok: true }),
      systemInstruction: 'S',
    });
    if (out.kind !== 'ok') throw new Error(out.kind);
    expect(out.response.toolCalls).toEqual([{ name: 'propose_log_cost', status: 'failed' }]);
    expect(out.response.proposals).toEqual([]);
    const fr = gen.seen[1][2].parts[0].functionResponse.response;
    expect(fr.error).toBe('invalid_arguments');
    expect(fr.reason).toMatch(/^amount_missing/);
    expect(fr.note).toMatch(/never guess/);
  });

  it('when the model fails after proposing, the proposal and a "tap yes" line are still returned', async () => {
    const { runner } = setup();
    const gen = scripted(
      call('propose_log_cost', { amount: 900, category: 'fertilizer' }),
      new Error('model down')
    );
    const out = await runAssistantTurn(req(), { generate: gen, tools: runner, charge: async () => ({ ok: true }), systemInstruction: 'S' });
    if (out.kind !== 'ok') throw new Error(out.kind);
    expect(out.response.proposals).toHaveLength(1);
    expect(out.response.text).toBe(proposalsSentence(out.response.proposals, [], 'bn'));
    expect(out.response.text).toContain('হ্যাঁ');
  });

  it('quick answers keep the proposals and add the line', async () => {
    const { runner } = setup();
    const gen = scripted(
      call('propose_log_cost', { amount: 900, category: 'fertilizer' }),
      { ...text('আলুর মৌসুমে সার খরচ হিসেবে ৳৯'), truncated: true }
    );
    const out = await runAssistantTurn(req(), {
      generate: gen,
      tools: runner,
      charge: async () => ({ ok: true }),
      systemInstruction: 'S',
      quickAnswer: () => 'QUICK',
    });
    if (out.kind !== 'ok') throw new Error(out.kind);
    expect(out.response.text.startsWith('QUICK\n\n')).toBe(true);
    expect(out.response.proposals).toHaveLength(1);
  });

  it('a runner without actions still gives empty arrays', async () => {
    const out = await runAssistantTurn(req(), {
      generate: scripted(text('ok')),
      tools: { declarations: [], run: async () => ({ source: 'rules' }) },
      charge: async () => ({ ok: true }),
      systemInstruction: 'S',
    });
    expect(out.kind === 'ok' && out.response).toMatchObject({ proposals: [], openScreens: [] });
  });
});

// ---------------------------------------------------------------------------
// The amount / date guard: numbers must be the farmer's own
// ---------------------------------------------------------------------------

describe('what the farmer said', () => {
  it('reads Bangla and ASCII digits, commas, ৳, decimals and "হাজার"', () => {
    expect(saidNumbers('আজ ৯০০ টাকার ইউরিয়া')).toContain(900);
    expect(saidNumbers('৳৯০০')).toContain(900);
    expect(saidNumbers('১,২০০ টাকা')).toContain(1200);
    expect(saidNumbers('1,00,000 tk')).toContain(100000);
    expect(saidNumbers('১০.৫ মণ')).toContain(10.5);
    expect(saidNumbers('৫ হাজার টাকা')).toEqual([5000]);
    expect(saidNumbers('সাড়ে ৩ হাজার')).toContain(3500);
    expect(saidNumbers('2 lakh')).toContain(200000);
    expect(saidNumbers('50 kg')).not.toContain(50000);
  });

  it('reads simple number words, Bangla and English', () => {
    expect(saidNumbers('নয়শো টাকা')).toEqual([900]);
    expect(saidNumbers('দেড় হাজার টাকা')).toEqual([1500]);
    expect(saidNumbers('পাঁচ হাজার')).toEqual([5000]);
    expect(saidNumbers('আড়াইশো')).toEqual([250]);
    expect(saidNumbers('সাড়ে তিন হাজার')).toEqual([3500]);
    expect(saidNumbers('এক হাজার পাঁচশো')).toEqual([1500]);
    expect(saidNumbers('দুই লাখ')).toEqual([200000]);
    expect(saidNumbers('পঞ্চাশ টাকা')).toEqual([50]);
    expect(saidNumbers('দুই মণ আলু দেড় হাজার টাকা')).toEqual([2, 1500]);
    expect(saidNumbers('nine hundred taka')).toEqual([900]);
    expect(saidNumbers('two thousand five hundred')).toEqual([2500]);
    expect(saidNumbers('twenty five')).toEqual([25]);
    expect(saidNumbers('আজ সার কিনলাম')).toEqual([]);
  });

  it.each<[string, number[]]>([
    // quarters
    ['সোয়া দুই লাখ', [225000]],
    ['সোয়া লাখ টাকা', [125000]],
    ['পৌনে তিন হাজার', [2750]],
    ['পৌনে দুইশো টাকা', [175]],
    // every number up to 99
    ['একুশ হাজার টাকা', [21000]],
    ['বায়ান্ন টাকা', [52]],
    ['পঁচাত্তর হাজার পাঁচশো', [75500]],
    ['নিরানব্বই', [99]],
    // sums
    ['১ লাখ ২০ হাজার টাকা', [120000]],
    ['৫ হাজার ৫০০ টাকা', [5500]],
    ['৫ হাজার পাঁচশো', [5500]],
    ['এক লাখ বিশ হাজার পাঁচশো পঞ্চাশ', [120550]],
    ['দুইশো পঞ্চাশ টাকা', [250]],
    ['twenty five thousand', [25000]],
    ['12k', [12000]],
    // two numbers stay two
    ['১০ হাজার, ২০ হাজার', [10000, 20000]],
    ['দশ হাজার বিশ হাজার', [10000, 20000]],
    ['৯০০ টাকা ২০ কেজি', [900, 20]],
    ['খরচ ২ হাজার\n৫০০', [2000, 500]],
    // endings
    ['পাঁচশো টাকার সার', [500]],
    ['দশ হাজারের বেশি', [10000]],
    ['প্রায় হাজার টাকা', [1000]],
    ['a thousand taka', [1000]],
    // not amounts
    ['একটা কথা', []],
    ['বার বার বলছি', []],
    ['সার কিনতে হাজার টাকা গেল', [1000]],
    ['ইউরিয়া কিনলাম হাজার টাকায়', [1000]],
    ['সারে হাজার টাকা লাগল', [1000]],
    ['ইউরিয়ার জন্য হাজার টাকা দিলাম', [1000]],
    ['হাজার পাঁচশো টাকা', [1500]],
    ['দুই লাখ পঞ্চাশ হাজার', [250000]],
    ['a hundred and fifty taka', [150]],
    ['twenty five thousand', [25000]],
    ...['আমি', 'আমার', 'তার', 'ধার', 'বাঁশ', 'পাট', 'আটা', 'তেল', 'চাল', 'চাষে', 'আবার', 'আরেক', 'তখন', 'আয়', 'কিনতে', 'মজুরি'].map(
      (word): [string, number[]] => [`${word} হাজার টাকা`, [1000]]
    ),
    ['চাইর হাজার টাকা', [4000]],
    ['2026-12-24 তারিখে ৫০০ টাকা', [2026, 12, 24, 500]],
    // A guess is not an amount: the assistant asks for the exact figure.
    ['৯০০-১০০০ টাকার সার', []],
    ['৯০০ থেকে ১০০০ টাকা লাগছে', []],
    ['দুই হাজার থেকে তিন হাজার টাকা', []],
    ['৫-৬ মণ ধান বিক্রি করলাম', []],
    ['হাজার পাঁচেক টাকার সার কিনলাম', []],
    ['হাজার দুয়েক টাকা', []],
    ['শ পাঁচেক টাকা', []],
    ['হাজার পাঁচ টাকা', []],
    ['লাখ খানেক টাকা', []],
    ['দুই-তিন হাজার টাকা', []],
    ['দুই তিন হাজার', []],
    ['পাঁচ-ছয় হাজার টাকা', []],
    ['১০-১২ হাজার টাকা', []],
    ['two or three thousand', []],
    ['কয়েক হাজার টাকা', []],
    ['দুই লাখ পঞ্চাশ', []],
  ])('reads %s', (text, numbers) => expect(saidNumbers(text)).toEqual(numbers));

  it('a number word it does not know before হাজার gives nothing, never one thousand', () => {
    expect(saidNumbers('ছাব্বিস হাজার টাকা')).toEqual([]);
    expect(saidNumbers('ছাব্বিস হাজার পাঁচশো টাকা')).toEqual([]);
  });

  it('a sum before a unit can also be two numbers: both readings count', () => {
    expect(saidNumbers('দুই হাজার তিন মণ')).toEqual(expect.arrayContaining([2000, 3, 2003]));
  });

  it('digits and number words both count, but the হাজার of "৫ হাজার" is not a number of its own', () => {
    expect(farmerSaid(['নয়শো টাকা'], TODAY).has(900)).toBe(true);
    expect(farmerSaid(['নয়শো টাকা, ২০ কেজি'], TODAY).has(900)).toBe(true);
    expect(farmerSaid(['নয়শো টাকা, ২০ কেজি'], TODAY).has(20)).toBe(true);
    expect(farmerSaid(['৫ হাজার টাকা'], TODAY).has(5000)).toBe(true);
    expect(farmerSaid(['৫ হাজার টাকা'], TODAY).has(1000)).toBe(false);
  });
});

describe('propose_log_cost amount guard', () => {
  const cost = (said: string[], amount: unknown) => {
    const { runner } = setup({ said });
    return runner.run('propose_log_cost', { amount, category: 'fertilizer' }, signal);
  };

  it('accepts an amount the farmer said: Bangla digits, commas, ৳, ASCII, "হাজার"', async () => {
    expect(await cost(['আজ ৯০০ টাকার ইউরিয়া কিনলাম'], 900)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['১,২০০ টাকা সার'], 1200)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['সারে ৳৯০০ গেল'], 900)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['bought urea for 900 tk'], '900')).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['১,০০,০০০ টাকা'], 100000)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['৫ হাজার টাকার সার'], 5000)).toMatchObject({ status: 'proposed_not_saved' });
  });

  it('accepts number words when the messages have no digits', async () => {
    expect(await cost(['নয়শো টাকার সার কিনলাম'], 900)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['দেড় হাজার টাকার সার'], 1500)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['পাঁচ হাজার টাকা'], 5000)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['আড়াইশো টাকা'], 250)).toMatchObject({ status: 'proposed_not_saved' });
    expect(await cost(['I paid nine hundred taka for urea'], 900)).toMatchObject({ status: 'proposed_not_saved' });
  });

  it('refuses an amount the farmer did not say', async () => {
    await reject(cost(['আজ ৯০০ টাকার ইউরিয়া কিনলাম'], 9000), /^amount_not_in_message: ask the farmer to say the amount/);
    await reject(cost(['আজ ৯০০ টাকার ইউরিয়া কিনলাম'], 90), /^amount_not_in_message/);
    await reject(cost(['নয়শো টাকার সার'], 9000), /^amount_not_in_message/);
    await reject(cost(['পাঁচ হাজার টাকা'], 500), /^amount_not_in_message/);
  });

  it('refuses a question that has no amount, and an empty context', async () => {
    await reject(cost(['সারের দাম কত?'], 900), /^amount_not_in_message/);
    await reject(cost([], 900), /^amount_not_in_message/);
    await reject(cost(['আজ সার কিনলাম'], 900), /^amount_not_in_message/);
  });

  it('accepts a number from the earlier farmer message after a "হ্যাঁ", never one from the assistant', async () => {
    const said = farmerTextsOf({
      message: 'হ্যাঁ',
      history: [
        { role: 'user', text: 'আজ ৯০০ টাকার ইউরিয়া কিনলাম' },
        { role: 'assistant', text: 'সার খরচ হিসেবে ৳৫০০০ লিখব?' },
      ],
    });
    expect(await cost(said, 900)).toMatchObject({ status: 'proposed_not_saved' });
    await reject(cost(said, 5000), /^amount_not_in_message/);
  });
});

describe('propose_log_sale guard', () => {
  const sale = (said: string[], args: Record<string, unknown>) => setup({ said }).runner.run('propose_log_sale', args, signal);

  it('quantity and price must both be said', async () => {
    const said = ['১০ মণ আলু ১২০০ টাকা মণ দরে বেচলাম'];
    expect(await sale(said, { quantityMon: 10, pricePerMon: 1200 })).toMatchObject({ status: 'proposed_not_saved' });
    await reject(sale(said, { quantityMon: 10, pricePerMon: 1500 }), /^amount_not_in_message/);
    await reject(sale(said, { quantityMon: 12, pricePerMon: 1200 }), /^amount_not_in_message/);
    await reject(sale(['আলু বেচলাম'], { quantityMon: 10, pricePerMon: 1200 }), /^amount_not_in_message/);
  });

  it('the price may be the said total divided by the said quantity', async () => {
    const said = ['১০ মণ আলু মোট ১২০০০ টাকায় বেচলাম'];
    expect(await sale(said, { quantityMon: 10, pricePerMon: 1200 })).toMatchObject({ status: 'proposed_not_saved' });
    await reject(sale(said, { quantityMon: 10, pricePerMon: 1300 }), /^amount_not_in_message/);
    await reject(sale(['মোট ১২০০০ টাকায় বেচলাম'], { quantityMon: 10, pricePerMon: 1200 }), /^amount_not_in_message/);
  });

  it('works with number words', async () => {
    expect(await sale(['দশ মণ আলু পনেরোশো টাকা দরে'], { quantityMon: 10, pricePerMon: 1500 })).toMatchObject({ status: 'proposed_not_saved' });
  });
});

describe('explicit dates must be the farmer\'s own', () => {
  const sow = (said: string[], date: string) => setup({ said }).runner.run('propose_set_sowing_date', { date }, signal);

  it('an explicit day needs its day number in the words, or a day word that points to it', async () => {
    expect(await sow(['১ নভেম্বর আলু লাগিয়েছি'], '2026-11-01')).toMatchObject({ status: 'proposed_not_saved' });
    expect(await sow(['২০ তারিখে বুনেছি'], '২০২৬-১১-২০')).toMatchObject({ status: 'proposed_not_saved' });
    expect(await sow(['গতকাল বুনেছি'], '2026-11-27')).toMatchObject({ status: 'proposed_not_saved' });
    expect(await sow(['planted it today'], TODAY)).toMatchObject({ status: 'proposed_not_saved' });
    await reject(sow(['২০ তারিখে বুনেছি'], '2026-11-15'), /^date_not_in_message/);
    await reject(sow(['গতকাল বুনেছি'], '2026-11-15'), /^date_not_in_message/);
    await reject(sow(['আমি আলু লাগিয়েছি'], '2026-11-15'), /^date_not_in_message/);
  });

  it('a day word from the model needs no check; hard date errors come first', async () => {
    expect(await sow(['আলু লাগিয়েছি'], 'yesterday')).toMatchObject({ status: 'proposed_not_saved' });
    await reject(sow(['আলু লাগিয়েছি'], '2026-12-05'), /^date_in_future/);
    await reject(sow(['আলু লাগিয়েছি'], '2026-11-20T10:00:00Z'), /^date_unclear/);
  });

  it('a cost with an explicit date is checked too; a reminder date as well', async () => {
    const { runner } = setup({ said: ['৯০০ টাকা সার ২২ তারিখে'] });
    await runner.run('propose_log_cost', { amount: 900, category: 'fertilizer', date: '2026-11-22' }, signal);
    await reject(runner.run('propose_log_cost', { amount: 900, category: 'seeds', date: '2026-11-21' }, signal), /^date_not_in_message/);
    expect(reminderDay({ date: '2026-12-10' }, TODAY, farmerSaid(['১০ তারিখে মনে করিয়ে দিন'], TODAY))).toBe('2026-12-10');
    expect(() => reminderDay({ date: '2026-12-10' }, TODAY, farmerSaid(['মনে করিয়ে দিন'], TODAY))).toThrow(/date_not_in_message/);
    expect(reminderDay({ date: 'tomorrow' }, TODAY, farmerSaid([''], TODAY))).toBe('2026-11-29');
  });
});

describe('Bangla cost categories', () => {
  const cat = async (category: string) => {
    const { runner } = setup();
    await runner.run('propose_log_cost', { amount: 900, category }, signal);
    return (runner.actions!().proposals[0] as any).category;
  };

  it('maps farmer words to the app categories', async () => {
    for (const word of ['সার', 'ইউরিয়া', 'টিএসপি', 'পটাশ', 'ডিএপি', 'জৈব সার', 'ইউরিয়া সার']) expect(await cat(word)).toBe('fertilizer');
    for (const word of ['বীজ', 'চারা']) expect(await cat(word)).toBe('seeds');
    for (const word of ['কীটনাশক', 'ছত্রাকনাশক', 'বিষ']) expect(await cat(word)).toBe('pesticide');
    for (const word of ['সেচ', 'পানি']) expect(await cat(word)).toBe('irrigation');
    for (const word of ['মজুরি', 'কামলা', 'শ্রমিক']) expect(await cat(word)).toBe('labor');
    for (const word of ['চাষ', 'হাল', 'ট্রাক্টর']) expect(await cat(word)).toBe('tillage');
  });

  it('unknown words still fail', async () => {
    const { runner } = setup();
    await reject(runner.run('propose_log_cost', { amount: 900, category: 'জাদু' }, signal), /^category_invalid/);
  });
});

describe('seasons read', () => {
  it('asks for 100 seasons, the same as the app list, in one GET', async () => {
    const { runner, calls } = setup();
    await runner.run('propose_log_cost', { amount: 900, category: 'fertilizer' }, signal);
    const list = calls.filter((c) => /\/seasons\?/.test(c.path));
    expect(list).toHaveLength(1);
    expect(list[0].path).toContain('pageSize=100');
    expect(list[0].path).not.toContain('orderBy'); // would drop seasons that have no updatedAt
  });
});

describe('"saved" claims', () => {
  const card = [{ id: 'p_abcdef123', kind: 'remember_fact', text: 'abc', category: 'farm' }] as any;

  it('replaces a sentence that says it was saved', () => {
    expect(stripSavedClaims('ঠিক আছে। সেভ হয়েছে।', 'bn', [], [])).toBe('ঠিক আছে। আমি নিজে কিছু সেভ করিনি; কার্ডে "হ্যাঁ" চাপলে তবেই সেভ হয়।');
    expect(stripSavedClaims('আপনার খরচ সেভ করা হয়েছে। আর কিছু?', 'bn', card, [])).toBe(`${proposalsSentence(card, [], 'bn')} আর কিছু?`);
    expect(stripSavedClaims('Done, I saved it. Anything else?', 'en', [], [])).toMatch(/^I have not saved anything myself/);
    expect(stripSavedClaims('Your cost has been saved.', 'en', card, [])).toBe(proposalsSentence(card, [], 'en'));
  });

  it('leaves alone text that does not claim a save', () => {
    for (const t of [
      'আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?',
      'কার্ডে "হ্যাঁ, সেভ করুন" চাপুন, তখন সেভ হবে।',
      'এখনও সেভ হয়নি।',
      'Nothing has been saved yet.',
      'Tap "Yes" and it will be saved.',
      'I have not saved anything.',
    ]) {
      expect(stripSavedClaims(t, /[ঀ-৿]/.test(t) ? 'bn' : 'en', card, [])).toBe(t);
    }
  });

  it('runAssistantTurn: a model that claims "saved" after a farmer "হ্যাঁ" is corrected, nothing is proposed', async () => {
    const { runner } = setup();
    const out = await runAssistantTurn(
      req({ message: 'হ্যাঁ', history: [{ role: 'user', text: 'আজ ৯০০ টাকার সার কিনলাম' }, { role: 'assistant', text: 'সার খরচ ৳৯০০ লিখব?' }] }),
      { generate: scripted(text('ঠিক আছে, ৳৯০০ সেভ হয়ে গেছে।')), tools: runner, charge: async () => ({ ok: true }), systemInstruction: 'S' }
    );
    if (out.kind !== 'ok') throw new Error(out.kind);
    expect(out.response.text).not.toMatch(/সেভ হয়ে গেছে/);
    expect(out.response.text).toContain('হ্যাঁ');
    expect(out.response.proposals).toEqual([]);
  });
});

describe('farmerTextsOf', () => {
  it('the new message and the last 2 user turns, never the assistant text', () => {
    const history = [
      { role: 'user' as const, text: 'u1' },
      { role: 'assistant' as const, text: 'a1' },
      { role: 'user' as const, text: 'u2' },
      { role: 'assistant' as const, text: 'a2' },
      { role: 'user' as const, text: 'u3' },
      { role: 'assistant' as const, text: 'a3' },
    ];
    expect(farmerTextsOf({ message: 'now', history })).toEqual(['now', 'u2', 'u3']);
    expect(farmerTextsOf({ message: 'now', history: [] })).toEqual(['now']);
  });
});
