import React, { useMemo, useState } from 'react';
import { AlertTriangle, AlertOctagon, Info, ShieldAlert, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Language } from '../utils/translations';
import { toBn } from '../utils/banglaNum';
import { localText, sortAlerts, validUntilText, type WeatherAlertItem } from '../utils/weatherAlertText';

export type { WeatherAlertItem, WeatherAlertKind, WeatherAlertFacts } from '../utils/weatherAlertText';

interface Props {
  alerts: WeatherAlertItem[];
  lang: Language;
}

const severityLabel = (sev: string, lang: Language) => {
  const s = sev.toLowerCase();
  if (s === 'extreme' || s === 'severe') return lang === 'bn' ? 'জরুরি সতর্কতা' : 'Severe warning';
  if (s === 'moderate') return lang === 'bn' ? 'সতর্কতা' : 'Warning';
  return lang === 'bn' ? 'খেয়াল রাখুন' : 'Notice';
};

const getSeverityStyle = (sev: string) => {
  switch (sev.toLowerCase()) {
    case 'extreme':
      return {
        bg: 'bg-red-50 border-red-400 text-red-950 dark:bg-rose-950/40 dark:border-rose-600/40 dark:text-rose-200',
        badge: 'bg-red-700 text-white border-red-800 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40',
        iconWrap: 'bg-red-100 dark:bg-black/20',
        icon: <AlertOctagon className="w-6 h-6 text-red-700 dark:text-rose-400 shrink-0" aria-hidden="true" />,
        inner: 'bg-white/80 border-red-200 dark:bg-black/25 dark:border-white/10',
        divider: 'border-red-200 dark:border-white/10',
      };
    case 'severe':
      return {
        bg: 'bg-red-50 border-red-300 text-red-950 dark:bg-amber-950/40 dark:border-amber-500/40 dark:text-amber-200',
        badge: 'bg-red-700 text-white border-red-800 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
        iconWrap: 'bg-red-100 dark:bg-black/20',
        icon: <AlertTriangle className="w-6 h-6 text-red-700 dark:text-amber-400 shrink-0" aria-hidden="true" />,
        inner: 'bg-white/80 border-red-200 dark:bg-black/25 dark:border-white/10',
        divider: 'border-red-200 dark:border-white/10',
      };
    case 'moderate':
      return {
        bg: 'bg-amber-50 border-amber-400 text-amber-950 dark:bg-yellow-950/30 dark:border-yellow-500/30 dark:text-yellow-200',
        badge: 'bg-amber-200 text-amber-950 border-amber-500 dark:bg-yellow-500/20 dark:text-yellow-300 dark:border-yellow-500/40',
        iconWrap: 'bg-amber-100 dark:bg-black/20',
        icon: <ShieldAlert className="w-6 h-6 text-amber-700 dark:text-yellow-400 shrink-0" aria-hidden="true" />,
        inner: 'bg-white/80 border-amber-200 dark:bg-black/25 dark:border-white/10',
        divider: 'border-amber-200 dark:border-white/10',
      };
    default:
      return {
        bg: 'bg-sky-50 border-sky-300 text-sky-950 dark:bg-blue-950/30 dark:border-blue-500/30 dark:text-blue-200',
        badge: 'bg-sky-100 text-sky-950 border-sky-400 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40',
        iconWrap: 'bg-sky-100 dark:bg-black/20',
        icon: <Info className="w-6 h-6 text-sky-700 dark:text-blue-400 shrink-0" aria-hidden="true" />,
        inner: 'bg-white/80 border-sky-200 dark:bg-black/25 dark:border-white/10',
        divider: 'border-sky-200 dark:border-white/10',
      };
  }
};

