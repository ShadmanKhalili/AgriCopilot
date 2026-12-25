/**
 * One place for reading text aloud and for voice input.
 *
 * Both use the browser's own speech features, which cost nothing and work
 * without the AI allowance. Screens that want the higher-quality AI voice call
 * `generateSpeech` themselves and fall back to `speakWithBrowser`.
 */

import { spokenWords } from './spokenText';

export type SpeechLang = 'bn' | 'en';

const localeFor = (lang: SpeechLang): string => (lang === 'bn' ? 'bn-BD' : 'en-US');

/** Text with markdown marks removed, so they are not read out as symbols. */
export const plainSpeechText = (text: string): string =>
  String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*#_`>|~]/g, ' ')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

export const canSpeak = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/**
 * Why nothing is heard although the phone took the text: no sound began in time,
 * the voice gave up, or the browser wants a tap on the page first.
 */
export type SpeechProblem = 'silent' | 'failed' | 'blocked';

export interface SpeakOptions {
  rate?: number;
  onEnd?: () => void;
  /** The voice has really begun. May still come after a `silent` problem on a slow phone. */
  onStart?: () => void;
  onProblem?: (problem: SpeechProblem) => void;
}

/** A phone that has not begun to speak after this is treated as silent. Loading a voice can take a few seconds. */
export const SILENT_AFTER_MS = 5000;
const ENDED_AT_ONCE_MS = 300;

/** The wait for the voice now speaking to begin; ended by a new text, a stop, or any sign of life. */
let silenceTimer: ReturnType<typeof setTimeout> | null = null;
const endSilenceWatch = () => {
  if (silenceTimer) clearTimeout(silenceTimer);
  silenceTimer = null;
};

/** Kept so the browser does not drop the text (and its end event) while it is being read. */
let currentUtterance: SpeechSynthesisUtterance | null = null;

/** What happened when we tried to read aloud. */
export type SpeakResult = 'started' | 'no-voice' | 'unsupported';

/**
 * True when one of the voices speaks the language. Bangla needs its own voice:
 * an English voice reading Bangla letters only makes noise. Only Bangla is
 * checked, because every device has some English voice.
 */
export const hasVoiceForLang = (voices: ReadonlyArray<{ lang?: string }>, lang: SpeechLang): boolean => {
  if (lang !== 'bn') return true;
  return voices.some((voice) => String(voice?.lang || '').toLowerCase().replace('_', '-').startsWith('bn'));
};

const installedVoices = (): SpeechSynthesisVoice[] => {
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
};

/**
 * The installed voices. Many browsers load them a moment after the page opens
 * (the `voiceschanged` event), so when the list is empty this waits briefly.
 */
export const waitForVoices = (timeoutMs = 1000): Promise<SpeechSynthesisVoice[]> => {
  if (!canSpeak()) return Promise.resolve([]);
  const now = installedVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    let done = false;
    const synth = window.speechSynthesis;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        synth.removeEventListener?.('voiceschanged', finish);
      } catch {
        // Nothing to remove.
      }
      resolve(installedVoices());
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      synth.addEventListener?.('voiceschanged', finish);
    } catch {
      // The timer still ends the wait.
    }
  });
};

/**
 * Read text aloud with the device's voice. Returns false when the device
 * cannot speak or there is nothing to say, so the caller can show a message.
 * It also returns false when the voice list is loaded and has no voice for the
 * language (use `speakChecked` to tell the two apart).
 */
