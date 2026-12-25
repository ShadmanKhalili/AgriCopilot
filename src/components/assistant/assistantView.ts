/**
 * The pure parts of the assistant screen: what is sent as history, how
 * messages are ordered, which words are shown for an error, which source
 * labels sit under an answer. No React and no Firebase here, so all of it is
 * tested without a browser.
 */

import {
  ASSISTANT_SOURCES,
  MAX_OPEN_SCREENS,
  MAX_PROPOSALS,
  SOURCE_LABELS,
  type AssistantHistoryTurn,
  type AssistantProposal,
  type AssistantSource,
  type AssistantToday,
  type OpenScreen,
} from '../../constants/assistant';
import type { Tab } from '../../nav/tabs';
import type { ProposalFailure } from '../../services/assistantActions';
import type { AssistantErrorKind } from '../../services/assistant';
import type { ThreadMessage } from '../../services/assistantThreads';
import { EXPERT_CATEGORIES } from '../../utils/expertTypes';
import toBn from '../../utils/banglaNum';
import { safetyBlockMessage } from '../../utils/safetyBlock';
import type { TodayWeather } from '../../utils/todaySignals';

export type ViewLang = 'bn' | 'en';
export type ChatChannel = ThreadMessage['channel'];

/** The most turns sent as history (the server accepts 12). */
export const HISTORY_MAX_TURNS = 12;
/** The longest history turn (the server accepts 4000 characters). */
export const HISTORY_TEXT_MAX = 4000;
/** The longest question (the server accepts 2000 characters). */
export const QUESTION_MAX = 2000;
/** The longest message the farmer's account can store. */
export const SAVE_TEXT_MAX = 4000;
/** How long the screen waits for a save before it says "not saved" (a write waits for the network). */
export const SAVE_TIMEOUT_MS = 8000;
/** How long the screen waits for the saved conversation before it shows an empty one. */
export const LOAD_TIMEOUT_MS = 10000;

/** One line on the screen: a saved message, or one sent from this phone a moment ago. */
export interface ChatItem {
  /** Stable React key: the saved message's id, or a local one such as `local-3`. */
  key: string;
  role: 'user' | 'assistant';
  text: string;
  channel: ChatChannel;
  /** ISO time, or null for a message made on this phone that the server has not stamped. */
  createdAt: string | null;
  toolCalls?: { name: string; status: string }[];
  /** The sources the server named for this answer. Not stored, so saved answers have none. */
  sources?: AssistantSource[];
  /** False when the message could not be saved to the farmer's account. */
  saved: boolean;
  /** What the assistant offers to save. Kept in memory only: a saved conversation does not have them. */
  proposals?: AssistantProposal[];
  /** Screens the assistant offers to open. In memory only. */
  openScreens?: OpenScreen[];
  /** The id the account gave this message once it was saved, so a reload can hand the cards over. */
  savedId?: string;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Cut to `max` characters without leaving half of an emoji at the end. */
export const clampText = (value: string, max: number): string => {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
};

/** The question to send: one tidy line of at most 2000 characters, or null when there is nothing to ask. */
export const cleanQuestion = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const text = clampText(value.replace(/\s+/g, ' ').trim(), QUESTION_MAX);
  return text || null;
};

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export const chatItemFromThread = (message: ThreadMessage): ChatItem => ({
  key: message.id,
  role: message.role,
  text: message.text,
  channel: message.channel,
  createdAt: message.createdAt,
  ...(message.toolCalls && message.toolCalls.length > 0 ? { toolCalls: message.toolCalls } : {}),
  saved: true,
});

/**
 * Oldest first. A message with no time yet (made on this phone, not stamped by
 * the server) goes after the stamped ones, and messages that tie keep the order
 * they came in.
 */
export const orderChatItems = (items: readonly ChatItem[]): ChatItem[] =>
  items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ta = a.item.createdAt;
      const tb = b.item.createdAt;
      if (ta !== null && tb !== null) return ta === tb ? a.index - b.index : ta < tb ? -1 : 1;
      if (ta === null && tb === null) return a.index - b.index;
      return ta === null ? 1 : -1;
    })
    .map(({ item }) => item);

/**
 * The messages that are on the screen already when the saved conversation is
 * (re)loaded. The saved ones win; of the ones made on this phone, only those not
 * yet kept in the account stay (at the end), because a kept one is in `saved`
 * under its real id and would show twice.
 */
