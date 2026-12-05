import React, { useState, useEffect, Suspense, lazy, useCallback } from 'react';
import { 
  ShieldCheck, Award, TrendingUp, Calendar, MapPin, Sprout, FileText, 
  Printer, CheckCircle2, AlertTriangle, Sparkles, RefreshCw, Layers, 
  PhoneCall, Video, CloudRain, ArrowRight, ExternalLink, HelpCircle, 
  ChevronDown, ChevronUp, UserCheck, Edit3, Trash2, X, Save, Landmark
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { flushSync } from 'react-dom';
import { useAuth } from './AuthProvider';
import { 
  FarmerProfileData, 
  FarmerTimelineEventData, 
  fetchFarmerProfile, 
  fetchFarmerTimeline, 
  seedDemoFarmerProfile,
  updateFarmerProfileManual,
  resetFarmerProfile,
  FARMER_RECORD_UPDATED_EVENT
} from '../utils/farmerProfiler';
import { Language } from '../utils/translations';
import toast from 'react-hot-toast';
import { toBn } from '../utils/banglaNum';
import FarmRecordSection from './farmRecord/FarmRecordSection';
import FarmRecordPrint from './farmRecord/FarmRecordPrint';
import RecordScoreCard from './farmRecord/RecordScoreCard';
import { loadFarmRecord, fetchRecordScore, type FarmRecord, type StoredRecordScore } from '../services/farmRecord';

// Phase 14 lender view: loaded only when the farmer opens it.
const LenderView = lazy(() => import('./farmRecord/LenderView'));

interface Props {
  lang: Language;
  onNavigateToTab?: (tab: string) => void;
  /** True while the tab showing this dossier is open. */
  active?: boolean;
}

export default function FarmerDossier({ lang, onNavigateToTab, active = true }: Props) {
  const { user, userRole, isGuest } = useAuth();
  const [profile, setProfile] = useState<FarmerProfileData | null>(null);
  const [timeline, setTimeline] = useState<FarmerTimelineEventData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);
  const [printRecord, setPrintRecord] = useState<FarmRecord>({ plots: [], seasons: [] });
  const [printScore, setPrintScore] = useState<StoredRecordScore | null>(null);
  const [lenderView, setLenderView] = useState<{ record: FarmRecord; score: StoredRecordScore | null } | null>(null);
  const [lenderLoading, setLenderLoading] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [assistedRouteMode, setAssistedRouteMode] = useState<'self' | 'saao'>('self');
  const [isAppealModalOpen, setIsAppealModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    primaryCrop: '',
    totalLandDecimals: 0,
    locationDistrict: '',
    locationUpazila: '',
    soilType: ''
  });

  const effectiveUid = user?.uid || 'guest_farmer_demo';
  const num = (n: number | string) => (lang === 'bn' ? toBn(n) : String(n));
  // A Krishi ID is shown only for a signed-in account, never for a guest or signed-out phone.
  const hasAccountId = Boolean(user?.uid) && !isGuest;
  const effectiveName = user?.displayName || profile?.fullName || '';

  const loadData = async () => {
    setIsLoading(true);
    try {
      const p = await fetchFarmerProfile(effectiveUid);
      const t = await fetchFarmerTimeline(effectiveUid);
      setProfile(p);
      setTimeline(t);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // This screen stays mounted between tabs, so it has to hear about new records.
    const onRecordUpdated = () => { loadData(); };
    window.addEventListener(FARMER_RECORD_UPDATED_EVENT, onRecordUpdated);
    return () => window.removeEventListener(FARMER_RECORD_UPDATED_EVENT, onRecordUpdated);
  }, [effectiveUid]);

  const handleSimulateDemo = async () => {
    setIsSeeding(true);
    try {
      const updated = await seedDemoFarmerProfile(effectiveUid, effectiveName || (lang === 'bn' ? 'আব্দুল করিম' : 'Abdul Karim'));
      const t = await fetchFarmerTimeline(effectiveUid);
      setProfile(updated);
      setTimeline(t);
      toast.success(lang === 'bn' ? 'সফলভাবে ৪টি সেশনের অগ্রগতি প্রোফাইলে যুক্ত হয়েছে!' : 'Simulated 4 farm sessions successfully!');
    } catch (error) {
      console.error(error);
      toast.error(lang === 'bn' ? 'সিমুলেশন ব্যর্থ হয়েছে।' : 'Simulation failed.');
    } finally {
      setIsSeeding(false);
    }
  };

  const openEditModal = () => {
    setEditForm({
      fullName: profile?.fullName || '',
      primaryCrop: profile?.primaryCrop || '',
      totalLandDecimals: profile?.totalLandDecimals || 0,
      locationDistrict: profile?.locationDistrict || '',
      locationUpazila: profile?.locationUpazila || '',
      soilType: profile?.soilType || ''
    });
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await updateFarmerProfileManual(effectiveUid, {
        fullName: editForm.fullName.trim(),
        primaryCrop: editForm.primaryCrop.trim(),
        totalLandDecimals: Number(editForm.totalLandDecimals) || 0,
        locationDistrict: editForm.locationDistrict.trim(),
        locationUpazila: editForm.locationUpazila.trim(),
        soilType: editForm.soilType.trim()
      });
      setProfile(updated);
      setIsEditModalOpen(false);
      toast.success(lang === 'bn' ? 'খামারের তথ্য সফলভাবে সংরক্ষিত হয়েছে!' : 'Farm profile saved successfully!');
    } catch (err) {
      console.error(err);
      toast.error(lang === 'bn' ? 'তথ্য সংরক্ষণে সমস্যা হয়েছে।' : 'Failed to save farm profile.');
    }
  };

  const handleResetProfile = async () => {
    if (!window.confirm(lang === 'bn' 
      ? 'আপনি কি নিশ্চিত যে সকল রেকর্ড মুছে ফেলে প্রোফাইল খালি করতে চান?' 
      : 'Are you sure you want to clear all profile records and start fresh?')) {
      return;
    }
    try {
      const empty = await resetFarmerProfile(effectiveUid);
      setProfile(empty);
      setTimeline([]);
      toast.success(lang === 'bn' ? 'প্রোফাইল সফলভাবে রিসেট করা হয়েছে।' : 'Profile cleared successfully.');
    } catch (err) {
      console.error(err);
      toast.error(lang === 'bn' ? 'রিসেট ব্যর্থ হয়েছে।' : 'Failed to reset profile.');
    }
  };

  // The printed page is the farm record (plots, seasons, sales) plus the server
  // score. Both are loaded just before printing so the page is never stale.
  const handlePrint = async () => {
    try {
      const [record, score] = await Promise.all([
        loadFarmRecord(user?.uid || null),
        user?.uid ? fetchRecordScore().catch(() => null) : Promise.resolve(null),
      ]);
      flushSync(() => {
        setPrintRecord(record);
        setPrintScore(score);
      });
    } catch (e) {
      console.error(e);
    }
    window.print();
  };

  // Phase 14: "ঋণের জন্য হিসাব". Loaded fresh each time it is opened, like the print.
  const openLenderView = async () => {
    if (lenderLoading) return;
    setLenderLoading(true);
    try {
      const [record, score] = await Promise.all([
        loadFarmRecord(user?.uid || null),
        user?.uid ? fetchRecordScore().catch(() => null) : Promise.resolve(null),
      ]);
      setLenderView({ record, score });
    } catch (e) {
      console.error(e);
      toast.error(lang === 'bn' ? 'হিসাব খোলা গেল না। আবার চেষ্টা করুন।' : 'Could not open the record. Please try again.');
    } finally {
      setLenderLoading(false);
    }
  };
  const closeLenderView = useCallback(() => setLenderView(null), []);

  const getEventIcon = (type: FarmerTimelineEventData['eventType']) => {
    switch (type) {
      case 'voice_consultation':
        return <Video className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'crop_diagnosis':
        return <Sprout className="w-4 h-4 text-lime-600 dark:text-lime-400" />;
      case 'weather_alert':
        return <CloudRain className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />;
      case 'smart_grading':
        return <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
      case 'planting_intent':
        return <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      default:
        return <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    }
  };

  const getEventBadge = (type: FarmerTimelineEventData['eventType']) => {
    switch (type) {
      case 'voice_consultation':
        return lang === 'bn' ? 'লাইভ সেশন ও পরামর্শ' : 'Live Consultation';
      case 'crop_diagnosis':
        return lang === 'bn' ? 'ছবি ও রোগ বিশ্লেষণ' : 'Crop Diagnosis';
      case 'weather_alert':
        return lang === 'bn' ? 'আবহাওয়া ঝুঁকি প্রতিরোধ' : 'Weather Advisory';
      case 'smart_grading':
        return lang === 'bn' ? 'ফসলের মান যাচাই' : 'Quality Grading';
      case 'planting_intent':
        return lang === 'bn' ? 'পরবর্তী ফসল পরিকল্পনা' : 'Planting Intent';
      default:
        return lang === 'bn' ? 'কার্যক্রম' : 'Activity';
    }
  };

  return (
    <div className="max-w-6xl mx-auto pb-16">
      <div className="space-y-8 print:hidden">
      {/* Farm record: the main purpose of this screen (plots, seasons, sales) */}
      <FarmRecordSection lang={lang} onPrint={handlePrint} onNavigate={onNavigateToTab} active={active} />

      {/* Phase 14: the record as a lender would see it (actuals only, sources labelled) */}
      <button
        type="button"
        onClick={openLenderView}
        disabled={lenderLoading}
        className="w-full min-h-[64px] rounded-3xl border-2 border-emerald-700 dark:border-emerald-500 bg-white dark:bg-stone-900 text-emerald-900 dark:text-emerald-200 text-lg font-bold flex items-center justify-center gap-3 px-4 shadow-sm active:scale-[0.98] transition-transform disabled:opacity-60"
      >
        <Landmark className="w-6 h-6 shrink-0" aria-hidden="true" />
        <span className="text-left leading-snug">
          {lenderLoading
            ? lang === 'bn' ? 'হিসাব খোলা হচ্ছে...' : 'Opening...'
            : lang === 'bn' ? 'ঋণের জন্য হিসাব দেখুন ও ছাপুন' : 'Farm record for a lender'}
        </span>
      </button>

      {/* Top Banner / Explanation */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-900 via-teal-900 to-slate-900 text-white p-6 sm:p-8 shadow-xl border border-emerald-700/40">
        <div className="absolute top-0 right-0 -mt-8 -mr-8 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-sm font-semibold border border-emerald-400/30">
              <Sparkles className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'আপনার ব্যবহার থেকে তৈরি রেকর্ড' : 'Built from your app use'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {lang === 'bn' ? 'স্মার্ট কৃষি কার্ড ও খামার রেকর্ড' : 'Smart Krishi Card & Farm Record'}
            </h1>
            <p className="text-sm sm:text-base text-emerald-100/80 leading-relaxed">
              {lang === 'bn' 
                ? 'আপনার প্রতিটি লাইভ ভিডিও পরামর্শ, প্রশ্ন ও ফসলের ছবি স্ক্যান থেকে সংগৃহীত প্রকৃত তথ্যের ভিত্তিতে এই প্রোফাইল তৈরি হয় — কোনো কাল্পনিক বা ভিত্তিহীন তথ্য ছাড়া।'
                : 'Built strictly from your real live consultations, dialogue, and diagnostic scans without any fabricated or hallucinated data.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={openEditModal}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[48px] rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/40 font-bold text-sm backdrop-blur-md transition-all cursor-pointer active:scale-95 shadow-sm"
              title={lang === 'bn' ? 'খামারের তথ্য সম্পাদনা করুন' : 'Edit Farm Profile'}
            >
              <Edit3 className="w-4 h-4 text-emerald-300" />
              {lang === 'bn' ? 'তথ্য সম্পাদনা' : 'Edit Details'}
            </button>
            <button
              onClick={handleResetProfile}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[48px] rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 font-bold text-sm transition-all cursor-pointer active:scale-95"
              title={lang === 'bn' ? 'সকল রেকর্ড মুছে খালি করুন' : 'Reset All Records'}
            >
              <Trash2 className="w-4 h-4 text-rose-400" />
              {lang === 'bn' ? 'রিসেট' : 'Reset'}
            </button>
            {userRole === 'admin' && (
            <button
              onClick={handleSimulateDemo}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm shadow-md transition-all disabled:opacity-50 cursor-pointer active:scale-95"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSeeding ? 'animate-spin' : ''}`} />
              {lang === 'bn' ? 'নমুনা লোড' : 'Demo Load'}
            </button>
            )}
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[48px] rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-sm backdrop-blur-md border border-white/20 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              {lang === 'bn' ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
        </div>
      </div>

      {/* Methodology Transparency Notice & Non-Automated Aid Policy */}
      <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm flex items-start gap-3 shadow-xs">
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-sm">
            {lang === 'bn' 
              ? 'পদ্ধতিগত স্বচ্ছতা ও অ-স্বয়ংক্রিয় বরাদ্দ নির্দেশিকা (Transparency & Human Verification):' 
              : 'Methodology Transparency & Non-Automated Aid Policy:'}
          </p>
          <p className="leading-relaxed opacity-95 text-sm">
            {lang === 'bn'
              ? 'এখানে প্রদর্শিত স্কোর ও উপাত্তগুলো সিদ্ধান্ত-সহায়ক প্রাক-বিশ্লেষণ। এটি সংবিধিবদ্ধ প্রমাণিত বরাদ্দ পদ্ধতি নয় এবং কোনো সাহায্য, বীজ বা ঋণ স্বয়ংক্রিয়ভাবে প্রদান করে না। যেকোনো সহায়তার ক্ষেত্রে উপজেলা কৃষি কর্মকর্তা ও মাঠ পর্যায়ের কৃষিবিদের শারীরিক যাচাই (Human Field Assessment) বাধ্যতামূলক। তথ্যের ঘাটতি বা কম অ্যাপ ব্যবহারের কারণে কোনো খামারির অগ্রাধিকার কমে না — বরং অগ্রাধিকারমূলক মাঠ যাচাই সক্রিয় হয়।'
              : 'The scores, indicators, and vulnerability models displayed are illustrative decision-support tools, NOT validated methodology for statutory or automated grant decisions. Software must never automatically allocate financial assistance or aid without human assessment by qualified field teams and agronomists. Missing data or low smartphone activity triggers field verification, not automated exclusion.'}
          </p>
        </div>
      </div>

      {/* Observation Channel Route: Direct Smartphone vs SAAO Assisted Route for Non-Smartphone Farmers */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <p className="text-sm font-black text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'তথ্য সংগ্রহ ও পর্যবেক্ষণ চ্যানেল' : 'Observation Collection Route'}
          </p>
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {assistedRouteMode === 'saao'
              ? (lang === 'bn' ? 'উপজেলা উপ-সহকারী কৃষি কর্মকর্তা (SAAO) সহায়তায় সংগৃহীত • স্মার্টফোনবিহীন খামারি অন্তর্ভুক্তকরণ' : 'Assisted Route: SAAO Field Agent (For Farmers Without Smartphones)')
              : (lang === 'bn' ? 'খামারি সম্মতিভিত্তিক সরাসরি স্মার্টফোন ব্যবহার' : 'Direct Consented Farmer Smartphone Mode')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAssistedRouteMode('self')}
            className={`px-3 py-2 min-h-[48px] rounded-xl text-sm font-bold transition-all cursor-pointer ${
              assistedRouteMode === 'self'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            {lang === 'bn' ? 'সরাসরি খামারি' : 'Direct Farmer'}
          </button>
          <button
            type="button"
            onClick={() => setAssistedRouteMode('saao')}
            className={`px-3 py-2 min-h-[48px] rounded-xl text-sm font-bold transition-all cursor-pointer ${
              assistedRouteMode === 'saao'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            {lang === 'bn' ? 'মাঠ কর্মকর্তা সহায়তা (SAAO)' : 'Assisted SAAO Route'}
          </button>
        </div>
      </div>

      {/* Digital Farmer Card ("স্মার্ট কৃষক কার্ড") */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: The Digital Krishi ID Card */}
        <div className="lg:col-span-5">
          <div className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-emerald-800 via-teal-900 to-emerald-950 text-white p-6 sm:p-7 shadow-2xl border-2 border-emerald-500/40">
            {/* Card Watermark */}
            <div className="absolute right-4 top-4 opacity-10 pointer-events-none">
              <Sprout className="w-48 h-48 text-white" />
            </div>

            {/* Card Header */}
            <div className="flex items-center justify-between border-b border-emerald-600/40 pb-4 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 font-bold">
                  🌾
                </div>
                <div>
                  <h2 className="text-sm text-emerald-300 font-semibold">
                    {lang === 'bn' ? 'আপনার সম্মতিতে রাখা খামার রেকর্ড' : 'Farm record kept with your consent'}
                  </h2>
                  <p className="text-base font-bold text-white tracking-wide">
                    {lang === 'bn' ? 'স্মার্ট খামারি পরিচয় ও খামার রেকর্ড' : 'Smart Krishi Farm Record'}
                  </p>
                </div>
              </div>
              <div className="px-3 py-1 rounded-full bg-emerald-500/30 border border-emerald-400/50 text-sm font-bold text-emerald-200">
                {lang === 'bn' ? 'যাচাই করা হয়নি' : 'Not verified'}
              </div>
            </div>

            {/* Farmer Core Data */}
            <div className="space-y-4 text-sm relative z-10">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'কৃষকের নাম' : 'Farmer Name'}
                  </p>
                  <p className="text-lg font-bold text-white tracking-wide">
                    {profile?.fullName || effectiveName || (lang === 'bn' ? 'তথ্য দেওয়া হয়নি' : 'Not Provided')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'কৃষি আইডি' : 'Krishi ID'}
                  </p>
                  {hasAccountId ? (
                    <p className="font-mono text-sm font-semibold text-emerald-200">
                      BD-KRISHI-{effectiveUid.substring(0, 8).toUpperCase()}
                    </p>
                  ) : (
                    <p className="text-sm font-semibold text-emerald-200">
                      {lang === 'bn' ? 'এই ফোনে রাখা' : 'Saved on this phone'}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-emerald-700/40">
                <div>
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'প্রধান ফসল' : 'Primary Crop'}
                  </p>
                  <p className="font-semibold text-white">
                    {profile?.primaryCrop || (lang === 'bn' ? 'তথ্য নেই' : 'Not recorded')}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'মোট জমি' : 'Cultivated Land'}
                  </p>
                  <p className="font-semibold text-white">
                    {profile?.totalLandDecimals ? `${num(profile.totalLandDecimals)} ${lang === 'bn' ? 'শতক' : 'decimals'}` : (lang === 'bn' ? 'তথ্য নেই' : 'Not recorded')}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'অবস্থান' : 'Location'}
                  </p>
                  <p className="font-semibold text-white text-sm">
                    {profile?.locationDistrict || profile?.locationUpazila 
                      ? [profile.locationUpazila, profile.locationDistrict].filter(Boolean).join(', ') 
                      : (lang === 'bn' ? 'তথ্য নেই' : 'Not recorded')}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-emerald-300/80 font-medium">
                    {lang === 'bn' ? 'মাটি ও সেচ' : 'Soil & Irrigation'}
                  </p>
                  <p className="font-semibold text-white text-sm">
                    {profile?.soilType ? profile.soilType.split('(')[0].trim() : (lang === 'bn' ? 'তথ্য নেই' : 'Not recorded')}
                  </p>
                </div>
              </div>

              {/* Card Footer: Micro-QR and Security Code */}
              <div className="pt-4 mt-2 border-t border-emerald-700/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div>
                    <p className={`text-sm text-emerald-200 ${lang === 'bn' ? '' : 'font-mono'}`}>
                      {lang === 'bn' ? 'নিজে জানানো খামার রেকর্ড' : 'SELF-REPORTED FARM RECORD'}
                    </p>
                    <p className="text-sm text-emerald-300/70">
                      {lang === 'bn' ? 'নিজের দেওয়া ও অ্যাপ ব্যবহারের তথ্য' : 'Your details and app use'}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <div className="inline-flex items-center gap-1 text-sm font-bold text-emerald-300 bg-emerald-950/60 px-2 py-1 rounded border border-emerald-500/30">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'ঋণের প্রমাণ নয়' : 'Not proof for a loan'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Stats Pill Grid */}
          <div className="grid grid-cols-2 gap-3 mt-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <Video className="w-3.5 h-3.5 text-emerald-600" />
                {lang === 'bn' ? 'লাইভ পরামর্শ সেশন' : 'Live Consultations'}
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {num(profile?.totalSessionsCompleted ?? 0)} {lang === 'bn' ? 'টি' : ''}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <Sprout className="w-3.5 h-3.5 text-lime-600" />
                {lang === 'bn' ? 'বালাই ও রোগ মনিটরিং' : 'Disease Surveillance'}
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {num(profile?.totalDiagnoses ?? 0)} {lang === 'bn' ? 'টি' : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Farm record score */}
        <div className="lg:col-span-7 space-y-6">
          {/* Farm record score: calculated by the server (Phase 7) */}
          <RecordScoreCard lang={lang} />

          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md space-y-5">
            {/* Separated 4 Pillars of Proprietary Intelligence (Need, Eligibility, Intervention, Data Confidence) */}
            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700/80 space-y-3">
              <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-700 pb-2">
                <span className="text-sm font-bold text-stone-700 dark:text-stone-300">
                  {lang === 'bn' ? '৪টি আলাদা তথ্যের অংশ' : '4 separate parts of your record'}
                </span>
                <span className="text-sm text-emerald-600 dark:text-emerald-400 font-semibold">
                  {lang === 'bn' ? 'আপনার নিজের দেওয়া তথ্য' : 'From what you entered'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {/* Pillar 1: Need Assessment */}
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-700">
                  <p className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <span>1️⃣</span> {lang === 'bn' ? 'প্রয়োজন মূল্যায়ন (Need)' : 'Need Assessment'}
                  </p>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                    {profile?.totalLandDecimals && profile.totalLandDecimals < 50
                      ? (lang === 'bn' ? 'উচ্চ অগ্রাধিকার: প্রান্তিক/ক্ষুদ্র খামারি (<৫০ শতক জমি)' : 'High Need: Marginal smallholder (<50 decimals)')
                      : (lang === 'bn' ? 'মাঝারি প্রয়োজন: স্বাভাবিক কৃষি জমিদারি' : 'Medium Need: Standard smallholder')}
                  </p>
                </div>

                {/* Pillar 2: Programme Eligibility */}
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-700">
                  <p className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <span>2️⃣</span> {lang === 'bn' ? 'কর্মসূচি যোগ্যতা (Eligibility)' : 'Programme Eligibility'}
                  </p>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                    {lang === 'bn' 
                      ? 'স্বচ্ছ নির্দেশিকা ভিত্তিক • মানুষের সিদ্ধান্ত সাপেক্ষ (অ-স্বয়ংক্রিয় বরাদ্দ)' 
                      : 'Transparent rule-based • Human assessed (No automated aid grant)'}
                  </p>
                </div>

                {/* Pillar 3: Recommended Intervention */}
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-700">
                  <p className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <span>3️⃣</span> {lang === 'bn' ? 'প্রস্তাবিত পদক্ষেপ (Intervention)' : 'Recommended Intervention'}
                  </p>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                    {lang === 'bn' 
                      ? 'উপজেলা কৃষি কর্মকর্তার সরেজমিন পরিদর্শন ও বালাই ব্যবস্থাপনা পরামর্শ' 
                      : 'SAAO Field inspection & stepped IPM pest advisory package'}
                  </p>
                </div>

                {/* Pillar 4: Data Confidence */}
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-700">
                  <p className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <span>4️⃣</span> {lang === 'bn' ? 'উপাত্তের নির্ভরযোগ্যতা (Confidence)' : 'Data Confidence Level'}
                  </p>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                    {timeline.length >= 3
                      ? (lang === 'bn' ? '৩টির বেশি রেকর্ড আছে, যাচাই করা হয়নি' : '3+ records kept, not verified')
                      : (lang === 'bn' ? 'যাচাই প্রক্রিয়াধীন: তথ্যের ঘাটতি মাঠ পরিদর্শনকে সক্রিয় করে' : 'Verification Triggered: Missing data prompts field review')}
                  </p>
                </div>
              </div>

              {/* Exclusion Error Safeguard Notice */}
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-stone-200 dark:border-stone-700 text-sm text-stone-500 dark:text-stone-400">
                <span>
                  {lang === 'bn' 
                    ? '🛡️ বর্জন ত্রুটি প্রতিরোধ: তথ্যের ঘাটতি থাকলে কোনো খামারির অগ্রাধিকার কমে না; বরং মাঠ যাচাই সক্রিয় হয়।' 
                    : '🛡️ Exclusion Error Safeguard: Missing info triggers verification, never reduces priority.'}
                </span>

                <button
                  type="button"
                  onClick={() => setIsAppealModalOpen(true)}
                  className="text-emerald-700 dark:text-emerald-300 font-bold hover:underline shrink-0 inline-flex items-center min-h-[48px] cursor-pointer"
                >
                  {lang === 'bn' ? 'তথ্য সংশোধন বা আপিল আবেদন ↗' : 'Request Correction or Appeal ↗'}
                </button>
              </div>
            </div>

            {/* Synthesized Agricultural Facts */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-sm font-bold text-slate-400 mb-2">
                {lang === 'bn' ? 'এআই দ্বারা সংকলিত পর্যবেক্ষণ ও খামারের বৈশিষ্ট্য' : 'AI-Compiled Farm Insights'}
              </p>
              <div className="flex flex-wrap gap-2">
                {profile?.keyInsights && profile.keyInsights.length > 0 ? (
                  profile.keyInsights.map((insight, idx) => (
                    <span 
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      {insight}
                    </span>
                  ))
                ) : (
                  <p className="text-sm text-slate-400 italic">
                    {lang === 'bn' 
                      ? 'এখনো কোনো পর্যবেক্ষণ যুক্ত হয়নি। পরামর্শ সেশন বা ছবি স্ক্যান শুরু করলে তথ্য স্বয়ংক্রিয়ভাবে লিপিবদ্ধ হবে।' 
                      : 'No farm insights logged yet. Complete a consultation or photo diagnosis to populate.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Chronological Progressive Interaction Timeline */}
      <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-5">
          <div>
            <div className="inline-flex items-center gap-2 text-sm font-bold text-emerald-600 dark:text-emerald-400">
              <Layers className="w-4 h-4" />
              {lang === 'bn' ? 'কার্যক্রম ও ইন্টারঅ্যাকশন ইতিহাস' : 'Progressive Interaction History'}
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
              {lang === 'bn' ? 'ধাপে ধাপে তৈরি হওয়া খামার টাইমলাইন' : 'Compounding Agricultural Timeline'}
            </h3>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {num(timeline.length)} {lang === 'bn' ? 'টি সেশন ও রেকর্ড' : 'sessions and records'}
          </p>
        </div>

        {timeline.length === 0 ? (
          <div className="text-center py-12 space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <Calendar className="w-7 h-7" />
            </div>
            <div className="space-y-1 max-w-sm mx-auto">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {lang === 'bn' ? 'এখনও কোনো ইন্টারঅ্যাকশন রেকর্ড নেই' : 'No recorded interactions yet'}
              </p>
              <p className="text-sm text-slate-500">
                {lang === 'bn' 
                  ? 'লাইভ সেশন শেষ হলে বা ফসলের ছবি দিলে তা এখানে স্বয়ংক্রিয়ভাবে খামার রেকর্ডে যুক্ত হবে।'
                  : 'Start a live consultation or upload a crop photo to automatically log events.'}
              </p>
            </div>
            {userRole === 'admin' && (
            <button
              onClick={handleSimulateDemo}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 px-5 py-2 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-all shadow-md cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'নমুনা তথ্য লোড করুন' : 'Load Demo History'}
            </button>
            )}
          </div>
        ) : (
          <div className="relative border-l-2 border-emerald-100 dark:border-emerald-900/60 ml-4 sm:ml-6 space-y-8">
            {timeline.map((event, idx) => (
              <div key={event.id || idx} className="relative pl-6 sm:pl-8 group">
                {/* Node marker on the line */}
                <div className="absolute -left-[17px] top-1 w-8 h-8 rounded-full bg-white dark:bg-slate-900 border-2 border-emerald-500 flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                  {getEventIcon(event.eventType)}
                </div>

                {/* Event Card */}
                <div className="p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-md text-sm font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                        {getEventBadge(event.eventType)}
                      </span>
                      <h4 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                        {event.title}
                      </h4>
                    </div>
                    <span className="text-sm text-slate-400 font-mono">
                      {new Date(event.createdAt).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </span>
                  </div>

                  {/* Summary */}
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {event.summary}
                  </p>

                  {/* Extracted Key Facts Tags */}
                  {event.keyFacts && event.keyFacts.length > 0 && (
                    <div className="pt-2 flex flex-wrap gap-1.5">
                      {event.keyFacts.map((fact, fIdx) => (
                        <span 
                          key={fIdx}
                          className="text-sm font-medium px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        >
                          ✓ {fact}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      </div>

      {/* Printed page: the farm record and the server score. Not a credit document.
          While the lender view is open, that view is what prints instead. */}
      {lenderView ? (
        <Suspense fallback={null}>
          <LenderView
            lang={lang}
            record={lenderView.record}
            score={lenderView.score}
            farmerName={profile?.fullName || effectiveName || ''}
            district={profile?.locationDistrict || ''}
            upazila={profile?.locationUpazila || ''}
            onClose={closeLenderView}
          />
        </Suspense>
      ) : (
      <div className="hidden print:block">
        <FarmRecordPrint
          lang={lang}
          record={printRecord}
          score={printScore}
          farmerName={profile?.fullName || effectiveName || ''}
          district={profile?.locationDistrict || ''}
          upazila={profile?.locationUpazila || ''}
        />
      </div>
      )}

      {/* Manual Farm Profile Editor Modal */}
      <AnimatePresence>
        {isEditModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <Edit3 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      {lang === 'bn' ? 'খামারের তথ্য হালনাগাদ করুন' : 'Edit Farm Profile Details'}
                    </h3>
                    <p className="text-sm text-slate-500">
                      {lang === 'bn' ? 'প্রকৃত তথ্য প্রদান করুন, কোনো কাল্পনিক তথ্য থাকবে না' : 'Enter accurate farm facts with zero hallucination'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                  className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="p-5 sm:p-6 space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'কৃষকের পূর্ণ নাম' : 'Farmer Full Name'}
                  </label>
                  <input
                    type="text"
                    value={editForm.fullName}
                    onChange={(e) => setEditForm(prev => ({ ...prev, fullName: e.target.value }))}
                    placeholder={lang === 'bn' ? 'যেমন: মোঃ রফিকুল ইসলাম' : 'e.g. Md. Rafiqul Islam'}
                    className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'প্রধান ফসল' : 'Primary Crop'}
                    </label>
                    <input
                      type="text"
                      value={editForm.primaryCrop}
                      onChange={(e) => setEditForm(prev => ({ ...prev, primaryCrop: e.target.value }))}
                      placeholder={lang === 'bn' ? 'যেমন: আমন ধান, টমেটো, ভুট্টা' : 'e.g. Aman Rice, Tomato, Maize'}
                      className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'চাষযোগ্য মোট জমি (শতক)' : 'Cultivated Land (Decimals)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={editForm.totalLandDecimals || ''}
                      onChange={(e) => setEditForm(prev => ({ ...prev, totalLandDecimals: Number(e.target.value) }))}
                      placeholder="e.g. 50"
                      className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'জেলা' : 'District'}
                    </label>
                    <input
                      type="text"
                      value={editForm.locationDistrict}
                      onChange={(e) => setEditForm(prev => ({ ...prev, locationDistrict: e.target.value }))}
                      placeholder={lang === 'bn' ? 'যেমন: বগুড়া, রংপুর, যশোর' : 'e.g. Bogura, Rangpur'}
                      className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'উপজেলা' : 'Upazila'}
                    </label>
                    <input
                      type="text"
                      value={editForm.locationUpazila}
                      onChange={(e) => setEditForm(prev => ({ ...prev, locationUpazila: e.target.value }))}
                      placeholder={lang === 'bn' ? 'যেমন: শিবগঞ্জ, মিঠাপুকুর' : 'e.g. Shibganj'}
                      className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'মাটি ও সেচ ব্যবস্থা' : 'Soil & Irrigation Type'}
                  </label>
                  <input
                    type="text"
                    value={editForm.soilType}
                    onChange={(e) => setEditForm(prev => ({ ...prev, soilType: e.target.value }))}
                    placeholder={lang === 'bn' ? 'যেমন: দোআঁশ মাটি (নলকূপ সেচ)' : 'e.g. Loamy (Deep Tubewell)'}
                    className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-4 py-2 min-h-[48px] rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 py-2 min-h-[48px] rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    {lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Details'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Correction & Explanation Appeal Modal */}
      <AnimatePresence>
        {isAppealModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      {lang === 'bn' ? 'তথ্য সংশোধন বা আপিল আবেদন' : 'Data Correction & Explanation Appeal'}
                    </h3>
                    <p className="text-sm text-slate-500">
                      {lang === 'bn' ? 'অ্যাপ থেকে এখনো পাঠানো যায় না' : 'Not available in the app yet'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAppealModalOpen(false)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                  className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Nothing is sent from here yet: there is no office queue for
                  corrections. Say so plainly instead of collecting a form. */}
              <div className="space-y-3 text-base text-slate-700 dark:text-slate-300">
                <p>
                  {lang === 'bn'
                    ? 'আপনার নিজের তথ্য ভুল থাকলে উপরের "তথ্য সম্পাদনা" বোতাম দিয়ে নিজেই ঠিক করুন।'
                    : 'If your own details are wrong, correct them yourself with the "Edit Details" button above.'}
                </p>
                <p>
                  {lang === 'bn'
                    ? 'অন্য কোনো ভুলের জন্য উপজেলা কৃষি অফিসে বা উপসহকারী কৃষি কর্মকর্তাকে জানান। কৃষি কল সেন্টার: ১৬১২৩।'
                    : 'For anything else, tell your upazila agriculture office or your sub-assistant agriculture officer. Krishi call centre: 16123.'}
                </p>
              </div>

              <div className="pt-2 flex justify-end border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAppealModalOpen(false)}
                  className="px-5 py-2 min-h-[48px] rounded-xl text-base font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all cursor-pointer"
                >
                  {lang === 'bn' ? 'ঠিক আছে' : 'OK'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
