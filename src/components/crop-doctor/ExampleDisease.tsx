import React from 'react';
import type { Language } from '../../utils/translations';
import ListenButton from '../ui/ListenButton';

export interface ExampleDiseaseCase {
  titleBn: string;
  titleEn: string;
  descBn: string;
  descEn: string;
  signs: { symptomsBreakdown: string[]; verificationAdvice: string };
}

/**
 * One example disease, to read only. It is never the farmer's own result:
 * nothing here is saved, no confidence or dose is shown, and it does not reach
 * the advice sheet, the recovery tracker or the area report.
 */
export default function ExampleDisease({ lang, example }: { lang: Language; example: ExampleDiseaseCase }) {
  const bn = lang === 'bn';
  const title = bn ? example.titleBn : example.titleEn;
  const desc = bn ? example.descBn : example.descEn;
  const notYours = bn ? 'এটি উদাহরণ, আপনার ফসলের ফল নয়।' : 'This is an example, not a result for your crop.';
  const next = bn
    ? 'আপনার ফসলে এমন দেখলে ছবি তুলে পরীক্ষা করুন। ওষুধ দেওয়ার আগে উপ-সহকারী কৃষি কর্মকর্তা বা ১৬১২৩ নম্বরে জেনে নিন।'
    : 'If your crop looks like this, take a photo and check it. Before using any pesticide, ask your agriculture officer (SAAO) or call 16123.';

  return (
    <section
      aria-label={bn ? `উদাহরণ: ${title}` : `Example: ${title}`}
      className="col-span-full rounded-2xl border-2 border-dashed border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2 text-base text-stone-900 dark:text-stone-100"
    >
      <span className="inline-block rounded-full bg-amber-200 dark:bg-amber-900 px-3 py-1 text-sm font-bold text-amber-950 dark:text-amber-100">
        {bn ? 'উদাহরণ' : 'Example'}
      </span>
      <h4 className="text-lg font-black">{title}</h4>
      <p className="font-bold">{notYours}</p>
      <p>
        <span className="font-bold">{bn ? 'লক্ষণ: ' : 'Signs: '}</span>
        {desc}
      </p>
      {/* The longer notes exist in English only, so the Bangla view leaves them out. */}
      {!bn && (
        <>
          <ul className="list-disc pl-5 space-y-1">
            {example.signs.symptomsBreakdown.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p>{example.signs.verificationAdvice}</p>
        </>
      )}
      <p>{next}</p>
      <ListenButton lang={lang} text={`${title}। ${notYours} ${desc}। ${next}`} />
    </section>
  );
}
