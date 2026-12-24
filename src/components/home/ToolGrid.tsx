import React from 'react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { NAMES } from '../../constants/names';
import toBn from '../../utils/banglaNum';
import Picture from '../ui/Picture';

/** How the crop doctor opens: a photo, or live video. */
export type CropDoctorMode = 'static_upload' | 'live_stream';

interface Tool {
  tab: Tab;
  bn: string;
  en: string;
}

/**
 * The tools a farmer reaches for most, in the order they are shown. Only what
 * has no other door on Home: the crop doctor is in the Ask bar and the bottom
 * bar, the weather is on today's card, market prices are on the price card and
 * the bottom bar, and every service is behind the bottom bar's last button.
 */
export const HOME_TOOLS: Tool[] = [
  { tab: 'krishi-profit', ...NAMES.profit },
  { tab: 'expert-hub', ...NAMES.experts },
  { tab: 'gov-schemes', ...NAMES.schemes },
  { tab: 'farmer-dossier', ...NAMES.farmRecord },
];

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
  /** Expert replies the farmer has not read yet. */
  unreadExpertCount: number;
}

/** Four big tiles, two to a row, each at least 72px tall: a picture and a few words. */
export default function ToolGrid({ lang, onNavigate, unreadExpertCount }: Props) {
  const bn = lang === 'bn';
  return (
    <ul className="grid grid-cols-2 gap-3">
      {HOME_TOOLS.map(({ tab, bn: labelBn, en: labelEn }) => {
        const label = bn ? labelBn : labelEn;
        const badge = tab === 'expert-hub' && unreadExpertCount > 0 ? (bn ? toBn(unreadExpertCount) : String(unreadExpertCount)) : null;
        return (
          <li key={tab} className="min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(tab)}
              aria-label={badge ? (bn ? `${label}, ${badge}টি নতুন উত্তর` : `${label}, ${badge} new ${unreadExpertCount === 1 ? 'reply' : 'replies'}`) : undefined}
              className="relative flex flex-col items-center justify-center gap-1.5 w-full min-h-[88px] rounded-2xl border border-stone-200 dark:border-emerald-900/50 bg-white dark:bg-[#0c1c13] px-2 py-3 text-center shadow-sm active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
            >
              <Picture name={tab} className="w-14 h-14" />
              <span className="text-base font-bold leading-snug text-stone-900 dark:text-white">{label}</span>
              {badge && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 min-w-[24px] h-6 px-1.5 rounded-full bg-rose-700 text-white text-sm font-bold flex items-center justify-center"
                >
                  {badge}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
