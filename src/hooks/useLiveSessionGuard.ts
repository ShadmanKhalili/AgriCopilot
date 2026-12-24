import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { usePanelActive } from '../context/PanelActive';

/**
 * Ends a live video or voice session nobody is using. Before, the microphone,
 * the camera and the paid AI connection stayed on when the farmer opened another
 * screen (with no button left to stop them) or put the phone in a pocket.
 */
export const LEFT_SCREEN_MS = 10_000;
export const PAGE_HIDDEN_MS = 30_000;
export const NOBODY_TALKS_MS = 4 * 60_000;

export type LiveEndReason = 'left' | 'hidden' | 'quiet';

export const liveEndReason = (
  now: number,
  since: { leftAt: number | null; hiddenAt: number | null; lastTalkAt: number }
): LiveEndReason | null => {
  if (since.leftAt !== null && now - since.leftAt >= LEFT_SCREEN_MS) return 'left';
  if (since.hiddenAt !== null && now - since.hiddenAt >= PAGE_HIDDEN_MS) return 'hidden';
  return now - since.lastTalkAt >= NOBODY_TALKS_MS ? 'quiet' : null;
};

const TEXT: Record<LiveEndReason, { bn: string; en: string }> = {
  left: { bn: 'আপনি অন্য পাতায় যাওয়ায় লাইভ বন্ধ করা হয়েছে।', en: 'The live session ended because you opened another screen.' },
  hidden: { bn: 'অ্যাপ সামনে না থাকায় লাইভ বন্ধ করা হয়েছে।', en: 'The live session ended because the app was not in front.' },
  quiet: { bn: 'অনেকক্ষণ কথা না হওয়ায় লাইভ বন্ধ করা হয়েছে।', en: 'The live session ended because nobody spoke for a while.' },
};

interface Options {
  /** A session is running or being connected. */
  live: boolean;
  lang: 'bn' | 'en';
  /** Changes whenever the farmer or the AI says something (for example the length of the transcript). */
  talk: () => number;
  end: () => void;
}

export function useLiveSessionGuard({ live, lang, talk, end }: Options): void {
  const inFront = usePanelActive();
  const latest = useRef({ inFront, lang, talk, end });
  latest.current = { inFront, lang, talk, end };

  useEffect(() => {
    if (!live) return;
    let leftAt: number | null = null;
    let hiddenAt: number | null = null;
    let lastTalkAt = Date.now();
    let said = latest.current.talk();

    const check = () => {
      const now = Date.now();
      const { inFront: front, lang: l, talk: count, end: stop } = latest.current;
      leftAt = front ? null : leftAt ?? now;
      const nowSaid = count();
      if (nowSaid !== said) {
        said = nowSaid;
        lastTalkAt = now;
      }
      const reason = liveEndReason(now, { leftAt, hiddenAt, lastTalkAt });
      if (!reason) return;
      clearInterval(timer);
      stop();
      toast(TEXT[reason][l], { id: 'live-ended', duration: 6000 });
    };
    // A phone may freeze timers while the app is away, so the time away is also
    // checked the moment it comes back.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else {
        check();
        hiddenAt = null;
      }
    };
    const timer = setInterval(check, 2_000);
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [live]);
}
