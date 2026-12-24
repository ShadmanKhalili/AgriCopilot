import React, { useMemo } from 'react';
import { FileText } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { toBn } from '../../utils/banglaNum';
import { readSavedAdvice, type SavedAdvice } from '../../utils/savedAdvice';
import Disclosure from '../ui/Disclosure';

interface Props {
  lang: Language;
  /** Changes when a sheet may have been saved, so the list is read again. */
  refreshKey: unknown;
  onOpen: (sheet: SavedAdvice) => void;
}

/** The advice sheets kept on this phone. Nothing is shown when there are none. */
export default function SavedAdviceList({ lang, refreshKey, onOpen }: Props) {
  const bn = lang === 'bn';
  const sheets = useMemo(readSavedAdvice, [refreshKey]);
  if (sheets.length === 0) return null;
  return (
    <section className="mt-4 print:hidden">
      <Disclosure label={bn ? `রাখা পরামর্শপত্র (${toBn(sheets.length)})` : `Saved advice sheets (${sheets.length})`}>
        <ul className="space-y-2">
          {sheets.map((sheet, i) => (
            <li key={`${sheet.rxId}-${i}`}>
              <button
                type="button"
                onClick={() => onOpen(sheet)}
                className="w-full min-h-[56px] rounded-2xl border border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#0c1c13] px-4 py-2 flex items-center gap-3 text-left"
              >
                <FileText className="w-6 h-6 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span className="min-w-0 text-base text-stone-900 dark:text-stone-100">
                  <span className="block font-bold">{sheet.crop}: {sheet.diseaseName}</span>
                  {sheet.date && <span className="block text-sm text-stone-700 dark:text-stone-300">{sheet.date}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Disclosure>
    </section>
  );
}
