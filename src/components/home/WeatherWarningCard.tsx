import React from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import type { Language } from '../../utils/translations';
import toBn from '../../utils/banglaNum';
import { localText, validUntilText, type WeatherAlertItem } from '../../utils/weatherAlertText';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  /** Most severe first. */
  alerts: WeatherAlertItem[];
  onOpenWeather: () => void;
}

/**
 * The most serious weather warning, on Home, right above today's lights. Without
 * it a farmer who never opens the Weather screen would read "you can spray today"
 * and miss the warning for the same place. Shows nothing when there is none.
 */
export default function WeatherWarningCard({ lang, alerts, onOpenWeather }: Props) {
  const alert = alerts[0];
  if (!alert) return null;
  const bn = lang === 'bn';
  const text = localText(alert, lang);
  const title = text?.title ?? alert.event;
  const advice = text?.advice ?? alert.agroImpact;
  const until = validUntilText(alert.expires, bn);
  const urgent = alert.severity === 'severe' || alert.severity === 'extreme';
  const more = alerts.length - 1;

  return (
    <section
      aria-label={bn ? 'আবহাওয়ার সতর্কতা' : 'Weather warning'}
      className={`rounded-3xl border-2 p-4 space-y-2 ${
        urgent
          ? 'border-red-300 bg-red-50 dark:border-red-700 dark:bg-red-950/40'
          : 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40'
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className={`w-7 h-7 shrink-0 mt-0.5 ${urgent ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold leading-snug text-stone-900 dark:text-white">{title}</h2>
          {until && <p className="text-sm text-stone-700 dark:text-stone-300">{until}</p>}
        </div>
      </div>
      <p className="text-base leading-relaxed text-stone-900 dark:text-stone-100">{advice}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ListenButton text={`${title}। ${text?.explain ?? ''} ${advice}`} lang={lang} />
        <button
          type="button"
          onClick={onOpenWeather}
          className="inline-flex items-center gap-0.5 min-h-[48px] pl-2 text-base font-bold text-emerald-800 dark:text-emerald-300"
        >
          <span>
            {more > 0
              ? bn ? `আরও ${toBn(more)}টি সতর্কতা` : `${more} more warning${more > 1 ? 's' : ''}`
              : bn ? 'বিস্তারিত দেখুন' : 'See details'}
          </span>
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
