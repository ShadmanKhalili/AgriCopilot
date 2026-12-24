import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Language } from '../../utils/translations';
import { fetchPriceHistory, type PriceHistoryDoc } from '../../services/priceHistory';
import { fetchLocalPrice, type LocalPrice } from '../../services/areaReports';
import { localPriceCrop } from '../../utils/localPriceCrops';
import { bulletinDateLabel } from '../../utils/marketPriceView';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../AuthProvider';
import toBn from '../../utils/banglaNum';
import Card from '../ui/Card';
import ListenButton from '../ui/ListenButton';
import {
  commodityForCrop,
  historyPoints,
  isStorableCrop,
  priceTrend,
  sellHint,
  type PricePoint,
} from '../../../netlify/functions/_shared/price-trend';

interface Props {
  lang: Language;
  /** The crop to start on: the farmer's main crop, else the Market screen's crop. */
  crop: string;
  /** Crop key -> name in the screen's language. */
  cropName: (key: string) => string;
}

/** Crops the bulletin carries a line for (one chip each; paddy is shown with the rice price). */
const BULLETIN_CROPS = ['onion', 'chili', 'paddy'] as const;

const UNIT_BN: Record<string, string> = { kg: 'কেজি', hali: 'হালি' };
const UNIT_EN: Record<string, string> = { kg: 'kg', hali: 'hali (4)' };

/** A plain line of the mid price. No chart library. */
function Sparkline({ points, label }: { points: PricePoint[]; label: string }) {
  const W = 300;
  const H = 72;
  const PAD = 6;
  const mids = points.map((p) => (p.low + p.high) / 2);
  const min = Math.min(...mids);
  const max = Math.max(...mids);
  const span = max - min || 1;
  const step = mids.length > 1 ? (W - PAD * 2) / (mids.length - 1) : 0;
  const xy = mids.map((m, i) => [PAD + i * step, H - PAD - ((m - min) / span) * (H - PAD * 2)] as const);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx, ly] = xy[xy.length - 1];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-20 text-emerald-700 dark:text-emerald-400"
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} className="stroke-stone-200 dark:stroke-stone-700" strokeWidth="1" />
      {mids.length > 1 && (
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      )}
      <circle cx={lx} cy={ly} r="4" fill="currentColor" />
    </svg>
  );
}

type HistoryState = { kind: 'loading' } | { kind: 'ready'; days: PriceHistoryDoc[] | null };

/**
 * "কখন বেচবেন?" — the bulletin price trend for one crop and a plain,
 * rule-built hint (`sellHint`). The price line is সরকারি তথ্য; the hint is
 * আনুমানিক and never says the price will rise. Too little history says so.
 */
