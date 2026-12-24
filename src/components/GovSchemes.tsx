import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Landmark, Loader2, Search, RefreshCcw, Globe, ShieldCheck, Database, Clock, Bot, X, Send } from 'lucide-react';
import { translations, Language } from '../utils/translations';
import { collection, query, onSnapshot, orderBy } from 'firebase/firestore';
import { db } from '../firestore';
import { useAuth } from './AuthProvider';
import { syncCuratedSchemes, startSchemeChat } from '../services/ai';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrorHandler';
import { fixSchemeRecord } from '../utils/schemeLinks';
import { CURRENT_PDF_SCHEMES, SEED_ELIGIBILITY_TAGS, seedGovSchemes } from '../data/seedSchemes';
import ReactMarkdown from 'react-markdown';
import { ASSISTANT_NAME } from '../constants/names';
import { topicLabel, topicsOf } from './schemes/topicLabels';
import toast from 'react-hot-toast';
import { useUiMode } from '../context/useUiMode';
import ListenButton from './ui/ListenButton';
import MicButton from './ui/MicButton';
import { useAppSettings } from '../context/AppSettingsContext';
import { mainCropLabel } from '../data/mainCrops';
import {
  filterByProvider, matchSchemes, resolveEligibilityTags, type EligibilityTags, type ProviderFilter as ProviderChoice,
} from '../utils/schemeMatch';
import { onePerTopic } from '../utils/schemeTopics';
import type { GovScheme } from './schemes/types';
import FullSchemeCard from './schemes/FullSchemeCard';
import ForYouSection from './schemes/ForYouSection';
import AllSchemesSection from './schemes/AllSchemesSection';
import ProviderFilter from './schemes/ProviderFilter';
import { providerEmpty } from './schemes/matchWords';
import LandFactsCard from './schemes/LandFactsCard';
import { useLandAnswers } from '../hooks/useLandAnswers';
import { resolveLandFacts } from '../utils/landFacts';
import { listPlots, type Plot } from '../services/farmRecord';

interface Props {
  lang: Language;
  globalLocation: { latitude: number; longitude: number } | null;
}

export type { GovScheme };

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

/** Schemes written and checked by hand, kept over a copy the AI search found. */
const CHECKED_BY_ID = new Map((CURRENT_PDF_SCHEMES as GovScheme[]).map((s) => [s.id, s]));
const CHECKED_IDS: ReadonlySet<string> = new Set(CHECKED_BY_ID.keys());

/** Cards shown in "For you" before "Show more". */
const FOR_YOU_SHOWN = 5;

