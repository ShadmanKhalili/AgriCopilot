import React, { useMemo } from 'react';
import type { Language } from '../../utils/translations';
import { CROP_BENCHMARKS } from '../../data/cropBenchmarks';
import type { Sale } from '../../../netlify/functions/_shared/farm-record-model';
import type { Expense } from '../../utils/seasonMath';
import { landInDecimals, type LandUnit } from '../../utils/seasonMath';
import { cropDisplay, monText, takaText } from '../../utils/farmRecordView';
import { formatNumber } from '../../utils/profitPlan';
import { ITEM_WORDS, netWords, seasonSummary, summarySpeech, type CompareFlag } from '../../utils/seasonSummary';
import toBn from '../../utils/banglaNum';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  season: { crop: string; landSize: number; landUnit: LandUnit; harvestMon?: number };
  expenses: Expense[];
  sales: Sale[];
}

const flagText = (flag: CompareFlag, pct: number, lang: Language): string => {
  if (flag === 'ok') return lang === 'bn' ? 'প্রায় সাধারণ' : 'About typical';
  const n = lang === 'bn' ? toBn(Math.abs(pct)) : String(Math.abs(pct));
  if (lang === 'bn') return `${n}% ${flag === 'over' ? 'বেশি' : 'কম'}`;
  return `${n}% ${flag === 'over' ? 'more' : 'less'}`;
};

const flagTone = (flag: CompareFlag): string =>
  flag === 'over'
    ? 'text-rose-800 dark:text-rose-300'
    : flag === 'under'
      ? 'text-emerald-800 dark:text-emerald-300'
      : 'text-stone-700 dark:text-stone-300';

/**
 * The end-of-season summary for a harvested season: costs, sales, net, yield,
 * each cost against the typical cost, and up to three lessons. Anything with
 * no data behind it is left out.
 */
export default function SeasonSummaryCard({ lang, season, expenses, sales }: Props) {
  const bn = lang === 'bn';
  const benchmark = Object.prototype.hasOwnProperty.call(CROP_BENCHMARKS, season.crop) ? CROP_BENCHMARKS[season.crop] : null;
  const summary = useMemo(
    () =>
      seasonSummary({
        season,
        expenses,
        sales,
        benchmark,
        landDecimals: landInDecimals(season.landSize, season.landUnit),
      }),
    [season, expenses, sales, benchmark]
  );
  const net = netWords(summary.net, lang, summary.unsoldMon);
  const crop = cropDisplay(season.crop, lang);
  const listenText = summarySpeech(summary, crop.name, lang);
  const compared = summary.categories.filter((c) => c.flag !== 'ok' || summary.categories.length <= 4);

  return (
    <section
      aria-label={bn ? 'মৌসুমের সারসংক্ষেপ' : 'Season summary'}
      className="rounded-2xl border-2 border-emerald-700/40 dark:border-emerald-800 bg-white dark:bg-stone-900 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-black text-stone-900 dark:text-stone-50">
          {bn ? 'মৌসুমের হিসাব' : 'Season summary'}
        </h3>
        <ListenButton text={listenText} lang={lang} className="shrink-0" />
      </div>

      <dl className="space-y-1 text-base text-stone-800 dark:text-stone-200">
        <div className="flex justify-between gap-3">
          <dt>{bn ? 'মোট খরচ' : 'Total costs'}</dt>
          <dd className="font-bold tabular-nums text-right">
            {summary.costCount > 0 ? takaText(summary.costTotal, lang) : bn ? 'লেখা হয়নি' : 'Not noted'}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>{bn ? 'বিক্রি থেকে আয়' : 'Sales'}</dt>
          <dd className="font-bold tabular-nums text-right">
            {summary.soldMon > 0 ? takaText(summary.revenue, lang) : bn ? 'লেখা হয়নি' : 'Not noted'}
          </dd>
        </div>
        {net && (
          <div className="flex justify-between gap-3">
            <dt>{net.word}</dt>
            <dd
              className={`font-black text-lg tabular-nums text-right ${
                net.tone === 'loss' ? 'text-rose-800 dark:text-rose-300' : net.tone === 'open' ? '' : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {net.amount}
            </dd>
          </div>
        )}
        {summary.yield && (
          <div className="flex justify-between gap-3">
            <dt>{bn ? 'প্রতি বিঘায় ফলন' : 'Yield per bigha'}</dt>
            <dd className="font-bold tabular-nums text-right">
              {monText(summary.yield.perBigha, lang)}
              <span className="block text-sm font-normal text-stone-700 dark:text-stone-300">
                {bn ? 'সাধারণত ' : 'Typical '}
                {monText(summary.yield.typicalPerBigha, lang)}
              </span>
            </dd>
          </div>
        )}
        {summary.soldMon > 0 && season.harvestMon != null && (
          <div className="flex justify-between gap-3">
            <dt>{bn ? 'মোট ফলন / বিক্রি' : 'Harvest / sold'}</dt>
            <dd className="font-bold tabular-nums text-right">
              {formatNumber(season.harvestMon, lang)} / {monText(summary.soldMon, lang)}
            </dd>
          </div>
        )}
      </dl>
      {net?.note && <p className="text-base text-stone-700 dark:text-stone-300">{net.note}</p>}
      {!net && (
        <p className="text-base text-stone-700 dark:text-stone-300">
          {bn ? 'খরচ আর বিক্রি দুটোই লিখলে লাভ বা ক্ষতি দেখা যাবে।' : 'Note both costs and sales to see profit or loss.'}
        </p>
      )}

      {summary.lessons.length > 0 && (
        <div>
          <p className="text-base font-black text-stone-900 dark:text-stone-50 mb-2">{bn ? 'এই মৌসুমের শিক্ষা' : 'Lessons from this season'}</p>
          <ul className="space-y-2">
            {summary.lessons.map((lesson, i) => (
              <li
                key={i}
                className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base text-stone-900 dark:text-white leading-snug"
              >
                {lesson[lang]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {compared.length > 0 && (
        <div>
          <p className="text-base font-black text-stone-900 dark:text-stone-50 mb-2">
            {bn ? 'সাধারণ খরচের সঙ্গে তুলনা' : 'Costs against typical'}
          </p>
          <ul className="space-y-1">
            {compared.map((c) => (
              <li key={c.item} className="flex justify-between gap-3 text-base text-stone-800 dark:text-stone-200">
                <span className="min-w-0">
                  {ITEM_WORDS[c.item][lang === 'bn' ? 'bn' : 'en']}
                  <span className="block text-sm text-stone-700 dark:text-stone-300 tabular-nums">
                    {takaText(c.actual, lang)} · {bn ? 'সাধারণ ' : 'typical '}
                    {takaText(c.typical, lang)}
                  </span>
                </span>
                <span className={`shrink-0 font-bold text-right ${flagTone(c.flag)}`}>{flagText(c.flag, c.pct, lang)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {benchmark && (summary.categories.length > 0 || summary.yield) && (
        <p className="text-sm text-stone-700 dark:text-stone-300">
          {bn
            ? 'সাধারণ মানে দেশের আনুমানিক গড় হিসাব। আপনার জমি ও এলাকায় আলাদা হতে পারে।'
            : 'Typical means a rough national average. Your land and area may differ.'}
        </p>
      )}
    </section>
  );
}
