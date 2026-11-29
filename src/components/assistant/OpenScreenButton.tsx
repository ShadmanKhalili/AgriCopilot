import React from 'react';
import { Calculator, Camera, Cloud, FlaskConical, HeartHandshake, Landmark, type LucideIcon } from 'lucide-react';
import type { OpenScreen } from '../../constants/assistant';
import { openScreenLabel, type ViewLang } from './assistantView';

const ICONS: Record<OpenScreen['screen'], LucideIcon> = {
  crop_doctor_camera: Camera,
  dose_calculator: FlaskConical,
  profit: Calculator,
  gov_schemes: Landmark,
  weather: Cloud,
  expert_request: HeartHandshake,
};

interface Props {
  screen: OpenScreen;
  lang: ViewLang;
  onOpen: (screen: OpenScreen) => void;
}

/** A big button under an answer that takes the farmer to the screen the answer is about. */
export function OpenScreenButton({ screen, lang, onOpen }: Props) {
  const Icon = ICONS[screen.screen] ?? Calculator;
  const label = openScreenLabel(screen.screen, lang);
  return (
    <button
      type="button"
      onClick={() => onOpen(screen)}
      aria-label={label}
      className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl border-2 border-emerald-700 dark:border-emerald-500 bg-white dark:bg-[#0c1c13] text-emerald-800 dark:text-emerald-300 text-base font-bold leading-snug active:scale-[0.98] transition-transform"
    >
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