export default function SellTimingCard({ lang, crop: startCrop, cropName }: Props) {
  const bn = lang === 'bn';
  const { place } = useAppSettings();
  const { user, signInAsGuest } = useAuth();
  const [crop, setCrop] = useState(startCrop);
  const [history, setHistory] = useState<HistoryState>({ kind: 'loading' });
  const [local, setLocal] = useState<LocalPrice | null>(null);

  // Follow the screen's crop when it changes.
  useEffect(() => setCrop(startCrop), [startCrop]);

  const uid = user?.uid ?? null;
  useEffect(() => {
    let cancelled = false;
    fetchPriceHistory()
      .then((days) => !cancelled && setHistory({ kind: 'ready', days }))
      .catch(() => !cancelled && setHistory({ kind: 'ready', days: null }));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const district = place?.district ?? null;
  const upazila = place?.upazila ?? null;
  const reportCrop = localPriceCrop(crop);
  useEffect(() => {
    setLocal(null);
    if (!uid || !district || !upazila || !reportCrop) return;
    let cancelled = false;
    fetchLocalPrice(district, upazila, reportCrop)
      .then((price) => !cancelled && setLocal(price))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid, district, upazila, reportCrop]);

  const link = commodityForCrop(crop);
  const chips = useMemo(
    () => (BULLETIN_CROPS as readonly string[]).includes(startCrop) || !startCrop ? [...BULLETIN_CROPS] : [startCrop, ...BULLETIN_CROPS],
    [startCrop]
  );

  const view = useMemo(() => {
    if (!link || history.kind !== 'ready' || !history.days) return null;
    const points = historyPoints(history.days, link.commodity);
    const trend = priceTrend(points, dhakaDateString());
    const unit = history.days.find((d) => d.items[link.commodity])?.items[link.commodity]?.unit ?? 'kg';
    const hint = sellHint({ trend, storable: isStorableCrop(crop), localPrice: local });
    const shown = points.filter((p) => trend.latest && p.date <= trend.latest.date).slice(-60);
    return { points: shown, trend, unit, hint };
  }, [link, history, crop, local]);

  const num = (n: number) => (bn ? toBn(Math.round(n).toLocaleString('en-IN')) : Math.round(n).toLocaleString('en-IN'));
  const name = cropName(crop);

  const heading = (
    <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
      <Clock className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
      <span>{bn ? `কখন বেচবেন? ${name}` : `When to sell? ${name}`}</span>
    </h2>
  );

  const chipRow = (
    <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={bn ? 'ফসল' : 'Crop'}>
      {chips.map((key) => {
        const active = key === crop;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setCrop(key)}
            className={`min-h-[48px] px-4 rounded-full border-2 text-base font-bold transition-colors ${
              active
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-500'
                : 'border-stone-200 bg-white text-stone-800 dark:bg-[#0c1c13] dark:text-stone-100 dark:border-emerald-900/60'
            }`}
          >
            {cropName(key)}
          </button>
        );
      })}
    </div>
  );

  const tag = (text: string, tone: 'gov' | 'est' | 'farmer') => (
    <span
      className={`inline-block rounded-full px-3 py-1 text-sm font-bold ${
        tone === 'gov'
          ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200'
          : tone === 'est'
            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
            : 'bg-stone-100 text-stone-800 dark:bg-stone-800 dark:text-stone-200'
      }`}
    >
      {text}
    </span>
  );

  const localLine = local && (
    <div className="mt-3 rounded-2xl border border-stone-200 dark:border-emerald-900/50 p-3">
      {tag(bn ? 'কৃষকদের জানানো দাম, যাচাই করা নয়' : 'Reported by farmers, not checked', 'farmer')}
      <p className="mt-1 text-base text-stone-800 dark:text-stone-100">
        {bn
          ? `আপনার এলাকায় গড়ে মণে ৳${num(local.avgPerMon)} (${num(local.farmers)} জন কৃষক)`
          : `Near you: about ৳${num(local.avgPerMon)} a mon (${local.farmers} farmers)`}
      </p>
    </div>
  );

  // The crop is not in the bulletin: say so plainly.
  if (!link) {
    const text = bn
      ? `${name}-এর দাম সরকারি দৈনিক তালিকায় নেই, তাই দামের ধারা দেখানো যাচ্ছে না।`
      : `${name} is not in the government's daily price list, so there is no price trend to show.`;
    return (
      <Card>
        {heading}
        {chipRow}
        <p className="mt-3 text-base text-stone-700 dark:text-stone-300 leading-snug">{text}</p>
        {localLine}
        <ListenButton text={text} lang={lang} className="mt-3" />
      </Card>
    );
  }

  if (history.kind === 'loading') {
    return (
      <Card>
        {heading}
        {chipRow}
        <p className="mt-3 flex items-center gap-2 text-base text-stone-600 dark:text-stone-300">
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
          {bn ? 'দামের ইতিহাস আনা হচ্ছে…' : 'Loading price history…'}
        </p>
      </Card>
    );
  }

  if (!view && !uid) {
    const start = () => void signInAsGuest().catch(() => toast.error(bn ? 'এখন ঢোকা গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।' : 'Could not start. Check your internet and try again.'));
    return (
      <Card>
        {heading}
        {chipRow}
        <p className="mt-3 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'আগের দিনের দাম দেখতে একবার ঢুকতে হবে। অতিথি হিসেবে ঢুকলে নাম বা ফোন নম্বর লাগে না।' : 'To see earlier prices you need to come in once. As a guest you need no name or phone number.'}
        </p>
        <button type="button" onClick={start} className="mt-3 w-full min-h-12 rounded-xl bg-emerald-800 text-white text-base font-bold">
          {bn ? 'অতিথি হিসেবে দেখুন' : 'See it as a guest'}
        </button>
      </Card>
    );
  }

  if (!view) {
    const text = bn
      ? 'দামের ইতিহাস এখন পড়া যাচ্ছে না। পরে আবার দেখুন।'
      : 'The price history cannot be read right now. Please check again later.';
    return (
      <Card>
        {heading}
        {chipRow}
        <p className="mt-3 text-base text-stone-700 dark:text-stone-300">{text}</p>
      </Card>
    );
  }

  const { trend, hint, points, unit } = view;
  const unitName = bn ? UNIT_BN[unit] ?? unit : UNIT_EN[unit] ?? unit;
  const latest = trend.latest;
  const date = latest ? bulletinDateLabel(`${latest.date}T12:00:00+06:00`, lang) : '';
  const relatedNote = link.related
    ? bn
      ? 'ধানের নিজের দাম তালিকায় নেই; এটি মোটা চালের দাম।'
      : 'Paddy itself is not listed; this is the coarse rice price.'
    : '';
  const priceLine = latest
    ? bn
      ? `৳${num(latest.low)}–${num(latest.high)} প্রতি ${unitName}${date ? ` (${date})` : ''}`
      : `৳${num(latest.low)}–${num(latest.high)} per ${unitName}${date ? ` (${date})` : ''}`
    : '';
  // The days with a price (holidays have none), so say which dates they span.
  const dayRange =
    points.length >= 2
      ? `${bulletinDateLabel(`${points[0].date}T12:00:00+06:00`, lang)} – ${bulletinDateLabel(`${points[points.length - 1].date}T12:00:00+06:00`, lang)}`
      : '';
  const hintText = bn ? hint.text.bn : hint.text.en;
  const spoken = [
    bn ? `কখন বেচবেন? ${name}।` : `When to sell ${name}?`,
    priceLine && (bn ? `সরকারি তালিকায় সর্বশেষ দাম ${priceLine}।` : `Latest government price ${priceLine}.`),
    relatedNote,
    bn ? `আনুমানিক পরামর্শ: ${hintText}` : `Estimate: ${hintText}`,
  ]
    .filter(Boolean)
    .join(' ');

  const hintBox =
    hint.tone === 'warn'
      ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
      : hint.tone === 'info'
        ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
        : 'border-stone-200 bg-stone-50 text-stone-900 dark:border-stone-700 dark:bg-stone-900/60 dark:text-stone-100';

  return (
    <Card>
      {heading}
      {chipRow}

      {latest && (
        <div className="mt-3">
          {tag(bn ? 'সরকারি তথ্য' : 'Government data', 'gov')}
          <p className="mt-1 text-2xl font-black text-stone-900 dark:text-white leading-tight">{priceLine}</p>
          {relatedNote && <p className="text-sm text-stone-600 dark:text-stone-300">{relatedNote}</p>}
          {points.length >= 2 && (
            <div className="mt-2">
              <Sparkline
                points={points}
                label={bn ? `${toBn(points.length)} দিনের দামের রেখা` : `Price line for ${points.length} days of prices`}
              />
              <p className="text-sm text-stone-500 dark:text-stone-400">
                {bn
                  ? `${toBn(points.length)} দিনের মাঝামাঝি দাম (কম ও বেশির গড়), ${dayRange}`
                  : `Middle price (average of low and high), ${points.length} days of prices, ${dayRange}`}
              </p>
            </div>
          )}
        </div>
      )}

      <div className={`mt-3 rounded-2xl border p-3 ${hintBox}`}>
        {tag(bn ? 'আনুমানিক' : 'Estimate', 'est')}
        <p className="mt-1 text-base font-semibold leading-snug">{hintText}</p>
      </div>

      {localLine}

      <p className="mt-3 text-sm text-stone-500 dark:text-stone-400 leading-snug">
        {bn
          ? 'সরকারি তথ্য: কৃষি বিপণন অধিদপ্তরের দৈনিক দামের তালিকা (ঢাকার বাজার, খামারের দাম নয়)। পরামর্শটি দামের আগের ধারা দেখে নিয়মে তৈরি; সামনের দাম কেউ নিশ্চিত জানে না।'
          : "Government data: the Department of Agricultural Marketing's daily list (Dhaka markets, not farm-gate). The hint is rule-built from past prices; nobody knows future prices for sure."}
      </p>
      <ListenButton text={spoken} lang={lang} className="mt-3" />
    </Card>
  );
}
