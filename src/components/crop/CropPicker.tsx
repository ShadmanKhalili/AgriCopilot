import React from 'react';
import { Check } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { MAIN_CROPS } from '../../data/mainCrops';

interface Props {
  lang: Language;
  value: string | null;
  onChange: (id: string) => void;
}

/** The big crop buttons shared by the welcome screens and Profile. */
export default function CropPicker({ lang, value, onChange }: Props) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {MAIN_CROPS.map((c) => {
        const selected = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onChange(c.id)}
            aria-pressed={selected}
            className={`relative flex flex-col items-center justify-center gap-1 min-h-[104px] rounded-2xl border-2 active:scale-[0.97] transition-transform ${
              selected
                ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950 dark:border-emerald-500'
                : 'border-stone-200 bg-white dark:bg-stone-900 dark:border-stone-700'
            }`}
          >
            <span className="text-4xl leading-none" aria-hidden="true">{c.emoji}</span>
            <span className="text-base font-bold text-stone-900 dark:text-stone-100">{c[lang]}</span>
            {selected && (
              <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-emerald-700 text-white flex items-center justify-center">
                <Check className="w-4 h-4" aria-hidden="true" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
