import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, TrendingUp } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { CROP_BENCHMARKS } from '../../data/cropBenchmarks';
import { landInDecimals, type LandUnit } from '../../utils/seasonMath';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { cropDisplay } from '../../utils/farmRecordView';
import {
  CONFIDENCE_LABELS,
  DHAKA_PRICE_NOTE,
  SOURCE_LABELS,
  forecastHeadline,
  forecastInputs,
  forecastSpeech,
  missingLine,
  overItemLines,
  type SourceKind,
} from '../../utils/seasonForecastView';
import {
  seasonForecast,
  type ForecastSeasonInput,
  type MarketPriceInput,
} from '../../../netlify/functions/_shared/money-model';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  season: ForecastSeasonInput & { landSize: number; landUnit: LandUnit };
  expenses: Array<{ category: string; amount: number }>;
  sales: Array<{ quantityMon: number; pricePerMon: number }>;
  /** `home`: one line and a disclosure (inside My season). `record`: a framed panel with Listen. */
  variant?: 'home' | 'record';
}

// ---------------------------------------------------------------------------
// The government bulletin price, for the few crops it carries itself
// (onion, chilli). One fetch per page load, shared by every panel.
// ---------------------------------------------------------------------------

let bulletinLoad: Promise<import('../../services/marketPrices').OfficialBulletin | null> | null = null;
const loadBulletin = () => {
  if (!bulletinLoad) {
    bulletinLoad = import('../../services/marketPrices')
      .then(({ fetchOfficialBulletin }) => fetchOfficialBulletin())
      .catch(() => null);
  }
  return bulletinLoad;
};

/**
 * The bulletin price for this crop as BDT per mon, or null. Only a crop the
 * bulletin carries itself counts (rice is never used for paddy). The LOW end
 * of the Dhaka range is used: the bulletin is not a farm-gate price and the
 * profit calculator applies no discount, so the lowest published figure is
 * the least over-stated one we have.
 */
