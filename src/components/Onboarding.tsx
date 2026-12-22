import React, { useEffect, useState } from 'react';
import { ArrowLeft, Leaf } from 'lucide-react';
import type { Language } from '../utils/translations';
import { useAppSettings } from '../context/AppSettingsContext';
import { speakWithBrowser, stopSpeaking } from '../utils/speech';
import { toBn } from '../utils/banglaNum';
import ListenButton from './ui/ListenButton';
import AreaPicker, { AREA_TEXT, type AreaResult } from './area/AreaPicker';
import CropPicker from './crop/CropPicker';

type Step = 'language' | 'area' | 'crop';

const TEXT = {
  cropTitle: { bn: 'আপনি প্রধানত কী চাষ করেন?', en: 'What do you mainly grow?' },
  cropHint: { bn: 'একটি বেছে নিন। পরে বদলাতে পারবেন।', en: 'Pick one. You can change it later.' },
  next: { bn: 'পরের ধাপ', en: 'Next' },
  start: { bn: 'শুরু করুন', en: 'Start' },
  skip: { bn: 'পরে করব', en: 'Skip for now' },
  back: { bn: 'পিছনে যান', en: 'Back' },
};

interface Props {
  onDone: () => void;
}

/**
 * The first-run welcome: language, area, main crop. Every step can be skipped,
 * and each prompt is read aloud once the farmer has tapped something (a
 * browser will not speak before the first tap).
 */
export default function Onboarding({ onDone }: Props) {
  const { lang, setLang, setLocation, setPlace, mainCrop, setMainCrop, setHasOnboarded } = useAppSettings();
  const [step, setStep] = useState<Step>('language');
  const [crop, setCrop] = useState<string | null>(mainCrop);

  const tr = (entry: { bn: string; en: string }) => entry[lang];

  useEffect(() => () => stopSpeaking(), []);

  const chooseLanguage = (next: Language) => {
    setLang(next);
    setStep('area');
    speakWithBrowser(`${AREA_TEXT.areaTitle[next]} ${AREA_TEXT.areaHint[next]}`, next);
  };

  const saveArea = ({ location, place }: AreaResult) => {
    setLocation(location);
    setPlace(place);
    goToCrop();
  };

  const goToCrop = () => {
    setStep('crop');
    speakWithBrowser(`${TEXT.cropTitle[lang]} ${TEXT.cropHint[lang]}`, lang);
  };

  const finish = (save: boolean) => {
    if (save && crop) setMainCrop(crop);
    stopSpeaking();
    setHasOnboarded(true);
    onDone();
  };

  const stepNumber = step === 'language' ? 1 : step === 'area' ? 2 : 3;
  const primaryClass =
    'w-full min-h-[60px] rounded-2xl bg-emerald-700 text-white text-xl font-bold active:scale-[0.98] transition-transform disabled:opacity-50';
  const skipClass = 'w-full min-h-[48px] text-base font-bold text-stone-600 dark:text-stone-400 underline underline-offset-4';
  const backClass = 'inline-flex items-center gap-2 min-h-[48px] self-start text-base font-bold text-stone-700 dark:text-stone-300';
  const goBack = () => {
    stopSpeaking();
    setStep(step === 'crop' ? 'area' : 'language');
  };
  const backButton = (
    <button type="button" onClick={goBack} className={backClass}>
      <ArrowLeft className="w-5 h-5" aria-hidden="true" />
      <span>{tr(TEXT.back)}</span>
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'স্বাগতম' : 'Welcome'}
      className="fixed inset-0 z-[100] bg-[#F4F6F4] dark:bg-stone-950 text-stone-900 dark:text-stone-100 overflow-y-auto"
    >
      <div className="min-h-full max-w-md mx-auto flex flex-col px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
            <span className="w-11 h-11 rounded-2xl bg-emerald-700 text-white flex items-center justify-center">
              <Leaf className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold">{lang === 'bn' ? 'স্মার্ট কৃষি সেবা' : 'Smart Agri-Tools'}</span>
          </div>
          <div className="flex items-center gap-1.5" aria-label={lang === 'bn' ? `ধাপ ${toBn(stepNumber)} / ${toBn(3)}` : `Step ${stepNumber} of 3`}>
            {[1, 2, 3].map((n) => (
              <span key={n} className={`h-2.5 rounded-full ${n === stepNumber ? 'w-7 bg-emerald-700' : 'w-2.5 bg-stone-300 dark:bg-stone-600'}`} />
            ))}
          </div>
        </div>

        {step === 'language' && (
          <div className="flex-1 flex flex-col justify-center gap-5">
            <h1 className="text-3xl font-bold text-center leading-snug">
              ভাষা বেছে নিন
              <span className="block text-xl font-bold text-stone-600 dark:text-stone-400 mt-1">Choose your language</span>
            </h1>
            <button type="button" onClick={() => chooseLanguage('bn')} className="w-full min-h-[88px] rounded-2xl bg-emerald-700 text-white text-3xl font-bold active:scale-[0.98] transition-transform">
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => chooseLanguage('en')}
              className="w-full min-h-[88px] rounded-2xl border-2 border-emerald-700 text-emerald-800 text-3xl font-bold active:scale-[0.98] transition-transform bg-white dark:bg-stone-900 dark:text-emerald-300 dark:border-emerald-500"
            >
              English
            </button>
          </div>
        )}

        {step === 'area' && (
          <div className="flex-1 flex flex-col gap-2">
            {backButton}
            <AreaPicker
              lang={lang}
              onSave={saveArea}
              saveLabel={tr(TEXT.next)}
              footer={
                <button type="button" onClick={goToCrop} className={skipClass}>
                  {tr(TEXT.skip)}
                </button>
              }
            />
          </div>
        )}

        {step === 'crop' && (
          <div className="flex-1 flex flex-col gap-4">
            {backButton}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold leading-snug">{tr(TEXT.cropTitle)}</h1>
                <p className="text-base text-stone-700 mt-1">{tr(TEXT.cropHint)}</p>
              </div>
              <ListenButton text={`${tr(TEXT.cropTitle)} ${tr(TEXT.cropHint)}`} lang={lang} variant="icon" />
            </div>

            <CropPicker lang={lang} value={crop} onChange={setCrop} />

            <div className="mt-auto pt-4 space-y-2">
              <button type="button" onClick={() => finish(true)} disabled={!crop} className={primaryClass}>
                {tr(TEXT.start)}
              </button>
              <button type="button" onClick={() => finish(false)} className={skipClass}>
                {tr(TEXT.skip)}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
