import React from 'react';
import { Sprout, Cloud, FileText, Grid, HeartHandshake, Home, MessageCircle, TrendingUp } from 'lucide-react';
import { motion } from 'motion/react';
import { Language, translations } from '../utils/translations';
import { ASSISTANT_NAME, NAMES } from '../constants/names';
import toBn from '../utils/banglaNum';

import type { PillarKey, Tab, UiMode } from '../nav/tabs';

export type { PillarKey };

interface PrimaryNavItem {
  id: string;
  targetTab: Tab;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface Props {
  /** The simple view shows Home, Ask, Crop and Market (weather is reached from Home); the full view keeps the earlier bar. */
  mode: UiMode;
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  lang: Language;
  onOpenAllTools: () => void;
  onSelectPillar?: (pillar: PillarKey) => void;
  /** Live count of experts accepting requests; `null` when unknown (guest / loading). */
  onlineExpertCount?: number | null;
  /** Number of cases with an unread expert reply (per-device read markers). */
  unreadExpertCount?: number;
}

export default function MobileBottomNav({ 
  activeTab, 
  setActiveTab, 
  lang, 
  mode,
  onOpenAllTools,
  onSelectPillar,
  onlineExpertCount,
  unreadExpertCount = 0
}: Props) {
  const t = translations[lang];

  const simple = mode === 'simple';

  const simpleNavItems: PrimaryNavItem[] = [
    { id: 'home', targetTab: 'home', label: NAMES.home[lang], sublabel: '', icon: Home },
    { id: 'ask-assistant', targetTab: 'assistant', label: ASSISTANT_NAME[lang], sublabel: '', icon: MessageCircle },
    { id: 'ask-crop', targetTab: 'agri-copilot', label: NAMES.cropDoctor[lang], sublabel: '', icon: Sprout },
    { id: 'market', targetTab: 'market-connect', label: NAMES.market[lang], sublabel: '', icon: TrendingUp },
  ];

  // Full view: Ask about my crop, Weather, Expert help, My farm record. Specialist tools under "More".
  const fullNavItems: PrimaryNavItem[] = [
    {
      id: 'ask-crop',
      targetTab: 'agri-copilot',
      label: NAMES.cropDoctor[lang],
      sublabel: lang === 'bn' ? 'রোগ ও যত্ন' : 'Disease & Care',
      icon: Sprout,
    },
    {
      id: 'check-weather',
      targetTab: 'weather-advisory',
      label: NAMES.weather[lang],
      sublabel: lang === 'bn' ? 'বৃষ্টি ও রাডার' : 'Rain & Radar',
      icon: Cloud,
    },
    {
      // Human expert support promoted to the primary bar: expert help must be
      // reachable in one tap, not hidden behind "More".
      id: 'expert-help',
      targetTab: 'expert-hub',
      label: NAMES.experts[lang],
      sublabel: lang === 'bn' ? 'মানুষের পরামর্শ' : 'Human advice',
      icon: HeartHandshake,
    },
    {
      id: 'farm-record',
      targetTab: 'farmer-dossier',
      label: NAMES.farmRecord[lang],
      sublabel: lang === 'bn' ? 'হিসাব ও ইতিহাস' : 'Records and history',
      icon: FileText,
    }
  ];

  const primaryNavItems = simple ? simpleNavItems : fullNavItems;

  const isSpecialistToolActive = !primaryNavItems.some(item => item.targetTab === activeTab);

  return (
    <nav 
      aria-label={lang === 'bn' ? 'মোবাইল প্রধান নেভিগেশন' : 'Mobile primary navigation'}
      className={`${simple ? '' : 'md:hidden'} fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0c1c13]/95 backdrop-blur-md border-t border-stone-200/80 dark:border-stone-800 shadow-xs px-2 pt-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] transition-colors duration-200`}
    >
      <div className="flex items-center justify-around max-w-md mx-auto gap-1">
        {primaryNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.targetTab;

          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.targetTab)}
              aria-label={item.label}
              className={`relative flex flex-col items-center justify-center flex-1 py-1 px-0.5 rounded-xl transition-colors duration-150 select-none min-h-[50px] cursor-pointer ${
                isActive ? 'text-emerald-900 dark:text-emerald-200 font-bold' : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 font-medium'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="mobileNavIndicator"
                  className="absolute inset-0 bg-emerald-50/90 dark:bg-emerald-950/60 rounded-xl -z-10 border border-emerald-200/60 dark:border-emerald-800/40"
                  transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                />
              )}

              <div className="p-1">
                <Icon className={`${simple ? 'w-6 h-6' : 'w-5 h-5'} transition-colors ${isActive ? 'text-emerald-800 dark:text-emerald-300 stroke-[2.2]' : 'text-stone-500 dark:text-stone-400 stroke-[1.8]'}`} />
              </div>

              <span className={`${simple ? 'text-sm' : 'text-[11px]'} leading-tight max-w-[76px] text-center`}>
                {item.label}
              </span>

              {/* Badge precedence: a red unread-reply count beats the green
                  availability count. The red badge means "someone answered
                  you" — the strongest reason to open the tab. */}
              {item.id === 'expert-help' && unreadExpertCount > 0 ? (
                <span className="absolute top-0 right-[10%] inline-flex items-center h-4 min-w-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-black ring-2 ring-white dark:ring-[#0c1c13] shadow-xs">
                  {lang === 'bn' ? toBn(unreadExpertCount) : unreadExpertCount}
                </span>
              ) : item.id === 'expert-help' &&
                onlineExpertCount != null &&
                onlineExpertCount > 0 ? (
                <span className="absolute top-0 right-[10%] inline-flex items-center h-4 min-w-4 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-black ring-2 ring-white dark:ring-[#0c1c13] shadow-xs">
                  {lang === 'bn' ? toBn(onlineExpertCount) : onlineExpertCount}
                </span>
              ) : null}
            </button>
          );
        })}

        {/* 4th Button: Specialist Tools Drawer Trigger ("More") */}
        <button
          onClick={() => {
            if (onSelectPillar) {
              onSelectPillar('all');
            }
            onOpenAllTools();
          }}
          aria-haspopup="dialog"
          aria-label={lang === 'bn' ? 'আরও সেবা' : 'More services'}
          className={`relative flex flex-col items-center justify-center flex-1 py-1 px-0.5 rounded-xl transition-colors duration-150 select-none min-h-[50px] cursor-pointer ${
            isSpecialistToolActive ? 'text-emerald-900 dark:text-emerald-200 font-bold' : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 font-medium'
          }`}
        >
          {isSpecialistToolActive && (
            <motion.div
              layoutId="mobileNavIndicator"
              className="absolute inset-0 bg-emerald-50/90 dark:bg-emerald-950/60 rounded-xl -z-10 border border-emerald-200/60 dark:border-emerald-800/40"
              transition={{ type: 'spring', stiffness: 500, damping: 35 }}
            />
          )}
          <div className="p-1">
            <Grid className={`${simple ? 'w-6 h-6' : 'w-5 h-5'} transition-colors ${isSpecialistToolActive ? 'text-emerald-800 dark:text-emerald-300 stroke-[2.2]' : 'text-stone-500 dark:text-stone-400 stroke-[1.8]'}`} />
          </div>
          <span className={`${simple ? 'text-sm' : 'text-[11px]'} leading-tight max-w-[76px] text-center`}>
            {simple ? (lang === 'bn' ? 'সব সেবা' : 'All') : (lang === 'bn' ? 'আরও সেবা' : 'More')}
          </span>
        </button>
      </div>
    </nav>
  );
}
