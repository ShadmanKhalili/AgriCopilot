/**
 * What a line from the crop calendar, or a reminder, asks for. The calendar marks
 * each step with one type, but the words of a step often hold more: "ইউরিয়া
 * দিন, পোকা দেখলে স্প্রে করুন". Pure; used by Home and by the morning briefing.
 */

import type { ActionKind, ActionStatus } from './farm-actions.ts';

const words = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${list.normalize('NFC')})`, 'iu');

const WORDS: Record<ActionKind, RegExp> = {
  spray: words('স্প্রে|ছিটান|কীটনাশক|ছত্রাকনাশক|বালাইনাশক|আগাছানাশক|ওষুধ|ঔষধ|ম্যানকোজেব|কার্বেন্ডাজিম|কপার|সালফার|নিম(?![\\p{L}\\p{M}])(?!\\s*গাছ)|নিমের|নিমতেল|বোর্দো|spray|mancozeb|carbendazim|copper|sul(?:f|ph)ur|neem|bordeaux|(?:pest|insect|fung|herb|weed)icide'),
  fertilise: words(
    'সার(?![\\p{L}\\p{M}])|সারের|সারও|জিংক(?!\\s*(?:সমৃদ্ধ\\s*)?(?:ধান|চাল)(?![\\p{L}\\p{M}])(?!\\s*(?:গাছ|ক্ষেত|খেত|জমি)))|দস্তা|বোরন|চুন(?![\\p{L}\\p{M}])|ইউরিয়া|ডিএপি|টিএসপি|এমওপি|পটাশ|জিপসাম|fertili[sz]er|urea|zinc(?!\\s*(?:rice|paddy))|boron|top[- ]?dress|gypsum|potash|(?:dap|tsp|mop|npk)(?![a-z]|\\s+up)'
  ),
  irrigate: words('সেচ|irrigat'),
};

const KINDS: readonly ActionKind[] = ['spray', 'fertilise', 'irrigate'];

/** The kinds of work a text speaks of. */
export const stepKinds = (text: string | null | undefined): ActionKind[] => {
  const t = String(text ?? '').normalize('NFC');
  return KINDS.filter((kind) => WORDS[kind].test(t));
};

/**
 * True when today's verdict stands against a step that is due today. Spraying and
 * fertilising need a clear "go". Water is held back only by a "no": "look at the
 * soil first" is what a calendar step means anyway.
 */
export const verdictStopsStep = (kind: ActionKind, status: ActionStatus): boolean =>
  kind === 'irrigate' ? status === 'stop' : status !== 'go';
