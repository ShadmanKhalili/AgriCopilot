/** The screens of the expert request, one question each. Pure, for the node tests. */
export type WizardStep = 'topic' | 'crop' | 'place' | 'problem' | 'photos' | 'urgency' | 'consent' | 'expert';

const ORDER: WizardStep[] = ['topic', 'crop', 'place', 'problem', 'photos', 'urgency', 'consent', 'expert'];

export const WIZARD_QUESTIONS: Record<WizardStep, { bn: string; en: string }> = {
  topic: { bn: 'কোন বিষয়ে পরামর্শ দরকার?', en: 'What do you need help with?' },
  crop: { bn: 'কোন ফসল বা প্রাণী?', en: 'Which crop or animal?' },
  place: { bn: 'আপনার এলাকা কোথায়?', en: 'Where are you?' },
  problem: { bn: 'কী সমস্যা হচ্ছে? বলুন বা লিখুন।', en: 'What is the problem? Say it or type it.' },
  photos: { bn: 'সমস্যার ছবি আছে?', en: 'Do you have photos of the problem?' },
  urgency: { bn: 'কত দ্রুত উত্তর দরকার?', en: 'How soon do you need an answer?' },
  consent: { bn: 'বিশেষজ্ঞ কী কী দেখতে পাবেন?', en: 'What may the expert see?' },
  expert: { bn: 'কোন বিশেষজ্ঞকে চান?', en: 'Which expert do you want?' },
};

/**
 * The place is asked only when the farmer's profile has no district. The
 * profile can load while that screen is open, so the current screen stays.
 */
export function wizardSteps(askPlace: boolean, current: WizardStep): WizardStep[] {
  return ORDER.filter((step) => step !== 'place' || askPlace || current === 'place');
}