export default function SevereWeatherAlerts({ alerts, lang }: Props) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [selectedAlertIndex, setSelectedAlertIndex] = useState(0);

  // Most severe first, so the first card shown is the one that matters most.
  const sorted = useMemo(() => sortAlerts(alerts), [alerts]);

  if (sorted.length === 0) {
    return null;
  }

  const bn = lang === 'bn';
  const activeAlert = sorted[selectedAlertIndex] || sorted[0];
  const currentStyle = getSeverityStyle(activeAlert.severity);
  const local = localText(activeAlert, lang);

  const until = validUntilText(activeAlert.expires, bn);

  const title = local ? local.title : activeAlert.event;
  const countLabel = (i: number) => (bn ? `${toBn(i)}/${toBn(sorted.length)}` : `${i}/${sorted.length}`);

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className={`rounded-2xl border-2 p-4 sm:p-5 transition-all shadow-sm ${currentStyle.bg}`}
    >
      {/* Alert Header Ribbon */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`p-2 rounded-xl shrink-0 ${currentStyle.iconWrap}`}>{currentStyle.icon}</div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-sm font-black px-2 py-0.5 rounded-md border ${currentStyle.badge}`}>
                {severityLabel(activeAlert.severity, lang)}
              </span>
              {sorted.length > 1 && (
                <span className="text-sm font-semibold tabular-nums text-stone-700 dark:text-stone-400">
                  ({countLabel(selectedAlertIndex + 1)})
                </span>
              )}
            </div>
            <h4 className="text-lg font-bold mt-1 leading-snug">{title}</h4>
            {until && <p className="text-base text-stone-700 dark:text-stone-300 mt-0.5 tabular-nums">{until}</p>}
          </div>
        </div>

        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="min-w-[48px] min-h-[48px] flex items-center justify-center shrink-0 rounded-lg bg-black/5 hover:bg-black/10 dark:bg-black/20 dark:hover:bg-black/30 text-stone-800 dark:text-stone-300 transition-colors cursor-pointer"
          aria-label={bn ? 'বিস্তারিত দেখান বা লুকান' : 'Show or hide details'}
          aria-expanded={isExpanded}
        >
          {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
      </div>

      {/* Pager */}
      {sorted.length > 1 && (
        <div className="flex items-center flex-wrap mt-1" role="group" aria-label={bn ? 'সতর্কতার তালিকা' : 'Alert list'}>
          {sorted.map((_, idx) => {
            const selected = selectedAlertIndex === idx;
            return (
              <button
                key={idx}
                onClick={() => setSelectedAlertIndex(idx)}
                className="min-w-[48px] min-h-[48px] flex items-center justify-center cursor-pointer"
                aria-label={
                  bn
                    ? `সতর্কতা ${toBn(idx + 1)}, মোট ${toBn(sorted.length)}টি`
                    : `Alert ${idx + 1} of ${sorted.length}`
                }
                aria-current={selected ? 'true' : undefined}
              >
                <span
                  className={`block h-3 rounded-full transition-all ${
                    selected
                      ? 'w-6 bg-stone-900 dark:bg-white'
                      : 'w-3 bg-stone-400 dark:bg-stone-600'
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Expanded Alert Content */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={`mt-3 pt-3 border-t space-y-3 text-sm overflow-hidden ${currentStyle.divider}`}
          >
            {local ? (
              <p className="text-base leading-relaxed">{local.explain}</p>
            ) : (
              <>
                {activeAlert.headline && activeAlert.headline !== activeAlert.event && (
                  <p className="font-semibold text-base leading-snug">{activeAlert.headline}</p>
                )}
                <p className="leading-relaxed text-sm">{activeAlert.description}</p>
              </>
            )}

            {/* Farm Action Guidance */}
            <div className={`rounded-xl p-3 border ${currentStyle.inner}`}>
              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold text-sm mb-1">
                <span aria-hidden="true">🌾</span>
                <span>{bn ? 'জমিতে কী করবেন' : 'What to do on the farm'}</span>
              </div>
              <p className="text-base leading-relaxed">{local ? local.advice : activeAlert.agroImpact}</p>
            </div>

            {/* Attribution */}
            <div className={`pt-2 flex flex-col sm:flex-row sm:items-center justify-between text-sm text-stone-700 dark:text-stone-400 gap-1 border-t ${currentStyle.divider}`}>
              {activeAlert.kind === 'official' ? (
                <div className="flex items-center gap-1 flex-wrap">
                  <span>{bn ? 'তথ্য উৎস:' : 'Data source:'}</span>
                  {activeAlert.dataSource ? (
                    <a
                      href={activeAlert.dataSource.authorityUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[48px] text-sky-800 hover:text-sky-900 dark:text-cyan-400 dark:hover:text-cyan-300 underline inline-flex items-center gap-1"
                    >
                      <span>{activeAlert.dataSource.name}</span>
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <span>Google Maps</span>
                  )}
                </div>
              ) : (
                <span>{bn ? 'আবহাওয়ার পূর্বাভাস থেকে হিসাব করা অনুমান, সরকারি সতর্কতা নয়।' : 'Worked out from the weather forecast. Not an official warning.'}</span>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
