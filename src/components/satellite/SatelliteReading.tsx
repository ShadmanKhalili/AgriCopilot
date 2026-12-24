import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Droplets, Eye, Leaf, Phone } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { translations } from '../../utils/translations';
import { toBn } from '../../utils/banglaNum';
import {
  CROP_STAGES, GREEN_LABEL, OLD_IMAGE_ADVICE, OLD_IMAGE_DAYS, imageAgeDays, imageDateText, WET_LABEL, WET_NOTE, fieldChecks, greenBand, stageAdvice, wetBand,
  type AdviceTone, type CropStage,
} from '../../utils/satelliteAdvice';

interface Props {
  ndvi: number;
  ndmi: number;
  /** The day the picture was taken, 'YYYY-MM-DD'. */
  imageDate: string | null;
  stage: CropStage | null;
  onStage: (stage: CropStage) => void;
  lang: Language;
}

const CARD = 'bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-xs';

const TONE: Record<AdviceTone, string> = {
  fine: 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-100',
  neutral: 'bg-stone-50 border-stone-200 text-stone-900 dark:bg-stone-800/60 dark:border-stone-700 dark:text-stone-100',
  look: 'bg-amber-50 border-amber-300 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-100',
};

/** A real satellite reading, with what it can and cannot tell the farmer. */
export default function SatelliteReading({ ndvi, ndmi, imageDate, stage, onStage, lang }: Props) {
  const [showNumbers, setShowNumbers] = useState(false);
  const t = translations[lang];
  const bn = lang === 'bn';
  const num = (n: number) => (bn ? toBn(n.toFixed(2)) : n.toFixed(2));
  const green = greenBand(ndvi);
  const wet = wetBand(ndmi);
  const age = imageAgeDays(imageDate);
  const old = age === null || age > OLD_IMAGE_DAYS;
  const advice = old && stage ? OLD_IMAGE_ADVICE : stageAdvice(green, stage);

  return (
    <div className="space-y-4">
      <p role="note" className="p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-base font-semibold leading-snug text-amber-950 dark:text-amber-100">
        {bn
          ? 'ছবিটি আপনি যেখানে আছেন তার চারপাশের প্রায় ২০০ মিটার জায়গার। এতে আপনার জমির সাথে আশপাশের জমিও আছে।'
          : 'This picture covers about 200 metres around where you are. It includes other plots as well as yours.'}
      </p>

      <section className={`${CARD} space-y-4`}>
        {imageDate && <p className={`text-base font-bold ${old ? 'text-amber-900 dark:text-amber-200' : 'text-stone-900 dark:text-stone-100'}`}>{imageDateText(imageDate, lang)}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-sm text-stone-600 dark:text-stone-400">
              <Leaf className="w-4 h-4 shrink-0" aria-hidden="true" />
              {bn ? 'কতটা সবুজ' : 'How green'}
            </span>
            <span className="block text-lg font-bold text-stone-900 dark:text-stone-100">{GREEN_LABEL[green][lang]}</span>
          </div>
          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-sm text-stone-600 dark:text-stone-400">
              <Droplets className="w-4 h-4 shrink-0" aria-hidden="true" />
              {bn ? 'কতটা ভেজা' : 'How wet'}
            </span>
            <span className="block text-lg font-bold text-stone-900 dark:text-stone-100">{WET_LABEL[wet][lang]}</span>
          </div>
        </div>

        <p className="text-base leading-relaxed text-stone-700 dark:text-stone-300">{WET_NOTE[lang]}</p>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          {bn
            ? 'উৎস: সেন্টিনেল-২ স্যাটেলাইট, গত ৩০ দিনের সবচেয়ে নতুন পরিষ্কার ছবি'
            : 'Source: Sentinel-2 satellite, the newest clear picture of the last 30 days'}
        </p>
      </section>

      <fieldset className={CARD}>
        <legend className="sr-only">{bn ? 'জমিতে এখন কী অবস্থা?' : 'What is in your field now?'}</legend>
        <p aria-hidden="true" className="mb-3 text-base font-bold text-stone-900 dark:text-stone-100">
          {bn ? 'জমিতে এখন কী অবস্থা?' : 'What is in your field now?'}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {CROP_STAGES.map((s) => {
            const on = s.id === stage;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => onStage(s.id)}
                className={`min-h-[48px] px-4 py-2 rounded-xl border text-left text-base font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                  on
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100'
                }`}
              >
                <span>{s.label[lang]}</span>
                {on && <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <p role="status" data-tone={advice.tone} className={`mt-3 p-3 rounded-xl border text-base leading-relaxed ${TONE[advice.tone]}`}>
          {advice.text[lang]}
        </p>
      </fieldset>

      <section className={`${CARD} space-y-3`}>
        <h3 className="flex items-center gap-2 text-base font-bold text-stone-900 dark:text-stone-100">
          <Eye className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          {bn ? 'জমিতে গিয়ে যা দেখবেন' : 'What to check in your field'}
        </h3>
        <ul className="list-disc pl-5 space-y-1.5 text-base leading-relaxed text-stone-800 dark:text-stone-200">
          {fieldChecks(stage).map((c) => <li key={c.en}>{c[lang]}</li>)}
        </ul>
        <p className="text-base leading-relaxed text-stone-700 dark:text-stone-300">
          {bn
            ? 'সমস্যা দেখলে “ফসলের ডাক্তার”-এ ছবি তুলে দেখান। সার বা ওষুধ দেওয়ার আগে কৃষি কর্মকর্তার সাথে কথা বলুন।'
            : 'If you see a problem, show a photo to the Crop Doctor. Talk to an agriculture officer before using fertiliser or pesticide.'}
        </p>
        <a
          href="tel:16123"
          className="min-h-[48px] w-full px-4 rounded-xl border border-emerald-700 dark:border-emerald-600 text-emerald-800 dark:text-emerald-300 text-base font-bold flex items-center justify-center gap-2"
        >
          <Phone className="w-5 h-5" aria-hidden="true" />
          {bn ? 'কৃষি কল সেন্টার ১৬১২৩' : 'Krishi Call Centre 16123'}
        </a>
      </section>

      <section className={CARD}>
        <button
          type="button"
          aria-expanded={showNumbers}
          onClick={() => setShowNumbers(!showNumbers)}
          className="min-h-[48px] w-full flex items-center justify-between gap-2 text-left text-base font-semibold text-stone-800 dark:text-stone-200 cursor-pointer"
        >
          <span>{bn ? 'মাপের সংখ্যা দেখুন' : 'Show the measured numbers'}</span>
          {showNumbers ? <ChevronUp className="w-5 h-5" aria-hidden="true" /> : <ChevronDown className="w-5 h-5" aria-hidden="true" />}
        </button>
        {showNumbers && (
          <div className="pt-3 space-y-3 text-sm text-stone-700 dark:text-stone-300">
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt>{bn ? 'সবুজের মাপ (NDVI)' : 'Greenness (NDVI)'}</dt>
                <dd className="text-xl font-bold tabular-nums text-stone-900 dark:text-stone-100">{num(ndvi)}</dd>
              </div>
              <div>
                <dt>{bn ? 'ভেজা ভাবের মাপ (NDMI)' : 'Wetness (NDMI)'}</dt>
                <dd className="text-xl font-bold tabular-nums text-stone-900 dark:text-stone-100">{num(ndmi)}</dd>
              </div>
            </dl>
            <p className="leading-relaxed">{t.ndviExplanation}</p>
          </div>
        )}
      </section>
    </div>
  );
}