export const mergeLoadedItems = (
  saved: readonly ChatItem[],
  current: readonly ChatItem[],
  unsyncedKeys: ReadonlySet<string>
): ChatItem[] => {
  const savedKeys = new Set(saved.map((entry) => entry.key));
  return orderChatItems([...saved, ...current.filter((entry) => !savedKeys.has(entry.key) && unsyncedKeys.has(entry.key))]);
};

/**
 * The turns sent with a new question: the last 12 finished exchanges, oldest
 * first, each cut to 4000 characters.
 *  - Empty messages are left out.
 *  - A question with no answer (it failed, or it is the one being asked now) is
 *    left out, so the history always reads question, answer, question, answer.
 *  - It starts with a question, never with an answer whose question was cut off.
 *    The one exception is the crop doctor's diagnosis line (an answer on the
 *    'photo' channel): it is context for what follows, so it stays.
 */
export const buildHistory = (items: readonly (Pick<ChatItem, 'role' | 'text'> & { channel?: ChatChannel })[]): AssistantHistoryTurn[] => {
  const turns: (AssistantHistoryTurn & { diagnosis: boolean })[] = [];
  for (const item of items) {
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    const text = clampText(String(item.text ?? '').trim(), HISTORY_TEXT_MAX);
    if (text) turns.push({ role: item.role, text, diagnosis: item.role === 'assistant' && item.channel === 'photo' });
  }
  const answered = turns.filter((turn, index) => turn.role !== 'user' || turns[index + 1]?.role === 'assistant');
  const recent = answered.slice(-HISTORY_MAX_TURNS);
  while (recent.length > 0 && recent[0].role !== 'user' && !recent[0].diagnosis) recent.shift();
  return recent.map(({ role, text }) => ({ role, text }));
};

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const ERROR_KINDS: readonly AssistantErrorKind[] = ['offline', 'limit', 'capacity', 'auth', 'server', 'blocked'];

/** The kind of a failed ask. Anything that is not an AssistantError reads as a server problem. */
export const errorKindOf = (error: unknown): AssistantErrorKind => {
  const kind = (error as { kind?: unknown } | null)?.kind;
  return typeof kind === 'string' && (ERROR_KINDS as readonly string[]).includes(kind) ? (kind as AssistantErrorKind) : 'server';
};

export interface ErrorView {
  text: string;
  /** Asking again can help (a spent daily allowance cannot be fixed by asking again). */
  canRetry: boolean;
  /** Offer the Krishi Call Centre number. */
  showHelpline: boolean;
}

export const errorView = (kind: AssistantErrorKind, lang: ViewLang): ErrorView => {
  const bn = lang === 'bn';
  switch (kind) {
    case 'blocked':
      // The same words the crop doctor shows; asking the same thing again cannot help.
      return { text: safetyBlockMessage(lang), canRetry: false, showHelpline: false };
    case 'offline':
      return {
        text: bn ? 'ইন্টারনেট নেই। সংযোগ ফিরলে আবার চেষ্টা করুন।' : 'No internet connection. Please try again when you are back online.',
        canRetry: true,
        showHelpline: false,
      };
    case 'limit':
      return {
        text: bn ? 'আজকের জিজ্ঞাসার সীমা শেষ। কাল আবার জিজ্ঞাসা করুন।' : 'You have used up your questions for today. Please ask again tomorrow.',
        canRetry: false,
        showHelpline: true,
      };
    case 'capacity':
      return {
        text: bn ? 'আজ সেবাটি খুব ব্যস্ত। একটু পরে আবার চেষ্টা করুন।' : 'The service is very busy today. Please try again a little later.',
        canRetry: true,
        showHelpline: true,
      };
    case 'auth':
      return {
        text: bn
          ? 'আপনার পরিচয় যাচাই করা যায়নি। অ্যাপ বন্ধ করে আবার খুলুন, অথবা আবার ঢুকুন।'
          : 'We could not confirm who you are. Please reopen the app or sign in again.',
        canRetry: true,
        showHelpline: false,
      };
    default:
      return {
        text: bn ? 'এই মুহূর্তে উত্তর দেওয়া গেল না। একটু পরে আবার চেষ্টা করুন।' : 'Sorry, I could not answer just now. Please try again in a moment.',
        canRetry: true,
        showHelpline: true,
      };
  }
};

/** "Call the Krishi Call Centre: 16123", with Bangla numerals in Bangla. */
export const helplineText = (lang: ViewLang): string =>
  lang === 'bn' ? `কৃষি কল সেন্টারে ফোন করুন: ${toBn(16123)}` : 'Call the Krishi Call Centre: 16123';

