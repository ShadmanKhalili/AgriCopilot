import React from 'react';
import { PhoneCall, VolumeX, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Language } from '../../utils/translations';
import { speakChecked, type SpeakOptions, type SpeakResult } from '../../utils/speech';

/** `no-voice`: the phone has no Bangla voice. `no-sound`: it should speak, but nothing is heard. */
export type VoiceTrouble = 'no-voice' | 'no-sound';

const HELP_ID = 'voice-help';
const HELP_MS = 15000;

const TEXT: Record<VoiceTrouble, { bn: [string, string]; en: [string, string] }> = {
  'no-voice': {
    bn: ['এই ফোনে বাংলা কণ্ঠ নেই', 'কথা বলে জানতে কৃষি কল সেন্টারে ফোন করুন। ফোনের সেটিংসে Text-to-speech-এ বাংলা যোগ করলে অ্যাপও পড়ে শোনাবে।'],
    en: ['This phone has no Bangla voice', 'To ask by talking, call the Krishi Call Centre. If you add Bangla under Text-to-speech in the phone settings, the app can read aloud too.'],
  },
  'no-sound': {
    bn: ['শব্দ আসছে না', 'ফোনের আওয়াজ বাড়িয়ে আবার চাপ দিন। না হলে কৃষি কল সেন্টারে ফোন করুন।'],
    en: ['No sound is coming', 'Turn the phone volume up and tap again. If that does not help, call the Krishi Call Centre.'],
  },
};

/**
 * Shown when the app cannot be heard. The farmer who needs the voice may not
 * read, so the pictures carry it: a crossed-out speaker, then a green phone.
 */
export function VoiceHelp({ trouble, lang, onClose }: { trouble: VoiceTrouble; lang: Language; onClose: () => void }) {
  const bn = lang === 'bn';
  const [title, body] = TEXT[trouble][bn ? 'bn' : 'en'];
  return (
    <div
      role="alert"
      className="w-[min(22rem,calc(100vw-2rem))] rounded-3xl border-2 border-amber-300 dark:border-amber-800 bg-white dark:bg-[#0c1c13] p-4 shadow-xl space-y-3 text-stone-900 dark:text-white"
    >
      <div className="flex items-start gap-3">
        <span className="shrink-0 w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 flex items-center justify-center" aria-hidden="true">
          <VolumeX className="w-8 h-8" />
        </span>
        <p className="flex-1 min-w-0 pt-1 text-lg font-bold leading-snug">{title}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label={bn ? 'বন্ধ করুন' : 'Close'}
          className="shrink-0 -mr-1 -mt-1 w-12 h-12 rounded-full flex items-center justify-center text-stone-600 dark:text-stone-300"
        >
          <X className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>
      <p className="text-base leading-snug text-stone-700 dark:text-stone-300">{body}</p>
      <a
        href="tel:16123"
        className="flex items-center justify-center gap-3 min-h-[56px] rounded-2xl bg-emerald-700 text-white text-xl font-bold active:scale-[0.98] transition-transform"
      >
        <PhoneCall className="w-7 h-7" aria-hidden="true" />
        <span>{bn ? '১৬১২৩' : '16123'}</span>
      </a>
    </div>
  );
}

export const showVoiceHelp = (trouble: VoiceTrouble, lang: Language): void => {
  toast.custom(<VoiceHelp trouble={trouble} lang={lang} onClose={() => toast.dismiss(HELP_ID)} />, { id: HELP_ID, duration: HELP_MS });
};

export const hideVoiceHelp = (): void => toast.dismiss(HELP_ID);

/** Whether an answer read out by itself has already shown the help on this visit. */
let shownWithoutTap = false;

interface SpeakOrHelpOptions extends Pick<SpeakOptions, 'rate' | 'onEnd'> {
  /** The voice turned out to be silent, or to speak after all. */
  onHeard?: (heard: boolean) => void;
  /** False when the app speaks by itself: the help then shows once a visit, not every time. */
  tapped?: boolean;
}

/**
 * Read aloud, and when nothing can be heard show what to do instead. Every
 * "Listen" in the app goes through here.
 */
export const speakOrHelp = async (text: string, lang: Language, options: SpeakOrHelpOptions = {}): Promise<SpeakResult> => {
  const { onHeard, tapped = true, ...rest } = options;
  const help = (trouble: VoiceTrouble) => {
    if (!tapped) {
      if (shownWithoutTap) return;
      shownWithoutTap = true;
    }
    showVoiceHelp(trouble, lang);
  };
  let helped = false;
  const result = await speakChecked(text, lang, {
    ...rest,
    onStart: () => {
      if (helped) hideVoiceHelp();
      helped = false;
      onHeard?.(true);
    },
    onProblem: (problem) => {
      onHeard?.(false);
      // The browser wants a tap first. The Listen button is there for that.
      if (problem === 'blocked') return;
      helped = true;
      help('no-sound');
    },
  });
  if (result === 'started') hideVoiceHelp();
  else help(result === 'no-voice' ? 'no-voice' : 'no-sound');
  return result;
};
