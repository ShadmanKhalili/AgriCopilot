import React, { useEffect, useMemo, useRef } from 'react';
import { Printer, X } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { FarmRecord, StoredRecordScore } from '../../services/farmRecord';
import {
  RECORD_LEVEL_LABELS,
  RECORD_PILLAR_LABELS,
  TENURE_LABELS,
  plotDecimals,
} from '../../../netlify/functions/_shared/farm-record-model';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { formatNumber, LAND_UNIT_LABELS } from '../../utils/profitPlan';
import { cropDisplay, dayText, monText, plotSizeText, profitView, takaText } from '../../utils/farmRecordView';
import { landDisplay } from '../../utils/landFacts';
import { lenderSummary, type LenderSeasonRow } from '../../utils/lenderView';

interface Props {
  lang: Language;
  record: FarmRecord;
  /** The server's record score, or null (guest, signed out, or not calculated yet). */
  score: StoredRecordScore | null;
  farmerName: string;
  district: string;
  upazila: string;
  onClose: () => void;
}

/** Print: A4, black on white, whatever the screen theme. Only while this view is open. */
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  .lender-sheet, .lender-sheet * { color: #000 !important; background: #fff !important; border-color: #555 !important; box-shadow: none !important; }
  .lender-sheet { font-size: 10.5pt; }
}`;

const FARMER = { bn: 'কৃষকের লেখা', en: "Farmer's entry" };
const SERVER = { bn: 'অ্যাপের হিসাব', en: 'Calculated by the server' };

function SourceTag({ lang, which }: { lang: Language; which: 'farmer' | 'server' }) {
  const words = which === 'farmer' ? FARMER : SERVER;
  return (
    <span className="ml-2 inline-block rounded-full border border-stone-400 dark:border-stone-500 px-2 py-0.5 text-xs font-semibold text-stone-700 dark:text-stone-300 align-middle">
      {words[lang]}
    </span>
  );
}

/**
 * Phase 14: "ঋণের জন্য হিসাব" — the farm record as a lender would want to
 * see it. Actuals only (the farmer's own entries and the server's record
 * score), every figure's source labelled, no AI text and no forecasts.
 * Readable on a 375px phone and printable on one A4 page.
 */
export default function LenderView({ lang, record, score, farmerName, district, upazila, onClose }: Props) {
  const bn = lang === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const num = (v: number) => formatNumber(v, lang);
  const summary = useMemo(() => lenderSummary(record), [record]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const place = [upazila, district].filter(Boolean).join(', ');
  const totalLand = record.plots.reduce((sum, p) => sum + plotDecimals(p), 0);
  const totalLandShown = totalLand > 0 ? landDisplay(totalLand) : null;
  const netView = (r: LenderSeasonRow) => profitView({ profit: r.net, revenue: r.revenue, costCount: r.costCount }, lang, r.left);
  const total = profitView({ profit: summary.totals.net, revenue: 0, costCount: 1 }, lang, {
    unsold: summary.totals.unsoldMon > 0 ? summary.totals.unsoldMon : summary.totals.harvestNotWritten > 0 ? null : 0,
    growing: false,
  });

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const yieldText = (r: LenderSeasonRow) =>
    r.yieldPerBigha === null ? '-' : `${num(r.yieldPerBigha)} ${t('মণ/বিঘা', 'mon/bigha')}`;
  const rangeText = (from: string | null, to: string | null) =>
    from && to ? `${dayText(from, lang)} – ${dayText(to, lang)}` : '-';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lender-view-title"
      className="fixed inset-0 z-[70] overflow-y-auto bg-stone-50 dark:bg-stone-950 print:static print:inset-auto print:z-auto print:overflow-visible print:bg-white"
    >
      <style>{PRINT_CSS}</style>
      <div className="lender-sheet mx-auto max-w-3xl px-4 py-4 space-y-4 text-stone-900 dark:text-stone-50 print:max-w-none print:p-0 print:space-y-3">
        {/* Controls: not printed */}
        <div className="flex gap-2 print:hidden sticky top-0 z-10 bg-stone-50 dark:bg-stone-950 py-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 min-h-[56px] rounded-2xl bg-emerald-700 text-white text-lg font-bold flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <Printer className="w-6 h-6" aria-hidden="true" />
            {t('ছাপুন', 'Print')}
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="min-w-[56px] min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-stone-600 flex items-center justify-center text-stone-800 dark:text-stone-100 active:scale-[0.98]"
          >
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>

        {/* Not a <header>: index.css hides every header element in print. */}
        <div className="border-b-2 border-stone-800 dark:border-stone-300 pb-2">
          <h1 id="lender-view-title" className="text-2xl font-black print:text-[16pt]">
            {t('ঋণের জন্য হিসাব', 'Farm record for a lender')}
          </h1>
          <p className="text-base">{t('কৃষকের নিজের লেখা খামারের হিসাব', "The farmer's own farm record")}</p>
          <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-base">
            {farmerName && (
              <div>
                <dt className="inline font-bold">{t('কৃষক: ', 'Farmer: ')}</dt>
                <dd className="inline">{farmerName}</dd>
              </div>
            )}
            {place && (
              <div>
                <dt className="inline font-bold">{t('এলাকা: ', 'Area: ')}</dt>
                <dd className="inline">{place}</dd>
              </div>
            )}
            <div>
              <dt className="inline font-bold">{t('হিসাবের সময়: ', 'Period covered: ')}</dt>
              <dd className="inline">{rangeText(summary.from, summary.to)}</dd>
            </div>
            <div>
              <dt className="inline font-bold">{t('তৈরির তারিখ: ', 'Made on: ')}</dt>
              <dd className="inline">{dayText(dhakaDateString(), lang)}</dd>
            </div>
          </dl>
        </div>

        {/* Land */}
        <section className="break-inside-avoid">
          <h2 className="text-lg font-bold mb-1 print:text-[12pt]">
            {t('জমি', 'Land')}
            <SourceTag lang={lang} which="farmer" />
          </h2>
          {record.plots.length === 0 ? (
            <p className="text-base">{t('কোনো জমি লেখা হয়নি।', 'No land recorded.')}</p>
          ) : (
            <ul className="divide-y divide-stone-200 dark:divide-stone-700 rounded-2xl border border-stone-200 dark:border-stone-700 print:rounded-none">
              {record.plots.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-x-3 px-3 py-2 text-base">
                  <span className="font-bold">{p.name}</span>
                  <span>
                    {plotSizeText(p, lang)} · {TENURE_LABELS[p.tenure]?.[lang] ?? p.tenure}
                  </span>
                </li>
              ))}
              {totalLandShown && (
                <li className="flex justify-between gap-3 px-3 py-2 text-base font-bold">
                  <span>{t('মোট জমি', 'Total land')}</span>
                  <span>
                    {num(totalLandShown.size)} {LAND_UNIT_LABELS[totalLandShown.unit][lang]}
                  </span>
                </li>
              )}
            </ul>
          )}
        </section>

        {/* Seasons */}
        <section>
          <h2 className="text-lg font-bold mb-1 print:text-[12pt]">
            {summary.rows.length > 0
              ? t(`শেষ ${num(summary.rows.length)}টি মৌসুম`, `Last ${summary.rows.length} season${summary.rows.length === 1 ? '' : 's'}`)
              : t('মৌসুম', 'Seasons')}
            <SourceTag lang={lang} which="farmer" />
          </h2>

          {summary.rows.length === 0 ? (
            <p className="text-base">
              {t(
                'এখনো কোনো মৌসুম শেষ হয়নি (ফসল কাটা বা বিক্রি লেখা নেই)।',
                'No finished season yet (no harvest or sale written).'
              )}
            </p>
          ) : (
            <>
              {/* Phone: one card per season */}
              <ul className="space-y-2 print:hidden">
                {summary.rows.map((r) => {
                  const pv = netView(r);
                  return (
                    <li key={r.id} className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3">
                      <p className="text-lg font-bold">
                        {cropDisplay(r.crop, lang).name}
                        <span className="font-normal text-base"> · {plotSizeText(r, lang)}</span>
                      </p>
                      {(r.plotName || r.tenure) && (
                        <p className="text-sm text-stone-700 dark:text-stone-300">
                          {[r.plotName, r.tenure ? TENURE_LABELS[r.tenure][lang] : ''].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="text-sm text-stone-700 dark:text-stone-300">{rangeText(r.from, r.to)}</p>
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-base">
                        <dt>{t('খরচ', 'Costs')}</dt>
                        <dd className="text-right tabular-nums">{r.costCount > 0 ? takaText(r.costTotal, lang) : '-'}</dd>
                        <dt>{t('বিক্রি', 'Sales')}</dt>
                        <dd className="text-right tabular-nums">{r.soldMon > 0 ? takaText(r.revenue, lang) : '-'}</dd>
                        <dt className="font-bold">{t('লাভ / ক্ষতি', 'Profit / loss')}</dt>
                        <dd className="text-right font-bold tabular-nums">{pv.tone && pv.tone !== 'no_costs' ? pv.text : '-'}</dd>
                        <dt>{t('ফলন', 'Harvest')}</dt>
                        <dd className="text-right tabular-nums">
                          {r.harvestMon !== null ? monText(r.harvestMon, lang) : '-'}
                          {r.yieldPerBigha !== null && <span className="block text-sm">{yieldText(r)}</span>}
                        </dd>
                      </dl>
                    </li>
                  );
                })}
                <li className="rounded-2xl border-2 border-stone-800 dark:border-stone-300 p-3">
                  <p className="text-lg font-bold">{t('মোট', 'Total')}</p>
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-base">
                    <dt>{t('খরচ', 'Costs')}</dt>
                    <dd className="text-right tabular-nums">{takaText(summary.totals.costTotal, lang)}</dd>
                    <dt>{t('বিক্রি', 'Sales')}</dt>
                    <dd className="text-right tabular-nums">{takaText(summary.totals.revenue, lang)}</dd>
                    <dt className="font-bold">{t('লাভ / ক্ষতি', 'Profit / loss')}</dt>
                    <dd className="text-right font-bold tabular-nums">{total.tone ? total.text : '-'}</dd>
                    <dt>{t('ফলন', 'Harvest')}</dt>
                    <dd className="text-right tabular-nums">
                      {summary.totals.harvestMon > 0 ? monText(summary.totals.harvestMon, lang) : '-'}
                    </dd>
                  </dl>
                </li>
              </ul>

              {/* Print: one table */}
              <table className="hidden print:table w-full border-collapse text-[10pt]">
                <thead>
                  <tr>
                    {[
                      t('ফসল ও জমি', 'Crop and land'),
                      t('সময়', 'Period'),
                      t('খরচ', 'Costs'),
                      t('বিক্রি', 'Sales'),
                      t('লাভ / ক্ষতি', 'Profit / loss'),
                      t('ফলন', 'Harvest'),
                    ].map((h, i) => (
                      <th key={h} className={`border px-1.5 py-1 font-bold ${i >= 2 ? 'text-right' : 'text-left'}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((r) => {
                    const pv = netView(r);
                    return (
                      <tr key={r.id} className="break-inside-avoid">
                        <td className="border px-1.5 py-1 align-top">
                          {cropDisplay(r.crop, lang).name}
                          <span className="block text-[9pt]">
                            {[plotSizeText(r, lang), r.plotName, r.tenure ? TENURE_LABELS[r.tenure][lang] : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </td>
                        <td className="border px-1.5 py-1 align-top">{rangeText(r.from, r.to)}</td>
                        <td className="border px-1.5 py-1 align-top text-right tabular-nums">
                          {r.costCount > 0 ? takaText(r.costTotal, lang) : '-'}
                        </td>
                        <td className="border px-1.5 py-1 align-top text-right tabular-nums">
                          {r.soldMon > 0 ? takaText(r.revenue, lang) : '-'}
                        </td>
                        <td className="border px-1.5 py-1 align-top text-right tabular-nums">
                          {pv.tone && pv.tone !== 'no_costs' ? pv.text : '-'}
                        </td>
                        <td className="border px-1.5 py-1 align-top text-right tabular-nums">
                          {r.harvestMon !== null ? monText(r.harvestMon, lang) : '-'}
                          {r.yieldPerBigha !== null && <span className="block text-[9pt]">{yieldText(r)}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold">
                    <td className="border px-1.5 py-1" colSpan={2}>{t('মোট', 'Total')}</td>
                    <td className="border px-1.5 py-1 text-right tabular-nums">{takaText(summary.totals.costTotal, lang)}</td>
                    <td className="border px-1.5 py-1 text-right tabular-nums">{takaText(summary.totals.revenue, lang)}</td>
                    <td className="border px-1.5 py-1 text-right tabular-nums">{total.tone ? total.text : '-'}</td>
                    <td className="border px-1.5 py-1 text-right tabular-nums">
                      {summary.totals.harvestMon > 0 ? monText(summary.totals.harvestMon, lang) : '-'}
                    </td>
                  </tr>
                </tfoot>
              </table>

              <p className="mt-2 text-sm print:text-[9pt]">
                {t(
                  'লাভ বা ক্ষতি = বিক্রির আয় - লেখা খরচ; যে মৌসুমে দুটোই লেখা আছে; ফসল নষ্ট হলে (০ মণ) পুরো খরচ ক্ষতি। ফলন/বিঘা = মোট ফলন ÷ জমি (৩৩ শতাংশ = ১ বিঘা)।',
                  'Profit or loss = sales minus the costs written; only seasons with both; a failed crop (0 mon) loses all its costs. Yield per bigha = harvest ÷ land (33 decimals = 1 bigha).'
                )}
                {summary.totals.unsoldMon > 0 &&
                  ' ' +
                    t(
                      `${monText(summary.totals.unsoldMon, lang)} ফসল বিক্রি হয়নি বা ঘরে রাখা; তার দাম এই হিসাবে নেই।`,
                      `${monText(summary.totals.unsoldMon, lang)} of the crop is not sold or was kept; its value is not in these figures.`
                    )}
                {summary.totals.harvestNotWritten > 0 &&
                  ' ' +
                    t(
                      `${num(summary.totals.harvestNotWritten)}টি মৌসুমে মোট ফলন লেখা নেই, তাই সব ফসল বিক্রি হয়েছে কি না জানা যায় না।`,
                      `${num(summary.totals.harvestNotWritten)} season(s) have no harvest amount written, so unsold crop is not known.`
                    )}
                {summary.totals.incomeWithoutCosts > 0 &&
                  ' ' +
                    t(
                      `খরচ লেখা নেই এমন মৌসুমের বিক্রি ${takaText(summary.totals.incomeWithoutCosts, lang)} লাভের হিসাবে ধরা হয়নি।`,
                      `Sales of ${takaText(summary.totals.incomeWithoutCosts, lang)} from seasons with no costs written are not in the profit.`
                    )}
                {summary.notShown > 0 &&
                  ' ' +
                    t(
                      `আরও ${num(summary.notShown)}টি মৌসুম এখানে নেই (চলমান বা পুরনো)।`,
                      `${summary.notShown} more season${summary.notShown === 1 ? ' is' : 's are'} not shown (still growing or older).`
                    )}
              </p>
            </>
          )}
        </section>

        {/* Record score */}
        <section className="break-inside-avoid">
          <h2 className="text-lg font-bold mb-1 print:text-[12pt]">
            {t('রেকর্ড স্কোর', 'Record score')}
            <SourceTag lang={lang} which="server" />
          </h2>
          {score ? (
            <>
              <p className="text-base">
                <span className="text-2xl font-black print:text-[14pt]">
                  {num(score.score)} / {num(100)}
                </span>
                {' · '}
                {RECORD_LEVEL_LABELS[score.level]?.[lang] ?? score.level}
                {score.computedAt && (
                  <span className="block text-sm">
                    {t('হিসাবের তারিখ: ', 'Calculated on: ')}
                    {dayText(score.computedAt, lang)}
                  </span>
                )}
              </p>
              <p className="text-sm print:text-[9.5pt]">
                {score.pillars
                  .map((p) => `${RECORD_PILLAR_LABELS[p.key]?.[lang] ?? p.key} ${num(p.points)}/${num(p.max)}`)
                  .join(' · ')}
              </p>
            </>
          ) : (
            <p className="text-base">
              {t(
                'রেকর্ড স্কোর নেই। অ্যাকাউন্টে ঢুকে হিসাব রাখলে অ্যাপ স্কোর হিসাব করে দেয়।',
                'No record score. The server calculates it for farmers who keep their record in an account.'
              )}
            </p>
          )}
        </section>

        <footer className="border-t-2 border-stone-800 dark:border-stone-300 pt-2 text-sm space-y-1 print:text-[9.5pt] break-inside-avoid">
          <p className="font-bold">{t('তথ্যের উৎস', 'Where the figures come from')}</p>
          <p>
            <span className="font-bold">{t('জমি, খরচ, বিক্রি, ফলন: ', 'Land, costs, sales, harvest: ')}</span>
            {t('কৃষকের নিজের লেখা হিসাব; অ্যাপ যাচাই করেনি।', "the farmer's own entries; the app has not checked them.")}
          </p>
          <p>
            <span className="font-bold">{t('রেকর্ড স্কোর: ', 'Record score: ')}</span>
            {t(
              'এই লেখা হিসাব কতটা পূর্ণ ও নিয়মিত, তা অ্যাপ হিসাব করেছে। এটি ক্রেডিট স্কোর নয়।',
              'how complete and regular these entries are, as calculated by the app server. It is not a credit score.'
            )}
          </p>
          <p>
            {t(
              'এখানে কোনো অনুমান বা পূর্বাভাস নেই। এই অ্যাপ থেকে তৈরি।',
              'No estimates, forecasts or AI text. Made with the AgriCopilot app.'
            )}
          </p>
        </footer>
      </div>
    </div>
  );
}
