import React from 'react';
import {
  BookOpen, CloudSun, HeartHandshake, Landmark, TrendingUp, Wallet,
} from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { NAMES } from '../../constants/names';
import toBn from '../../utils/banglaNum';

type IconType = React.ComponentType<{ className?: string }>;

/** How the crop doctor opens: a photo, or live video. */
export type CropDoctorMode = 'static_upload' | 'live_stream';

interface Tool {
  tab: Tab;
  icon: IconType;
  bn: string;
  en: string;
  /** Icon colour, light and dark. */
  tone: string;
}

/**
 * The tools a farmer reaches for most, in the order they are shown. The crop
 * doctor (photo and live video) is not here: the Ask bar above has both buttons
 * and the bottom bar has its tab.
 */
export const HOME_TOOLS: Tool[] = [
  { tab: 'weather-advisory', icon: CloudSun, ...NAMES.weather, tone: 'text-sky-700 dark:text-sky-400' },
  { tab: 'market-connect', icon: TrendingUp, ...NAMES.market, tone: 'text-amber-700 dark:text-amber-400' },
  { tab: 'krishi-profit', icon: Wallet, ...NAMES.profit, tone: 'text-emerald-700 dark:text-emerald-400' },
  { tab: 'expert-hub', icon: HeartHandshake, ...NAMES.experts, tone: 'text-rose-700 dark:text-rose-400' },
  { tab: 'gov-schemes', icon: Landmark, ...NAMES.schemes, tone: 'text-indigo-700 dark:text-indigo-400' },
  { tab: 'farmer-dossier', icon: BookOpen, ...NAMES.farmRecord, tone: 'text-amber-700 dark:text-amber-400' },
];

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
  /** Expert replies the farmer has not read yet. */
  unreadExpertCount: number;
}

/** Six big tiles, two to a row, each at least 72px tall: an icon and a few words. */
export default function ToolGrid({ lang, onNavigate, unreadExpertCount }: Props) {
  const bn = lang === 'bn';
  return (
    <ul className="grid grid-cols-2 gap-3">
      {HOME_TOOLS.map(({ tab, icon: Icon, bn: labelBn, en: labelEn, tone }) => {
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
              <Icon className={`w-8 h-8 ${tone}`} aria-hidden="true" />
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