export const speakWithBrowser = (text: string, lang: SpeechLang, options: SpeakOptions = {}): boolean => {
  if (!canSpeak()) return false;
  const plain = spokenWords(plainSpeechText(text), lang);
  if (!plain) return false;
  try {
    const voices = installedVoices();
    // An empty list may just mean the voices are still loading, so only a loaded list can say no.
    if (voices.length > 0 && !hasVoiceForLang(voices, lang)) return false;
    endSilenceWatch();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(plain);
    utterance.lang = localeFor(lang);
    utterance.rate = options.rate ?? 0.95;
    // Events of a text that was replaced must not end the watch of the new one.
    const isCurrent = () => currentUtterance === utterance;
    const askedAt = Date.now();
    let begun = false;
    utterance.onstart = () => {
      begun = true;
      if (isCurrent()) endSilenceWatch();
      options.onStart?.();
    };
    const finish = () => {
      if (isCurrent()) {
        endSilenceWatch();
        currentUtterance = null;
      }
      options.onEnd?.();
    };
    utterance.onend = () => {
      const wasCurrent = isCurrent();
      finish();
      // "Finished" at once, without ever beginning: nothing was said.
      if (wasCurrent && !begun && Date.now() - askedAt < ENDED_AT_ONCE_MS) options.onProblem?.('silent');
    };
    utterance.onerror = (event) => {
      const code = String(event?.error || '');
      const wasCurrent = isCurrent();
      finish();
      // Stopped by the farmer or by the next text: nothing went wrong.
      if (!wasCurrent || code === 'canceled' || code === 'interrupted') return;
      options.onProblem?.(code === 'not-allowed' ? 'blocked' : 'failed');
    };
    currentUtterance = utterance;
    if (options.onProblem) {
      // The text is not cancelled: a slow voice may still begin, and then onStart says so.
      silenceTimer = setTimeout(() => {
        silenceTimer = null;
        if (isCurrent()) options.onProblem?.('silent');
      }, SILENT_AFTER_MS);
    }
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
};

/**
 * Like `speakWithBrowser`, but says why it did not start: the device cannot
 * speak at all, or it has no voice for the language (for Bangla, none is
 * installed). It waits briefly for the voice list when it is still loading.
 * When the voices are already loaded it speaks at once, inside the tap.
 */
export const speakChecked = async (text: string, lang: SpeechLang, options: SpeakOptions = {}): Promise<SpeakResult> => {
  if (!canSpeak() || !plainSpeechText(text)) return 'unsupported';
  if (lang === 'bn' && installedVoices().length === 0) {
    const voices = await waitForVoices();
    if (voices.length > 0 && !hasVoiceForLang(voices, lang)) return 'no-voice';
  } else if (!hasVoiceForLang(installedVoices(), lang)) {
    return 'no-voice';
  }
  return speakWithBrowser(text, lang, options) ? 'started' : 'unsupported';
};

export const stopSpeaking = (): void => {
  endSilenceWatch();
  currentUtterance = null;
  if (!canSpeak()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Nothing was speaking.
  }
};

const recognitionClass = (): any =>
  typeof window === 'undefined'
    ? null
    : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;

export const canListen = (): boolean => !!recognitionClass();

export interface ListenHandlers {
  onResult: (transcript: string) => void;
  onEnd?: () => void;
  /** `code` is the browser's error name, such as `not-allowed` or `no-speech`. */
  onError?: (code: string) => void;
  /**
   * The words heard so far, while the person is still speaking. When given, the
   * browser also reports unfinished text, which goes here and never to
   * `onResult`; `onResult` still gets only the finished phrase.
   */
  onInterim?: (text: string) => void;
}

/**
 * Listen for one spoken phrase. Returns a function that stops listening, or
 * null when the browser has no voice input.
 */
export const startListening = (lang: SpeechLang, handlers: ListenHandlers): (() => void) | null => {
  const Recognition = recognitionClass();
  if (!Recognition) return null;
  try {
    const recognition = new Recognition();
    recognition.lang = localeFor(lang);
    recognition.continuous = false;
    recognition.interimResults = typeof handlers.onInterim === 'function';
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: any) => {
      const result = event?.results?.[0];
      const transcript = String(result?.[0]?.transcript || '').trim();
      if (!transcript) return;
      // Only when interim text was asked for can a result be unfinished.
      if (handlers.onInterim && result?.isFinal === false) {
        handlers.onInterim(transcript);
        return;
      }
      handlers.onResult(transcript);
    };
    recognition.onerror = (event: any) => handlers.onError?.(String(event?.error || 'unknown'));
    recognition.onend = () => handlers.onEnd?.();
    recognition.start();
    return () => {
      try {
        recognition.stop();
      } catch {
        // Already stopped.
      }
    };
  } catch {
    handlers.onError?.('unknown');
    return null;
  }
};