/** Why starting a guest session failed, in words a farmer can act on. */
export const guestStartErrorText = (error: unknown, lang: ViewLang): string => {
  const bn = lang === 'bn';
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted-operation')) {
    return bn ? 'অতিথি হিসেবে এখন ঢোকা যাচ্ছে না। গুগল দিয়ে ঢুকুন।' : 'Guest mode is unavailable right now. Please sign in with Google.';
  }
  if (code.includes('network-request-failed')) {
    return bn ? 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।' : 'No internet connection. Please retry.';
  }
  return bn ? 'অতিথি হিসেবে শুরু করা যায়নি। আবার চেষ্টা করুন।' : 'Could not start as a guest. Please try again.';
};

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

/**
 * Where each read tool's numbers come from. Only used for answers loaded from
 * the saved conversation, which keeps the tools used but not the sources the
 * server listed. A live answer shows the server's own list.
 */
export const SOURCE_BY_TOOL: Readonly<Record<string, readonly AssistantSource[]>> = {
  get_today_farm_actions: ['rules'],
  get_week_forecast: ['weather_forecast'],
  get_my_season: ['farmer_records'],
  get_my_money: ['farmer_records'],
  get_market_price: ['govt_bulletin'],
  get_price_trend: ['govt_bulletin'],
  get_area_warnings: ['app_data'],
  get_open_tasks: ['farmer_records'],
  lookup_disease: ['app_data'],
};

/** The sources to label under an answer, in a fixed order, each once. */
export const sourcesForItem = (item: Pick<ChatItem, 'role' | 'sources' | 'toolCalls'>): AssistantSource[] => {
  if (item.role !== 'assistant') return [];
  const found = new Set<AssistantSource>();
  if (item.sources) {
    item.sources.forEach((source) => {
      if ((ASSISTANT_SOURCES as readonly string[]).includes(source)) found.add(source);
    });
  } else {
    (item.toolCalls ?? []).forEach((call) => {
      if (call.status !== 'done') return;
      (SOURCE_BY_TOOL[call.name] ?? []).forEach((source) => found.add(source));
    });
  }
  return ASSISTANT_SOURCES.filter((source) => found.has(source));
};

export const sourceLabel = (source: AssistantSource, lang: ViewLang): string => SOURCE_LABELS[source][lang === 'en' ? 'en' : 'bn'];

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

/** The three questions offered on an empty screen. */
export const exampleQuestions = (lang: ViewLang): string[] =>
  lang === 'bn'
    ? ['আজ কি স্প্রে করতে পারি?', 'এই মৌসুমে এ পর্যন্ত কত খরচ হয়েছে?', 'আলুর দাম কত?']
    : ['Can I spray today?', 'How much have I spent this season so far?', 'What is the price of potato?'];

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The farmer's position for a request: 2 decimals (about 1 km), or nothing when there is none. */
export const requestLocation = (
  location: { latitude: number; longitude: number } | null | undefined
): { lat: number; lon: number } | undefined => {
  if (!location) return undefined;
  const { latitude, longitude } = location;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  return { lat: round2(latitude), lon: round2(longitude) };
};

/**
 * Today's reading as the request carries it: what Home shows, plus when it was
 * read. Nothing when there is no reading.
 */
export const todayForRequest = (
  reading: { readingAt: string; weather: TodayWeather } | null | undefined
): AssistantToday | undefined => (reading ? { readingAt: reading.readingAt, ...reading.weather } : undefined);

/** The assistant's answer as it is saved: the account stores at most 4000 characters. */
export const textForSave = (text: string): string => clampText(text.trim(), SAVE_TEXT_MAX);

// ---------------------------------------------------------------------------
// Phase 10: cards that ask before saving
// ---------------------------------------------------------------------------

/** The longest text of a seed field passed to the expert request. */
const SEED_TEXT_MAX = 3000;

const PROPOSAL_KINDS: readonly string[] = ['add_reminder', 'log_cost', 'log_sale', 'set_sowing_date', 'remember_fact'];
const SCREEN_NAMES: readonly string[] = [
  'crop_doctor_camera',
  'dose_calculator',
  'profit',
  'expert_request',
  'gov_schemes',
  'weather',
];

