import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  DollarSign, TrendingUp, TrendingDown, Scale,
  Sparkles, ArrowRight, Copy,
  RotateCcw, ShieldCheck, PieChart, Coins,
  Waves, Bot, Mic, BookmarkPlus
} from 'lucide-react';
import { toBn } from '../utils/banglaNum';
import { motion } from 'motion/react';
import toast from 'react-hot-toast';
import { copyText } from '../utils/clipboard';
import { Language } from '../utils/translations';
import { AgriCurrency } from '../utils/currency';
import { TactileStepper } from './TactileStepper';
import { CROP_BENCHMARKS } from '../data/cropBenchmarks';
import { LAND_UNIT_DECIMALS, type LandUnit, type SeasonPlan } from '../utils/seasonMath';
import { costItemsForTotal, initialBenchmarkKey, linkedBenchmarkKey, mainCropForBenchmark } from '../utils/profitPlan';
import { fetchOfficialBulletin, type OfficialBulletin } from '../services/marketPrices';
import { useAuth } from './AuthProvider';
import { useAppSettings } from '../context/AppSettingsContext';
import { useUiMode } from '../context/useUiMode';
import Disclosure from './ui/Disclosure';
import SimpleProfitCard from './profit/SimpleProfitCard';
import SavedPlans from './profit/SavedPlans';
import BulletinPriceLine from './profit/BulletinPriceLine';
import VoiceAmountButton from './profit/VoiceAmountButton';
import { useSeasonPlans } from './profit/useSeasonPlans';


interface Props {
  lang: Language;
  initialCrop?: string;
  onCropSelect?: (crop: string) => void;
  onNavigateTab?: (tab: any, payload?: any) => void;
}

