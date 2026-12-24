import React, { useEffect, useMemo, useState } from 'react';
import { 
  Waves, Sun, Droplets, Sprout, 
  PhoneCall, CheckCircle2, AlertCircle, ArrowRight,
  ThermometerSnowflake, Scale, X, MapPin
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Language } from '../utils/translations';
import { findNearestLocation } from '../utils/geoData';
import { getDistrictClimateRisks, type StressType } from '../utils/climateZones';
import { RESILIENT_VARIETIES, SEASON_LABELS, SHORT_SOURCE, type VarietySource } from '../data/resilientVarieties';
import { STRESS_TOLERANCE_LABELS } from '../utils/varietyAdvice';
import { useUiMode } from '../context/useUiMode';
import ListenButton from './ui/ListenButton';

/** One card in the guide: a row of the shared variety table, with its stress. */
export interface StressVariety {
  id: string;
  name: string;
  breeder: string;
  seasonLabel: string;
  stressType: StressType;
  note: { bn: string; en: string } | null;
}

// One variety table for the whole app: data/resilientVarieties.ts. A variety
// with more than one stress gets one card per stress.
export const STRESS_VARIETIES: StressVariety[] = RESILIENT_VARIETIES.flatMap((v) =>
  v.stresses.map((stress) => ({
    id: v.stresses.length > 1 ? `${v.id}:${stress}` : v.id,
    name: `${v.name.bn} (${v.name.en})`,
    breeder: v.source,
    seasonLabel: v.season ? `${SEASON_LABELS[v.season].bn} (${SEASON_LABELS[v.season].en})` : 'একাধিক মৌসুম (Several seasons)',
    stressType: stress,
    note: v.note ?? null,
  }))
);

interface Props {
  lang: Language;
  onNavigateTab?: (tab: any, payload?: any) => void;
  /** Current GPS / manually selected district-centre coordinates. */
  globalLocation?: { latitude: number; longitude: number } | null;
  /** Opens the app-wide district/upazila picker. */
  onSetLocation?: () => void;
}

type StressFilter = 'auto' | 'all' | StressType;

