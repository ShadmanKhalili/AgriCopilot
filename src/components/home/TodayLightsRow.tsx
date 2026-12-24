import React from 'react';
import { ChevronRight, CloudRain, MapPin, Thermometer } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { signalsSpeech, type TodaySignal, type TodayWeather } from '../../utils/todaySignals';
import toBn from '../../utils/banglaNum';
import { timeLabel } from '../../utils/bnTime';
import ListenButton from '../ui/ListenButton';
import { KIND_ICON, KIND_LABEL, STATUS_STYLE } from '../weather/SignalList';
import { lightWord } from './todayLights';

interface Props {
  lang: Language;
  signals: TodaySignal[];
  weather: TodayWeather;
  /** When the weather was read (ms). Shown, so an older reading never passes for a fresh one. */
  fetchedAt?: number;
  /** The area's name as shown in the header, when known. */
  locationName: string | null;
  onSetArea: () => void;
  onOpenWeather: () => void;
}

/**
 * Today's spray / irrigate / fertilise verdicts in one short row: an icon, the
 * word, and a status mark each (colour is never the only cue), then the
 * temperature and chance of rain in small type. The full sentences are read by
 * Listen and by screen readers.
 */
export default function TodayLightsRow({ lang, signals, weather, fetchedAt, locationName, onSetArea, onOpenWeather }: Props) {
  const bn = lang === 'bn';
  const num = (value: number) => (bn ? toBn(Math.round(value)) : String(Math.round(value)));
  const rain = weather.rainChanceToday;
  const readAt = fetchedAt ? timeLabel(fetchedAt, bn) : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onSetArea}
          className="flex items-center gap-1.5 min-h-[48px] min-w-0 text-left text-base font-bold text-stone-700 dark:text-stone-200"
        >
          <MapPin className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span className="truncate max-w-[150px]">{locationName || (bn ? 'আপনার এলাকা' : 'Your area')}</span>
        </button>
        <ListenButton text={signalsSpeech(signals, lang)} lang={lang} />
      </div>

      <ul className="grid grid-cols-3 gap-2">
        {signals.map((signal) => {
          const style = STATUS_STYLE[signal.status];
          const KindIcon = KIND_ICON[signal.kind];
          const StatusIcon = style.icon;
          return (
            <li
              key={signal.kind}
              aria-label={`${signal.title[lang]}. ${signal.reason[lang]}`}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 py-2 min-h-[88px] text-center ${style.ring}`}
            >
              <span className="flex items-center gap-1 text-stone-800 dark:text-stone-100">
                <KindIcon className="w-6 h-6" aria-hidden="true" />
                <StatusIcon className={`w-5 h-5 ${style.iconColor}`} aria-hidden="true" />
              </span>
              <span className="text-sm font-bold leading-tight text-stone-900 dark:text-white">{KIND_LABEL[signal.kind][lang]}</span>
              <span className="text-sm leading-tight text-stone-800 dark:text-stone-200">{lightWord(signal.kind, signal.status, lang)}</span>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-3 text-sm font-bold text-stone-700 dark:text-stone-300">
          <span className="inline-flex items-center gap-1">
            <Thermometer className="w-4 h-4 text-sky-600" aria-hidden="true" />
            {num(weather.temp)}°
          </span>
          <span className="inline-flex items-center gap-1">
            <CloudRain className="w-4 h-4 text-sky-600" aria-hidden="true" />
            {rain === undefined ? (bn ? 'বৃষ্টি —' : 'Rain —') : bn ? `বৃষ্টি ${num(rain)}%` : `Rain ${num(rain)}%`}
          </span>
        </p>
        <button
          type="button"
          onClick={onOpenWeather}
          className="inline-flex items-center gap-0.5 min-h-[48px] pl-2 text-base font-bold text-emerald-800 dark:text-emerald-300"
        >
          <span>{bn ? 'পুরো আবহাওয়া' : 'Full weather'}</span>
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      {readAt && (
        <p className="text-sm text-stone-600 dark:text-stone-400">{bn ? `${readAt}-এর আবহাওয়া দেখে বলা` : `From the weather at ${readAt}`}</p>
      )}
    </div>
  );
}