/** The cards to show: well-formed ones only (an id and a known kind), each id once, at most three. */
export const visibleProposals = (value: unknown): AssistantProposal[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: AssistantProposal[] = [];
  for (const entry of value) {
    if (out.length >= MAX_PROPOSALS) break;
    const candidate = entry as { id?: unknown; kind?: unknown } | null;
    if (!candidate || typeof candidate.id !== 'string' || !candidate.id || seen.has(candidate.id)) continue;
    if (typeof candidate.kind !== 'string' || !PROPOSAL_KINDS.includes(candidate.kind)) continue;
    seen.add(candidate.id);
    out.push(entry as AssistantProposal);
  }
  return out;
};

/** The buttons to show: known screens only, each once, at most two. */
export const visibleOpenScreens = (value: unknown): OpenScreen[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: OpenScreen[] = [];
  for (const entry of value) {
    if (out.length >= MAX_OPEN_SCREENS) break;
    const name = (entry as { screen?: unknown } | null)?.screen;
    if (typeof name !== 'string' || !SCREEN_NAMES.includes(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(entry as OpenScreen);
  }
  return out;
};

/**
 * A message without its cards and screen buttons. Those live only in the screen
 * that showed them (their answered state is kept there too), so a message handed
 * to any longer-lived holder, or kept across a sign-in change, must not carry
 * them: a card shown again from a copy would look unanswered.
 */
export const withoutAnswerExtras = <M extends object>(message: M): Omit<M, 'proposals' | 'openScreens'> => {
  const { proposals: _proposals, openScreens: _openScreens, ...rest } = message as M & { proposals?: unknown; openScreens?: unknown };
  return rest;
};

/** True when an answer has cards or buttons to show under it. */
export const hasAnswerExtras = (item: Pick<ChatItem, 'proposals' | 'openScreens'>): boolean =>
  (item.proposals?.length ?? 0) > 0 || (item.openScreens?.length ?? 0) > 0;

/** True for a card that saves into a season when the server found no open season for it. */
export const needsSeason = (proposal: AssistantProposal): boolean =>
  (proposal.kind === 'log_cost' || proposal.kind === 'log_sale' || proposal.kind === 'set_sowing_date') && !proposal.seasonId;

export type ProposalFailReason = ProposalFailure;

/**
 * Where one card is: waiting for a tap, saving, or answered. A failed card says
 * why. `queued` on a saved card means the phone has not heard back from the
 * server yet: the write is kept on the device and goes through with the signal.
 */
export type ProposalCardState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; queued?: boolean }
  | { status: 'declined' }
  | { status: 'failed'; reason: ProposalFailReason };

export const IDLE_CARD: ProposalCardState = { status: 'idle' };

/**
 * The card after executeProposal answered. A save the phone has not heard back
 * about yet (`queued`) still counts as saved: it goes through with the signal.
 * (tsconfig is not strict, so the result is narrowed with `=== true`.)
 */
export const cardStateFromResult = (
  result: { ok: boolean; queued?: boolean; reason?: ProposalFailReason } | null | undefined
): ProposalCardState => {
  if (result && result.ok === true) return result.queued === true ? { status: 'saved', queued: true } : { status: 'saved' };
  return { status: 'failed', reason: result?.reason ?? 'error' };
};

/** Asking again can help (the phone was offline, or something went wrong once). */
export const canRetryProposal = (reason: ProposalFailReason): boolean => reason === 'offline' || reason === 'error';

/** A failed card that asking again cannot fix (and that has its own "leave" button when there is no season): it needs a "dismiss". */
export const needsDismiss = (reason: ProposalFailReason): boolean => reason === 'invalid' || reason === 'denied';

/** The card cannot be answered any more: it was saved, or the farmer said no. */
export const isCardClosed = (state: ProposalCardState): boolean => state.status === 'saved' || state.status === 'declined';

export const proposalFailureText = (reason: ProposalFailReason, lang: ViewLang): string => {
  const bn = lang === 'bn';
  switch (reason) {
    case 'no_season':
      return bn ? 'কোনো চালু মৌসুম নেই' : 'There is no open season';
    case 'invalid':
      return bn ? 'এই তথ্যটি সেভ করা গেল না। আবার বলুন বা লিখুন।' : 'This could not be saved. Please say or type it again.';
    case 'offline':
      return bn ? 'ইন্টারনেট নেই, তাই সেভ হয়নি। সংযোগ এলে আবার চেষ্টা করুন।' : 'No internet, so nothing was saved. Try again when you are back online.';
    case 'denied':
      return bn
        ? 'সেভ করার অনুমতি পাওয়া যায়নি। অ্যাপ বন্ধ করে আবার খুলুন, অথবা আবার ঢুকুন।'
        : 'Permission to save was refused. Please reopen the app or sign in again.';
    default:
      return bn ? 'সেভ করা যায়নি। আবার চেষ্টা করুন।' : 'Could not save. Please try again.';
  }
};

/** Words around the card's buttons and states. */
export const proposalLabels = (lang: ViewLang) =>
  lang === 'bn'
    ? {
        ask: 'সেভ করব?',
        yes: 'হ্যাঁ, সেভ করুন',
        no: 'না',
        saving: 'সেভ হচ্ছে…',
        saved: 'সেভ হয়েছে',
        queued: 'ফোনে রাখা হয়েছে, ইন্টারনেট এলে জমা হবে',
        declined: 'বাদ দেওয়া হলো। কিছু সেভ হয়নি।',
        retry: 'আবার চেষ্টা করুন',
        noSeasonHint: 'আগে লাভ-খরচে একটি মৌসুম শুরু করুন, তারপর আবার বলুন।',
        openProfit: 'লাভ-খরচ খুলুন',
        leave: 'না, থাক',
        dismiss: 'বাদ দিন',
        checkingPrevious: 'আগের তারিখ দেখা হচ্ছে…',
        previousFailed: 'আগের তারিখ দেখা গেল না, তাই এখনই সেভ করা যাবে না।',
      }
    : {
        ask: 'Save this?',
        yes: 'Yes, save it',
        no: 'No',
        saving: 'Saving…',
        saved: 'Saved',
        queued: 'Kept on your phone, it will be stored when you are back online',
        declined: 'Dropped. Nothing was saved.',
        retry: 'Try again',
        noSeasonHint: 'Start a season in Profit & cost first, then ask again.',
        openProfit: 'Open profit & cost',
        leave: 'No, leave it',
        dismiss: 'Dismiss',
        checkingPrevious: 'Checking the earlier date…',
        previousFailed: 'The earlier date could not be read, so it cannot be saved right now.',
      };

/** What a farmer hears for a card: the question, the title and each line. */
export const cardListenText = (view: { title: string; lines: readonly string[] }, lang: ViewLang): string => {
  const parts = [view.title, ...view.lines].map((part) => part.trim().replace(/[.।]+$/, '')).filter(Boolean);
  return `${proposalLabels(lang).ask} ${parts.join(lang === 'bn' ? '। ' : '. ')}`;
};

/**
 * What is read out by itself after a spoken question: the answer, that the AI
 * guessed (when it did), and what the assistant is asking to save. A sowing date
 * is left to its own card, which first looks up the date it would replace.
 */
export const answerSpeech = (
  item: Pick<ChatItem, 'text' | 'proposals'> & { sources?: readonly string[] },
  lang: ViewLang,
  describe: (proposal: AssistantProposal) => { title: string; lines: readonly string[] },
): string => {
  const parts = [item.text.trim()];
  if (item.sources?.includes('ai_estimate')) {
    parts.push(lang === 'bn' ? 'এটি এআই-এর অনুমান, ভুল হতে পারে।' : 'This is an AI estimate and may be wrong.');
  }
  (item.proposals ?? []).forEach((proposal) => {
    if (proposal.kind !== 'set_sowing_date') parts.push(cardListenText(localiseView(describe(proposal), lang), lang));
  });
  return parts.filter(Boolean).join('\n');
};

/** A card's title and lines with Bangla numerals in Bangla, whatever the writer of the text did. */
export const localiseView = (view: { title: string; lines: readonly string[] }, lang: ViewLang): { title: string; lines: string[] } =>
  lang === 'bn' ? { title: toBn(view.title), lines: view.lines.map((line) => toBn(line)) } : { title: view.title, lines: [...view.lines] };

/**
 * How a finished card is told to resultMessage and proposalToolCall
 * (services/assistantActions.ts): 'done', 'declined', or the failure reason, which
 * gives the more exact sentence. Null for a card that has no end yet.
 */
export const cardOutcome = (state: ProposalCardState): 'done' | 'declined' | ProposalFailReason | null => {
  switch (state.status) {
    case 'saved':
      return 'done';
    case 'declined':
      return 'declined';
    case 'failed':
      return state.reason;
    default:
      return null;
  }
};

/**
 * Whether the end of a card is written into the conversation. A save or a "no"
 * is written once. A failure is written the first time only, so tapping "try
 * again" several times does not fill the conversation with the same line.
 */
export const shouldRecordCardEnd = (state: ProposalCardState, failureAlreadyRecorded: boolean): boolean =>
  state.status === 'saved' || state.status === 'declined' || (state.status === 'failed' && !failureAlreadyRecorded);

export type ScreenHost = 'assistant' | 'crop_doctor';

/**
 * The buttons that make sense on a screen. The crop doctor already is the camera
 * and the dose calculator, so it does not offer them to itself.
 */
export const screensForHost = (screens: readonly OpenScreen[], host: ScreenHost): OpenScreen[] =>
  host === 'crop_doctor' ? screens.filter((s) => s.screen !== 'crop_doctor_camera' && s.screen !== 'dose_calculator') : [...screens];

const seedText = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? clampText(text, max) : undefined;
};