export default function KrishiProfitCalculator({ lang, initialCrop, onCropSelect, onNavigateTab }: Props) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { mainCrop } = useAppSettings();
  const simple = useUiMode() === 'simple';
  const { plans, loaded, truncated, openPlan, setOpenId, save, remove } = useSeasonPlans(uid, lang);
  /** The saved plan whose numbers are in the calculator, so saving updates it. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // A plan from another account (or the device copy) must not be updated after sign-in or sign-out.
  useEffect(() => { setEditingId(null); }, [uid]);

  // The government price is shown next to the farmer's own price, for reference.
  const [bulletin, setBulletin] = useState<OfficialBulletin | null>(null);
  useEffect(() => {
    let alive = true;
    fetchOfficialBulletin().then((result) => { if (alive) setBulletin(result); });
    return () => { alive = false; };
  }, []);

  const [selectedCrop, setSelectedCrop] = useState<string>(() => initialBenchmarkKey(initialCrop, mainCrop));
  const [landUnit, setLandUnit] = useState<LandUnit>('bigha');
  const [landSize, setLandSize] = useState<number>(1); // 1 Bigha default

  // Another screen (for example Market) can send the farmer here with a crop.
  // Only a real change of that crop counts, not the first render.
  const lastInitialCrop = useRef(initialCrop);
  useEffect(() => {
    if (lastInitialCrop.current === initialCrop) return;
    lastInitialCrop.current = initialCrop;
    const next = linkedBenchmarkKey(initialCrop);
    if (next && next !== selectedCrop) {
      setSelectedCrop(next);
      setCustomCosts({});
      setCustomYieldMon(null);
      setCustomPricePerMon(null);
      setEditingId(null);
    }
  }, [initialCrop]);

  const currentBenchmark = CROP_BENCHMARKS[selectedCrop] || CROP_BENCHMARKS['paddy_boro'];

  // Normalized Decimals
  const normalizedDecimals = useMemo(() => {
    switch (landUnit) {
      case 'bigha':
        return landSize * 33;
      case 'acre':
        return landSize * 100;
      case 'katha':
        return landSize * 1.65;
      case 'decimal':
      default:
        return landSize;
    }
  }, [landSize, landUnit]);

  const landRatio = normalizedDecimals / 33; // multiplier relative to 1 bigha

  // A typed yield or cost is for the land size it was typed against. Keep it in
  // proportion when the land changes, otherwise 20 Mon on 1 bigha stays 20 Mon on
  // 5 bigha while the other costs grow, and the screen shows a false loss.
  const changeLand = (nextSize: number, nextUnit: typeof landUnit) => {
    const perUnit = { decimal: 1, bigha: 33, acre: 100, katha: 1.65 };
    const ratio = (nextSize * perUnit[nextUnit]) / normalizedDecimals;
    if (Number.isFinite(ratio) && ratio > 0) {
      setCustomCosts((prev) =>
        Object.fromEntries(Object.entries(prev).map(([key, cost]) => [key, Math.round(Number(cost) * ratio)]))
      );
      setCustomYieldMon((prev) => (prev === null ? null : Math.max(1, Math.round(prev * ratio * 10) / 10)));
    }
    setLandSize(nextSize);
    setLandUnit(nextUnit);
  };

  // Cost items state (calculated based on benchmark * land ratio, but editable)
  const [customCosts, setCustomCosts] = useState<Record<string, number>>({});
  /** A saved plan keeps only its total cost, so an opened plan cannot say whether the land is rented. */
  const [rentUnknown, setRentUnknown] = useState(false);
  const [customYieldMon, setCustomYieldMon] = useState<number | null>(null);
  const [customPricePerMon, setCustomPricePerMon] = useState<number | null>(null);

  // Reset custom overrides when crop changes
  const handleCropChange = (cropKey: string) => {
    setSelectedCrop(cropKey);
    setCustomCosts({});
    setCustomYieldMon(null);
    setCustomPricePerMon(null);
    setEditingId(null);
    onCropSelect?.(cropKey);
  };

  // Active Costs
  const costs = useMemo(() => {
    const base = currentBenchmark.perBighaCosts;
    return {
      tillage: customCosts.tillage ?? Math.round(base.tillage * landRatio),
      seeds: customCosts.seeds ?? Math.round(base.seeds * landRatio),
      fertilizer: customCosts.fertilizer ?? Math.round(base.fertilizer * landRatio),
      irrigation: customCosts.irrigation ?? Math.round(base.irrigation * landRatio),
      pesticide: customCosts.pesticide ?? Math.round(base.pesticide * landRatio),
      labor: customCosts.labor ?? Math.round(base.labor * landRatio),
      transport: customCosts.transport ?? Math.round(base.transport * landRatio),
      lease: customCosts.lease ?? 0,
    };
  }, [currentBenchmark, landRatio, customCosts]);

  const updateCostItem = (key: keyof typeof currentBenchmark.perBighaCosts, val: number) => {
    if ((key as string) === 'lease') setRentUnknown(false);
    setCustomCosts(prev => ({
      ...prev,
      [key]: Math.max(0, val)
    }));
  };

  const totalCost = useMemo(() => {
    return Object.values(costs).reduce((acc, c) => acc + c, 0);
  }, [costs]);

  // Total Expected Yield in Mon (1 Mon = 40 kg)
  const totalYieldMon = useMemo(() => {
    if (customYieldMon !== null) return customYieldMon;
    return Math.round(normalizedDecimals * currentBenchmark.defaultYieldPerDecimalMon * 10) / 10;
  }, [normalizedDecimals, currentBenchmark, customYieldMon]);

  const pricePerMon = useMemo(() => {
    if (customPricePerMon !== null) return customPricePerMon;
    return currentBenchmark.defaultPricePerMon;
  }, [currentBenchmark, customPricePerMon]);

  // Financial Metrics
  const grossRevenue = Math.round(totalYieldMon * pricePerMon);
  const netProfit = grossRevenue - totalCost;
  const isProfitable = netProfit >= 0;
  const roiPercentage = totalCost > 0 ? Math.round((netProfit / totalCost) * 100) : 0;
  
  // Break-even production cost per Mon
  const breakEvenCostPerMon = totalYieldMon > 0 ? Math.round(totalCost / totalYieldMon) : 0;
  const breakEvenCostPerKg = totalYieldMon > 0 ? Math.round((totalCost / (totalYieldMon * 40)) * 10) / 10 : 0;

  const resetToDefaults = () => {
    setCustomCosts({});
    setRentUnknown(false);
    setCustomYieldMon(null);
    setCustomPricePerMon(null);
    toast.success(lang === 'bn' ? 'সাধারণ হিসাবে ফেরানো হয়েছে' : 'Reset to typical figures');
  };

  const savePlan = () => {
    const existing = editingId ? plans.find((plan) => plan.id === editingId) ?? null : null;
    const item = save(
      {
        crop: selectedCrop,
        landSize,
        landUnit,
        expectedYieldMon: totalYieldMon,
        expectedPricePerMon: pricePerMon,
        plannedCost: totalCost,
      },
      existing
    );
    if (!item) return;
    setEditingId(item.id);
    toast.success(
      existing
        ? (lang === 'bn' ? 'বদল রাখা হয়েছে' : 'Changes saved')
        : (lang === 'bn' ? (simple ? 'মৌসুম শুরু হয়েছে। নিচে খরচ লিখে রাখতে পারবেন।' : 'হিসাব রাখা হয়েছে। নিচে খরচ লিখে রাখতে পারবেন।') : 'Plan saved. You can note your costs below.')
    );
  };

  /** Put a saved plan's numbers back into the calculator. */
  const editPlan = (plan: SeasonPlan) => {
    const key = CROP_BENCHMARKS[plan.crop] ? plan.crop : selectedCrop;
    const ratio = (plan.landSize * LAND_UNIT_DECIMALS[plan.landUnit]) / 33;
    setSelectedCrop(key);
    onCropSelect?.(key);
    setLandSize(plan.landSize);
    setLandUnit(plan.landUnit);
    setCustomCosts(costItemsForTotal(CROP_BENCHMARKS[key], ratio, plan.plannedCost));
    setRentUnknown(true);
    setCustomYieldMon(plan.expectedYieldMon);
    setCustomPricePerMon(plan.expectedPricePerMon);
    setEditingId(plan.id);
    topRef.current?.scrollIntoView({ block: 'start' });
    toast.success(lang === 'bn' ? 'হিসাবটি উপরে খোলা হয়েছে। বদলে আবার রাখুন।' : 'The plan is open above. Change it and save again.');
  };

  const deletePlan = (plan: SeasonPlan) => {
    if (editingId === plan.id) setEditingId(null);
    remove(plan);
  };

  const copySummarySlip = async () => {
    const tenureNote = rentUnknown ? '' : costs.lease > 0 
      ? (lang === 'bn' ? `📑 জমির ধরন: বর্গা/ইজারা (লিজ ফি: ৳${costs.lease.toLocaleString()} টাকা)` : `📑 Land Tenure: Leased/Sharecrop (Rent: ৳${costs.lease.toLocaleString()} BDT)`)
      : (lang === 'bn' ? `📑 জমির ধরন: নিজস্ব জমি` : `📑 Land Tenure: Owner-Operated`);

    const text = lang === 'bn'
      ? toBn(`🌾 ফসল উৎপাদন খরচ ও নিট লাভ হিসাব (${currentBenchmark.nameBn})
📐 জমির পরিমাণ: ${landSize} ${landUnit === 'decimal' ? 'শতাংশ' : landUnit === 'bigha' ? 'বিঘা' : landUnit === 'acre' ? 'একর' : 'কাঠা'}
${tenureNote ? `${tenureNote}\n` : ''}💰 মোট উৎপাদন খরচ: ৳${totalCost.toLocaleString()} টাকা
⚖️ প্রতি মণ উৎপাদন খরচ (ব্রেক-ইভেন): ৳${breakEvenCostPerMon.toLocaleString()} / মণ (৳${breakEvenCostPerKg}/কেজি)
📦 আনুমানিক মোট ফলন: ${totalYieldMon} মণ (${Math.round(totalYieldMon * 40)} কেজি)
💵 প্রত্যাশিত বিক্রয়মূল্য: ৳${pricePerMon.toLocaleString()} / মণ
📈 নিট লাভ / ক্ষতি: ৳${netProfit.toLocaleString()} টাকা (খরচের ${roiPercentage}%)
💡 পরামর্শ: ফড়িয়ার কাছে ৳${breakEvenCostPerMon} টাকার নিচে বিক্রি করবেন না।`)
      : `🌾 Crop Production Cost & Profit Statement (${currentBenchmark.nameEn})
📐 Land Area: ${landSize} ${landUnit} (${normalizedDecimals.toFixed(1)} Decimals)
${tenureNote ? `${tenureNote}\n` : ''}💰 Total Production Cost: ৳${totalCost.toLocaleString()} BDT
⚖️ Break-Even Cost per Mon: ৳${breakEvenCostPerMon.toLocaleString()} / Mon (৳${breakEvenCostPerKg}/kg)
📦 Estimated Harvest: ${totalYieldMon} Mon (${Math.round(totalYieldMon * 40)} kg)
💵 Selling Market Price: ৳${pricePerMon.toLocaleString()} / Mon
📈 Net Profit / Loss: ৳${netProfit.toLocaleString()} BDT (ROI: ${roiPercentage}%)
💡 Farmer Advisory: Do not sell to intermediaries below ৳${breakEvenCostPerMon}/Mon.`;

    if (!(await copyText(text))) {
      toast.error(lang === 'bn' ? 'কপি করা যায়নি' : 'Could not copy');
      return;
    }
    toast.success(lang === 'bn' ? 'হিসাব কপি করা হয়েছে!' : 'Profit statement copied!');
  };

  const banner = (
    <>
      {/* Top Banner */}
      <div className="bg-emerald-950 dark:bg-stone-900 rounded-2xl p-5 md:p-7 text-white relative overflow-hidden border border-emerald-900 dark:border-stone-800 shadow-xs">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center space-x-1.5 text-xs font-mono text-emerald-300">
              <Coins className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'অর্থনৈতিক হিসাব ও মধ্যস্বত্বভোগী সুরক্ষা' : 'Farm Financial Intelligence & Fair Pricing'}</span>
            </div>
            <h1 className="text-xl md:text-3xl font-black tracking-tight">
              {lang === 'bn' ? 'ফসল উৎপাদন খরচ ও লাভ ক্যালকুলেটর' : 'Krishi Profit & Break-Even Calculator'}
            </h1>
            <p className="text-emerald-200/80 text-xs md:text-sm max-w-2xl leading-relaxed">
              {lang === 'bn' 
                ? 'চাষ শুরুর আগেই হিসাব করুন প্রতি মণ ফসলে আপনার খরচ কত হতে পারে, যাতে লোকসানে বিক্রি না করতে হয়। খরচ ও ফলন সাধারণ হিসাব; নিজের সংখ্যা বসিয়ে নিন।'
                : 'Work out your cost per mon, expected income and the lowest price you can sell at without a loss. Costs and yield start as typical figures; replace them with your own.'}
            </p>
          </div>

          <div className="flex items-center space-x-2.5 self-start md:self-auto shrink-0">
            <button
              onClick={copySummarySlip}
              className="flex items-center space-x-2 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold px-3.5 py-2 rounded-xl text-xs transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'হিসাব বিবরণী কপি করুন' : 'Copy Statement'}</span>
            </button>
            <button
              onClick={resetToDefaults}
              title={lang === 'bn' ? 'আদর্শ খরচে পুনর্বহাল' : 'Reset to defaults'}
              className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-xl transition-colors cursor-pointer border border-white/10"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

    </>
  );

  // The full editor: the farmer's own yield, price and each cost.
  const editor = (
    <div className="space-y-6">
      {/* Control Panel: Crop & Land Size */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-5 md:p-6 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Crop Selector */}
          <div className="space-y-1.5">
            <label htmlFor="crop-selector" className="block text-xs font-bold text-stone-700 dark:text-stone-300">
              {lang === 'bn' ? '১. ফসল নির্বাচন করুন' : '1. Select Crop'}
            </label>
            <select
              id="crop-selector"
              value={selectedCrop}
              onChange={(e) => handleCropChange(e.target.value)}
              className="w-full bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-stone-900 dark:text-stone-100 focus:ring-1 focus:ring-emerald-500 outline-none cursor-pointer"
            >
              {Object.entries(CROP_BENCHMARKS).map(([key, crop]) => (
                <option key={key} value={key}>
                  {lang === 'bn' ? crop.nameBn : crop.nameEn}
                </option>
              ))}
            </select>
          </div>

          {/* Land Size & Unit */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-stone-700 dark:text-stone-300">
                {lang === 'bn' ? '২. জমির পরিমাণ ও একক' : '2. Land Area & Unit'}
              </label>
              <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                ≈ {lang === 'bn' ? `${toBn(normalizedDecimals.toFixed(1))} শতাংশ` : `${normalizedDecimals.toFixed(1)} Dec`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <TactileStepper
                value={landSize}
                onChange={(val) => changeLand(Math.max(0.1, val), landUnit)}
                min={0.1}
                max={500}
                step={landUnit === 'bigha' || landUnit === 'acre' ? 0.5 : 1}
                precision={landUnit === 'bigha' || landUnit === 'acre' ? 1 : 0}
                className="flex-1"
              />
              <select
                aria-label={lang === 'bn' ? '\u098F\u0995\u0995' : 'Area unit'}
                value={landUnit}
                onChange={(e: any) => changeLand(landSize, e.target.value)}
                className="bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-900 dark:text-stone-200 outline-none cursor-pointer shrink-0"
              >
                <option value="bigha">{lang === 'bn' ? 'বিঘা (৩৩ শ.)' : 'Bigha'}</option>
                <option value="decimal">{lang === 'bn' ? 'শতাংশ' : 'Decimal'}</option>
                <option value="acre">{lang === 'bn' ? 'একর (১০০ শ.)' : 'Acre'}</option>
                <option value="katha">{lang === 'bn' ? 'কাঠা' : 'Katha'}</option>
              </select>
            </div>
            {/* Inline Quick Presets (Rank 6) */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-stone-400">{lang === 'bn' ? 'দ্রুত:' : 'Quick:'}</span>
              {[
                { label: lang === 'bn' ? '১ বিঘা' : '1 Bigha', val: 1, unit: 'bigha' },
                { label: lang === 'bn' ? '৫০ শতক' : '50 Dec', val: 50, unit: 'decimal' },
                { label: lang === 'bn' ? '১ একর' : '1 Acre', val: 1, unit: 'acre' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => changeLand(preset.val, preset.unit as typeof landUnit)}
                  className="text-sm min-h-[48px] px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Estimated Harvest Yield */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-stone-700 dark:text-stone-300">
                {lang === 'bn' ? '৩. আনুমানিক মোট ফলন' : '3. Expected Harvest'}
              </label>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono">
                {lang === 'bn' ? '১ মণ = ৪০ কেজি' : '1 Mon = 40kg'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <TactileStepper
                value={totalYieldMon}
                onChange={(val) => setCustomYieldMon(Math.max(1, val))}
                min={1}
                max={5000}
                step={5}
                unit={lang === 'bn' ? 'মণ' : 'Mon'}
                className="w-full"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-stone-400">
              <span>{lang === 'bn' ? 'সাধারণ ফলন; নিজের ফলন দিন' : 'Typical yield; enter your own'}</span>
              <span className="font-mono tabular-nums font-medium text-stone-600 dark:text-stone-300">
                ≈ {lang === 'bn' ? `${toBn(Math.round(totalYieldMon * 40).toLocaleString('en-IN'))} কেজি` : `${Math.round(totalYieldMon * 40).toLocaleString('en-IN')} kg`}
              </span>
            </div>
          </div>
        </div>

        {/* Selling Price per Mon */}
        <div className="bg-stone-50/70 dark:bg-stone-800/40 p-4 rounded-xl border border-stone-200/80 dark:border-stone-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-emerald-600 rounded-lg text-white">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100">
                {lang === 'bn' ? 'প্রত্যাশিত বাজারদর (প্রতি মণ ৪০ কেজি)' : 'Expected Market Price (per Mon / 40kg)'}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {lang === 'bn' ? 'আপনি যে দাম পাবেন বলে মনে করেন তা দিন' : 'Enter the price you expect to get'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <TactileStepper
              value={pricePerMon}
              onChange={(val) => setCustomPricePerMon(Math.max(100, val))}
              min={100}
              max={20000}
              step={50}
              unit={lang === 'bn' ? '৳/মণ' : '৳/Mon'}
            />
          </div>
        </div>
        {!simple && <BulletinPriceLine lang={lang} cropKey={selectedCrop} bulletin={bulletin} />}
      </div>

      {/* KPI Financial Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Cost */}
        <motion.div 
          whileHover={{ y: -2 }}
          transition={{ duration: 0.15 }}
          className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-2">
            <span className="text-xs font-semibold">{lang === 'bn' ? 'মোট উৎপাদন ব্যয়' : 'Total Expense'}</span>
            <PieChart className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl md:text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
            <AgriCurrency amount={totalCost} />
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
            {lang === 'bn' ? `${toBn(normalizedDecimals.toFixed(1))} শতাংশ জমির মোট খরচ` : `For ${normalizedDecimals.toFixed(1)} decimals`}
          </p>
        </motion.div>

        {/* Card 2: Break-Even Baseline */}
        <motion.div 
          whileHover={{ y: -2 }}
          transition={{ duration: 0.15 }}
          className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-amber-200/90 dark:border-amber-900/50 shadow-xs"
        >
          <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 mb-2">
            <span className="text-xs font-semibold">{lang === 'bn' ? 'প্রতি মণ উৎপাদন খরচ' : 'Break-Even / Mon'}</span>
            <Scale className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-2xl md:text-3xl font-bold tracking-tight text-amber-950 dark:text-amber-200">
            <AgriCurrency amount={breakEvenCostPerMon} unit={lang === 'bn' ? 'মণ' : 'Mon'} />
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300/80 font-medium mt-1 tabular-nums flex items-baseline gap-1">
            <span>≈</span>
            <AgriCurrency amount={breakEvenCostPerKg} unit={lang === 'bn' ? 'কেজি' : 'kg'} />
            <span className="text-[11px] opacity-75">({lang === 'bn' ? 'এর কমে বিক্রি করলে ক্ষতি' : 'Minimum selling price'})</span>
          </p>
        </motion.div>

        {/* Card 3: Gross Revenue */}
        <motion.div 
          whileHover={{ y: -2 }}
          transition={{ duration: 0.15 }}
          className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-2">
            <span className="text-xs font-semibold">{lang === 'bn' ? 'মোট বিক্রয়মূল্য' : 'Gross Revenue'}</span>
            <Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl md:text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
            <AgriCurrency amount={grossRevenue} />
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums flex items-baseline gap-1">
            <span>{lang === 'bn' ? `${toBn(totalYieldMon)} মণ` : `${totalYieldMon} Mon`} ×</span>
            <AgriCurrency amount={pricePerMon} />
          </p>
        </motion.div>

        {/* Card 4: Net Profit */}
        <motion.div 
          whileHover={{ y: -2 }}
          transition={{ duration: 0.15 }}
          className={`rounded-2xl p-5 text-white shadow-xs border ${
            isProfitable 
              ? 'bg-emerald-700 border-emerald-800 dark:bg-emerald-800 dark:border-emerald-700' 
              : 'bg-rose-700 border-rose-800 dark:bg-rose-800 dark:border-rose-700'
          }`}
        >
          <div className="flex items-center justify-between mb-2 text-white/90">
            <span className="text-xs font-semibold">
              {lang === 'bn' ? (isProfitable ? 'নিট লাভ' : 'সম্ভাব্য ক্ষতি') : (isProfitable ? 'Net Profit' : 'Net Loss')}
            </span>
            {isProfitable ? <TrendingUp className="w-4 h-4 text-white" /> : <TrendingDown className="w-4 h-4 text-white" />}
          </div>
          <div className="text-2xl md:text-3xl font-bold tracking-tight">
            <AgriCurrency amount={Math.abs(netProfit)} />
          </div>
          <p className="text-xs text-white/90 font-medium mt-1 tabular-nums">
            {lang === 'bn' ? `খরচের তুলনায় লাভ: ${toBn(roiPercentage)}% (${isProfitable ? 'লাভ' : 'লোকসান'})` : `ROI: ${roiPercentage}% (${isProfitable ? 'Profitable' : 'Loss'})`}
          </p>
        </motion.div>
      </div>

      {/* Itemized Cost Breakdown (Clean Tabular Financial Ledger - Rank 5 & Rank 2) */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/50">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100">
              {lang === 'bn' ? 'উৎপাদন খরচের খতিয়ান (সম্পাদনাযোগ্য)' : 'Production Expense Ledger (Editable)'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {lang === 'bn' ? 'সাধারণ খরচ বসানো আছে; আপনার নিজের খরচ অনুযায়ী বদলে নিন।' : 'Filled with typical costs; change each one to what you actually spend.'}
            </p>
            <p className="text-[11px] text-emerald-700/90 dark:text-emerald-400/90 font-medium mt-1 flex items-center gap-1">
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {lang === 'bn' ? 'মাইক চেপে টাকার পরিমাণ বলুন' : 'Tap the mic and say the amount, or use + / - to adjust'}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono text-xs font-bold shrink-0">
            <span>{lang === 'bn' ? 'মোট খরচ:' : 'Total Cost:'}</span>
            <AgriCurrency amount={totalCost} unit="BDT" amountClassName="text-emerald-700 dark:text-emerald-400" />
          </div>
        </div>

        <div className="divide-y divide-stone-200/60 dark:divide-stone-800">
          {[
            { key: 'tillage', title: lang === 'bn' ? '১. জমি চাষ ও মই (পাওয়ার টিলার)' : '1. Land Prep & Tillage', desc: lang === 'bn' ? 'টিলারের ভাড়া ও ডিজেল' : 'Tractor/tiller rent & fuel' },
            { key: 'seeds', title: lang === 'bn' ? '২. বীজ / চারার দাম' : '2. Seeds / Seedlings', desc: lang === 'bn' ? 'প্রত্যয়িত উন্নত বীজ বা চারা' : 'Certified high-yield seeds' },
            { key: 'fertilizer', title: lang === 'bn' ? '৩. রাসায়নিক ও জৈব সার' : '3. Fertilizers & Manure', desc: lang === 'bn' ? 'ইউরিয়া, টিএসপি, ডিএপি, পটাশ' : 'Urea, TSP, DAP, MoP & compost' },
            { key: 'irrigation', title: lang === 'bn' ? '৪. সেচ ও বিদ্যুৎ/ডিজেল খরচ' : '4. Irrigation & Fuel', desc: lang === 'bn' ? 'পাম্পের ঘণ্টা বা স্কিম বিল' : 'Tube well hours or scheme payment' },
            { key: 'pesticide', title: lang === 'bn' ? '৫. বালাইনাশক ও ভিটামিন স্প্রে' : '5. Plant Protection', desc: lang === 'bn' ? 'কীটনাশক, ছত্রাকনাশক ও অনুখাদ্য' : 'Pesticides, fungicides & micronutrients' },
            { key: 'labor', title: lang === 'bn' ? '৬. কৃষি শ্রমিক মজুরি' : '6. Labor Wages', desc: lang === 'bn' ? 'রোপণ, নিড়ানি, সার দেওয়া, কাটা ও মাড়াই' : 'Transplanting, weeding, spraying, harvest' },
            { key: 'transport', title: lang === 'bn' ? '৭. পরিবহন ও বস্তাজাতকরণ' : '7. Packing & Transport', desc: lang === 'bn' ? 'চটের বস্তা, ভ্যান/নসিমন ভাড়া' : 'Sacks, loading & mandi cartage' },
          ].map((item) => (
            <div key={item.key} className="p-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-stone-50/50 dark:hover:bg-stone-800/40 transition-colors">
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {item.title}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">
                  {item.desc}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <TactileStepper
                  value={costs[item.key as keyof typeof costs]}
                  onChange={(v) => updateCostItem(item.key as any, v)}
                  min={0}
                  step={100}
                  unit="৳"
                  label={item.title.replace(/^\s*[০-৯\d]+\.\s*/, '')}
                />
                <VoiceAmountButton
                  lang={lang}
                  label={item.title}
                  onAmount={(n) => updateCostItem(item.key as any, n)}
                />
              </div>
            </div>
          ))}

          {/* Lease row */}
          <div className="p-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-stone-50/30 dark:bg-stone-800/20">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {lang === 'bn' ? '৮. জমি বর্গা / লিজ ফি (প্রযোজ্য ক্ষেত্রে)' : '8. Land Lease / Rent (Optional)'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateCostItem('lease' as any, 0)}
                    className={`text-sm font-bold min-h-[48px] px-3 rounded-xl border transition-colors cursor-pointer ${
                      costs.lease === 0 && !rentUnknown ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300' : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    {lang === 'bn' ? 'নিজ জমি (৳০)' : 'Own Land (৳0)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCostItem('lease' as any, Math.round(5000 * landRatio))}
                    className={`text-sm font-bold min-h-[48px] px-3 rounded-xl border transition-colors cursor-pointer ${
                      costs.lease > 0 ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300' : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    {lang === 'bn' ? 'লিজ (~৳৫হাজার/বিঘা)' : 'Leased (~৳5k/bigha)'}
                  </button>
                </div>
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400">
                {lang === 'bn' ? 'নিজস্ব জমিতে চাষ করলে শূন্য রাখুন' : 'Set to 0 if farming on owned land'}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <TactileStepper
                value={costs.lease}
                onChange={(v) => updateCostItem('lease' as any, v)}
                min={0}
                step={500}
                unit="৳"
                label={lang === 'bn' ? 'জমি লিজ ফি' : 'Land lease fee'}
              />
              <VoiceAmountButton
                lang={lang}
                label={lang === 'bn' ? 'জমি লিজ ফি' : 'Land lease fee'}
                onAmount={(n) => updateCostItem('lease' as any, n)}
              />
            </div>
          </div>
        </div>

        {/* Ledger Bottom Summary */}
        <div className="p-3.5 sm:px-5 bg-stone-100/70 dark:bg-stone-800/80 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100">
          <span>{lang === 'bn' ? 'সর্বমোট উৎপাদন খরচ' : 'Net Production Cost'}</span>
          <AgriCurrency
            amount={totalCost}
            unit="BDT"
            className="text-base"
            amountClassName="text-emerald-800 dark:text-emerald-300"
          />
        </div>
      </div>

      {/* Middleman Bargaining & Fair Trade Action Guide */}
      <div className="bg-amber-50/50 dark:bg-amber-950/30 rounded-2xl p-4 sm:p-5 border border-amber-200/80 dark:border-amber-900/50 shadow-xs space-y-2.5">
        <div className="flex items-center space-x-2.5 text-amber-900 dark:text-amber-300">
          <ShieldCheck className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0" />
          <h4 className="text-sm sm:text-base font-bold">
            {lang === 'bn' ? 'ফরিয়া ও বেপারীদের সাথে দরদামের কৌশল ' : 'Intermediary Bargaining Strategy'}
          </h4>
        </div>
        <p className="text-sm text-amber-950 dark:text-amber-100 leading-relaxed font-medium">
          {lang === 'bn'
            ? `আপনার প্রতি মণ ${currentBenchmark.nameBn} উৎপাদনে এই হিসাব অনুযায়ী খরচ ৳${toBn(breakEvenCostPerMon)} (কেজিতে ৳${toBn(breakEvenCostPerKg)})। ফড়িয়া বা পাইকার এর চেয়ে কম দাম দিলে আপনার লোকসান হবে। বিক্রির আগে নিকটস্থ আড়তের দর জেনে নিন।`
            : `By this estimate, your cost to produce 1 Mon of ${currentBenchmark.nameEn} is ৳${breakEvenCostPerMon} BDT (৳${breakEvenCostPerKg}/kg). Reject any local middleman offer lower than this threshold to protect your baseline investment.`}
        </p>
      </div>

    </div>
  );

  return (
    <div ref={topRef} className={`w-full mx-auto space-y-6 scroll-mt-24 ${simple ? 'max-w-2xl' : 'max-w-6xl'}`}>
      {simple ? (
        <SimpleProfitCard
          key={editingId ?? 'new'}
          lang={lang}
          cropKey={selectedCrop}
          onCropChange={handleCropChange}
          landSize={landSize}
          landUnit={landUnit}
          onLandChange={changeLand}
          pricePerMon={pricePerMon}
          onPriceChange={setCustomPricePerMon}
          totalCost={totalCost}
          yieldMon={totalYieldMon}
          bulletin={bulletin}
          onSave={savePlan}
          editing={editingId !== null}
        />
      ) : (
        <>
          {banner}
          {editor}
          <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-stone-700 dark:text-stone-300">
              {lang === 'bn'
                ? 'হিসাবটি রেখে দিন, তারপর মৌসুমজুড়ে আসল খরচ লিখে রাখুন।'
                : 'Save this plan, then note your real costs through the season.'}
            </p>
            <button
              type="button"
              onClick={savePlan}
              className="min-h-[48px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-base font-bold cursor-pointer shrink-0"
            >
              <BookmarkPlus className="w-5 h-5" aria-hidden="true" />
              {editingId !== null
                ? (lang === 'bn' ? 'বদল রাখুন' : 'Save changes')
                : (lang === 'bn' ? 'হিসাব রাখুন' : 'Save this plan')}
            </button>
          </div>
        </>
      )}

      <SavedPlans
        lang={lang}
        uid={uid}
        plans={plans}
        loaded={loaded}
        truncated={truncated}
        openPlan={openPlan}
        onToggle={(plan) => setOpenId(openPlan?.id === plan.id ? null : plan.id)}
        onEdit={editPlan}
        onDelete={deletePlan}
      />

      {simple && (
        <Disclosure label={lang === 'bn' ? 'আরও বিস্তারিত: নিজের খরচ ও ফলন দিন' : 'More details: enter your own costs and yield'}>
          {editor}
        </Disclosure>
      )}

      {/* Cross-Module Linked Agri-Tools Navigation */}
      {!simple && onNavigateTab && (
        <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-950 rounded-[2.2rem] p-6 text-white shadow-xl border border-emerald-800">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-emerald-500/20 text-emerald-300 rounded-xl border border-emerald-400/30">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-display font-black text-xs uppercase tracking-widest text-white">
                  {lang === 'bn' ? 'সম্পর্কিত ডিজিটাল কৃষি সেবা' : 'Linked Agricultural Modules'}
                </h4>
                <p className="text-[11px] text-emerald-300 font-medium">
                  {lang === 'bn' ? 'এই ফসলের বাজার ও রোগ প্রতিরোধে সরাসরি যুক্ত হোন' : 'Seamlessly connect with market and diagnostic tools'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 1. Market Connect */}
            <button
              type="button"
              onClick={() => onNavigateTab('market-connect', { produce: mainCropForBenchmark(selectedCrop) })}
              className="flex items-center space-x-3 p-3.5 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
            >
              <div className="p-2.5 bg-amber-400 text-amber-950 rounded-xl group-hover:scale-105 transition-transform shrink-0">
                <TrendingUp className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-black text-xs text-white leading-tight flex items-center justify-between">
                  <span>{lang === 'bn' ? 'আজকের বাজারদর' : 'Market prices'}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-amber-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-[11px] text-amber-200 mt-0.5 truncate font-medium">
                  {lang === 'bn' ? 'সরকারি দামের তালিকা' : 'Government price list'}
                </div>
              </div>
            </button>

            {/* 2. Agri Copilot */}
            <button
              type="button"
              onClick={() => onNavigateTab('agri-copilot', { crop: mainCropForBenchmark(selectedCrop) })}
              className="flex items-center space-x-3 p-3.5 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
            >
              <div className="p-2.5 bg-emerald-400 text-emerald-950 rounded-xl group-hover:scale-105 transition-transform shrink-0">
                <Bot className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-black text-xs text-white leading-tight flex items-center justify-between">
                  <span>{lang === 'bn' ? 'এআই রোগ নির্ণয় ও স্প্রে' : 'AI Crop Doctor'}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-emerald-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-[11px] text-emerald-200 mt-0.5 truncate font-medium">
                  {lang === 'bn' ? 'পাতার ছবি দিয়ে চিকিৎসা' : 'Instant diagnosis & doses'}
                </div>
              </div>
            </button>

            {/* 3. Climate Resilience Guide */}
            <button
              type="button"
              onClick={() => onNavigateTab('climate-resilience')}
              className="flex items-center space-x-3 p-3.5 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
            >
              <div className="p-2.5 bg-sky-400 text-sky-950 rounded-xl group-hover:scale-105 transition-transform shrink-0">
                <Waves className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-black text-xs text-white leading-tight flex items-center justify-between">
                  <span>{lang === 'bn' ? 'দুর্যোগসহনশীল জাত গাইড' : 'Resilience Guide'}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-sky-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-[11px] text-sky-200 mt-0.5 truncate font-medium">
                  {lang === 'bn' ? 'বন্যা ও খরা সহনশীল বীজ' : 'Flood/saline tolerant seeds'}
                </div>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