function useBulletinPrice(crop: string): MarketPriceInput | null {
  const [price, setPrice] = useState<MarketPriceInput | null>(null);
  useEffect(() => {
    let alive = true;
    setPrice(null);
    (async () => {
      const view = await import('../../utils/marketPriceView');
      const link = view.bulletinLinkForCrop(crop);
      if (!link || link.related) return;
      const bulletin = await loadBulletin();
      const state = view.cropPriceFromBulletin(bulletin, crop);
      // An old copy is not a price to forecast with.
      if (!alive || state.kind !== 'official' || state.stale) return;
      const perMon = view.perKgToPerMon(state.price.low);
      if (perMon > 0) setPrice({ perMon, source: 'bulletin' });
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [crop]);
  return price;
}

const SOURCE_TONE: Record<SourceKind, string> = {
  own: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  official: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  estimate: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
};

const SourceTag = ({ source, lang }: { source: SourceKind; lang: Language }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${SOURCE_TONE[source]}`}>
    {SOURCE_LABELS[source][lang === 'bn' ? 'bn' : 'en']}
  </span>
);

/**
 * The season's estimated profit (Phase 14): a range labelled "আনুমানিক",
 * costs running 20%+ over typical, and a "কীভাবে?" list of every input with
 * its source. Rules only, from `seasonForecast` (the assistant uses the same).
 */
export default function SeasonForecastPanel({ lang, season, expenses, sales, variant = 'home' }: Props) {
  const bn = lang === 'bn';
  const l = bn ? 'bn' : 'en';
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const marketPrice = useBulletinPrice(season.crop);
  const benchmark = Object.prototype.hasOwnProperty.call(CROP_BENCHMARKS, season.crop) ? CROP_BENCHMARKS[season.crop] : null;

  const forecast = useMemo(
    () =>
      seasonForecast({
        season,
        expenses,
        sales,
        benchmark,
        landDecimals: landInDecimals(season.landSize, season.landUnit),
        today: dhakaDateString(),
        marketPrice,
      }),
    [season, expenses, sales, benchmark, marketPrice]
  );

  const head = forecastHeadline(forecast, l);
  const warns = overItemLines(forecast, l);
  const inputs = forecastInputs(forecast, l);
  const missing = missingLine(forecast, l);
  const toneClass =
    head?.tone === 'loss'
      ? 'text-rose-800 dark:text-rose-300'
      : head?.tone === 'profit'
        ? 'text-emerald-800 dark:text-emerald-300'
        : 'text-stone-900 dark:text-white';

  const body = (
    <>
      {head ? (
        <p className="flex items-start gap-2 text-base leading-snug">
          <TrendingUp className="w-5 h-5 mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>
            <span className="font-bold text-stone-900 dark:text-white">{head.label}: </span>
            <span className={`font-black text-lg tabular-nums ${toneClass}`}>{head.amount}</span>
          </span>
        </p>
      ) : (
        <p className="text-base text-stone-700 dark:text-stone-300 leading-snug">
          {bn ? 'লাভের আন্দাজ করতে আরও তথ্য লাগবে।' : 'More information is needed to estimate the profit.'}
        </p>
      )}

      {head && !forecast.exact && forecast.pricePerMon?.source === 'bulletin' && (
        <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">{DHAKA_PRICE_NOTE[l]}</p>
      )}

      {warns.length > 0 && (
        <ul className="mt-2 space-y-1">
          {warns.map((line) => (
            <li
              key={line}
              className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base text-stone-900 dark:text-white leading-snug"
            >
              <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={detailsId}
        className="mt-2 flex items-center gap-1 min-h-[48px] px-2 -mx-2 text-base font-bold text-emerald-800 dark:text-emerald-300"
      >
        <span>{bn ? 'কীভাবে?' : 'How?'}</span>
        <ChevronDown className={`w-5 h-5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div id={detailsId} className="mt-1 space-y-2">
          <ul className="space-y-2">
            {inputs.map((row) => (
              <li key={row.label} className="flex justify-between gap-3 text-base text-stone-800 dark:text-stone-200">
                <span className="min-w-0">
                  {row.label}
                  {row.note && <span className="block text-sm text-stone-700 dark:text-stone-300">{row.note}</span>}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold tabular-nums">{row.value}</span>
                  <SourceTag source={row.source} lang={lang} />
                </span>
              </li>
            ))}
          </ul>
          {head && (
            <p className="text-sm text-stone-700 dark:text-stone-300">
              {bn
                ? 'লাভ = বিক্রি + বাকি ফসল × দাম − মোট খরচ। '
                : 'Profit = sales + unsold harvest × price − total cost. '}
              {CONFIDENCE_LABELS[forecast.confidence][l]}
              {bn ? '।' : '.'}
            </p>
          )}
          {missing && <p className="text-sm text-stone-700 dark:text-stone-300">{missing}</p>}
          {benchmark && (
            <p className="text-sm text-stone-700 dark:text-stone-300">
              {bn
                ? 'সাধারণ মানে দেশের আনুমানিক গড় হিসাব। আপনার জমি ও এলাকায় আলাদা হতে পারে। দাম বাড়বে বা কমবে, তা কেউ নিশ্চিত বলতে পারে না।'
                : 'Typical means a rough national average. Your land and area may differ. No one can be sure whether prices will rise or fall.'}
            </p>
          )}
        </div>
      )}
    </>
  );

  if (variant === 'home') return <div className="mt-3">{body}</div>;

  return (
    <section
      aria-label={bn ? 'এই মৌসুমের আনুমানিক লাভ' : 'Estimated profit this season'}
      className="rounded-2xl border-2 border-emerald-700/40 dark:border-emerald-800 bg-white dark:bg-stone-900 p-4"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h3 className="text-lg font-black text-stone-900 dark:text-stone-50">
          {bn ? 'এই মৌসুমে লাভ কত হতে পারে' : 'What this season may earn'}
        </h3>
        <ListenButton text={forecastSpeech(forecast, cropDisplay(season.crop, lang).name, l)} lang={lang} className="shrink-0" />
      </div>
      {body}
    </section>
  );
}