/** The crop name passed to the profit screen, or nothing. */
const cleanCrop = (value: unknown): string | undefined => seedText(value, 40);

/** The expert request seed: only the three fields the assistant may set, tidied. */
export const expertSeedFrom = (seed: unknown): { category?: string; crop?: string; diagnosisSummary?: string } => {
  const raw = (seed && typeof seed === 'object' ? seed : {}) as Record<string, unknown>;
  const out: { category?: string; crop?: string; diagnosisSummary?: string } = {};
  const category = seedText(raw.category, 40);
  if (category && EXPERT_CATEGORIES.some((entry) => entry.id === category)) out.category = category;
  const crop = cleanCrop(raw.crop);
  if (crop) out.crop = crop;
  const summary = seedText(raw.diagnosisSummary, SEED_TEXT_MAX);
  if (summary) out.diagnosisSummary = summary;
  return out;
};

/**
 * Where a button goes. Every screen but the expert request is a tab (the profit
 * tab also takes a crop). The expert request is opened by the caller with the
 * seed, so its tab here is only the fallback.
 */
export const openScreenTarget = (screen: OpenScreen): { tab: Tab; payload?: { crop: string } } => {
  switch (screen.screen) {
    case 'profit': {
      const crop = cleanCrop(screen.crop);
      return crop ? { tab: 'krishi-profit', payload: { crop } } : { tab: 'krishi-profit' };
    }
    case 'gov_schemes':
      return { tab: 'gov-schemes' };
    case 'weather':
      return { tab: 'weather-advisory' };
    case 'expert_request':
      return { tab: 'expert-hub' };
    // The crop doctor has no way to be started on the camera from outside, so both open the tab.
    default:
      return { tab: 'agri-copilot' };
  }
};

