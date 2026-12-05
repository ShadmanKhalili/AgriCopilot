import React, { useState } from 'react';
import { Ruler } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { LandUnit } from '../../../netlify/functions/_shared/farm-record-model';
import { formatNumber, LAND_UNIT_LABELS } from '../../utils/profitPlan';
import {
  editedLandDecimals,
  landDisplay,
  type LandAnswers,
  type LandFacts,
  type LandFactsSource,
  type LandTenure,
} from '../../utils/landFacts';
import NumberField from '../profit/NumberField';
import Chip from '../farmRecord/Chip';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  /** What the schemes are matched with, and where it came from. */
  facts: LandFacts & { source: LandFactsSource };
  /** The saved quick answers (used to fill the form when editing). */
  answers: LandAnswers;
  onSave: (answers: LandAnswers) => void;
  /** True for a guest: the answers stay on this phone. */
  guest: boolean;
}

/** Units offered for the quick answer, most used first. */
const UNITS: LandUnit[] = ['bigha', 'decimal', 'katha', 'acre'];

const TENURE_WORDS: Record<LandTenure, { bn: string; en: string }> = {
  owner: { bn: 'নিজের জমি', en: 'My own land' },
  tenant: { bn: 'বর্গা / লিজ', en: 'Sharecropped / leased' },
};

const landText = (decimals: number, lang: Language): string => {
  const { size, unit } = landDisplay(decimals);
  return `${formatNumber(size, lang)} ${LAND_UNIT_LABELS[unit][lang]}`;
};

/**
 * Phase 14: the farmer's land size and tenure for scheme matching. With plots
 * in the farm record it only shows what the plots say (plots win). Without
 * plots it asks two quick questions, and "জমির তথ্য বদলান" changes them.
 */
