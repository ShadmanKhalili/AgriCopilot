/**
 * Words for the season profit forecast (Phase 14): the headline "আনুমানিক
 * লাভ: ৳X–Y", the over-typical cost warnings, the "কীভাবে?" list of inputs
 * with their source labels, and the Listen text.
 *
 * Pure: the numbers come from `seasonForecast` in
 * `netlify/functions/_shared/money-model.ts`; this file only words them.
 */

import {
  MISSING_LABELS,
  overPercent,
  overTypicalChecks,
  type CostCheck,
  type SeasonForecast,
} from '../../netlify/functions/_shared/money-model';
import { ITEM_WORDS } from './seasonSummary';
import { formatNumber, formatTaka } from './profitPlan';
import toBn from './banglaNum';

type Lang = 'bn' | 'en';

/** The three sources every figure is labelled with. */
export type SourceKind = 'own' | 'official' | 'estimate';

export const SOURCE_LABELS: Record<SourceKind, { bn: string; en: string }> = {
  own: { bn: 'আপনার হিসাব', en: 'Your records' },
  official: { bn: 'সরকারি তথ্য', en: 'Government data' },
  estimate: { bn: 'আনুমানিক', en: 'Estimate' },
};

const takaRange = (low: number, high: number, lang: Lang): string =>
  low === high ? formatTaka(low, lang) : `${formatTaka(low, lang)}–${formatNumber(Math.abs(high), lang)}`;

const monRange = (low: number, high: number, lang: Lang): string => {
  const unit = lang === 'bn' ? 'মণ' : 'mon';
  return low === high
    ? `${formatNumber(low, lang)} ${unit}`
    : `${formatNumber(low, lang)}–${formatNumber(high, lang)} ${unit}`;
};

export interface ForecastHeadline {
  /** "আনুমানিক লাভ" / "আনুমানিক ক্ষতি" / "লাভ" (exact). */
  label: string;
  /** "৳১২,০০০–১৮,০০০", or for a range across zero "ক্ষতি ৳২,০০০ থেকে লাভ ৳৫,০০০". */
  amount: string;
  tone: 'profit' | 'loss' | 'mixed';
}

/** The one-line headline; null when the forecast has no net. */
export const forecastHeadline = (forecast: SeasonForecast, lang: Lang): ForecastHeadline | null => {
  const net = forecast.expectedNet;
  if (!net) return null;
  const bn = lang === 'bn';
  const est = !forecast.exact;
  if (net.low >= 0) {
    return {
      label: est ? (bn ? 'আনুমানিক লাভ' : 'Estimated profit') : bn ? 'লাভ' : 'Profit',
      amount: takaRange(net.low, net.high, lang),
      tone: 'profit',
    };
  }
  if (net.high <= 0) {
    // Show the smaller loss first: -18,000..-12,000 reads "৳১২,০০০–১৮,০০০".
    return {
      label: est ? (bn ? 'আনুমানিক ক্ষতি' : 'Estimated loss') : bn ? 'ক্ষতি' : 'Loss',
      amount: takaRange(Math.abs(net.high), Math.abs(net.low), lang),
      tone: 'loss',
    };
  }
  return {
    label: bn ? 'আনুমানিক লাভ-ক্ষতি' : 'Estimated profit or loss',
    amount: bn
      ? `ক্ষতি ${formatTaka(net.low, lang)} থেকে লাভ ${formatTaka(net.high, lang)}`
      : `loss ${formatTaka(net.low, lang)} to profit ${formatTaka(net.high, lang)}`,
    tone: 'mixed',
  };
};

/** "সারে সাধারণের চেয়ে ৩০% বেশি খরচ" / "30% more than typical on fertiliser". */
export const overItemLine = (check: CostCheck, lang: Lang): string => {
  const pct = overPercent(check);
  const w = ITEM_WORDS[check.item];
  return lang === 'bn'
    ? `${w.bnAt} সাধারণের চেয়ে ${toBn(pct)}% বেশি খরচ`
    : `${pct}% more than typical spent on ${w.en}`;
};

/** The warning lines for items 20%+ over typical, furthest over first. */
export const overItemLines = (forecast: SeasonForecast, lang: Lang): string[] =>
  overTypicalChecks(forecast).map((c) => overItemLine(c, lang));

export interface ForecastInputRow {
  label: string;
  value: string;
  source: SourceKind;
  /** A short extra note, e.g. where a price is from. */
  note?: string;
}

