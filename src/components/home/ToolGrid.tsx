import React from 'react';
import {
  BookOpen, CloudSun, HeartHandshake, Landmark, Stethoscope, TrendingUp, Video, Wallet,
} from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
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
  /** For the crop doctor tab: open it in photo or live video mode. */
  mode?: CropDoctorMode;
}

/** The eight tools a farmer reaches for most, in the order they are shown. */
export const HOME_TOOLS: Tool[] = [
  { tab: 'agri-copilot', mode: 'static_upload', icon: Stethoscope, bn: 'ফসলের ডাক্তার', en: 'Crop doctor', tone: 'text-emerald-700 dark:text-emerald-400' },
  { tab: 'agri-copilot', mode: 'live_stream', icon: Video, bn: 'লাইভ ভিডিও', en: 'Live video', tone: 'text-rose-700 dark:text-rose-400' },
  { tab: 'weather-advisory', icon: CloudSun, bn: 'আবহাওয়া', en: 'Weather', tone: 'text-sky-700 dark:text-sky-400' },
  { tab: 'market-connect', icon: TrendingUp, bn: 'বাজার দর', en: 'Market price', tone: 'text-amber-700 dark:text-amber-400' },
  { tab: 'krishi-profit', icon: Wallet, bn: 'লাভ-খরচ', en: 'Profit and cost', tone: 'text-emerald-700 dark:text-emerald-400' },
  { tab: 'expert-hub', icon: HeartHandshake, bn: 'বিশেষজ্ঞ', en: 'Expert', tone: 'text-rose-700 dark:text-rose-400' },
  { tab: 'gov-schemes', icon: Landmark, bn: 'সরকারি সুবিধা', en: 'Govt. schemes', tone: 'text-indigo-700 dark:text-indigo-400' },
  { tab: 'farmer-dossier', icon: BookOpen, bn: 'খামারের খাতা', en: 'Farm record', tone: 'text-amber-700 dark:text-amber-400' },
];

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
  /** Expert replies the farmer has not read yet. */
  unreadExpertCount: number;
  /** Opens the crop doctor in photo or live video mode; without it the tab just opens. */
  onOpenCropDoctor?: (mode: CropDoctorMode) => void;
}

/** Eight big tiles, two to a row, each at least 72px tall: an icon and a few words. */
export default function ToolGrid({ lang, onNavigate, unreadExpertCount, onOpenCropDoctor }: Props) {
  const bn = lang === 'bn';
  return (
    <ul className="grid grid-cols-2 gap-3">
      {HOME_TOOLS.map(({ tab, mode, icon: Icon, bn: labelBn, en: labelEn, tone }) => {
        const label = bn ? labelBn : labelEn;
        const badge = tab === 'expert-hub' && unreadExpertCount > 0 ? (bn ? toBn(unreadExpertCount) : String(unreadExpertCount)) : null;
        return (
          <li key={mode ? `${tab}-${mode}` : tab} className="min-w-0">
            <button
              type="button"
              onClick={() => (mode && onOpenCropDoctor ? onOpenCropDoctor(mode) : onNavigate(tab))}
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
