import React, { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { usePanelActive } from '../../context/PanelActive';
import { stopSpeaking } from '../../utils/speech';
import { speakOrHelp } from './voiceHelp';

interface Props {
  /** The text to read aloud. Markdown marks are stripped before speaking. */
  text: string;
  lang: Language;
  /** `icon` shows only the speaker; `full` adds the word "Listen". */
  variant?: 'icon' | 'full';
  className?: string;
  /** Start reading by itself, once, when the button appears: the answer to a spoken question. */
  autoPlay?: boolean;
}

/** Wait a moment before speaking by itself, so the microphone has let go of the sound. */
const AUTO_PLAY_DELAY_MS = 300;

/**
 * Reads a piece of text aloud with the device's own voice. Tapping it again
 * while it is speaking stops it, and so does leaving the screen.
 */
export default function ListenButton({ text, lang, variant = 'full', className = '', autoPlay = false }: Props) {
  const [speaking, setSpeakingState] = useState(false);
  const speakingRef = useRef(false);
  const setSpeaking = (next: boolean) => {
    speakingRef.current = next;
    setSpeakingState(next);
  };
  // A tap that is still waiting for the phone's voice list.
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);

  // Stop when the button leaves the screen, so speech never outlives its card.
  // Only its own speech: another card may be reading.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (speakingRef.current) stopSpeaking();
    };
  }, []);

  const start = async (tapped: boolean) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    let result: Awaited<ReturnType<typeof speakOrHelp>>;
    try {
      result = await speakOrHelp(text, lang, {
        tapped,
        onEnd: () => {
          if (mountedRef.current) setSpeaking(false);
        },
        onHeard: (heard) => {
          if (mountedRef.current) setSpeaking(heard);
        },
      });
    } finally {
      pendingRef.current = false;
    }
    if (result !== 'started') return;
    // The card closed while the voices were loading.
    if (mountedRef.current) setSpeaking(true);
    else stopSpeaking();
  };

  const toggle = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    void start(true);
  };

  // Another screen was opened: this one is kept in the page, but must not keep talking.
  const panelActive = usePanelActive();
  useEffect(() => {
    if (panelActive || !speaking) return;
    stopSpeaking();
    setSpeaking(false);
  }, [panelActive, speaking]);

  const startRef = useRef(start);
  startRef.current = start;
  const autoPlayedRef = useRef(false);
  const mayAutoPlay = autoPlay && panelActive;
  useEffect(() => {
    if (!mayAutoPlay || autoPlayedRef.current) return;
    const timer = setTimeout(() => {
      autoPlayedRef.current = true;
      // The farmer has put the phone away: do not talk from a pocket.
      if (document.visibilityState === 'hidden') return;
      void startRef.current(false);
    }, AUTO_PLAY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mayAutoPlay]);

  const label = speaking
    ? lang === 'bn' ? 'থামান' : 'Stop'
    : lang === 'bn' ? 'শুনুন' : 'Listen';
  const Icon = speaking ? Square : Volume2;

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={speaking}
      className={`inline-flex items-center justify-center gap-2 min-h-[48px] min-w-[48px] rounded-full border font-bold text-sm active:scale-95 transition-transform ${
        speaking
          ? 'border-emerald-700 bg-emerald-700 text-white'
          : 'border-emerald-700 text-emerald-800 dark:text-emerald-300 dark:border-emerald-500'
      } ${variant === 'full' ? 'px-4' : ''} ${className}`}
    >
      <Icon className="w-5 h-5" aria-hidden="true" />
      {variant === 'full' && <span>{label}</span>}
    </button>
  );
}