export default function GovSchemes({ lang, globalLocation }: Props) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string>('');
  const [allSchemes, setAllSchemes] = useState<GovScheme[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('All');
  const [providerFilter, setProviderFilter] = useState<ProviderChoice>('all');
  const simple = useUiMode() === 'simple';
  const { mainCrop, place } = useAppSettings();
  const [chatScheme, setChatScheme] = useState<GovScheme | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [chatSession, setChatSession] = useState<any>(null);
  const chatEndRef = React.useRef<HTMLDivElement>(null);
  
  const { userProfile, user, isGuest } = useAuth();
  const t = translations[lang];

  // Phase 14: land size and tenure for matching. Plots in the farm record win;
  // without plots, the two quick answers (this phone, or the account profile).
  const recordUid = user?.uid ?? null;
  const [plots, setPlots] = useState<Plot[]>([]);
  const [plotsLoaded, setPlotsLoaded] = useState(false);
  const [landAnswers, setLandAnswers] = useLandAnswers();
  useEffect(() => {
    let cancelled = false;
    setPlotsLoaded(false);
    listPlots(recordUid)
      .then((list) => { if (!cancelled) setPlots(list); })
      .catch((error) => {
        console.warn('[schemes] plots could not be read', error?.code || error);
        if (!cancelled) setPlots([]);
      })
      .finally(() => { if (!cancelled) setPlotsLoaded(true); });
    return () => { cancelled = true; };
  }, [recordUid]);
  const landFacts = React.useMemo(() => resolveLandFacts(plots, landAnswers), [plots, landAnswers]);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleStartChat = (scheme: GovScheme) => {
    setChatScheme(scheme);
    setChatMessages([{
      role: 'model',
      text: lang === 'bn' 
        ? `স্বাগতম! আমি আপনাকে "${scheme.title[lang]}" সম্পর্কে সাহায্য করতে পারি। আপনি কীভাবে সুবিধা পেতে পারেন বা আপনার কোনো প্রশ্ন থাকলে তা আমাকে জিজ্ঞাসা করুন।` 
        : `Welcome! I can help you with "${scheme.title[lang]}". Feel free to ask how you can avail this benefit or any other questions you may have.`
    }]);
    setChatSession(startSchemeChat(scheme, lang));
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isChatLoading || !chatSession) return;

    const userMsg = chatInput.trim();
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setIsChatLoading(true);

    try {
      const response = await chatSession.sendMessage({ message: userMsg });
      setChatMessages(prev => [...prev, { role: 'model', text: response.text }]);
    } catch (err) {
      console.error("Chat error:", err);
      setChatMessages(prev => [...prev, { role: 'model', text: lang === 'bn' ? "দুঃখিত, আমি বর্তমানে উত্তর দিতে পারছি না।" : "Sorry, I'm unable to respond correctly at the moment." }]);
    } finally {
      setIsChatLoading(false);
    }
  };

  // Sync status and UI-level deduplication
  const rawSchemes = allSchemes.length > 0 ? allSchemes : (CURRENT_PDF_SCHEMES as GovScheme[]);
  
  // Ensure UI-level uniqueness by ID and Title
  const deduplicatedSchemes = React.useMemo(() => {
    const seen = new Set();
    const unique = rawSchemes.filter(scheme => {
      const titleKey = scheme.title?.en?.toLowerCase().trim();
      if (seen.has(scheme.id) || (titleKey && seen.has(titleKey))) return false;
      seen.add(scheme.id);
      if (titleKey) seen.add(titleKey);
      return true;
    });
    // A checked scheme is shown in its checked words, whatever a later search wrote over the saved copy.
    return onePerTopic(unique, CHECKED_IDS).map((s) => (CHECKED_BY_ID.has(s.id) ? { ...s, ...CHECKED_BY_ID.get(s.id)! } : s));
  }, [rawSchemes]);

  const uniqueTags = React.useMemo(() => [
    'All', 
    ...Array.from(new Set(deduplicatedSchemes.flatMap(s => topicsOf(s.tags))))
  ], [deduplicatedSchemes]);

  // Eligibility tags: the record's own, else the seeded ones for the same id
  // (Firestore records saved before tags existed), else open to all.
  const tagsById = React.useMemo(() => {
    const map = new Map<string, EligibilityTags>();
    deduplicatedSchemes.forEach((s) => map.set(s.id, resolveEligibilityTags(s, SEED_ELIGIBILITY_TAGS)));
    return map;
  }, [deduplicatedSchemes]);
  const tagsOf = React.useCallback((s: GovScheme) => tagsById.get(s.id), [tagsById]);

  const topicSchemes = React.useMemo(() => {
    return selectedTag === 'All'
      ? deduplicatedSchemes
      : deduplicatedSchemes.filter(s => topicsOf(s.tags).includes(selectedTag));
  }, [deduplicatedSchemes, selectedTag]);

  const providerCounts = React.useMemo(() => {
    const counts = { all: 0, government: 0, ngo: 0, private: 0 } as Record<ProviderChoice, number>;
    (['all', 'government', 'ngo', 'private'] as ProviderChoice[]).forEach((p) => {
      counts[p] = filterByProvider(topicSchemes, p, tagsOf).length;
    });
    return counts;
  }, [topicSchemes, tagsOf]);

  const filteredSchemes = React.useMemo(
    () => filterByProvider(topicSchemes, providerFilter, tagsOf),
    [topicSchemes, providerFilter, tagsOf]
  );

  // "For you": matched on the crop and district the farmer gave at sign-up,
  // and the land size and tenure (plots, else the quick answers).
  const farmerLabels = {
    crop: mainCrop ? mainCropLabel(mainCrop, lang) ?? mainCrop : null,
    district: place?.district ? (lang === 'bn' ? place.districtBn || place.district : place.district) : null,
  };
  const forYou = React.useMemo(
    () =>
      matchSchemes(
        deduplicatedSchemes,
        { crop: mainCrop, district: place?.district, landDecimals: landFacts.landDecimals, tenure: landFacts.tenure },
        tagsOf
      ),
    [deduplicatedSchemes, mainCrop, place?.district, landFacts.landDecimals, landFacts.tenure, tagsOf]
  );

  const forYouIds = React.useMemo(() => new Set(forYou.slice(0, FOR_YOU_SHOWN).map((m) => m.scheme.id)), [forYou]);

  // Real-time listener for schemes
  useEffect(() => {
    const q = query(collection(db, 'gov_schemes'), orderBy('lastUpdated', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const schemes: GovScheme[] = [];
      snapshot.forEach((doc) => {
        schemes.push(fixSchemeRecord({ id: doc.id, ...doc.data() } as GovScheme));
      });
      setAllSchemes(schemes);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'gov_schemes');
    });

  return () => unsubscribe();
  }, []);

  const handleSync = async () => {
    if (!window.confirm(lang === 'bn' ? "গুগল সার্চের মাধ্যমে প্রকল্পগুলো আপডেট করবেন? এটি এআই ব্যবহার করে এবং কিছুটা সময় নিতে পারে।" : "Sync curated schemes with Google Search? This uses AI and takes a few moments.")) return;
    
    setIsSyncing(true);
    setSyncStatus(lang === 'bn' ? 'অনুসন্ধান শুরু হচ্ছে...' : 'Starting search...');
    
    try {
      // Simulate phases for user transparency
      setTimeout(() => setSyncStatus(lang === 'bn' ? 'গুগল সার্চে অনুসন্ধান করা হচ্ছে...' : 'Searching Google for latest schemes...'), 2000);
      setTimeout(() => setSyncStatus(lang === 'bn' ? 'ডেটা প্রসেস করা হচ্ছে...' : 'Analyzing and structuring data...'), 5000);
      
      const count = await syncCuratedSchemes();
      
      setSyncStatus(lang === 'bn' ? 'ডেটাবেস আপডেট করা হচ্ছে...' : 'Finalizing Database Update...');
      setTimeout(() => {
        toast.success(lang === 'bn' ? `সফলভাবে ${count}টি প্রকল্প আপডেট করা হয়েছে!` : `Successfully synced ${count} schemes from the latest search!`);
        setSyncStatus('');
      }, 1000);
    } catch (error) {
      console.error("Sync failed:", error);
      toast.error(lang === 'bn' ? "আপডেট করতে ব্যর্থ হয়েছে। কনসোল দেখুন।" : "Failed to sync schemes. check console.");
      setSyncStatus('');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm(lang === 'bn' ? "আপনি কি নিশ্চিত যে আপনি প্রকল্পসমূহ পুনরায় সেট করতে চান? এটি বর্তমান তালিকা মুছে দেবে এবং পিডিএফ থেকে সংগৃহীত মূল ডেটা পুনরুদ্ধার করবে।" : "Are you sure you want to reset the schemes? This will restore the original curated list from our official catalog.")) return;
    setIsSyncing(true);
    try {
      await seedGovSchemes();
      toast.success(lang === 'bn' ? "সফলভাবে মূল ক্যাটালগ পুনরুদ্ধার করা হয়েছে!" : "Original curated catalog successfully restored!");
    } catch (error) {
      console.error("Reset failed:", error);
      toast.error(lang === 'bn' ? "পুনরায় সেট করতে ব্যর্থ হয়েছে।" : "Failed to reset schemes.");
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="easy-read space-y-4 md:space-y-6 w-full px-4"
    >
      {simple ? (
      <div className="rounded-3xl bg-white dark:bg-[#0c1c13] border border-stone-200 dark:border-emerald-900/50 p-4 shadow-sm flex items-center gap-3">
        <Landmark className="w-8 h-8 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-50 leading-snug">
            {lang === 'bn' ? 'সরকারি ও অন্যান্য সহায়তা' : 'Government and other support'}
          </h2>
          <p className="text-base text-stone-700 dark:text-stone-300">
            {lang === 'bn' ? 'আপনি কোন সুবিধা পেতে পারেন, দেখুন।' : 'See which help you can get.'}
          </p>
        </div>
      </div>
      ) : (
      <div className="bg-white rounded-[24px] md:rounded-[32px] p-4 md:p-6 shadow-xl shadow-blue-900/5 border border-blue-100 mb-4 md:mb-6">
        <div className="flex items-center space-x-3 md:space-x-4">
          <div className="bg-blue-50 p-2 md:p-3 rounded-xl flex-shrink-0">
            <Landmark className="w-6 h-6 md:w-7 h-7 text-blue-600" />
          </div>
          <div>
            <h2 className="text-lg md:text-2xl font-black text-gray-900 tracking-tight leading-tight">{t.govSchemes}</h2>
            <p className="text-gray-500 text-sm font-medium">{t.govSchemesDesc}</p>
          </div>
        </div>
      </div>
      )}

      <div className="flex flex-col space-y-6">
        {userProfile?.role === 'admin' && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-gradient-to-br from-gray-900 via-blue-900 to-indigo-900 rounded-[2.5rem] p-10 border-4 border-blue-500/50 shadow-[0_20px_50px_rgba(59,130,246,0.2)] overflow-hidden relative"
          >
            {/* Minimal static gradients instead of GPU-heavy blurs */}
            <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-blue-400/20 to-transparent rounded-full -mr-32 -mt-32" />
            <div className="absolute bottom-0 left-0 w-96 h-96 bg-gradient-to-tr from-indigo-400/20 to-transparent rounded-full -ml-32 -mb-32" />
            
            <div className="relative z-10">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8 mb-10">
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="p-4 bg-blue-500/30 rounded-2xl border border-blue-400/50 shadow-inner">
                      <ShieldCheck className="w-8 h-8 text-blue-300" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-green-400 animate-ping"></span>
                        <h2 className="text-2xl font-black text-white uppercase tracking-tighter">System Administrator Dashboard</h2>
                      </div>
                      <p className="text-blue-300 text-sm font-bold tracking-[0.1em] uppercase opacity-80">Full Authority: {allSchemes.length} Live Governance Systems</p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="relative group">
                    <AnimatePresence>
                      {isSyncing && (
                        <motion.div 
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1.1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          className="absolute -inset-2 bg-blue-500/20 rounded-[2.5rem] blur-xl animate-pulse -z-10"
                        />
                      )}
                    </AnimatePresence>
                    <motion.button
                      whileHover={{ scale: 1.05, backgroundColor: 'rgba(59, 130, 246, 0.4)' }}
                      whileTap={{ scale: 0.95 }}
                      onClick={handleSync}
                      disabled={isSyncing}
                      className="flex items-center space-x-4 text-[12px] font-black uppercase tracking-[0.25em] bg-blue-500/30 text-white px-10 py-6 rounded-[2rem] border-2 border-blue-400/50 transition-all disabled:opacity-50 shadow-xl shadow-blue-500/20 relative overflow-hidden"
                    >
                      <div className="flex items-center gap-3">
                        {isSyncing ? <Loader2 className="w-5 h-5 animate-spin" /> : <RefreshCcw className="w-5 h-5" />}
                        <div className="flex flex-col items-start">
                          <span>{isSyncing ? (lang === 'bn' ? 'এআই দিয়ে আনা হচ্ছে...' : 'INITIALIZING SYNC...') : (lang === 'bn' ? 'এআই দিয়ে সিঙ্ক করুন' : 'TRIGGER AI SYNC')}</span>
                          {isSyncing && (
                            <motion.span 
                              initial={{ opacity: 0, y: 5 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="text-[11px] opacity-70 mt-1 lowercase font-mono translate-y-[-2px]"
                            >
                              {syncStatus}
                            </motion.span>
                          )}
                        </div>
                      </div>
                    </motion.button>
                  </div>
                  
                  <motion.button
                    whileHover={{ scale: 1.05, backgroundColor: 'rgba(239, 68, 68, 0.2)' }}
                    whileTap={{ scale: 0.95 }}
                    onClick={handleReset}
                    disabled={isSyncing}
                    className="flex items-center space-x-4 text-[12px] font-black uppercase tracking-[0.25em] bg-white/5 text-red-300 px-10 py-6 rounded-[2rem] border-2 border-red-500/30 transition-all disabled:opacity-50 shadow-lg"
                  >
                    <Database className="w-5 h-5" />
                    <span>{lang === 'bn' ? 'রিসেট করুন' : 'HARD RESET'}</span>
                  </motion.button>
                </div>
              </div>
              
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-t border-white/10 pt-10">
                {[
                  { label: 'Active Catalogs', value: allSchemes.length, icon: Globe, color: 'text-blue-400' },
                ].map((stat, i) => (
                  <motion.div 
                    key={i} 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.1 }}
                    className="bg-white/5 p-5 rounded-[2rem] border border-white/10"
                  >
                    <div className="flex items-center gap-4">
                      <div className={`p-3 bg-white/5 rounded-xl ${stat.color}`}>
                        <stat.icon className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest leading-none mb-1.5">{stat.label}</p>
                        <p className="text-lg font-black text-white tracking-tight">{stat.value}</p>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {simple ? (
          <>
            {plotsLoaded && (
              <LandFactsCard lang={lang} facts={landFacts} answers={landAnswers} onSave={setLandAnswers} guest={isGuest || !user} />
            )}
            <ForYouSection lang={lang} matches={forYou} labels={farmerLabels} onAsk={handleStartChat} initialCount={FOR_YOU_SHOWN} />
            <AllSchemesSection
              lang={lang}
              schemes={filteredSchemes}
              provider={providerFilter}
              onProviderChange={setProviderFilter}
              providerCounts={providerCounts}
              topics={uniqueTags}
              topic={selectedTag}
              onTopicChange={setSelectedTag}
              onAsk={handleStartChat}
              alreadyShown={forYouIds}
            />
          </>
        ) : (
          <>
            {plotsLoaded && (
              <LandFactsCard lang={lang} facts={landFacts} answers={landAnswers} onSave={setLandAnswers} guest={isGuest || !user} />
            )}
            <ForYouSection lang={lang} matches={forYou} labels={farmerLabels} onAsk={handleStartChat} initialCount={3} />
            <div className="flex flex-col md:flex-row justify-between items-center bg-white p-8 rounded-[3rem] border border-gray-100 gap-8 shadow-sm">
              <div className="flex items-center space-x-6">
                <div className="bg-blue-600 text-white font-black px-6 py-3 rounded-2xl text-2xl shadow-xl shadow-blue-500/20">
                  {filteredSchemes.length}
                </div>
                <div>
                  <h3 className="font-black text-gray-900 uppercase tracking-widest text-sm">
                    {lang === 'bn' ? 'উপলব্ধ প্রকল্পসমূহ' : 'Available Systems'}
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-stone-300 font-bold">
                    {selectedTag === 'All' ? (lang === 'bn' ? 'সব বিভাগ' : 'All topics') : topicLabel(selectedTag, lang === 'bn')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                {uniqueTags.map((tag) => (
                  <motion.button
                    key={tag}
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setSelectedTag(tag)}
                    className={`px-5 py-2.5 min-h-[48px] rounded-xl text-sm font-black transition-all border ${
                      selectedTag === tag 
                        ? 'bg-blue-600 text-white border-blue-600 shadow-lg shadow-blue-500/30' 
                        : 'bg-white text-gray-400 border-gray-100 hover:border-blue-200 hover:text-blue-600'
                    }`}
                  >
                    {tag === 'All' ? (lang === 'bn' ? 'সব বিভাগ' : 'All topics') : topicLabel(tag, lang === 'bn')}
                  </motion.button>
                ))}
              </div>
            </div>
            <ProviderFilter lang={lang} value={providerFilter} onChange={setProviderFilter} counts={providerCounts} />
          </>
        )}
      </div>

      {!simple && (
        <div className="grid grid-cols-1 gap-12">
          {filteredSchemes.length === 0 && (
            <p className="rounded-2xl border border-dashed border-gray-300 p-6 text-base text-gray-600">
              {selectedTag !== 'All'
                ? (lang === 'bn' ? 'এই বিষয়ে কোনো প্রকল্প নেই।' : 'No schemes on this topic.')
                : providerEmpty(providerFilter, lang)}
            </p>
          )}
          {filteredSchemes.map((scheme, idx) => (
            <FullSchemeCard
              key={scheme.id}
              scheme={scheme}
              idx={idx}
              lang={lang}
              isDefaultCatalog={allSchemes.length === 0}
              onAsk={handleStartChat}
            />
          ))}
        </div>
      )}

      {/* Chat Overlay */}
      <AnimatePresence>
        {chatScheme && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-gray-900/40 backdrop-blur-sm z-[60] flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="easy-read bg-white w-full max-w-2xl h-[80vh] rounded-3xl sm:rounded-[3rem] shadow-2xl flex flex-col overflow-hidden border border-white/20"
            >
              {/* Header */}
              <div className="p-4 sm:p-8 bg-blue-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="bg-white/20 p-3 rounded-2xl">
                    <Bot className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h3 className="font-black text-lg leading-tight">{ASSISTANT_NAME[lang]}</h3>
                    <p className="text-sm font-bold opacity-80">{chatScheme.title[lang]}</p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => setChatScheme(null)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                  className="min-w-[48px] min-h-[48px] flex items-center justify-center shrink-0 hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 scrollbar-hide">
                {chatMessages.map((msg, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, x: msg.role === 'user' ? 20 : -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div className="max-w-[85%] min-w-0">
                      <div className={`p-5 rounded-[2rem] text-base font-medium shadow-sm leading-relaxed ${
                        msg.role === 'user' 
                          ? 'bg-blue-600 text-white rounded-tr-none' 
                          : 'bg-blue-50 text-gray-900 rounded-tl-none border border-blue-100'
                      }`}>
                        <ReactMarkdown>{msg.text}</ReactMarkdown>
                      </div>
                      {msg.role === 'model' && i > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-3 px-2">
                          <ListenButton text={msg.text} lang={lang} />
                          <p className="text-sm font-medium text-gray-600 flex-1 min-w-[12rem]">
                            {lang === 'bn'
                              ? 'এটি এআই-এর উত্তর। আবেদনের আগে কৃষি অফিসে নিশ্চিত করুন।'
                              : 'AI answer. Confirm at the agriculture office before applying.'}
                          </p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
                {isChatLoading && (
                  <div className="flex justify-start">
                    <div className="bg-blue-50 p-5 rounded-[2rem] rounded-tl-none border border-blue-100 flex items-center gap-3">
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                      <span className="text-sm font-black text-blue-600">
                        {lang === 'bn' ? `${ASSISTANT_NAME.bn} লিখছে...` : `${ASSISTANT_NAME.en} is typing...`}
                      </span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input */}
              <form onSubmit={handleSendMessage} className="p-4 sm:p-8 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
                <MicButton
                  lang={lang}
                  onResult={(said) => setChatInput((now) => (now.trim() ? `${now.trim()} ${said}` : said))}
                  className="shrink-0"
                />
                <div className="relative group flex-1 min-w-0">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={lang === 'bn' ? 'কিভাবে আবেদন করব?' : 'How do I apply? Ask anything...'}
                    className="w-full bg-white border border-gray-200 text-gray-900 p-5 pr-20 rounded-[2rem] text-base font-medium focus:ring-4 focus:ring-blue-100 focus:border-blue-600 outline-none transition-all shadow-inner"
                    disabled={isChatLoading}
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || isChatLoading}
                    aria-label={lang === 'bn' ? 'পাঠান' : 'Send'}
                    className="absolute right-2 inset-y-0 my-auto w-12 h-12 bg-blue-600 text-white rounded-2xl flex items-center justify-center hover:bg-blue-700 disabled:opacity-50 disabled:hover:bg-blue-600 transition-colors cursor-pointer"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
