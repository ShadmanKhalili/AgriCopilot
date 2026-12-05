import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, MapPin, Sprout } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../AuthProvider';
import Card from '../ui/Card';
import ListenButton from '../ui/ListenButton';
import { getDistrictClimateRisks } from '../../utils/climateZones';
import { describePlace } from '../../utils/farmerContext';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { fetchWithTimeout, readJsonWithTimeout } from '../../utils/fetchWithTimeout';
import { plantingAdvice, soilClassFromText, type PastSeasonInput, type PriceInput } from '../../utils/plantingAdvice';
import type { SoilClass } from '../../data/plantingGuide';
import { seasonTotals } from '../../../netlify/functions/_shared/farm-record-model';
import {
  adviceHints,
  adviceSpeech,
  adviceSubtitle,
  bulletinPricesForAdvice,
  canStartSeasonFor,
  monthOfDay,
  pastSeasonsForAdvice,
  seasonsNeedingTotals,
  soilClassFromSoilGrids,
} from './plantingAdviceView';

interface Props {
  lang: Language;
  /** The farmer's position; used to find the district and, with no soil told, a soil estimate. */
  globalLocation: { latitude: number; longitude: number } | null;
  onNavigateTab?: (tab: Tab, payload?: { crop?: string }) => void;
  /** Opens the place picker. The "set your area" button appears only when this is given. */
  onSetArea?: () => void;
}

interface SoilState {
  cls: SoilClass;
  source: 'profile' | 'estimate';
}

/**
 * "কী লাগাবেন?": up to three crops for this month and place, each with plain
 * reasons. The rules are in `utils/plantingAdvice.ts`; nothing here calls an
 * AI. The season and the district show at once; the farmer's soil, past
 * seasons and the market bulletin are fetched in the background and the
 * advice fills in as they arrive. A fetch that fails just leaves that reason
 * out.
 */