export default function ClimateResilienceGuide({ lang, onNavigateTab, globalLocation, onSetLocation }: Props) {
  const bn = lang === 'bn';
  const simple = useUiMode() === 'simple';
  // "auto" = show the risks that matter in the farmer's district. It is the
  // default so a coastal farmer never lands on drought-zone varieties first.
  const [selectedStress, setSelectedStress] = useState<StressFilter>('auto');

  // Multi-variety comparison selection
  const [comparisonIds, setComparisonIds] = useState<string[]>(['brri-dhan51', 'bina-dhan11']);
  const [showComparisonModal, setShowComparisonModal] = useState<boolean>(false);

  const locationInfo = useMemo(() => {
    if (!globalLocation) return null;
    return findNearestLocation(globalLocation.latitude, globalLocation.longitude, lang);
  }, [globalLocation, lang]);

  const localRisks = useMemo(
    () => (locationInfo?.isWithinBangladesh ? getDistrictClimateRisks(locationInfo.district.name) : []),
    [locationInfo]
  );

  const districtName = locationInfo
    ? bn
      ? locationInfo.district.bn_name
      : locationInfo.district.name
    : '';

  const isAuto = selectedStress === 'auto';
  const primaryRisk = localRisks[0] ?? null;

  const filteredVarieties = useMemo(() => {
    if (selectedStress === 'auto') {
      if (!primaryRisk) return STRESS_VARIETIES;
      const local = STRESS_VARIETIES.filter((v) => v.stressType === primaryRisk);
      return local;
    }
    if (selectedStress === 'all') return STRESS_VARIETIES;
    return STRESS_VARIETIES.filter((v) => v.stressType === selectedStress);
  }, [selectedStress, primaryRisk, locationInfo]);

  // Escape closes the comparison sheet, matching the rest of the app.
  useEffect(() => {
    if (!showComparisonModal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowComparisonModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showComparisonModal]);

  const toggleComparison = (id: string) => {
    if (comparisonIds.includes(id)) {
      if (comparisonIds.length > 1) {
        setComparisonIds(comparisonIds.filter(item => item !== id));
      }
    } else {
      if (comparisonIds.length < 3) {
        setComparisonIds([...comparisonIds, id]);
      } else {
        setComparisonIds([comparisonIds[1], comparisonIds[2], id]);
      }
    }
  };

  const getStressTheme = (stress: string) => {
    switch (stress) {
      case 'flood':
        return {
          labelBn: 'বন্যা ও জলমগ্নতা',
          labelEn: 'Flood Submergence',
          metricTitleBn: 'পানির স্তর ও জলমগ্নতা সহনশীলতা',
          metricTitleEn: 'Water Depth & Submergence Gauge',
          icon: Waves,
          colorText: 'text-sky-800',
          colorBg: 'bg-sky-50',
          colorBorder: 'border-sky-200',
          colorAccent: 'from-sky-600 to-blue-700',
          colorBadge: 'bg-sky-100 text-sky-900 border-sky-300',
          barColor: 'bg-sky-500',
          subBarColor: 'bg-sky-100'
        };
      case 'salinity':
        return {
          labelBn: 'উপকূলীয় লবণাক্ততা',
          labelEn: 'Coastal Salinity',
          metricTitleBn: 'লবণাক্ততা সহনশীলতা সূচক (EC Meter)',
          metricTitleEn: 'Salinity Tolerance Metric (EC Meter)',
          icon: Droplets,
          colorText: 'text-teal-800',
          colorBg: 'bg-teal-50',
          colorBorder: 'border-teal-200',
          colorAccent: 'from-teal-600 to-emerald-800',
          colorBadge: 'bg-teal-100 text-teal-900 border-teal-300',
          barColor: 'bg-teal-500',
          subBarColor: 'bg-teal-100'
        };
      case 'drought':
        return {
          labelBn: 'খরা ও তাপপ্রবাহ',
          labelEn: 'Drought & Heat',
          metricTitleBn: 'অনাবৃষ্টি ও মাটি আর্দ্রতা ধারণ ক্ষমতা',
          metricTitleEn: 'Drought Resistance & Moisture Index',
          icon: Sun,
          colorText: 'text-amber-800',
          colorBg: 'bg-amber-50',
          colorBorder: 'border-amber-200',
          colorAccent: 'from-amber-600 to-orange-700',
          colorBadge: 'bg-amber-100 text-amber-900 border-amber-300',
          barColor: 'bg-amber-500',
          subBarColor: 'bg-amber-100'
        };
      default:
        return {
          labelBn: 'শৈত্যপ্রবাহ',
          labelEn: 'Cold Wave',
          metricTitleBn: 'শৈত্য সহনশীলতা ও চারা সুরক্ষার সীমা',
          metricTitleEn: 'Cold Shock Tolerance Index',
          icon: ThermometerSnowflake,
          colorText: 'text-indigo-800',
          colorBg: 'bg-indigo-50',
          colorBorder: 'border-indigo-200',
          colorAccent: 'from-indigo-600 to-slate-800',
          colorBadge: 'bg-indigo-100 text-indigo-900 border-indigo-300',
          barColor: 'bg-indigo-500',
          subBarColor: 'bg-indigo-100'
        };
    }
  };

  const riskLabel = (risk: StressType): string => {
    const theme = getStressTheme(risk);
    return bn ? theme.labelBn : theme.labelEn;
  };

  // Describe the currently visible slice honestly: the auto view shows only the
  // district's primary risk, while manual filters show exactly what was chosen.
  const filterSummary = primaryRisk
    ? selectedStress === 'all'
      ? bn
        ? 'সব ঝুঁকির জাত দেখানো হচ্ছে। আপনার এলাকার প্রধান ঝুঁকি আগে দেখতে "আমার এলাকার জাত" বেছে নিন।'
        : 'Showing varieties for all stresses. Choose "My area" to return to your district’s main risk.'
      : selectedStress === 'auto'
        ? bn
          ? `এই প্রধান ঝুঁকির (${riskLabel(primaryRisk)}) জাত দেখানো হচ্ছে। অন্য ঝুঁকির জাত দেখতে নিচের ফিল্টার বদলান।`
          : `Showing varieties for the main local risk (${riskLabel(primaryRisk)}). Change the filter below to see other stresses.`
        : bn
          ? `আপনি ${riskLabel(selectedStress)}-এর জাত দেখছেন। "আমার এলাকার জাত" চাপলে এলাকার প্রধান ঝুঁকিতে ফিরবেন।`
          : `You are viewing ${riskLabel(selectedStress)} varieties. Choose "My area" to return to your district’s main risk.`
    : bn
      ? 'এই জেলার জন্য নির্দিষ্ট ঝুঁকি ম্যাপিং নেই — সব জাত দেখানো হচ্ছে।'
      : 'No district-specific risk mapping for this area — showing all varieties.';

  return (
    <div className={`w-full max-w-7xl mx-auto space-y-6 pb-12 ${simple ? 'easy-read' : ''}`}>
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-emerald-950 via-teal-950 to-slate-950 rounded-3xl p-6 md:p-8 text-white relative overflow-hidden shadow-xl border border-emerald-800/40">
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center space-x-2 bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 rounded-full text-xs font-mono text-emerald-300">
              <Sprout className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'সরকারি ব্রি, বারি ও বিনা উদ্ভাবিত প্রযুক্তি' : 'BRRI, BINA released varieties'}</span>
            </div>
            <h1 className="text-2xl md:text-3xl lg:text-4xl font-black tracking-tight text-white">
              {lang === 'bn' ? 'প্রতিকূল পরিবেশ সহনশীল শস্য নির্দেশিকা' : 'Climate-Smart Crop Resilience Index'}
            </h1>
            <p className="text-emerald-100/80 text-sm max-w-2xl leading-relaxed">
              {bn
                ? 'আপনার এলাকার লবণাক্ততা, বন্যা, খরা ও শৈত্যপ্রবাহের ঝুঁকির সঙ্গে মিলিয়ে ব্রি, বারি ও বিনা উদ্ভাবিত জাত — সাধারণ নির্দেশনা, কৃষি কর্মকর্তার সাথে মিলিয়ে নিন।'
                : 'Validated BRRI, BARI and BINA cultivars matched to your area’s salinity, flood, drought and cold-wave risks — general guidance, confirm with your agriculture officer.'}
            </p>
          </div>

          {/* Quick Helpline Hotline */}
          <div className="bg-white/10 backdrop-blur-md border border-white/20 p-4 rounded-2xl self-start md:self-auto space-y-1.5 shrink-0">
            <div className="flex items-center space-x-2 text-xs font-bold text-emerald-200">
              <PhoneCall className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'bn' ? 'কৃষি জরুরি হেল্পলাইন' : 'Agri Emergency Helpline'}</span>
            </div>
            <div className="text-2xl font-black text-white font-mono tracking-wider">
              16123 / 333
            </div>
            <p className="text-[11px] text-emerald-200/80 font-medium">
              {lang === 'bn' ? 'সকাল ৯টা - বিকাল ৫টা (বিনামূল্যে)' : 'Toll-Free Agricultural Support'}
            </p>
          </div>
        </div>
      </div>

      {/* Location-aware risk context: district-level, honest about uncertainty. */}
      <div className={`rounded-2xl border p-4 ${
        localRisks.length > 0
          ? 'bg-emerald-50/80 border-emerald-200'
          : 'bg-amber-50/80 border-amber-200'
      }`}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`p-2 rounded-xl shrink-0 ${
              localRisks.length > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
            }`}>
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              {locationInfo && locationInfo.isWithinBangladesh ? (
                <>
                  <p className="text-sm font-black text-stone-900">
                    {bn ? `আপনার এলাকা: ${districtName}` : `Your area: ${districtName}`}
                    {primaryRisk && (
                      <span className="font-bold text-emerald-800">
                        {' '}• {bn ? 'প্রধান ঝুঁকি:' : 'Main risk:'}{' '}
                        {riskLabel(primaryRisk)}
                      </span>
                    )}
                  </p>
                  {localRisks.length > 1 && (
                    <p className="text-[11px] font-bold text-amber-800 mt-0.5">
                      {bn
                        ? `এছাড়াও এই এলাকায় আছে: ${localRisks.slice(1).map(riskLabel).join(', ')}`
                        : `Also relevant here: ${localRisks.slice(1).map(riskLabel).join(', ')}`}
                    </p>
                  )}
                  <p className="text-xs text-stone-600 mt-0.5">{filterSummary}</p>
                  <p className="text-[10px] text-stone-500 mt-1">
                    {bn
                      ? 'জেলা-ভিত্তিক ঝুঁকি অনুমান; মাটির লবণাক্ততা পরীক্ষা বা স্থানীয় কৃষি অফিসের পরামর্শ দিয়ে নিশ্চিত করুন।'
                      : 'District-level risk estimate; confirm with a soil salinity test or your local agriculture office.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-black text-stone-900">
                    {bn
                      ? 'এলাকাভিত্তিক জাত দেখতে আপনার জেলা/উপজেলা নির্বাচন করুন'
                      : 'Set your district/upazila to see area-specific varieties'}
                  </p>
                  <p className="text-xs text-stone-600 mt-0.5">
                    {bn
                      ? 'GPS বা জেলা নির্বাচন করলে উপকূলীয় লবণাক্ততা, বন্যা, খরা ও শৈত্যপ্রবাহের মধ্যে আপনার এলাকার ঝুঁকি আগে দেখানো হবে।'
                      : 'With GPS or a selected district, risks relevant to your area (salinity, flood, drought, cold) are prioritised.'}
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {locationInfo?.isWithinBangladesh && (
              <ListenButton
                lang={lang}
                text={[
                  bn ? `আপনার এলাকা ${districtName}।` : `Your area: ${districtName}.`,
                  primaryRisk ? (bn ? `প্রধান ঝুঁকি ${riskLabel(primaryRisk)}।` : `Main risk: ${riskLabel(primaryRisk)}.`) : '',
                  filterSummary,
                ].filter(Boolean).join(' ')}
              />
            )}
            {onSetLocation && (
              <button
                type="button"
                onClick={onSetLocation}
                className="min-h-[44px] px-4 rounded-xl bg-white border border-stone-200 text-xs font-black text-stone-700 hover:border-emerald-300 hover:text-emerald-800 transition-colors"
              >
                {bn ? 'এলাকা নির্বাচন' : 'Set location'}
              </button>
            )}
            {localRisks.length > 0 && !isAuto && (
              <button
                type="button"
                onClick={() => setSelectedStress('auto')}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-black transition-colors"
              >
                {bn ? 'আমার এলাকার জাত' : 'My area'}
              </button>
            )}
            {localRisks.length > 0 && selectedStress !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedStress('all')}
                className="min-h-[44px] px-4 rounded-xl bg-white border border-stone-200 text-xs font-black text-stone-700 hover:border-emerald-300 hover:text-emerald-800 transition-colors"
              >
                {bn ? 'সব জাত' : 'All varieties'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Stress Category Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-stone-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('auto')}
            aria-pressed={isAuto}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isAuto
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>
              {locationInfo?.isWithinBangladesh
                ? `${districtName}${bn ? ' • আমার এলাকা' : ' • My area'}`
                : bn ? 'আমার এলাকা' : 'My area'}
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('all')}
            aria-pressed={selectedStress === 'all'}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedStress === 'all'
                ? 'bg-stone-900 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            {bn ? 'সব জাত' : 'All Varieties'} ({STRESS_VARIETIES.length})
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('flood')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedStress === 'flood'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <Waves className="w-3.5 h-3.5 text-sky-300" />
            <span>{lang === 'bn' ? 'বন্যা ও জলমগ্নতা' : 'Flood'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('salinity')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedStress === 'salinity'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <Droplets className="w-3.5 h-3.5 text-teal-300" />
            <span>{lang === 'bn' ? 'উপকূলীয় লবণাক্ততা' : 'Salinity'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('drought')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedStress === 'drought'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <Sun className="w-3.5 h-3.5 text-amber-300" />
            <span>{lang === 'bn' ? 'খরা ও তাপপ্রবাহ' : 'Drought'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setSelectedStress('cold')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedStress === 'cold'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <ThermometerSnowflake className="w-3.5 h-3.5 text-indigo-300" />
            <span>{lang === 'bn' ? 'শৈত্যপ্রবাহ' : 'Cold'}</span>
          </motion.button>
        </div>

        {/* Quick Comparison Trigger */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          onClick={() => setShowComparisonModal(true)}
          className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-all cursor-pointer"
        >
          <Scale className="w-3.5 h-3.5 text-emerald-700" />
          <span>
            {lang === 'bn' ? `পাশাপাশি তুলনা (${comparisonIds.length})` : `Compare (${comparisonIds.length})`}
          </span>
        </motion.button>
      </div>

      {filteredVarieties.length === 0 && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900">
          {bn
            ? 'এই ঝুঁকির জন্য যাচাই করা কোনো জাত এখনো তালিকায় নেই। স্থানীয় কৃষি অফিসারের পরামর্শ নিন।'
            : 'No verified variety is listed for this risk yet. Ask your local agriculture officer.'}
        </p>
      )}
      {/* Variety Cards Grid (Dedicated Layout) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredVarieties.map((variety) => {
          const theme = getStressTheme(variety.stressType);
          const Icon = theme.icon;
          const isSelected = comparisonIds.includes(variety.id);
          return (
            <motion.div
              key={variety.id}
              whileHover={{ y: -4 }}
              className="bg-white rounded-3xl border border-stone-200 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col justify-between"
            >
              {/* Atmospheric Header Bar */}
              <div>
                <div className={`p-4 bg-gradient-to-r ${theme.colorAccent} text-white flex items-center justify-between`}>
                  <div className="flex items-center space-x-2">
                    <Icon className="w-4 h-4 text-white" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                      {lang === 'bn' ? theme.labelBn : theme.labelEn}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono font-bold bg-black/25 px-2.5 py-0.5 rounded-md border border-white/20">
                    {variety.breeder}
                  </span>
                </div>

                <div className="p-5 space-y-4">
                  {/* Name, season, tolerance */}
                  <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-black text-stone-900 tracking-tight">
                      {variety.name}
                    </h2>
                    <div className="text-xs font-bold text-stone-500 mt-1 flex items-center space-x-2">
                      <span className="bg-stone-100 text-stone-700 px-2 py-0.5 rounded-md">{variety.seasonLabel}</span>
                    </div>
                  </div>
                  <ListenButton
                    lang={lang}
                    variant="icon"
                    className="shrink-0"
                    text={`${variety.name}. ${variety.seasonLabel}. ${STRESS_TOLERANCE_LABELS[variety.stressType][lang]}. ${variety.note ? variety.note[lang] : ''}`}
                  />
                  </div>

                  <div className={`p-3 rounded-2xl ${theme.colorBg} border ${theme.colorBorder} text-sm font-bold text-stone-800`}>
                    {STRESS_TOLERANCE_LABELS[variety.stressType][lang]}
                    {variety.note && (
                      <span className="block mt-1 text-xs font-medium text-stone-700">{variety.note[lang]}</span>
                    )}
                  </div>

                  <div className="text-xs text-stone-600">
                    <strong className="text-stone-900">{bn ? 'উৎস:' : 'Source:'}</strong>{' '}
                    {SHORT_SOURCE[variety.breeder as VarietySource][lang]}
                  </div>
                </div>
              </div>

              {/* Clean Footer Controls */}
              <div className="p-4 bg-stone-50/80 border-t border-stone-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => toggleComparison(variety.id)}
                  className={`text-xs font-bold transition-colors cursor-pointer flex items-center space-x-1.5 ${
                    isSelected ? 'text-emerald-700' : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>
                    {isSelected ? (lang === 'bn' ? '✓ তুলনায় আছে' : '✓ In Comparison') : (lang === 'bn' ? '+ তুলনায় যোগ' : '+ Add to Compare')}
                  </span>
                </button>

                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('krishi-profit', { crop: 'paddy_aman' })}
                    className="text-xs font-bold text-emerald-800 hover:text-emerald-950 flex items-center space-x-1 cursor-pointer bg-white px-2.5 py-1 rounded-lg border border-stone-200 hover:border-emerald-300"
                  >
                    <span>{lang === 'bn' ? 'লাভের হিসাব' : 'Profit Calc'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Comparison Drawer / Modal */}
      <AnimatePresence>
        {showComparisonModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            onClick={(event) => {
              if (event.target === event.currentTarget) setShowComparisonModal(false);
            }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-stone-200 max-h-[90vh] overflow-y-auto space-y-6"
            >
              <div className="sticky top-0 z-10 bg-white flex items-center justify-between gap-3 pb-4 border-b border-stone-100">
                <div className="flex items-center space-x-2 min-w-0">
                  <Scale className="w-5 h-5 text-emerald-700 shrink-0" />
                  <h3 className="text-lg sm:text-xl font-black text-stone-900 truncate">
                    {lang === 'bn' ? 'জাতের সরাসরি তুলনা (Comparison Matrix)' : 'Side-by-Side Variety Comparison'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowComparisonModal(false)}
                  aria-label={lang === 'bn' ? 'তুলনা বন্ধ করুন' : 'Close comparison'}
                  className="p-2 text-stone-400 hover:text-stone-700 rounded-xl hover:bg-stone-100 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Comparison Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {comparisonIds.map((id) => {
                  const variety = STRESS_VARIETIES.find(v => v.id === id);
                  if (!variety) return null;
                  const theme = getStressTheme(variety.stressType);

                  return (
                    <div key={variety.id} className="p-5 rounded-2xl border border-stone-200 bg-stone-50/50 space-y-4">
                      <div>
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border mb-2 ${theme.colorBadge}`}>
                          {lang === 'bn' ? theme.labelBn : theme.labelEn}
                        </span>
                        <h4 className="text-lg font-black text-stone-900">{variety.name}</h4>
                        <p className="text-xs text-stone-500">{variety.breeder} • {variety.seasonLabel}</p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-stone-200 text-xs">
                        <div>
                          <div className="font-bold text-stone-500 uppercase text-[11px]">{lang === 'bn' ? 'সহনশীলতা' : 'Tolerance'}</div>
                          <div className="font-bold text-stone-900">{STRESS_TOLERANCE_LABELS[variety.stressType][lang]}</div>
                        </div>

                        <div>
                          <div className="font-bold text-stone-500 uppercase text-[11px]">{lang === 'bn' ? 'মৌসুম' : 'Season'}</div>
                          <div className="font-bold text-stone-900">{variety.seasonLabel}</div>
                        </div>

                        {variety.note && (
                          <div>
                            <div className="font-bold text-stone-500 uppercase text-[11px]">{lang === 'bn' ? 'বিশেষ তথ্য' : 'Note'}</div>
                            <div className="text-stone-700">{variety.note[lang]}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-4 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowComparisonModal(false)}
                  className="px-6 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {lang === 'bn' ? 'বন্ধ করুন' : 'Close Comparison'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Post-Disaster Emergency Field Protocols */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-stone-200 shadow-sm space-y-6">
        <div className="flex items-center space-x-3 pb-4 border-b border-stone-100">
          <div className="p-2.5 bg-amber-600 text-white rounded-2xl">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xl font-black text-stone-900">
              {lang === 'bn' ? 'দুর্যোগোত্তর ফসল বাঁচানোর জরুরি করণীয়' : 'Post-Disaster Field Recovery Guide'}
            </h3>
            <p className="text-xs text-stone-500">
              {lang === 'bn' ? 'বন্যা পরবর্তী বা নোনা পানি প্রবেশের পর তাৎক্ষণিক পদক্ষেপ' : 'Agronomic rescue operations after floods, saline surges, or droughts.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Protocol 1: Flash Flood */}
          <div className="space-y-2.5 p-5 rounded-2xl bg-sky-50/50 border border-sky-100">
            <div className="flex items-center space-x-2 text-sky-900 font-black text-sm">
              <Waves className="w-4 h-4 text-sky-600" />
              <span>{lang === 'bn' ? 'বন্যার পানি নেমে যাওয়ার পর' : 'After Flood Waters Drain'}</span>
            </div>
            <ul className="text-xs text-sky-950/90 space-y-2 font-medium leading-relaxed">
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'গাছের পাতার পলিমাটি পরিষ্কার পানিতে স্প্রে করে ধুয়ে দিন।' : 'Wash off silt/mud from leaves with clean water spray.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'কোন সার কতটুকু দেবেন, তা আগে কৃষি কর্মকর্তার কাছে জেনে নিন।' : 'Ask your agriculture officer which fertiliser to give, and how much, before applying any.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'সম্পূর্ণ নষ্ট হলে নাবি আমন জাত (বিআর২২/বিআর২৩) দিয়ে পুনরায় রোপণ করুন।' : 'Re-plant with late photoperiod-sensitive varieties like BR22/BR23.'}</span>
              </li>
            </ul>
          </div>

          {/* Protocol 2: Saline Surge */}
          <div className="space-y-2.5 p-5 rounded-2xl bg-teal-50/50 border border-teal-100">
            <div className="flex items-center space-x-2 text-teal-900 font-black text-sm">
              <Droplets className="w-4 h-4 text-teal-600" />
              <span>{lang === 'bn' ? 'নোনা পানি প্রবেশ করলে' : 'After Saline Inundation'}</span>
            </div>
            <ul className="text-xs text-teal-950/90 space-y-2 font-medium leading-relaxed">
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'মিষ্টি পানি দিয়ে জমি প্লাবিত করে দ্রুত নিষ্কাশন করুন (লবণ ধৌতকরণ)।' : 'Flush field with fresh canal water to leach accumulated salt.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'মাটি পরীক্ষা করান। জিপসাম লাগবে কি না ও কতটুকু, তা কৃষি কর্মকর্তার কাছে জেনে নিন।' : 'Get the soil tested. Ask your agriculture officer whether gypsum is needed, and how much.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'খড়কুটা বা মালচিং দিয়ে মাটির রস ধরে রাখুন যাতে কৈশিক নালীতে লবণ উপরে না ওঠে।' : 'Mulch heavily with straw to halt capillary salt rising.'}</span>
              </li>
            </ul>
          </div>

          {/* Protocol 3: Barind Drought */}
          <div className="space-y-2.5 p-5 rounded-2xl bg-amber-50/50 border border-amber-100">
            <div className="flex items-center space-x-2 text-amber-900 font-black text-sm">
              <Sun className="w-4 h-4 text-amber-600" />
              <span>{lang === 'bn' ? 'তীব্র খরা পরিস্থিতিতে' : 'Severe Drought & Heatwave'}</span>
            </div>
            <ul className="text-xs text-amber-950/90 space-y-2 font-medium leading-relaxed">
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'এডব্লিউডি (AWD) পাইপ বসিয়ে কেবল গাছের সংকটময় অবস্থায় সেচ দিন।' : 'Use AWD perforated tubes to irrigate only at critical stages.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'সন্ধ্যাবেলা হালকা সেচ দিন যাতে বাষ্পীভবন কম হয়।' : 'Irrigate strictly during evening hours to cut evaporation loss.'}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{lang === 'bn' ? 'গরমে গাছ নেতিয়ে পড়লে কী করবেন, তা কৃষি কর্মকর্তা বা ১৬১২৩ নম্বরে জেনে নিন।' : 'If plants wilt in the heat, ask your agriculture officer or call 16123 before spraying anything.'}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