/** The words on an "open this screen" button. */
export const openScreenLabel = (screen: OpenScreen['screen'], lang: ViewLang): string => {
  const bn = lang === 'bn';
  switch (screen) {
    case 'crop_doctor_camera':
      return bn ? 'ফসলের ছবি তুলুন' : 'Take a crop photo';
    case 'dose_calculator':
      return bn ? 'ফসল ডাক্তারে ডোজ হিসাব' : 'Dose help in Crop Doctor';
    case 'profit':
      return bn ? 'লাভ-খরচ খুলুন' : 'Open profit & cost';
    case 'gov_schemes':
      return bn ? 'সরকারি সুবিধা দেখুন' : 'See government schemes';
    case 'weather':
      return bn ? 'আবহাওয়া দেখুন' : 'See the weather';
    default:
      return bn ? 'বিশেষজ্ঞকে জিজ্ঞাসা করুন' : 'Ask an expert';
  }
};

/**
 * After the saved conversation is read again, the cards of an answer that was
 * saved in the meantime go onto the saved copy of that answer (the saved one has
 * a new id and no cards). `current` is what was on screen before the reload.
 */
export const carryLiveExtras = (merged: readonly ChatItem[], current: readonly ChatItem[]): ChatItem[] => {
  const bySavedId = new Map<string, ChatItem>();
  current.forEach((entry) => {
    if (entry.savedId && ((entry.proposals && entry.proposals.length > 0) || (entry.openScreens && entry.openScreens.length > 0))) {
      bySavedId.set(entry.savedId, entry);
    }
  });
  if (bySavedId.size === 0) return [...merged];
  return merged.map((entry) => {
    const live = bySavedId.get(entry.key);
    if (!live) return entry;
    return {
      ...entry,
      ...(live.proposals ? { proposals: live.proposals } : {}),
      ...(live.openScreens ? { openScreens: live.openScreens } : {}),
    };
  });
};

/** Reject when `promise` has not settled after `ms`. The promise itself is not cancelled. */
export const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