/** The "কীভাবে?" list: every input the forecast used, with its source. */
export const forecastInputs = (forecast: SeasonForecast, lang: Lang): ForecastInputRow[] => {
  const bn = lang === 'bn';
  const rows: ForecastInputRow[] = [];

  rows.push({
    label: bn ? 'খরচ এ পর্যন্ত' : 'Costs so far',
    value: forecast.costSoFar > 0 ? formatTaka(forecast.costSoFar, lang) : bn ? 'লেখা হয়নি' : 'None noted',
    source: 'own',
  });
  if (forecast.expectedCost && forecast.expectedCostSource !== 'actual') {
    rows.push({
      label: bn ? 'মৌসুমে মোট খরচ হতে পারে' : 'Likely full-season cost',
      value: takaRange(forecast.expectedCost.low, forecast.expectedCost.high, lang),
      source: 'estimate',
      note: bn ? 'সাধারণ খরচ ধরে' : 'from typical costs',
    });
  }

  if (forecast.expectedYieldMon) {
    const y = forecast.expectedYieldMon;
    const src = forecast.expectedYieldSource;
    rows.push({
      label: src === 'harvest' ? (bn ? 'মোট ফলন' : 'Harvest') : bn ? 'ফলন হতে পারে' : 'Likely harvest',
      value: monRange(y.low, y.high, lang),
      source: src === 'benchmark' ? 'estimate' : 'own',
      note:
        src === 'farmer'
          ? bn ? 'আপনার পরিকল্পনা থেকে' : 'from your plan'
          : src === 'benchmark'
            ? bn ? 'সাধারণ ফলন ধরে' : 'from typical yield'
            : undefined,
    });
  }

  if (forecast.salesSoFar > 0) {
    rows.push({
      label: bn ? 'বিক্রি এ পর্যন্ত' : 'Sales so far',
      value: formatTaka(forecast.salesSoFar, lang),
      source: 'own',
    });
  }

  if (forecast.pricePerMon) {
    const p = forecast.pricePerMon;
    const notes: Record<typeof p.source, { bn: string; en: string }> = {
      sales: { bn: 'আপনার বিক্রির গড় দাম', en: 'your average sale price' },
      farmer: { bn: 'আপনার ধরা দাম', en: 'the price you planned with' },
      local: { bn: 'এলাকার কৃষকদের জানানো দাম', en: 'price reported by local farmers' },
      bulletin: {
        bn: 'ঢাকার পাইকারি বাজারের সর্বনিম্ন দাম; কৃষক সাধারণত কম পান',
        en: 'lowest Dhaka wholesale price; farmers usually get less',
      },
      benchmark: { bn: 'সাধারণ দাম, আজকের বাজারদর নয়', en: "typical price, not today's market" },
    };
    rows.push({
      label: bn ? 'দাম (প্রতি মণ)' : 'Price (per mon)',
      value: formatTaka(p.value, lang),
      source: p.source === 'sales' || p.source === 'farmer' ? 'own' : p.source === 'bulletin' ? 'official' : 'estimate',
      note: notes[p.source][lang],
    });
  }

  return rows;
};

/** "তথ্য নেই: বোনার তারিখ, জমির মাপ" or null. Only what would make the forecast better. */
export const missingLine = (forecast: SeasonForecast, lang: Lang): string | null => {
  if (!forecast.missing.length) return null;
  const words = forecast.missing.map((k) => MISSING_LABELS[k][lang]);
  return lang === 'bn' ? `তথ্য নেই: ${words.join(', ')}` : `Missing: ${words.join(', ')}`;
};

export const CONFIDENCE_LABELS: Record<SeasonForecast['confidence'], { bn: string; en: string }> = {
  low: { bn: 'কম নিশ্চিত', en: 'Low confidence' },
  medium: { bn: 'মোটামুটি', en: 'Medium confidence' },
  high: { bn: 'বেশ নিশ্চিত', en: 'High confidence' },
};

/** Shown and read out whenever the unsold crop is valued at the government's Dhaka price. */
export const DHAKA_PRICE_NOTE = {
  bn: 'ঢাকার পাইকারি দাম ধরে হিসাব। আপনার এলাকায় দাম সাধারণত কম।',
  en: 'Based on the Dhaka wholesale price. Prices near you are usually lower.',
};

/** One short text for the Listen button. */
export const forecastSpeech = (forecast: SeasonForecast, cropName: string, lang: Lang): string => {
  const bn = lang === 'bn';
  const parts: string[] = [bn ? `${cropName}, এই মৌসুমের হিসাব।` : `${cropName}, this season.`];
  const head = forecastHeadline(forecast, lang);
  if (head) parts.push(`${head.label}: ${head.amount}${bn ? '।' : '.'}`);
  else parts.push(bn ? 'লাভের হিসাব করার মতো তথ্য এখনো নেই।' : 'Not enough information yet to estimate profit.');
  for (const line of overItemLines(forecast, lang)) parts.push(bn ? `${line}।` : `${line}.`);
  if (head && !forecast.exact) {
    if (forecast.pricePerMon?.source === 'bulletin') parts.push(DHAKA_PRICE_NOTE[lang]);
    parts.push(bn ? 'এটি আনুমানিক হিসাব, নিশ্চিত নয়।' : 'This is an estimate, not a promise.');
  }
  return parts.join(' ');
};