export default function LandFactsCard({ lang, facts, answers, onSave, guest }: Props) {
  const bn = lang === 'bn';
  const fromPlots = facts.source === 'plots';
  const hasAnswers = facts.source === 'answers';
  const [editing, setEditing] = useState(false);
  const [size, setSize] = useState<number | null>(null);
  const [unit, setUnit] = useState<LandUnit>('bigha');
  const [tenure, setTenure] = useState<LandTenure | null>(null);
  const [error, setError] = useState('');

  const open = () => {
    if (answers.landDecimals !== null) {
      const shown = landDisplay(answers.landDecimals);
      setSize(shown.size);
      setUnit(shown.unit);
    } else {
      setSize(null);
      setUnit('bigha');
    }
    setTenure(answers.landTenure);
    setError('');
    setEditing(true);
  };

  const save = () => {
    const decimals = size === null ? null : editedLandDecimals(size, unit, answers.landDecimals);
    if (size !== null && decimals === null) {
      setError(bn ? 'জমির মাপ ঠিক নেই। আবার লিখুন।' : 'That land size does not look right. Please type it again.');
      return;
    }
    if (decimals === null && tenure === null) {
      setError(bn ? 'অন্তত একটি উত্তর দিন।' : 'Please answer at least one question.');
      return;
    }
    onSave({ landDecimals: decimals, landTenure: tenure });
    setEditing(false);
  };

  const summaryParts: string[] = [];
  if (facts.landDecimals !== null) summaryParts.push(landText(facts.landDecimals, lang));
  if (facts.tenure) summaryParts.push(TENURE_WORDS[facts.tenure][lang]);
  else if (fromPlots) summaryParts.push(bn ? 'নিজের ও বর্গা/লিজ দুই রকম জমি' : 'Both own and rented land');
  const summary = summaryParts.join(' · ');
  const sourceLine = fromPlots
    ? bn
      ? 'আপনার খামারের হিসাবের জমি থেকে। বদলাতে খামারের হিসাবে জমি বদলান।'
      : 'From the plots in your farm record. Change them in the farm record.'
    : guest
      ? bn
        ? 'আপনার নিজের উত্তর, শুধু এই ফোনে রাখা আছে।'
        : 'Your own answer, kept on this phone only.'
      : bn
        ? 'আপনার নিজের উত্তর, আপনার অ্যাকাউন্টে রাখা আছে।'
        : 'Your own answer, kept in your account.';

  const showForm = editing || (!fromPlots && !hasAnswers);

  return (
    <section
      aria-labelledby="land-facts-title"
      className="rounded-3xl bg-white dark:bg-[#0c1c13] border border-stone-200 dark:border-emerald-900/50 p-4 shadow-sm space-y-3"
    >
      <div className="flex items-start gap-3">
        <Ruler className="w-7 h-7 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h3 id="land-facts-title" className="text-lg font-bold text-stone-900 dark:text-stone-50 leading-snug">
            {showForm && !editing
              ? bn ? 'আপনার জমির কথা বলুন' : 'Tell us about your land'
              : bn ? 'আপনার জমি' : 'Your land'}
          </h3>
          {showForm && !editing ? (
            <p className="text-base text-stone-700 dark:text-stone-300">
              {bn
                ? 'কিছু সুবিধা শুধু ছোট কৃষক বা বর্গাচাষিদের জন্য। দুটি প্রশ্নের উত্তর দিলে ঠিক সুবিধাগুলো দেখাতে পারব।'
                : 'Some help is only for small farmers or sharecroppers. Answer two questions and we can show the right ones.'}
            </p>
          ) : (
            !editing && (
              <>
                <p className="text-base font-bold text-stone-900 dark:text-stone-50">{summary}</p>
                <p className="text-sm text-stone-600 dark:text-stone-400">{sourceLine}</p>
              </>
            )
          )}
        </div>
        {!showForm && summary && <ListenButton text={`${summary}। ${sourceLine}`} lang={lang} variant="icon" />}
      </div>

      {showForm ? (
        <div className="space-y-4">
          <NumberField
            id="land-answer-size"
            label={bn ? '১. আপনার মোট কতটুকু জমি চাষ করেন?' : '1. How much land do you farm in all?'}
            lang={lang}
            value={size}
            onValue={setSize}
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label={bn ? 'মাপের একক' : 'Unit'}>
            {UNITS.map((u) => (
              <Chip key={u} selected={unit === u} onClick={() => setUnit(u)}>
                {LAND_UNIT_LABELS[u][lang]}
              </Chip>
            ))}
          </div>

          <div>
            <p className="block text-base font-bold text-stone-800 dark:text-stone-100 mb-2">
              {bn ? '২. জমি নিজের, না বর্গা/লিজ?' : '2. Is the land your own, or sharecropped / leased?'}
            </p>
            <div className="flex flex-wrap gap-2" role="group">
              {(['owner', 'tenant'] as LandTenure[]).map((t) => (
                <Chip key={t} selected={tenure === t} onClick={() => setTenure(tenure === t ? null : t)}>
                  {TENURE_WORDS[t][lang]}
                </Chip>
              ))}
            </div>
            <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">
              {bn
                ? 'দুই রকম জমি থাকলে খামারের হিসাবে আলাদা করে জমি যোগ করুন।'
                : 'If you have both kinds, add each plot in the farm record.'}
            </p>
          </div>

          {error && (
            <p role="alert" className="text-base font-bold text-rose-800 dark:text-rose-300">
              {error}
            </p>
          )}

          <div className={editing ? 'grid grid-cols-2 gap-2' : ''}>
            {editing && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="w-full min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-stone-600 text-base font-bold text-stone-800 dark:text-stone-100 active:scale-[0.98]"
              >
                {bn ? 'থাক' : 'Cancel'}
              </button>
            )}
            <button
              type="button"
              onClick={save}
              className="w-full min-h-[56px] rounded-2xl bg-emerald-700 text-white text-base font-bold active:scale-[0.98]"
            >
              {bn ? 'রাখুন' : 'Save'}
            </button>
          </div>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {guest
              ? bn ? 'উত্তর শুধু এই ফোনে থাকবে।' : 'Your answers stay on this phone.'
              : bn ? 'উত্তর আপনার অ্যাকাউন্টে থাকবে।' : 'Your answers are kept in your account.'}
          </p>
        </div>
      ) : (
        hasAnswers && (
          <button
            type="button"
            onClick={open}
            className="w-full min-h-[52px] rounded-2xl border-2 border-emerald-700 dark:border-emerald-500 text-base font-bold text-emerald-800 dark:text-emerald-300 active:scale-[0.98]"
          >
            {bn ? 'জমির তথ্য বদলান' : 'Change land details'}
          </button>
        )
      )}
    </section>
  );
}
