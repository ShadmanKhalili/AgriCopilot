import React, { Suspense, lazy, useEffect, useState } from 'react';
import { User, History, FileText, Award, Calendar, ChevronRight, ChevronDown, UserCircle, TrendingUp, Database, Loader2, HelpCircle, Crown, Sprout, ShieldCheck, Sparkles } from 'lucide-react';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { db } from '../firestore';
import { useAuth } from './AuthProvider';
import { translations, Language } from '../utils/translations';
import { motion } from 'motion/react';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrorHandler';
import { seedGovSchemes } from '../data/seedSchemes';
import { useUsageTracking } from '../hooks/useUsageTracking';
import toast from 'react-hot-toast';
import { toBn } from '../utils/banglaNum';
import Tooltip from './Tooltip';
import LegalModal from './LegalModal';
import FarmerDossier from './FarmerDossier';
import NotificationSettings from './NotificationSettings';
import AssistantMemoryCard from './profile/AssistantMemoryCard';
import { DataStatusCard } from './DataStatusCard';
import { useAppSettings } from '../context/AppSettingsContext';
import { useUiMode } from '../context/useUiMode';
import CropPicker from './crop/CropPicker';
import { MAIN_CROPS } from '../data/mainCrops';
import { auth, needsEmailVerification, resendVerificationEmail } from '../firebase';

const RegionModal = lazy(() => import('./RegionModal'));

interface Props {
  lang: Language;
  onUpgrade: () => void;
  /** Go to another tool by its tab id (used by the farm record). */
  onNavigateToTab?: (tab: string) => void;
  /** True while the Profile tab is open. */
  active?: boolean;
}

interface DiagnosisRecord {
  id: string;
  crop: string;
  analysisType: string;
  createdAt: string;
  diagnosisText: string;
}

interface CertificateRecord {
  id: string;
  produce: string;
  grade: string;
  createdAt: string;
  estimatedPriceBdt: number;
}

interface MarketQueryRecord {
  id: string;
  produce: string;
  createdAt: string;
  isAdvanced: boolean;
}

interface PlantingIntentRecord {
  id: string;
  recommendedCrop: string;
  landSize: string;
  createdAt: string;
}