export default function PlantingAdviceCard({ lang, globalLocation, onNavigateTab, onSetArea }: Props) {
  const bn = lang === 'bn';
  const { place } = useAppSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  const today = dhakaDateString();
  const month = monthOfDay(today);

  // The district: the one the farmer chose by name, else the nearest to their position.
  const lat = globalLocation?.latitude ?? null;
  const lon = globalLocation?.longitude ?? null;
  const district = useMemo(() => {
    if (place?.district) return { name: place.district, label: bn ? place.districtBn || place.district : place.district };
    const near = describePlace(lat !== null && lon !== null ? { latitude: lat, longitude: lon } : null);
    return near ? { name: near.district, label: bn ? near.districtBn : near.district } : null;
  }, [place?.district, place?.districtBn, lat, lon, bn]);
  const risks = useMemo(() => (district ? getDistrictClimateRisks(district.name) : []), [district]);

  const [soil, setSoil] = useState<SoilState | null>(null);
  const [past, setPast] = useState<PastSeasonInput[]>([]);
  const [prices, setPrices] = useState<PriceInput[]>([]);

  // The soil: what the farmer told us, else an estimate from the soil map.
  const latKey = lat !== null ? lat.toFixed(2) : null;
  const lonKey = lon !== null ? lon.toFixed(2) : null;
  useEffect(() => {
    let cancelled = false;
    setSoil(null);
    (async () => {
      if (uid) {
        try {
          const { fetchFarmerProfile } = await import('../../utils/farmerProfiler');
          const cls = soilClassFromText((await fetchFarmerProfile(uid))?.soilType);
          if (cls) {
            if (!cancelled) setSoil({ cls, source: 'profile' });
            return;
          }
        } catch (error) {
          console.warn('Could not read the soil type from the profile:', error);
        }
      }
      if (latKey === null || lonKey === null) return;
      try {
        const response = await fetchWithTimeout(
          `/api/soil-properties?lon=${lonKey}&lat=${latKey}&property=clay&property=sand&property=silt&depth=5-15cm&value=mean`,
          { timeoutMs: 8000, retries: 0 }
        );
        if (!response.ok) return;
        const cls = soilClassFromSoilGrids(await readJsonWithTimeout<unknown>(response, 8000));
        if (cls && !cancelled) setSoil({ cls, source: 'estimate' });
      } catch {
        // No soil map answer: the soil reason is simply left out.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, latKey, lonKey]);

  // The farmer's own seasons, with the net of the harvested ones.
  useEffect(() => {
    let cancelled = false;
    setPast([]);
    (async () => {
      try {
        const [{ listSeasons, listExpenses }, { listSales }] = await Promise.all([
          import('../../services/seasons'),
          import('../../services/farmRecord'),
        ]);
        const seasons = await listSeasons(uid);
        const netById: Record<string, number | null> = {};
        await Promise.all(
          seasonsNeedingTotals(seasons).map(async (s) => {
            const [expenses, sales] = await Promise.all([listExpenses(uid, s.id), listSales(uid, s.id)]);
            netById[s.id] = seasonTotals(expenses, sales).profit;
          })
        );
        if (!cancelled) setPast(pastSeasonsForAdvice(seasons, netById));
      } catch (error) {
        console.warn('Could not read past seasons for the planting advice:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid]);

  // The government price bulletin (a cached copy when the server is slow).
  useEffect(() => {
    let cancelled = false;
    import('../../services/marketPrices')
      .then(({ fetchOfficialBulletin }) => fetchOfficialBulletin())
      .then((bulletin) => {
        if (!cancelled) setPrices(bulletinPricesForAdvice(bulletin));
      })
      .catch((error) => console.warn('Could not read the price bulletin for the planting advice:', error));
    return () => {
      cancelled = true;
    };
  }, []);

  const items = useMemo(
    () =>
      plantingAdvice({
        month,
        districtRisks: risks,
        soilType: soil?.cls ?? null,
        soilSource: soil?.source,
        pastSeasons: past,
        prices,
        today,
      }),
    [month, risks, soil, past, prices, today]
  );

  const hints = adviceHints({ district: !!district, soil: !!soil });
  const subtitle = adviceSubtitle(month, district?.label ?? null, lang);

  return (
    <Card aria-labelledby="planting-advice-title" role="region">
      <h2 id="planting-advice-title" className="flex items-center gap-2 text-xl font-bold text-stone-900 dark:text-white">
        <Sprout className="w-7 h-7 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <span>{bn ? 'কী লাগাবেন?' : 'What to plant?'}</span>
      </h2>
      {subtitle && <p className="mt-1 text-base text-stone-700 dark:text-stone-300">{subtitle}</p>}

      <div className="mt-2">
        <ListenButton text={adviceSpeech(items, month, lang)} lang={lang} className="min-h-[48px]" />
      </div>

      {items.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-stone-100 dark:bg-[#07140d] px-3 py-3 text-base text-stone-800 dark:text-stone-200 leading-snug">
          {bn
            ? 'এই মাসে আমাদের তালিকার কোনো ফসল লাগানোর ভালো সময় নয়। চাইলে নিচে এআই বিশ্লেষণ দেখুন।'
            : 'No crop on our list is in a good planting time this month. You can try the AI analysis below.'}
        </p>
      ) : (
        <ol className="mt-3 space-y-3">
          {items.map((item) => (
            <li key={item.crop} className="rounded-2xl border border-stone-200 dark:border-emerald-900/50 p-3">
              <h3 className="flex items-center gap-2 text-xl font-bold text-stone-900 dark:text-white">
                <span className="text-3xl leading-none" aria-hidden="true">{item.emoji}</span>
                <span>{item.name[lang]}</span>
              </h3>
              <ul className="mt-2 space-y-2">
                {item.reasons.map((reason, index) => {
                  const good = reason.tone === 'good';
                  const Icon = good ? CheckCircle2 : AlertTriangle;
                  return (
                    <li key={`${reason.kind}-${index}`} className="flex items-start gap-2 text-base leading-snug text-stone-800 dark:text-stone-200">
                      <Icon
                        className={`w-5 h-5 shrink-0 mt-0.5 ${good ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}
                        aria-hidden="true"
                      />
                      <span>
                        <span className="sr-only">{good ? (bn ? 'ভালো: ' : 'Good: ') : bn ? 'সাবধান: ' : 'Careful: '}</span>
                        {reason.text[lang]}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {onNavigateTab &&
                (canStartSeasonFor(item.crop) ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('krishi-profit', { crop: item.crop })}
                    className="mt-3 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl bg-emerald-700 text-white text-base font-bold active:scale-[0.98] transition-transform"
                  >
                    <span>{bn ? 'এই ফসলের মৌসুম শুরু করুন' : 'Start a season with this crop'}</span>
                    <ChevronRight className="w-5 h-5" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="mt-3 text-sm text-stone-600 dark:text-stone-400">
                    {bn ? 'এই ফসলের লাভ-খরচের সাধারণ হিসাব এখনো যোগ হয়নি।' : 'Typical profit and cost figures for this crop are not added yet.'}
                  </p>
                ))}
            </li>
          ))}
        </ol>
      )}

      {hints.length > 0 && (
        <div className="mt-3 space-y-2">
          {hints.map((hint) => {
            const action =
              hint.id === 'area' ? onSetArea : onNavigateTab ? () => onNavigateTab('farmer-dossier') : undefined;
            return (
              <div key={hint.id} className="rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 px-3 py-2">
                <p className="text-base text-stone-800 dark:text-stone-200 leading-snug">{hint.text[lang]}</p>
                {action && (
                  <button
                    type="button"
                    onClick={action}
                    className="mt-2 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl border-2 border-sky-700 dark:border-sky-500 text-sky-800 dark:text-sky-300 text-base font-bold active:scale-[0.98] transition-transform"
                  >
                    {hint.id === 'area' && <MapPin className="w-5 h-5" aria-hidden="true" />}
                    <span>{hint.action[lang]}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-sm leading-snug text-stone-600 dark:text-stone-400">
        {bn
          ? 'এটা সাধারণ পরামর্শ, জেলা, মাটি আর বাজারের সাধারণ হিসাব থেকে। টাকার অঙ্ক আনুমানিক। আপনার মাঠের অবস্থা আলাদা হতে পারে, তাই কৃষি অফিসারের সঙ্গে মিলিয়ে নিন।'
          : 'General advice from district, soil and market figures. Amounts are estimates. Your field may differ, so check with your agriculture officer.'}
      </p>
    </Card>
  );
}