export default function Profile({ lang, onUpgrade, onNavigateToTab, active = true }: Props) {
  const { user, userProfile, signIn, signOut, isGuest, saveGuestAccount } = useAuth();
  const simple = useUiMode() === 'simple';
  const { setLang, location, setLocation, place, setPlace, mainCrop, setMainCrop, setModePreference } = useAppSettings();
  const [regionOpen, setRegionOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const { currentUsage, limit: usageLimit, tier } = useUsageTracking();
  const [savingGuest, setSavingGuest] = useState(false);
  const [viewMode, setViewMode] = useState<'dossier' | 'account'>('dossier');
  const [diagnoses, setDiagnoses] = useState<DiagnosisRecord[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [marketQueries, setMarketQueries] = useState<MarketQueryRecord[]>([]);
  const [plantingIntents, setPlantingIntents] = useState<PlantingIntentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [isSyncSettingsOpen, setIsSyncSettingsOpen] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const t = translations[lang];

  const roleName = (() => {
    const r = userProfile?.role;
    if (lang !== 'bn') return r ? r.charAt(0).toUpperCase() + r.slice(1) : 'User';
    if (r === 'farmer') return 'কৃষক';
    if (r === 'expert') return 'কৃষি বিশেষজ্ঞ';
    if (r === 'admin') return 'অ্যাডমিন';
    if (r === 'agri-preneur') return 'কৃষি উদ্যোক্তা';
    return 'ব্যবহারকারী';
  })();
  const formatDate = (value: string | number | Date | undefined | null) => {
    if (!value) return lang === 'bn' ? 'পাওয়া যায়নি' : 'N/A';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return lang === 'bn' ? 'পাওয়া যায়নি' : 'N/A';
    return d.toLocaleDateString(lang === 'bn' ? 'bn-BD' : undefined);
  };

  const getTierName = () => {
    if (tier === 'premium') return t.premiumTier;
    if (tier === 'free') return t.freeTier;
    return t.anonTier;
  };

  const handleSeed = async () => {
    if (!window.confirm("Seed the curated government schemes database with initial PDF data?")) return;
    setSeeding(true);
    try {
      await seedGovSchemes();
      toast.success("Database seeded successfully!");
    } catch (error: any) {
      console.error("Seeding failed detailed error:", error);
      const errorMessage = error.message || String(error);
      toast.error(`Failed to seed database: ${errorMessage}`);
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    const fetchHistory = async () => {
      if (!user || simple) return;

      try {
        setLoading(true);
        
        // Fetch last 10 diagnoses
        const diagQuery = query(
          collection(db, 'diagnoses'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(10)
        );
        const diagSnap = await getDocs(diagQuery);
        const diagData = diagSnap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as DiagnosisRecord[];
        setDiagnoses(diagData);

        // Fetch last 10 certificates
        const certQuery = query(
          collection(db, 'certificates'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(10)
        );
        const certSnap = await getDocs(certQuery);
        const certData = certSnap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as CertificateRecord[];
        setCertificates(certData);

        // Fetch last 10 market queries
        const marketQuery = query(
          collection(db, 'market_queries'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(10)
        );
        const marketSnap = await getDocs(marketQuery);
        const marketData = marketSnap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as MarketQueryRecord[];
        setMarketQueries(marketData);

        // Fetch last 10 planting intents
        const intentQuery = query(
          collection(db, 'planting_intents'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(10)
        );
        const intentSnap = await getDocs(intentQuery);
        const intentData = intentSnap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as PlantingIntentRecord[];
        setPlantingIntents(intentData);

      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'history');
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [user, simple]);

  if (simple) {
    const bn = lang === 'bn';
    const cropEntry = MAIN_CROPS.find((c) => c.id === mainCrop);
    const areaName = place ? (bn ? [place.upazilaBn, place.districtBn] : [place.upazila, place.district]).filter(Boolean).join(', ') : '';
    const rowClass = 'w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-700 active:scale-[0.99] transition-transform';
    const labelClass = 'block text-base font-bold text-stone-900 dark:text-stone-100';
    const valueClass = 'block text-base text-stone-700 dark:text-stone-300';
    return (
      <div className="space-y-3 text-stone-900 dark:text-stone-100">
        <h2 className="text-2xl font-bold">{bn ? 'আমার সেটিংস' : 'My settings'}</h2>

        <div className="flex gap-2" role="group" aria-label={bn ? 'ভাষা' : 'Language'}>
          {(['bn', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              aria-pressed={lang === code}
              className={`flex-1 min-h-[56px] rounded-2xl border-2 text-xl font-bold ${lang === code ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-600 text-stone-900 dark:text-stone-100'}`}
            >
              {code === 'bn' ? 'বাংলা' : 'English'}
            </button>
          ))}
        </div>

        <button type="button" onClick={() => setRegionOpen(true)} className={rowClass}>
          <span>
            <span className={labelClass}>{bn ? 'আমার এলাকা' : 'My area'}</span>
            <span className={valueClass}>{areaName || (bn ? 'এলাকা বেছে নিন' : 'Choose your area')}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-stone-500" aria-hidden="true" />
        </button>

        <button type="button" onClick={() => setCropOpen((v) => !v)} aria-expanded={cropOpen} className={rowClass}>
          <span>
            <span className={labelClass}>{bn ? 'আমার ফসল' : 'My crop'}</span>
            <span className={valueClass}>{cropEntry ? `${cropEntry.emoji} ${cropEntry[lang]}` : (bn ? 'ফসল বেছে নিন' : 'Choose your crop')}</span>
          </span>
          <ChevronDown className={`w-5 h-5 text-stone-500 transition-transform ${cropOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {cropOpen && (
          <CropPicker
            lang={lang}
            value={mainCrop}
            onChange={(id) => {
              setMainCrop(id);
              setCropOpen(false);
              toast.success(bn ? 'ফসল বদলানো হয়েছে।' : 'Crop changed.');
            }}
          />
        )}

        <button
          type="button"
          onClick={() => onNavigateToTab?.('farmer-dossier')}
          className="w-full min-h-[60px] rounded-2xl bg-emerald-700 text-white text-xl font-bold active:scale-[0.98] transition-transform"
        >
          {bn ? 'খামারের খাতা খুলুন' : 'Open my farm record'}
        </button>

        <NotificationSettings lang={lang} />

        <AssistantMemoryCard lang={lang} active={active} />

        <button type="button" onClick={() => setModePreference('full')} className={rowClass}>
          <span>
            <span className={labelClass}>{bn ? 'সব সুবিধা দেখুন' : 'Show all tools'}</span>
            <span className={valueClass}>{bn ? 'এখন সহজ ভিউ চালু আছে' : 'Simple view is on'}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-stone-500" aria-hidden="true" />
        </button>

        <button type="button" onClick={() => setIsLegalOpen(true)} className={rowClass}>
          <span className={labelClass}>{bn ? 'শর্ত ও গোপনীয়তা' : 'Terms and privacy'}</span>
          <ChevronRight className="w-5 h-5 text-stone-500" aria-hidden="true" />
        </button>
        <LegalModal isOpen={isLegalOpen} onClose={() => setIsLegalOpen(false)} lang={lang} />

        {user && !isGuest ? (
          <button type="button" onClick={signOut} className="w-full min-h-[56px] rounded-2xl border-2 border-stone-400 dark:border-stone-500 text-lg font-bold text-stone-800 dark:text-stone-100">
            {bn ? 'বের হন' : 'Sign out'}
          </button>
        ) : (
          <button type="button" onClick={signIn} className="w-full min-h-[56px] rounded-2xl border-2 border-emerald-700 text-lg font-bold text-emerald-800 dark:text-emerald-300">
            {bn ? 'প্রবেশ করুন' : 'Sign in'}
          </button>
        )}

        {regionOpen && (
          <Suspense fallback={null}>
            <RegionModal
              isOpen
              onClose={() => setRegionOpen(false)}
              lang={lang}
              globalLocation={location}
              setGlobalLocation={setLocation}
              currentLocationName={areaName || null}
              onPlaceChosen={setPlace}
            />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      {/* Top Header & View Mode Switcher */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 md:p-6 shadow-md border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3 md:space-x-4">
          <div className="bg-emerald-50 dark:bg-emerald-950/50 p-3 rounded-2xl flex-shrink-0 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-6 h-6 md:w-8 h-8" />
          </div>
          <div>
            <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white tracking-tight leading-tight">
              {lang === 'bn' ? 'কৃষক প্রোফাইল ও খামারের খাতা' : 'Farmer profile & farm record'}
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-sm">
              {lang === 'bn' ? 'খামারের খাতা ও আগের পরামর্শ' : 'Farm record & live session history'}
            </p>
          </div>
        </div>

        {/* View Toggle Tabs */}
        <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
          <button
            onClick={() => setViewMode('dossier')}
            className={`flex items-center gap-2 px-4 py-3 min-h-[48px] rounded-xl text-sm font-bold transition-all cursor-pointer ${
              viewMode === 'dossier'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {lang === 'bn' ? 'খামারের খাতা' : 'Farm record'}
          </button>
          <button
            onClick={() => setViewMode('account')}
            className={`flex items-center gap-2 px-4 py-3 min-h-[48px] rounded-xl text-sm font-bold transition-all cursor-pointer ${
              viewMode === 'account'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {lang === 'bn' ? 'অ্যাকাউন্ট ও ইতিহাস' : 'Account & Logs'}
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setIsLegalOpen(true)}
        className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-3 text-sm font-bold text-slate-800 dark:text-slate-200">
          <FileText className="w-5 h-5 text-emerald-600" />
          {lang === 'bn' ? 'শর্ত ও গোপনীয়তা' : 'Terms and privacy'}
        </span>
        <ChevronRight className="w-4 h-4 text-slate-400" />
      </button>
      <LegalModal isOpen={isLegalOpen} onClose={() => setIsLegalOpen(false)} lang={lang} />

      <NotificationSettings lang={lang} />

      <AssistantMemoryCard lang={lang} active={active} />

      {viewMode === 'dossier' ? (
        <FarmerDossier lang={lang} onNavigateToTab={onNavigateToTab} active={active} />
      ) : !user ? (
        <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <UserCircle className="w-16 h-16 text-slate-300" />
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200">
              {t.signIn}
            </h3>
            <p className="text-sm text-slate-500 max-w-sm">
              {lang === 'bn' ? 'আপনার আগের রোগ নির্ণয় ও সনদ দেখতে সাইন ইন করুন।' : 'Sign in to view your past diagnosis and certificate logs.'}
            </p>
          </div>
          <button
            onClick={signIn}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition-all cursor-pointer"
          >
            {t.signIn}
          </button>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Account Info */}
        <div className="lg:col-span-1 space-y-8">
          <motion.div 
            whileHover={{ y: -5 }}
            className="bg-white p-10 rounded-[40px] border border-indigo-100 shadow-xl shadow-indigo-50/50 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 bg-indigo-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50 group-hover:opacity-80 transition-opacity"></div>
            
            <h3 className="text-sm font-black text-indigo-600 mb-10 flex items-center">
              <div className="bg-indigo-50 p-2 rounded-xl mr-3">
                <User className="w-5 h-5" />
              </div>
              {t.accountInfo}
            </h3>
            
            <div className="space-y-8 relative z-10">
              <div className="group/item">
                <p className="text-sm font-black text-gray-400 mb-2 group-hover/item:text-indigo-500 transition-colors">{t.email}</p>
                {isGuest ? (
                  <div className="space-y-2">
                    <p className="text-lg font-black text-gray-900 tracking-tight">
                      {lang === 'bn' ? 'গেস্ট অ্যাকাউন্ট (সাইন-ইন ছাড়া)' : 'Guest account (no sign-in)'}
                    </p>
                    <p className="text-sm font-medium text-gray-500">
                      {lang === 'bn'
                        ? 'Google যুক্ত করলে এই ডিভাইসের অনুরোধ ও চ্যাট একই অ্যাকাউন্টে সংরক্ষিত থাকবে।'
                        : 'Link Google to keep this device’s requests and chats on one account.'}
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        setSavingGuest(true);
                        try {
                          await saveGuestAccount();
                          toast.success(lang === 'bn' ? 'অ্যাকাউন্ট সংরক্ষিত হয়েছে।' : 'Account saved.');
                        } catch (error: any) {
                          const code = String(error?.code || '');
                          if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) return;
                          if (code.includes('credential-already-in-use') || code.includes('email-already-in-use')) {
                            toast.error(
                              lang === 'bn'
                                ? 'এই Google অ্যাকাউন্ট আগেই ব্যবহার করা হয়েছে। অন্য Google অ্যাকাউন্ট ব্যবহার করুন।'
                                : 'That Google account is already in use. Try another Google account.',
                              { duration: 7000 }
                            );
                            return;
                          }
                          toast.error(error?.message || (lang === 'bn' ? 'অ্যাকাউন্ট সংরক্ষণ করা যায়নি।' : 'Could not save the account.'));
                        } finally {
                          setSavingGuest(false);
                        }
                      }}
                      disabled={savingGuest}
                      className="min-h-[48px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-black inline-flex items-center gap-2 active:scale-95 transition-all disabled:opacity-60"
                    >
                      {savingGuest && <Loader2 className="w-4 h-4 animate-spin" />}
                      {lang === 'bn' ? 'Google যুক্ত করুন' : 'Link Google'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-lg font-black text-gray-900 break-all tracking-tight">{user.email}</p>
                    {needsEmailVerification(user) && (
                      <>
                        <p className="text-sm font-medium text-amber-700">
                          {lang === 'bn'
                            ? 'ইমেইল যাচাই হয়নি। যাচাই না হওয়া পর্যন্ত প্রতিদিন ১০টি পরামর্শ পাবেন; যাচাই করলে ১০০টি।'
                            : 'Email not verified. Until it is, you get 10 AI answers a day; after, 100.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await resendVerificationEmail();
                                toast.success(lang === 'bn' ? 'যাচাইয়ের ইমেইল পাঠানো হয়েছে।' : 'Verification email sent.');
                              } catch {
                                toast.error(lang === 'bn' ? 'ইমেইল পাঠানো যায়নি। একটু পরে চেষ্টা করুন।' : 'Could not send the email. Please try again later.');
                              }
                            }}
                            className="min-h-[48px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-black active:scale-95 transition-all"
                          >
                            {lang === 'bn' ? 'যাচাইয়ের ইমেইল পাঠান' : 'Send verification email'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await auth.currentUser?.reload().catch(() => undefined);
                              if (auth.currentUser?.emailVerified) {
                                window.location.reload();
                              } else {
                                toast.error(lang === 'bn' ? 'এখনও যাচাই হয়নি। ইমেইলের লিংকে চাপ দিন।' : 'Not verified yet. Open the link in the email first.');
                              }
                            }}
                            className="min-h-[48px] px-4 rounded-xl border border-emerald-700 text-emerald-800 text-sm font-black active:scale-95 transition-all"
                          >
                            {lang === 'bn' ? 'যাচাই করেছি' : "I've verified"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="group/item">
                <p className="text-sm font-black text-gray-400 mb-2 group-hover/item:text-indigo-500 transition-colors">{t.role}</p>
                <div className="flex items-center space-x-2">
                  <p className="text-lg font-black text-gray-900 tracking-tight">{roleName}</p>
                  {userProfile?.tier === 'premium' && (
                    <span className="bg-gradient-to-r from-yellow-400 to-orange-500 text-white text-sm font-black px-2.5 py-1 rounded-lg shadow-md">Premium</span>
                  )}
                </div>
              </div>
              <div className="group/item">
                <p className="text-sm font-black text-gray-400 mb-2 group-hover/item:text-indigo-500 transition-colors">{t.memberSince}</p>
                <p className="text-lg font-black text-gray-900 tracking-tight">
                  {formatDate(userProfile?.createdAt)}
                </p>
              </div>

              {/* Usage Stats (Moved from Sidebar) */}
              <div className="pt-8 border-t border-indigo-50">
                <div className="bg-indigo-50 rounded-[32px] p-6 border border-indigo-100 shadow-sm">
                  <div className="flex justify-between items-center mb-4">
                    <div className="flex items-center space-x-2">
                      <span className="text-sm font-black text-indigo-600">{t.usage}</span>
                      <Tooltip content={t.tooltips.usage} position="top">
                        <HelpCircle className="w-3.5 h-3.5 text-indigo-400 cursor-help" />
                      </Tooltip>
                    </div>
                    <span className="text-sm font-black text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-100">
                      {lang === 'bn' ? toBn(currentUsage) : currentUsage} / {usageLimit === Infinity ? '∞' : lang === 'bn' ? toBn(usageLimit) : usageLimit}
                    </span>
                  </div>
                  <div className="w-full bg-white rounded-full h-3 overflow-hidden border border-indigo-100 p-0.5">
                    <motion.div 
                      className={`h-full rounded-full shadow-sm ${tier === 'premium' ? 'bg-gradient-to-r from-yellow-400 to-orange-400' : 'bg-gradient-to-r from-indigo-400 to-indigo-600'}`} 
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min((currentUsage / (usageLimit === Infinity ? 1 : usageLimit)) * 100, 100)}%` }}
                      transition={{ duration: 1.5, ease: "circOut" }}
                    />
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-sm font-black text-indigo-500">{getTierName()}</span>
                    {tier !== 'premium' && (
                      <motion.button 
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={onUpgrade}
                        className="flex items-center space-x-1.5 min-h-[48px] text-sm bg-gradient-to-r from-yellow-500 to-orange-500 text-white font-black px-5 py-2 rounded-full shadow-lg shadow-orange-900/10 transition-all border border-yellow-400/20"
                      >
                        <Crown className="w-3 h-3" />
                        <span className="font-black">{t.upgrade}</span>
                      </motion.button>
                    )}
                  </div>
                </div>
              </div>

              {(userProfile?.role === 'admin' || user?.email === 'sadmankhalili@gmail.com') && (
                <div className="pt-6 border-t border-indigo-50">
                  <p className="text-sm font-black text-indigo-400 mb-4">Admin Controls</p>
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleSeed}
                    disabled={seeding}
                    className="w-full flex items-center justify-center space-x-2 bg-indigo-600 text-white font-black py-4 rounded-2xl hover:bg-indigo-700 transition-colors disabled:opacity-50 text-sm"
                  >
                    {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                    <span>Seed Schemes DB</span>
                  </motion.button>
                </div>
              )}
            </div>
          </motion.div>
        </div>

        {/* History */}
        <div className="lg:col-span-2 space-y-10">
          {/* Diagnoses History */}
          <motion.div 
            whileHover={{ y: -5 }}
            className="bg-white p-10 rounded-[40px] border border-green-100 shadow-xl shadow-green-50/50 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 bg-green-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50"></div>
            
            <h3 className="text-sm font-black text-green-600 mb-10 flex items-center">
              <div className="bg-green-50 p-2 rounded-xl mr-3">
                <FileText className="w-5 h-5" />
              </div>
              {t.diagnosesHistory}
            </h3>
            
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-green-100 border-t-green-600 shadow-inner"></div>
              </div>
            ) : diagnoses.length > 0 ? (
              <div className="space-y-4 relative z-10">
                {diagnoses.map((diag) => (
                  <motion.div 
                    key={diag.id} 
                    whileHover={{ x: 5 }}
                    className="flex items-center justify-between p-6 bg-green-50/30 rounded-[24px] border border-green-100 hover:bg-green-50 transition-all group/card"
                  >
                    <div className="flex items-center space-x-5">
                      <div className="bg-white p-3 rounded-2xl shadow-sm group-hover/card:scale-110 transition-transform">
                        <Calendar className="w-5 h-5 text-green-600" />
                      </div>
                      <div>
                        <p className="text-lg font-black text-gray-900 tracking-tight">{diag.crop}</p>
                        <p className="text-sm font-bold text-gray-400">{formatDate(diag.createdAt)}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-black text-green-700 bg-green-100 px-3 py-1.5 rounded-xl shadow-sm">
                        {diag.analysisType}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 relative z-10">
                <p className="text-gray-400 font-bold text-sm italic">{t.noHistory}</p>
              </div>
            )}
          </motion.div>

          {/* Certificates History */}
          <motion.div 
            whileHover={{ y: -5 }}
            className="bg-white p-10 rounded-[40px] border border-blue-100 shadow-xl shadow-blue-50/50 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 bg-blue-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50"></div>
            
            <div className="mb-8">
              <h3 className="text-sm font-black text-blue-600 flex items-center">
                <div className="bg-blue-50 p-2 rounded-xl mr-3">
                  <Award className="w-5 h-5" />
                </div>
                {lang === 'bn' ? 'ফসল প্রাক-বাছাই ও গুণমান মূল্যায়ন' : 'Indicative Grading Assessments'}
              </h3>
              <p className="text-sm text-gray-400 mt-1 pl-11">
                {lang === 'bn' 
                  ? 'বাজার দরকষাকষির সহায়ক প্রাক-বাছাই • সংবিধিবদ্ধ সরকারি সনদ নয়' 
                  : 'Farmgate trade bargaining aids • Non-statutory indicative assessments'}
              </p>
            </div>
            
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-blue-100 border-t-blue-600 shadow-inner"></div>
              </div>
            ) : certificates.length > 0 ? (
              <div className="space-y-4 relative z-10">
                {certificates.map((cert) => (
                  <motion.div 
                    key={cert.id} 
                    whileHover={{ x: 5 }}
                    className="flex items-center justify-between p-6 bg-blue-50/30 rounded-[24px] border border-blue-100 hover:bg-blue-50 transition-all group/card"
                  >
                    <div className="flex items-center space-x-5">
                      <div className="bg-white p-3 rounded-2xl shadow-sm group-hover/card:scale-110 transition-transform">
                        <Award className="w-5 h-5 text-blue-600" />
                      </div>
                      <div>
                        <p className="text-lg font-black text-gray-900 tracking-tight">{cert.produce}</p>
                        <p className="text-sm font-bold text-gray-400">{formatDate(cert.createdAt)}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`text-sm font-black px-3 py-1.5 rounded-xl shadow-sm ${
                        cert.grade.includes('A') ? 'text-green-700 bg-green-100' : 
                        cert.grade.includes('B') ? 'text-yellow-700 bg-yellow-100' : 'text-red-700 bg-red-100'
                      }`}>
                        {cert.grade}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 relative z-10">
                <p className="text-gray-400 font-bold text-sm italic">{t.noHistory}</p>
              </div>
            )}
          </motion.div>

          {/* Market Queries History */}
          <motion.div 
            whileHover={{ y: -5 }}
            className="bg-white p-10 rounded-[40px] border border-purple-100 shadow-xl shadow-purple-50/50 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 bg-purple-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50"></div>
            
            <h3 className="text-sm font-black text-purple-600 mb-10 flex items-center">
              <div className="bg-purple-50 p-2 rounded-xl mr-3">
                <TrendingUp className="w-5 h-5" />
              </div>
              {t.marketInsights}
            </h3>
            
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-purple-100 border-t-purple-600 shadow-inner"></div>
              </div>
            ) : marketQueries.length > 0 ? (
              <div className="space-y-4 relative z-10">
                {marketQueries.map((mq) => (
                  <motion.div 
                    key={mq.id} 
                    whileHover={{ x: 5 }}
                    className="flex items-center justify-between p-6 bg-purple-50/30 rounded-[24px] border border-purple-100 hover:bg-purple-50 transition-all group/card"
                  >
                    <div className="flex items-center space-x-5">
                      <div className="bg-white p-3 rounded-2xl shadow-sm group-hover/card:scale-110 transition-transform">
                        <TrendingUp className="w-5 h-5 text-purple-600" />
                      </div>
                      <div>
                        <p className="text-lg font-black text-gray-900 tracking-tight">{mq.produce}</p>
                        <p className="text-sm font-bold text-gray-400">{formatDate(mq.createdAt)}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      {mq.isAdvanced && (
                        <span className="text-sm font-black text-yellow-700 bg-yellow-100 px-3 py-1.5 rounded-xl shadow-sm">
                          Premium
                        </span>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 relative z-10">
                <p className="text-gray-400 font-bold text-sm italic">{t.noHistory}</p>
              </div>
            )}
          </motion.div>

          {/* Planting Intents History */}
          <motion.div 
            whileHover={{ y: -5 }}
            className="bg-white p-10 rounded-[40px] border border-emerald-100 shadow-xl shadow-emerald-50/50 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50"></div>
            
            <h3 className="text-sm font-black text-emerald-600 mb-10 flex items-center">
              <div className="bg-emerald-50 p-2 rounded-xl mr-3">
                <Sprout className="w-5 h-5" />
              </div>
              {lang === 'bn' ? 'রোপণের পরামর্শ' : 'Planting Recommendations'}
            </h3>
            
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-emerald-100 border-t-emerald-600 shadow-inner"></div>
              </div>
            ) : plantingIntents.length > 0 ? (
              <div className="space-y-4 relative z-10">
                {plantingIntents.map((intent) => (
                  <motion.div 
                    key={intent.id} 
                    whileHover={{ x: 5 }}
                    className="flex items-center justify-between p-6 bg-emerald-50/30 rounded-[24px] border border-emerald-100 hover:bg-emerald-50 transition-all group/card"
                  >
                    <div className="flex items-center space-x-5">
                      <div className="bg-white p-3 rounded-2xl shadow-sm group-hover/card:scale-110 transition-transform">
                        <Sprout className="w-5 h-5 text-emerald-600" />
                      </div>
                      <div>
                        <p className="text-lg font-black text-gray-900 tracking-tight">{intent.recommendedCrop}</p>
                        <p className="text-sm font-bold text-gray-400">{formatDate(intent.createdAt)}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-black text-emerald-700 bg-emerald-100 px-3 py-1.5 rounded-xl shadow-sm">
                        {intent.landSize}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 relative z-10">
                <p className="text-gray-400 font-bold text-sm italic">{t.noHistory}</p>
              </div>
            )}
          </motion.div>

          {/* Technical Data & Device Sync Function (Discreet, Non-intrusive) */}
          <div className="pt-2">
            <div className="bg-stone-50/70 dark:bg-stone-900/60 rounded-2xl border border-stone-200/80 dark:border-stone-800/80 overflow-hidden transition-all">
              <button
                type="button"
                onClick={() => setIsSyncSettingsOpen(prev => !prev)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-stone-100/60 dark:hover:bg-stone-800/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center space-x-2.5">
                  <div className="p-1.5 rounded-lg bg-stone-200/60 dark:bg-stone-800 text-stone-600 dark:text-stone-400">
                    <Database className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="text-sm font-semibold text-stone-700 dark:text-stone-300 block">
                      {lang === 'bn' ? 'অ্যাপের সংরক্ষিত তথ্য' : 'System Cache & Offline Storage'}
                    </span>
                    <span className="text-sm text-stone-400 dark:text-stone-500 block">
                      {lang === 'bn' ? 'ফোনে রাখা তথ্য দেখতে বা নতুন করতে চাপ দিন' : 'Tap to view or manage local device storage'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-sm text-stone-400 font-bold">
                    {isSyncSettingsOpen ? (lang === 'bn' ? 'বন্ধ করুন' : 'Hide') : (lang === 'bn' ? 'দেখুন' : 'Show')}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-stone-400 transition-transform ${isSyncSettingsOpen ? 'rotate-180' : ''}`} />
                </div>
              </button>
              {isSyncSettingsOpen && (
                <div className="p-3 pt-0 border-t border-stone-200/50 dark:border-stone-800/50">
                  <DataStatusCard lang={lang} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      )}
    </motion.div>
  );
}
