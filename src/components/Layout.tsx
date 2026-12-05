import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { 
  Leaf, Award, Menu, X, LogOut, LogIn, BookOpen, Globe, TrendingUp, 
  UserCircle, Cloud, Satellite, BarChart3, Radar, Landmark, Sprout, 
  ShieldCheck, Loader2, Calculator, Waves, MapPin, PhoneCall, ChevronRight, ChevronDown,
  Search, Sun, Moon, Sparkles, Grid, HeartHandshake, Home as HomeIcon, MessageCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { audioFeedback } from '../utils/audioFeedback';


// Resilient dynamic loader that retries transient module fetch errors
function lazyWithRetry<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(() =>
    factory().catch(() => {
      return new Promise<{ default: T }>((resolve) => setTimeout(resolve, 600)).then(factory);
    })
  );
}

// The price ticker pulls in the AI service and the disease reference, so it
// loads after the shell. If its file cannot be fetched the bar is simply left
// out; the rest of the app does not depend on it.
const LiveMandiTicker = lazy(() =>
  import('./LiveMandiTicker').catch(() => ({ default: (() => null) as unknown as typeof import('./LiveMandiTicker').default }))
);
// The area picker carries the full list of districts and upazilas.
const RegionModal = lazyWithRetry(() => import('./RegionModal'));

// Lazy load tab components
const AgriCopilot = lazyWithRetry(() => import('./AgriCopilot'));
const SmartGrade = lazyWithRetry(() => import('./SmartGrade'));
const SmartPlanting = lazyWithRetry(() => import('./SmartPlanting'));
const MarketConnect = lazyWithRetry(() => import('./MarketConnect'));
const KrishiProfitCalculator = lazyWithRetry(() => import('./KrishiProfitCalculator'));
const ClimateResilienceGuide = lazyWithRetry(() => import('./ClimateResilienceGuide'));
const WeatherAdvisory = lazyWithRetry(() => import('./WeatherAdvisory'));
const SatelliteHealth = lazyWithRetry(() => import('./SatelliteHealth'));
const CommunityRadar = lazyWithRetry(() => import('./CommunityRadar'));
const GovSchemes = lazyWithRetry(() => import('./GovSchemes'));
const UserGuide = lazyWithRetry(() => import('./UserGuide'));
const Profile = lazyWithRetry(() => import('./Profile'));
const FarmerDossier = lazyWithRetry(() => import('./FarmerDossier'));
const AdminDashboard = lazyWithRetry(() => import('./AdminDashboard'));
const ExpertHub = lazyWithRetry(() => import('./ExpertHub'));
// The assistant carries the chat history and speech code, so it loads on first use.
const AssistantScreen = lazyWithRetry(() => import('./assistant/AssistantScreen'));

import PricingModal from './PricingModal';
import { useAuth } from './AuthProvider';
import { translations, Language } from '../utils/translations';
import Tooltip from './Tooltip';
import OfflineBanner from './OfflineBanner';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';
import LegalModal from './LegalModal';
import AuthModal from './AuthModal';
import MobileBottomNav from './MobileBottomNav';
import InAppBrowserBanner from './InAppBrowserBanner';
import { useLocationName } from '../hooks/useLocationName';
import { useExpertAvailability } from '../hooks/useExpertAvailability';
import { useExpertUnread } from '../hooks/useExpertUnread';
import toBn from '../utils/banglaNum';
import { safeStorage } from '../utils/security';
import { ErrorBoundary } from './ErrorBoundary';
import { HOME_TAB, hashForTab, partitionTabsByMode, tabFromHash, type PillarKey, type Tab } from '../nav/tabs';
import { useAppSettings } from '../context/AppSettingsContext';
import { useUiMode } from '../context/useUiMode';
import HomeToday from './HomeToday';
import Onboarding from './Onboarding';
import FarmProfileSync from './FarmProfileSync';
import { ASSISTANT_NAME } from '../constants/assistant';
import { withoutAnswerExtras } from './assistant/assistantView';

interface TabItem {
  id: Tab;
  name: string;
  icon: any;
  description: string;
  pillar: 'home' | 'health' | 'weather' | 'economics' | 'support';
  subcategory: string;
  badge?: string;
}

interface PillarMeta {
  key: 'health' | 'weather' | 'economics' | 'support';
  title: string;
  subtitle: string;
  icon: any;
}

/**
 * One tab panel.
 *
 * The panel keeps a stable React key for its whole life, so switching tabs
 * never unmounts the tab's content: a paid AI answer, a Firestore listener
 * and the live video copilot all survive the switch. The enter animation is
 * applied here rather than on a keyed wrapper, because remounting the wrapper
 * is exactly what used to throw the answer away.
 */
function TabPanel({
  id,
  active,
  children
}: {
  id: Tab;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      id={`panel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: active ? 1 : 0, y: active ? 0 : 8 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      className={active ? 'block flex-1' : 'hidden'}
    >
      {children}
    </motion.div>
  );
}

export default function Layout() {
  const [activeTab, setActiveTab] = useState<Tab>(() => tabFromHash(window.location.hash) || HOME_TAB);
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(new Set([HOME_TAB]));
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isRegionModalOpen, setIsRegionModalOpen] = useState(false);
  const [selectedPillarFilter, setSelectedPillarFilter] = useState<PillarKey>('all');
  const [menuSearchQuery, setMenuSearchQuery] = useState('');
  const {
    lang, setLang, theme, setTheme, location: globalLocation, setLocation: setGlobalLocation,
    hasOnboarded, setModePreference, place, setPlace,
  } = useAppSettings();

  const toggleTheme = () => {
    audioFeedback.playTactileClick();
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  useEffect(() => {
    setVisitedTabs(prev => new Set(prev).add(activeTab));
  }, [activeTab]);

  // Each tab has its own address (#weather-advisory, #expert-hub, …), so the
  // phone's back button returns to the previous tab instead of closing the
  // app, and a tab can be bookmarked or shared. Home has no hash.
  const isFirstTabSync = useRef(true);
  useEffect(() => {
    const firstSync = isFirstTabSync.current;
    isFirstTabSync.current = false;
    if (tabFromHash(window.location.hash) === activeTab) return;
    const url = `${window.location.pathname}${window.location.search}${hashForTab(activeTab)}`;
    // Tidying an unknown hash on load must not add a back-button step.
    if (firstSync) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }, [activeTab]);

  useEffect(() => {
    const syncTabFromUrl = () => {
      const tab = tabFromHash(window.location.hash);
      if (tab) setActiveTab(tab);
    };
    window.addEventListener('popstate', syncTabFromUrl);
    window.addEventListener('hashchange', syncTabFromUrl);
    return () => {
      window.removeEventListener('popstate', syncTabFromUrl);
      window.removeEventListener('hashchange', syncTabFromUrl);
    };
  }, []);

  // AgriCopilot State Persistence
  const [agriImages, setAgriImages] = useState<{ base64: string; mimeType: string }[]>([]);
  const [agriDiagnosis, setAgriDiagnosis] = useState<any | null>(null);
  const [agriChatMessages, setAgriChatMessages] = useState<{ role: 'user' | 'model'; text: string }[]>([]);
  // The crop doctor's yes/no cards live in that screen only: they are never kept here,
  // so a screen opened again cannot show an answered card as waiting.
  const keepAgriChatMessages = useCallback(
    (messages: { role: 'user' | 'model'; text: string }[]) => setAgriChatMessages(messages.map(withoutAnswerExtras)),
    [],
  );
  const [agriAudioUrl, setAgriAudioUrl] = useState<string | null>(null);
  const [agriCropStage, setAgriCropStage] = useState<string>('');
  const [agriCrop, setAgriCrop] = useState<string>('');
  const [agriAnalysisType, setAgriAnalysisType] = useState<string>('disease');
  // The copilot mode (static upload vs live stream) is part of the farmer's
  // session, so it survives a tab switch like the rest of the copilot state.
  // Empty until the crop doctor is first opened: it then starts on the photo
  // screen in the simple view and on live video in the full view.
  const [agriCopilotMode, setAgriCopilotMode] = useState<'static_upload' | 'live_stream' | undefined>(undefined);

  // Human Expert Layer: a diagnosis screen can hand a pre-filled request seed
  // to the Expert Hub (which opens the consent wizard).
  const [expertRequestSeed, setExpertRequestSeed] = useState<any | null>(null);
  // The crop doctor and the assistant both open the expert request this way:
  // keep the seed, then show the Expert Hub, which opens the consent wizard.
  const openExpertRequest = (seed: any) => {
    setExpertRequestSeed(seed);
    setActiveTab('expert-hub');
    setIsMobileMenuOpen(false);
  };

  // Profit Calculator State Persistence & Cross-Navigation
  const [profitCrop, setProfitCrop] = useState<string>('paddy_boro');

  // MarketConnect State Persistence
  const [marketInsights, setMarketInsights] = useState<any | null>(null);
  // Empty until a crop is chosen, so the market screen can open on the
  // farmer's own main crop.
  const [marketProduce, setMarketProduce] = useState<string>('');

  // A question typed or spoken on Home: the assistant screen picks it up and
  // asks it as soon as it opens.
  const [assistantInitialQuestion, setAssistantInitialQuestion] = useState<{ text: string; channel: 'text' | 'voice' } | null>(null);
  const askFromHome = (text: string, channel: 'text' | 'voice' = 'text') => {
    const question = text.trim();
    if (!question) return;
    // A spoken question stays a spoken one: it is sent and saved as 'voice'.
    setAssistantInitialQuestion({ text: question, channel });
    setActiveTab('assistant');
    setIsMobileMenuOpen(false);
  };

  const handleNavigateTab = (tab: Tab, payload?: { crop?: string; produce?: string }) => {
    if (payload?.crop) {
      const cropMap: Record<string, string> = {
        'potato': 'potato',
        'tomato': 'tomato',
        'onion': 'onion',
        'brinjal': 'brinjal',
        'chili': 'chili',
        'paddy': 'paddy_boro',
        'rice': 'paddy_boro',
        'paddy_boro': 'paddy_boro',
        'paddy_aman': 'paddy_aman',
        'maize': 'maize',
        'wheat': 'wheat',
        'mustard': 'mustard',
        'jute': 'jute',
      };
      const targetCrop = cropMap[payload.crop.toLowerCase()] || payload.crop;
      setProfitCrop(targetCrop);
    }
    if (payload?.produce) {
      setMarketProduce(payload.produce.toLowerCase());
    }
    setActiveTab(tab);
  };

  // A broken tool must not take down the whole app: every tab panel gets its
  // own compact boundary, so a render-time throw in one panel keeps the shell
  // (offline banner, nav badges, unsaved chat) alive.
  const tabErrorBoundaryProps = {
    variant: 'compact' as const,
    lang,
    onGoHome: () => handleNavigateTab(HOME_TAB)
  };

  const { locationName: lookedUpName, isLoading: isLocNameLoading } = useLocationName(globalLocation, lang);
  // An area the farmer picked by name is shown as picked. The lookup from
  // coordinates can only tell the district reliably, so it would often name
  // the wrong upazila.
  const locationName = place
    ? [lang === 'bn' ? place.upazilaBn : place.upazila, lang === 'bn' ? place.districtBn : place.district]
        .filter(Boolean)
        .join(', ')
    : lookedUpName;
  // Home shows as soon as Firebase Auth knows the user; the profile/role loads in the background.
  const { user, userRole, isUserKnown, isGuest, signOut } = useAuth();
  // Simple view: the few core tools, large and uncluttered. Full view: everything.
  const mode = useUiMode();
  const simple = mode === 'simple';
  // Live "experts accepting requests" count for the global availability badges.
  const { onlineCount: expertOnlineCount } = useExpertAvailability();
  // Unread expert replies (per-device read markers) for the nav badge.
  const unreadExpertCount = useExpertUnread();
  const t = translations[lang];

  const allTabs: TabItem[] = [
    {
      id: 'home',
      name: lang === 'bn' ? 'আজ' : 'Today',
      icon: HomeIcon,
      description: lang === 'bn' ? 'আজকের আবহাওয়া ও করণীয়' : "Today's weather and what to do",
      pillar: 'home',
      subcategory: lang === 'bn' ? 'হোম' : 'Home'
    },
    {
      id: 'assistant',
      name: ASSISTANT_NAME[lang],
      icon: MessageCircle,
      description: lang === 'bn' ? 'কথা বলে বা লিখে যা খুশি জিজ্ঞাসা করুন' : 'Ask anything by voice or text',
      pillar: 'support',
      subcategory: lang === 'bn' ? 'এআই সহকারী' : 'AI assistant'
    },
    // Pillar 1: Crop Health & Protection (শস্য স্বাস্থ্য ও সুরক্ষা)
    { 
      id: 'agri-copilot', 
      name: t.agriCopilot, 
      icon: Leaf, 
      description: t.agriCopilotDesc, 
      pillar: 'health', 
      subcategory: t.subcatDoctor || (lang === 'bn' ? 'এআই রোগ নিদান' : 'AI Crop Doctor')
    },
    { 
      id: 'crop-health', 
      name: t.cropHealth, 
      icon: Satellite, 
      description: t.cropHealthDesc, 
      pillar: 'health', 
      subcategory: t.subcatSatellite || (lang === 'bn' ? 'স্যাটেলাইট নজরদারি' : 'Satellite NDVI')
    },
    { 
      id: 'community-radar', 
      name: t.communityRadar, 
      icon: Radar, 
      description: t.communityRadarDesc, 
      pillar: 'health', 
      subcategory: t.subcatRadar || (lang === 'bn' ? 'বালাই প্রাদুর্ভাব রাডার' : 'Pest Alerts')
    },

    // Pillar 2: Weather & Climate Intelligence (আবহাওয়া ও জলবায়ু বুদ্ধিমত্তা)
    { 
      id: 'weather-advisory', 
      name: t.weatherAdvisory, 
      icon: Cloud, 
      description: t.weatherAdvisoryDesc, 
      pillar: 'weather', 
      subcategory: t.subcatWeather || (lang === 'bn' ? 'আবহাওয়া ও রাডার' : 'Forecast & Radar')
    },
    { 
      id: 'smart-planting', 
      name: t.smartPlanting, 
      icon: Sprout, 
      description: t.smartPlantingDesc, 
      pillar: 'weather', 
      subcategory: t.subcatPlanting || (lang === 'bn' ? 'বপন ও বৃদ্ধি ক্যালেন্ডার' : 'Planting Calendar') 
    },
    { 
      id: 'climate-resilience', 
      name: t.climateResilience, 
      icon: Waves, 
      description: t.climateResilienceDesc, 
      pillar: 'weather', 
      subcategory: t.subcatResilience || (lang === 'bn' ? 'দুর্যোগ সহনশীল জাত' : 'Resilient Varieties')
    },

    // Pillar 3: Agri-Economics & Markets (কৃষি অর্থনীতি ও বাজার)
    { 
      id: 'krishi-profit', 
      name: t.krishiProfit, 
      icon: Calculator, 
      description: t.krishiProfitDesc, 
      pillar: 'economics', 
      subcategory: t.subcatProfit || (lang === 'bn' ? 'উৎপাদন খরচ ও লাভ' : 'Cost & Margin')
    },
    { 
      id: 'market-connect', 
      name: t.marketConnect, 
      icon: TrendingUp, 
      description: t.marketConnectDesc, 
      pillar: 'economics', 
      subcategory: t.subcatMarket || (lang === 'bn' ? 'পাইকারি বাজার দর' : 'Wholesale Mandi')
    },
    { 
      id: 'smart-grade', 
      name: t.smartGrade, 
      icon: Award, 
      description: t.smartGradeDesc, 
      pillar: 'economics', 
      subcategory: t.subcatGrading || (lang === 'bn' ? 'মান যাচাই ও সঠিক দর' : 'Quality Grading') 
    },
    { 
      id: 'gov-schemes', 
      name: t.govSchemes, 
      icon: Landmark, 
      description: t.govSchemesDesc, 
      pillar: 'economics', 
      subcategory: t.subcatSchemes || (lang === 'bn' ? 'সরকারি প্রণোদনা ও সার' : 'DAE Subsidies') 
    },

    // Pillar 4: Support & Farm Settings (সহায়তা ও প্রোফাইল)
    {
      id: 'expert-hub',
      name: lang === 'bn' ? 'মানুষ বিশেষজ্ঞ সহায়তা' : 'Human Expert Help',
      icon: HeartHandshake,
      description: lang === 'bn' ? 'যাচাইকৃত কৃষি বিশেষজ্ঞের সাথে পরামর্শ ও সম্মতিভিত্তিক তথ্য শেয়ার' : 'Consult verified agri experts with consent-first data sharing',
      pillar: 'support',
      subcategory: lang === 'bn' ? 'কৃষি অফিসার ও বিশেষজ্ঞ' : 'Officers & Experts',
      badge:
        userRole === 'expert'
          ? 'Expert Desk'
          : unreadExpertCount > 0
            ? lang === 'bn'
              ? `${toBn(unreadExpertCount)} নতুন`
              : `${unreadExpertCount} new`
            : expertOnlineCount && expertOnlineCount > 0
              ? lang === 'bn'
                ? `${toBn(expertOnlineCount)} জন অনলাইন`
                : `${expertOnlineCount} online`
              : undefined
    },
    {
      id: 'farmer-dossier',
      name: lang === 'bn' ? 'স্মার্ট কৃষক কার্ড' : 'Smart Krishi Card',
      icon: ShieldCheck,
      description: lang === 'bn' ? 'খামার রেকর্ড ও লাইভ পরামর্শের ইতিহাস' : 'Farm record & consultation history',
      pillar: 'support',
      subcategory: lang === 'bn' ? 'ডিজিটাল খামার রেকর্ড' : 'Digital Farm Record'
    },
    { 
      id: 'user-guide', 
      name: t.userGuide, 
      icon: BookOpen, 
      description: t.userGuideDesc, 
      pillar: 'support', 
      subcategory: t.subcatGuide || (lang === 'bn' ? 'ব্যবহার সহায়িকা ও টিপস' : 'Tutorial & Guide') 
    },
    { 
      id: 'profile', 
      name: t.profile, 
      icon: UserCircle, 
      description: t.profileDesc, 
      pillar: 'support', 
      subcategory: t.subcatProfile || (lang === 'bn' ? 'খামারি প্রোফাইল ও জমি' : 'Farmer Profile') 
    },
    { 
      id: 'admin-dashboard' as const, 
      name: lang === 'bn' ? 'অপারেশন ও এডমিন হাব' : 'Admin Operations Hub', 
      icon: BarChart3, 
      description: lang === 'bn' ? 'জাতীয় নজরদারি, প্রেসক্রিপশন অডিট ও মেট্রিক্স' : 'Surveillance, Rx Audit & Investor KPI', 
      pillar: 'support' as const, 
      subcategory: lang === 'bn' ? 'কমান্ড ও প্রশাসন' : 'Command & Governance',
      badge: userRole === 'admin' ? 'Superadmin' : 'Admin'
    },
    // The Admin Operations Hub is privileged: only expose the tab to verified admins.
  ];

  const tabs = allTabs.filter(tab => tab.id !== 'admin-dashboard' || userRole === 'admin');

  const pillarDefinitions: PillarMeta[] = [
    {
      key: 'health',
      title: t.pillarHealth || (lang === 'bn' ? 'শস্য স্বাস্থ্য ও সুরক্ষা' : 'Crop Health & Protection'),
      subtitle: lang === 'bn' ? 'এআই রোগ নিদান, স্যাটেলাইট ও বালাই সতর্কতা' : 'AI diagnostics, satellite NDVI & pest tracking',
      icon: ShieldCheck,
    },
    {
      key: 'weather',
      title: t.pillarWeather || (lang === 'bn' ? 'আবহাওয়া ও জলবায়ু বুদ্ধিমত্তা' : 'Weather & Climate Intelligence'),
      subtitle: lang === 'bn' ? 'মাইক্রোক্লাইমেট রাডার, বপন ক্যালেন্ডার ও সহনশীল জাত' : 'Microclimate radar, planting calendar & resilient seeds',
      icon: Cloud,
    },
    {
      key: 'economics',
      title: t.pillarEconomics || (lang === 'bn' ? 'কৃষি অর্থনীতি ও বাজার' : 'Agri-Economics & Markets'),
      subtitle: lang === 'bn' ? 'উৎপাদন খরচ, পাইকারি বাজার, গ্রেডিং ও সরকারি অনুদান' : 'Cost of production, mandi prices, grading & subsidies',
      icon: TrendingUp,
    },
    {
      key: 'support',
      title: t.pillarSupport || (lang === 'bn' ? 'সহায়তা ও খামারি সেটিংস' : 'Support & Settings'),
      subtitle: lang === 'bn' ? 'ব্যবহার সহায়িকা, কৃষক প্রোফাইল ও সেটিংস' : 'User guide, farm profile & administration',
      icon: BookOpen,
    },
  ];

  const pillarCategories: { key: PillarKey; label: string; icon: any }[] = [
    { key: 'all', label: lang === 'bn' ? 'সকল' : 'All', icon: Sprout },
    { key: 'health', label: lang === 'bn' ? 'স্বাস্থ্য' : 'Health', icon: ShieldCheck },
    { key: 'weather', label: lang === 'bn' ? 'আবহাওয়া' : 'Weather', icon: Cloud },
    { key: 'economics', label: lang === 'bn' ? 'বাজার' : 'Market', icon: TrendingUp },
    { key: 'support', label: lang === 'bn' ? 'সহায়তা' : 'Support', icon: BookOpen },
  ];

  const normalizedQuery = menuSearchQuery.trim().toLowerCase();
  
  const matchesSearch = (tab: TabItem) => {
    if (!normalizedQuery) return true;
    return (
      tab.name.toLowerCase().includes(normalizedQuery) ||
      tab.description.toLowerCase().includes(normalizedQuery) ||
      tab.subcategory.toLowerCase().includes(normalizedQuery)
    );
  };

  // The drawer lists the tools of the current view first. In the simple view the
  // other tools stay visible, grouped under "More services" below. The admin hub is
  // already dropped from `tabs` for everyone who is not an admin.
  const { main: mainTabs, more: moreTabsAll } = partitionTabsByMode(tabs, mode);
  const moreTabs = moreTabsAll.filter(
    (tab) => matchesSearch(tab) && (selectedPillarFilter === 'all' || tab.pillar === selectedPillarFilter)
  );

  const filteredPillars = pillarDefinitions.filter((p) => {
    if (selectedPillarFilter !== 'all' && selectedPillarFilter !== p.key) {
      return false;
    }
    return mainTabs.some((tab) => tab.pillar === p.key && matchesSearch(tab));
  });

  const toggleLanguage = () => {
    audioFeedback.playTactileClick();
    setLang(prev => prev === 'en' ? 'bn' : 'en');
  };

  const activeTabDetails = tabs.find(tab => tab.id === activeTab);

  // One tool button in the drawer. Shared by the pillar groups and the "More services" group.
  const renderNavButton = (tab: TabItem, index: number) => {
    const Icon = tab.icon;
    const isActive = activeTab === tab.id;
    return (
      <motion.button
        key={tab.id}
        type="button"
        role="tab"
        initial={{ opacity: 0, x: -6 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: index * 0.015, duration: 0.15 }}
        aria-selected={isActive}
        aria-controls={`panel-${tab.id}`}
        id={`tab-${tab.id}`}
        whileHover={{ x: 2 }}
        whileTap={{ scale: 0.98 }}
        onClick={() => {
          setActiveTab(tab.id);
          setIsMobileMenuOpen(false);
        }}
        className={`w-full min-h-[48px] flex items-center justify-between px-3 py-2 rounded-2xl transition-all duration-150 text-left relative overflow-hidden group outline-none cursor-pointer ${
          isActive 
            ? 'bg-emerald-700 text-white shadow-md shadow-emerald-700/20 dark:bg-white dark:text-emerald-950 dark:shadow-lg dark:shadow-emerald-950/40' 
            : 'text-slate-700 hover:bg-emerald-50 hover:text-emerald-950 dark:text-emerald-100 dark:hover:bg-white/10 dark:hover:text-white'
        }`}
      >
        {isActive && (
          <motion.div 
            layoutId="activeSidebarTabBg"
            className="absolute inset-0 bg-emerald-700 dark:bg-white"
            transition={{ type: "spring", bounce: 0, duration: 0.2 }}
          />
        )}
        
        <div className="relative z-10 flex items-center space-x-2.5 min-w-0 flex-1">
          <div className={`p-2 rounded-xl transition-colors shrink-0 ${
            isActive 
              ? 'bg-emerald-800 text-white dark:bg-emerald-100 dark:text-emerald-800' 
              : 'bg-emerald-100/80 text-emerald-700 group-hover:bg-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-300 dark:group-hover:bg-white/15'
          }`}>
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 pr-1">
            <div className="flex items-center space-x-1.5 truncate">
              <span className={`font-bold ${simple ? 'text-sm' : 'text-xs'} tracking-tight truncate ${isActive ? 'text-white dark:text-emerald-950' : 'text-slate-800 dark:text-emerald-50'}`}>
                {tab.name}
              </span>
            </div>
            <div className="flex items-center space-x-1.5 mt-0.5">
              {!simple && <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md tracking-tight shrink-0 ${
                isActive 
                  ? 'bg-emerald-800/90 text-emerald-100 border border-emerald-600 dark:bg-emerald-100 dark:text-emerald-900 dark:border-emerald-300/80 font-semibold' 
                  : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-emerald-950/80 dark:text-emerald-300/90 dark:border-emerald-700/50'
              }`}>
                {tab.subcategory}
              </span>}
              <span className={`${simple ? 'text-sm' : 'text-[11px]'} truncate ${isActive ? 'text-emerald-50 dark:text-emerald-900' : 'text-slate-600 dark:text-emerald-200'}`}>
                {tab.description}
              </span>
            </div>
          </div>
        </div>

        {tab.badge && (
          <span className={`relative z-10 ${simple ? 'text-sm' : 'text-[11px]'} font-semibold px-2 py-0.5 rounded-full tracking-wide shrink-0 ml-1 ${
            isActive 
              ? 'bg-white text-emerald-900 dark:bg-emerald-800 dark:text-white' 
              : 'bg-emerald-100 text-emerald-800 border border-emerald-300/70 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30'
          }`}>
            {tab.badge}
          </span>
        )}
      </motion.button>
    );
  };

  // Dynamic SEO & Title synchronization
  useEffect(() => {
    document.documentElement.lang = lang;
    if (activeTabDetails) {
      document.title = `${activeTabDetails.name} | Agri-Copilot`;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) {
        metaDesc.setAttribute(
          'content',
          `${activeTabDetails.name} - ${activeTabDetails.description} | Agri-Copilot: AI-Powered Climate Intelligence Tools for Bangladesh Agriculture.`
        );
      }
    }
  }, [activeTabDetails, lang]);

  const areaNeeded = (
    <div className="max-w-md mx-auto w-full text-center space-y-3 rounded-3xl bg-white dark:bg-[#0c1c13] border border-stone-200 dark:border-emerald-900/50 p-6 mt-4">
      <MapPin className="w-10 h-10 mx-auto text-amber-600" aria-hidden="true" />
      <p className="text-lg font-bold text-stone-900 dark:text-white">
        {lang === 'bn' ? 'আগে আপনার এলাকা বেছে নিন' : 'Choose your area first'}
      </p>
      <p className="text-base text-stone-700 dark:text-stone-300">
        {lang === 'bn' ? 'এই সেবাটি আপনার এলাকার তথ্য ব্যবহার করে।' : 'This service uses information for your area.'}
      </p>
      <button
        type="button"
        onClick={() => setIsRegionModalOpen(true)}
        className="w-full min-h-[56px] rounded-2xl bg-emerald-700 text-white text-lg font-bold active:scale-[0.98] transition-transform cursor-pointer"
      >
        {lang === 'bn' ? 'এলাকা বেছে নিন' : 'Choose area'}
      </button>
    </div>
  );

  if (!isUserKnown) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 text-emerald-800">
        <Loader2 className="w-10 h-10 animate-spin text-emerald-600 mb-3" />
        <span className="text-xs font-black uppercase tracking-widest text-emerald-950">
          {lang === 'bn' ? 'স্মার্ট কৃষি সেবা লোড হচ্ছে...' : 'Loading Smart Agri-Tools...'}
        </span>
      </div>
    );
  }

  return (
    <>
      {/* Keeps the farmer's crop, area and crop plan saved to their account. */}
      <FarmProfileSync />
      {!hasOnboarded && <Onboarding onDone={() => undefined} />}
      <OfflineBanner lang={lang} />
      
      {/* While the welcome screens cover the app, the app behind them is taken
          out of keyboard and screen-reader reach. */}
      <div
        inert={!hasOnboarded}
        className="h-[100dvh] w-full bg-[#F4F6F4] dark:bg-[#09110c] text-slate-900 dark:text-emerald-50 flex flex-col md:flex-row font-sans overflow-hidden transition-colors duration-200"
      >

        {/* ======================= SIDEBAR (DESKTOP & MOBILE DRAWER) ======================= */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className={`fixed inset-0 bg-black/60 backdrop-blur-sm z-40 ${simple ? '' : 'md:hidden'}`}
              onClick={() => setIsMobileMenuOpen(false)}
            />
          )}
        </AnimatePresence>

        <div 
          id="sidebar-nav"
          className={`
            fixed inset-y-0 left-0 transform ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
            ${simple ? '' : 'md:relative md:translate-x-0 md:w-80 md:rounded-none'} transition-transform duration-300 ease-in-out
            w-[86vw] max-w-sm rounded-r-3xl 
            bg-white dark:bg-gradient-to-b dark:from-emerald-950 dark:via-[#0c1c13] dark:to-[#08150d] 
            text-slate-900 dark:text-white flex flex-col shadow-2xl z-50 h-full shrink-0 
            border-r border-emerald-200/80 dark:border-emerald-800/40 
            pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))]
            overflow-hidden
          `}
          role="navigation"
          aria-label={lang === 'bn' ? 'প্রধান নেভিগেশন' : 'Main navigation'}
        >
          {/* Brand Header */}
          <div className="p-4 sm:p-5 pb-4 flex items-center justify-between border-b border-emerald-100 dark:border-white/10 bg-emerald-50/70 dark:bg-black/10 shrink-0">
            <div className="flex items-center space-x-3">
              <motion.div 
                whileHover={{ rotate: 12, scale: 1.05 }}
                className="bg-gradient-to-tr from-emerald-500 to-green-600 dark:from-emerald-400 dark:to-green-500 p-2.5 rounded-2xl shadow-lg shadow-emerald-600/20 text-white dark:text-emerald-950"
                aria-hidden="true"
              >
                <Leaf className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
              </motion.div>
              <div className="flex flex-col">
                <span className="font-display font-black text-lg sm:text-xl tracking-tight leading-none text-emerald-950 dark:text-white">
                  {lang === 'bn' ? 'স্মার্ট কৃষি-সেবা' : 'Smart Agri-Tools'}
                </span>
                <div className="flex items-center space-x-2 mt-1">
                  <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                    Smart Krishi Platform
                  </span>
                  {(userRole === 'admin' || user?.email === 'sadmankhalili@gmail.com') && (
                    <span className="text-[11px] bg-amber-100 text-amber-900 border border-amber-300/80 font-bold px-1.5 py-0.2 rounded-md">
                      Admin
                    </span>
                  )}
                </div>
              </div>
            </div>
            
            <button 
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-label={lang === 'bn' ? 'মেনু বন্ধ করুন' : 'Close Menu'}
              className={`${simple ? '' : 'md:hidden'} min-h-[44px] min-w-[44px] flex items-center justify-center bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-white/10 dark:text-white/90 rounded-2xl active:scale-90 focus:outline-none transition-all cursor-pointer`}
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Pillar Category Filter Tabs (Quick Filter) & Search */}
          {!simple && (
          <div className="px-3 pt-3 pb-1 space-y-2 shrink-0">
            <div className="grid grid-cols-5 gap-1 p-1 bg-emerald-50/90 dark:bg-emerald-950/80 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/40">
              {pillarCategories.map((cat) => {
                const isCatActive = selectedPillarFilter === cat.key;
                return (
                  <button
                    key={cat.key}
                    onClick={() => {
                      setSelectedPillarFilter(cat.key);
                    }}
                    className={`py-2 px-1 text-[11px] font-black rounded-xl transition-all truncate text-center cursor-pointer min-h-[44px] flex items-center justify-center ${
                      isCatActive
                        ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-300 dark:text-emerald-950'
                        : 'text-emerald-800 hover:text-emerald-950 hover:bg-emerald-100/70 dark:text-emerald-300 dark:hover:text-white dark:hover:bg-white/5'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* Instant Menu Search Bar */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-emerald-600 dark:text-emerald-400/70 pointer-events-none" />
              <input
                type="text"
                value={menuSearchQuery}
                onChange={(e) => setMenuSearchQuery(e.target.value)}
                placeholder={lang === 'bn' ? 'টুল বা বিষয় খুঁজুন...' : 'Search tools or tasks...'}
                className="w-full bg-white dark:bg-emerald-950/60 text-slate-900 dark:text-white placeholder-emerald-700/50 dark:placeholder-emerald-400/50 text-xs pl-8 pr-7 py-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50 focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-400 transition-all shadow-2xs"
              />
              {menuSearchQuery && (
                <button 
                  onClick={() => setMenuSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-emerald-700 dark:text-emerald-400 hover:text-emerald-950 dark:hover:text-white p-2 -mr-1.5 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          )}
          
          {/* Categorized and Subcategorized Navigation List (Smoothly Scrollable) */}
          <nav 
            className="flex-1 min-h-0 px-3 py-2 space-y-4 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar"
            role="tablist"
            aria-orientation="vertical"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === HOME_TAB}
              onClick={() => {
                audioFeedback.playTactileClick();
                setActiveTab(HOME_TAB);
                setIsMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 min-h-[52px] px-3 rounded-2xl text-left text-base font-bold cursor-pointer ${
                activeTab === HOME_TAB
                  ? 'bg-emerald-700 text-white dark:bg-white dark:text-emerald-950'
                  : 'text-slate-800 hover:bg-emerald-50 dark:text-emerald-100 dark:hover:bg-white/10'
              }`}
            >
              <HomeIcon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{lang === 'bn' ? 'হোম (আজ)' : 'Home (Today)'}</span>
            </button>
            {filteredPillars.length === 0 && moreTabs.length === 0 ? (
              <div className="py-8 text-center px-4">
                <div className="p-3 bg-emerald-100/60 dark:bg-white/5 rounded-2xl inline-flex text-emerald-700 dark:text-emerald-400 mb-2">
                  <Search className="w-5 h-5" />
                </div>
                <p className="text-xs text-slate-700 dark:text-emerald-300 font-bold mb-2">
                  {lang === 'bn' ? 'কোন সেবা পাওয়া যায়নি' : 'No tools found'}
                </p>
                <button
                  onClick={() => {
                    setMenuSearchQuery('');
                    setSelectedPillarFilter('all');
                  }}
                  className="text-[11px] text-emerald-700 dark:text-emerald-400 underline font-black hover:text-emerald-900 dark:hover:text-white cursor-pointer"
                >
                  {lang === 'bn' ? 'সকল সেবা প্রদর্শন করুন' : 'Reset and show all'}
                </button>
              </div>
            ) : (
              filteredPillars.map((pillar) => {
                const PillarIcon = pillar.icon;
                const pillarTabs = mainTabs.filter(
                  (t) => t.pillar === pillar.key && matchesSearch(t)
                );
                if (pillarTabs.length === 0) return null;

                return (
                  <div key={pillar.key} className="space-y-1.5">
                    {/* Category Header */}
                    <div className="px-1.5 pt-1 flex items-center justify-between">
                      <div className="flex items-center space-x-2 min-w-0">
                        <div className="p-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/80 dark:text-emerald-300 dark:border-emerald-700/50 shrink-0">
                          <PillarIcon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <span className={`font-bold ${simple ? 'text-sm' : 'text-xs'} tracking-tight text-emerald-950 dark:text-emerald-200 block truncate`}>
                            {pillar.title}
                          </span>
                        </div>
                      </div>
                      <span className={`${simple ? 'text-sm' : 'text-[11px]'} font-semibold px-2 py-0.5 rounded-full bg-emerald-100/90 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-900/90 dark:text-emerald-300 dark:border-emerald-700/40 shrink-0`}>
                        {pillarTabs.length}
                      </span>
                    </div>
                    {!simple && (
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-300 pl-7 leading-tight mb-1 truncate">
                        {pillar.subtitle}
                      </div>
                    )}

                    {/* Subcategorized Tools in this Pillar */}
                    <div className="space-y-1">
                      {pillarTabs.map(renderNavButton)}
                    </div>
                  </div>
                );
              })
            )}
            {/* Simple view only: the tools that live in the full view, kept visible below the core ones. */}
            {moreTabs.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-emerald-100 dark:border-white/10" role="group" aria-labelledby="more-services-heading">
                <div className="px-1.5 pt-1 flex items-center justify-between">
                  <span id="more-services-heading" className="font-bold text-sm tracking-tight text-emerald-950 dark:text-emerald-200">
                    {lang === 'bn' ? 'আরও সেবা' : 'More services'}
                  </span>
                  <span className="text-sm font-semibold px-2 py-0.5 rounded-full bg-emerald-100/90 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-900/90 dark:text-emerald-300 dark:border-emerald-700/40 shrink-0">
                    {moreTabs.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {moreTabs.map(renderNavButton)}
                </div>
              </div>
            )}
          </nav>
          
          {/* Sidebar Footer: Auth */}
          <div className="p-3 border-t border-emerald-100 dark:border-white/10 bg-emerald-50/70 dark:bg-black/15 shrink-0">
            <div className="mb-2 rounded-2xl border border-emerald-200 dark:border-white/10 bg-white dark:bg-white/5 p-2.5 space-y-2">
              <label className="flex items-center justify-between gap-3 min-h-[44px] cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'bn' ? 'সব ফিচার দেখান' : 'Show all features'}
                  </span>
                  <span className="block text-xs text-slate-600 dark:text-emerald-200">
                    {lang === 'bn' ? 'বন্ধ রাখলে সহজ ভিউ থাকবে' : 'Off keeps the simple view'}
                  </span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={!simple}
                  onChange={(e) => {
                    audioFeedback.playTactileClick();
                    setModePreference(e.target.checked ? 'full' : 'simple');
                  }}
                  className="w-6 h-6 accent-emerald-700 shrink-0 cursor-pointer"
                />
              </label>
              {simple && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-slate-200 dark:border-emerald-800/60 text-sm font-bold text-slate-800 dark:text-emerald-100 cursor-pointer"
                  >
                    {theme === 'light' ? <Moon className="w-4 h-4" aria-hidden="true" /> : <Sun className="w-4 h-4" aria-hidden="true" />}
                    <span>{theme === 'light' ? (lang === 'bn' ? 'ডার্ক' : 'Dark') : (lang === 'bn' ? 'লাইট' : 'Light')}</span>
                  </button>
                  <PWAInstallButton lang={lang} />
                </div>
              )}
            </div>
            {/* Auth Button */}
            {user ? (
              <div className="flex items-center justify-between bg-white dark:bg-white/5 p-2 rounded-2xl border border-emerald-200 dark:border-white/10 shadow-2xs">
                <button 
                  onClick={() => {
                    setActiveTab('profile');
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex items-center space-x-2.5 text-left flex-1 hover:bg-emerald-50 dark:hover:bg-white/5 p-1 rounded-xl transition-all cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 flex items-center justify-center font-black text-white text-xs shadow-md">
                    {user.displayName?.charAt(0) || (isGuest ? (lang === 'bn' ? 'অ' : 'G') : 'U')}
                  </div>
                  <div className="text-xs truncate">
                    <div className="font-black tracking-tight truncate max-w-[90px] text-slate-900 dark:text-white">
                      {user.displayName || (isGuest ? (lang === 'bn' ? 'অতিথি কৃষক' : 'Guest farmer') : '')}
                    </div>
                    <div className="text-emerald-700 dark:text-emerald-400 text-[11px] font-bold uppercase tracking-wider">
                      {isGuest ? (lang === 'bn' ? 'গেস্ট' : 'Guest') : userRole}
                    </div>
                  </div>
                </button>
                <button 
                  onClick={signOut} 
                  className="p-2 hover:bg-red-500/20 rounded-xl text-slate-500 hover:text-red-600 dark:text-emerald-300 dark:hover:text-red-400 transition-all cursor-pointer" 
                  title={t.signOut}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsAuthModalOpen(true)}
                className="w-full flex items-center justify-center space-x-2 bg-emerald-800 hover:bg-emerald-900 text-white dark:bg-white dark:text-emerald-950 dark:hover:bg-emerald-50 font-black min-h-[44px] py-2.5 px-4 rounded-xl active:scale-95 transition-all shadow-md text-xs uppercase tracking-wider cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{t.signIn}</span>
              </button>
            )}
          </div>
        </div>

        {/* ======================= MAIN CONTENT AREA ======================= */}
        {/* `min-w-0` is required: a flex item's automatic minimum size is its
            min-content width, so without it this column refuses to shrink
            below the widest child and pushes the layout wider than the
            viewport (the sidebar then squeezes the content out of reach). */}
        <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
          
          {/* ================= BLOOMBERG-STYLE LIVE MANDI COMMODITY TICKER ================= */}
          {!simple && (
            <Suspense fallback={null}>
              <LiveMandiTicker
                lang={lang}
                onNavigateToMarket={() => handleNavigateTab('market-connect')}
              />
            </Suspense>
          )}

          {/* ================= STANDARDIZED PERSISTENT TOP BAR ================= */}
          <header className="bg-white/95 dark:bg-[#0c1c13]/95 backdrop-blur-md sticky top-0 border-b border-gray-200/80 dark:border-emerald-900/60 px-2.5 sm:px-4 md:px-6 py-2 sm:py-2.5 flex items-center justify-between z-30 shrink-0 shadow-xs pt-[max(0.5rem,env(safe-area-inset-top))]">
            {/* Left: Mobile Menu Toggle & App Brand */}
            <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
              <button 
                type="button"
                onClick={() => {
                  audioFeedback.playTactileClick();
                  setIsMobileMenuOpen(true);
                }}
                className={`${simple ? 'hidden' : 'md:hidden'} min-h-[44px] min-w-[44px] flex items-center justify-center bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:hover:bg-emerald-800 dark:text-emerald-200 rounded-xl transition-all active:scale-95 shrink-0 cursor-pointer`}
                aria-label={lang === 'bn' ? 'মেনু খুলুন' : 'Open Menu'}
              >
                <Menu className="w-5 h-5" />
              </button>
              {simple && (
                <button
                  type="button"
                  onClick={() => setActiveTab(HOME_TAB)}
                  aria-label={lang === 'bn' ? 'হোম' : 'Home'}
                  className="flex items-center gap-2 min-h-[44px] min-w-0 cursor-pointer"
                >
                  <span className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                    <Leaf className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="hidden min-[400px]:inline text-base font-bold text-emerald-950 dark:text-white truncate">
                    {lang === 'bn' ? 'কৃষি সেবা' : 'Agri-Tools'}
                  </span>
                </button>
              )}
            </div>


            {/* Right: Universal Location Chip, Theme Toggle, Language Toggle & Actions */}
            <div className="flex items-center space-x-1 sm:space-x-2">
              
              {/* Universal Location Chip with 1-Click Switcher */}
              <Tooltip content={lang === 'bn' ? 'উপজেলা বা জেলা পরিবর্তন করুন' : 'Click to change District / Upazila'}>
                <button
                  type="button"
                  onClick={() => setIsRegionModalOpen(true)}
                  className="flex items-center space-x-1 sm:space-x-1.5 min-h-[44px] bg-emerald-50/90 hover:bg-emerald-100 text-emerald-900 border border-emerald-200/70 dark:bg-emerald-950/80 dark:hover:bg-emerald-900/80 dark:text-emerald-200 dark:border-emerald-800/60 px-2 py-1.5 sm:px-2.5 rounded-xl transition-all active:scale-95 shadow-2xs group shrink-0 cursor-pointer"
                >
                  <span className="relative flex h-2 w-2">
                    {globalLocation ? (
                      <>
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600"></span>
                      </>
                    ) : (
                      <>
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                      </>
                    )}
                  </span>
                  <MapPin className={`w-3.5 h-3.5 shrink-0 ${globalLocation ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`} />
                  <span className="text-[11px] sm:text-xs font-black truncate max-w-[70px] sm:max-w-[160px]">
                    {isLocNameLoading && !place ? (
                      <span className="opacity-60">{lang === 'bn' ? 'খোঁজা হচ্ছে...' : 'Locating...'}</span>
                    ) : (
                      locationName || (lang === 'bn' ? 'অবস্থান নির্বাচন' : 'Set Location')
                    )}
                  </span>
                  <ChevronDown className="w-3 h-3 text-emerald-600/70 dark:text-emerald-400/70 shrink-0" />
                </button>
              </Tooltip>

              {/* Quick Light/Dark Mode Switcher */}
              {!simple && (
              <button 
                type="button"
                onClick={toggleTheme} 
                className="flex items-center space-x-1 min-h-[44px] font-black text-[11px] sm:text-xs bg-gray-100/90 hover:bg-gray-200 text-gray-800 dark:bg-emerald-950/80 dark:hover:bg-emerald-900/80 dark:text-emerald-200 px-2 sm:px-2.5 rounded-xl border border-gray-200 dark:border-emerald-800/60 transition-all active:scale-95 shrink-0 cursor-pointer"
                title={theme === 'light' ? t.darkMode : t.lightMode}
                // Accessible name must contain the visible label ("Dark"/"Light") to satisfy
                // WCAG 2.5.3 Label in Name.
                aria-label={`${t.themeToggle} (${lang === 'bn' ? (theme === 'light' ? 'ডার্ক' : 'লাইট') : (theme === 'light' ? 'Dark' : 'Light')})`}
              >
                {theme === 'light' ? (
                  <>
                    <Moon className="w-3.5 h-3.5 text-slate-700 dark:text-emerald-300" aria-hidden="true" />
                    <span className="hidden md:inline">{lang === 'bn' ? 'ডার্ক' : 'Dark'}</span>
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    <span className="hidden md:inline">{lang === 'bn' ? 'লাইট' : 'Light'}</span>
                  </>
                )}
              </button>
              )}

              {/* Language Switcher Pill */}
              <button 
                type="button"
                onClick={toggleLanguage} 
                className="flex items-center space-x-1 min-h-[44px] font-black text-[11px] sm:text-xs bg-gray-100/90 hover:bg-gray-200 text-gray-800 dark:bg-emerald-950/80 dark:hover:bg-emerald-900/80 dark:text-emerald-200 px-2 sm:px-2.5 rounded-xl border border-gray-200 dark:border-emerald-800/60 transition-all active:scale-95 shrink-0 cursor-pointer"
                title="Toggle Language"
              >
                <Globe className="w-3.5 h-3.5 text-gray-500 dark:text-emerald-400" aria-hidden="true" />
                <span>{lang === 'en' ? 'বাংলা' : 'EN'}</span>
              </button>

              {/* Install PWA Button for Android / Desktop / iOS */}
              {!simple && <PWAInstallButton lang={lang} />}

              {/* Profile or Sign-in Quick Pill */}
              {user ? (
                <button
                  onClick={() => setActiveTab('profile')}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 sm:p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 border border-gray-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900/80 dark:border-emerald-800/60 transition-all shrink-0 cursor-pointer"
                  title="Profile"
                >
                  <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-black text-[11px] flex items-center justify-center">
                    {user.displayName?.charAt(0) || (isGuest ? (lang === 'bn' ? 'অ' : 'G') : 'U')}
                  </div>
                </button>
              ) : (
                <button
                  onClick={() => setIsAuthModalOpen(true)}
                  aria-label={t.signIn}
                  title={t.signIn}
                  className="inline-flex items-center min-h-[44px] space-x-1 sm:space-x-1.5 text-xs font-black bg-emerald-700 hover:bg-emerald-800 text-white px-2 py-1.5 sm:px-3 rounded-xl transition-all shadow-xs active:scale-95 shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.signIn}</span>
                </button>
              )}
            </div>
          </header>

          {/* ================= SCROLLABLE MAIN CONTENT ================= */}
          <main className={`flex-1 min-w-0 p-3 sm:p-4 md:p-6 overflow-y-auto overflow-x-hidden custom-scrollbar w-full relative bg-[#F7F8F6] dark:bg-[#090d16] ${simple ? 'pb-28' : 'pb-28 md:pb-6'} transition-colors duration-200`}>
            
            {/* FinTech Ambient Mesh Glow & Texture Grid */}
            <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
              {/* Subtle Ambient Mesh Glows */}
              <div className="absolute -top-32 -left-32 w-96 h-96 bg-emerald-500/10 dark:bg-emerald-500/15 rounded-full blur-[130px] pointer-events-none" />
              <div className="absolute top-1/3 -right-32 w-96 h-96 bg-indigo-500/5 dark:bg-teal-500/10 rounded-full blur-[140px] pointer-events-none" />
              <div className="absolute -bottom-32 left-1/3 w-96 h-96 bg-emerald-500/5 dark:bg-emerald-600/10 rounded-full blur-[130px] pointer-events-none" />

              <div 
                className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full opacity-[0.025] dark:opacity-[0.04] pointer-events-none" 
                style={{ backgroundImage: 'radial-gradient(#10b981 0.8px, transparent 0.8px)', backgroundSize: '24px 24px' }}
              />
            </div>

            <div className="relative z-10 min-h-full flex flex-col w-full max-w-7xl mx-auto">
              {/* Mobile expert-availability strip, pinned to the top of the home
                  tab. The human layer must be visible BEFORE any AI diagnosis —
                  not only in the post-diagnosis CTA. Desktop skips it because
                  the quick-action bar above already carries the expert button.
                  Honest wording: claims "live now" only when the count says so. */}
              {!simple && activeTab === 'agri-copilot' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('expert-hub')}
                  className="md:hidden relative z-10 mb-3 w-full flex items-center gap-3 rounded-2xl border-2 border-emerald-500/70 bg-gradient-to-r from-emerald-700 via-emerald-600 to-green-600 text-white px-3.5 py-2.5 shadow-lg shadow-emerald-900/20 active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <HeartHandshake className="w-5 h-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black tracking-tight">
                      {expertOnlineCount != null && expertOnlineCount > 0
                        ? (lang === 'bn' ? 'মানুষ বিশেষজ্ঞ এখনই উপলব্ধ — ফ্রি পাইলট' : 'Human experts are live now — free pilot')
                        : (lang === 'bn' ? 'মানুষ বিশেষজ্ঞ সহায়তা — ফ্রি পাইলট' : 'Human expert support — free pilot')}
                    </span>
                    <span className="block text-[11px] font-bold text-emerald-100/90 truncate">
                      {expertOnlineCount != null && expertOnlineCount > 0
                        ? (lang === 'bn'
                            ? `এখন ${toBn(expertOnlineCount)} জন অনুরোধ নিচ্ছেন • জরুরি হলে ফোন করুন ১৬১২৩`
                            : `${expertOnlineCount} accepting requests now • if urgent, call 16123`)
                        : (lang === 'bn'
                            ? 'কৃষি বিশেষজ্ঞের সাহায্য চান • জরুরি হলে ফোন করুন ১৬১২৩'
                            : 'Ask an agriculture expert • if urgent, call 16123')}
                    </span>
                  </span>
                  {expertOnlineCount != null && expertOnlineCount > 0 && (
                    <span className="relative flex h-3 w-3 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime-300 opacity-75" />
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-lime-300" />
                    </span>
                  )}
                  <span className="hidden sm:inline-flex items-center min-h-[40px] px-3.5 rounded-xl bg-white text-emerald-800 text-xs font-black shrink-0">
                    {lang === 'bn' ? 'এখনই কথা বলুন' : 'Talk now'}
                  </span>
                  <ChevronRight className="w-4 h-4 sm:hidden shrink-0" />
                </button>
              )}
              {/* Simplified First Experience Quick Action Bar.
                  It wraps instead of scrolling sideways: on a ~800px
                  window the four chips do not fit on one line, and a
                  horizontal scroll left the last one clipped with no
                  visible way to reach it. */}
              <div className={`mb-3 sm:mb-4 ${simple ? 'hidden' : 'hidden md:flex'} flex-wrap items-center justify-between gap-2 py-0.5 shrink-0`}>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    onClick={() => setActiveTab('agri-copilot')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs ${
                      activeTab === 'agri-copilot'
                        ? 'bg-emerald-700 text-white shadow-emerald-900/20'
                        : 'bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-200/80 dark:border-stone-800'
                    }`}
                  >
                    <Sprout className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{lang === 'bn' ? 'ফসল জিজ্ঞাসা' : 'Ask about my crop'}</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('weather-advisory')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs ${
                      activeTab === 'weather-advisory'
                        ? 'bg-emerald-700 text-white shadow-emerald-900/20'
                        : 'bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-200/80 dark:border-stone-800'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5 text-sky-500" />
                    <span>{lang === 'bn' ? 'আবহাওয়া দেখুন' : 'Check weather'}</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('farmer-dossier')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs ${
                      activeTab === 'farmer-dossier'
                        ? 'bg-emerald-700 text-white shadow-emerald-900/20'
                        : 'bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-200/80 dark:border-stone-800'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
                    <span>{lang === 'bn' ? 'খামার রেকর্ড' : 'My farm record'}</span>
                  </button>

                  {/* Human expert support — always one visible click away.
                      Emerald on purpose: it must read as a live service, not
                      another tool. Shows the honest live count only when known. */}
                  <button
                    onClick={() => setActiveTab('expert-hub')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs ${
                      activeTab === 'expert-hub'
                        ? 'bg-emerald-700 text-white shadow-emerald-900/20'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700 border border-emerald-500 shadow-emerald-900/10'
                    }`}
                  >
                    <HeartHandshake className="w-3.5 h-3.5 text-white" />
                    <span>{lang === 'bn' ? 'বিশেষজ্ঞ সহায়তা' : 'Expert help'}</span>
                    {unreadExpertCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-red-600 shadow-xs">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-red-500" />
                        </span>
                        {lang === 'bn' ? `${toBn(unreadExpertCount)} নতুন` : `${unreadExpertCount} new`}
                      </span>
                    ) : expertOnlineCount != null && expertOnlineCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-black">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-200 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-200" />
                        </span>
                        {lang === 'bn' ? `${toBn(expertOnlineCount)} জন` : `${expertOnlineCount}`}
                      </span>
                    )}
                  </button>
                </div>

                <button
                  onClick={() => setIsMobileMenuOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white bg-white/70 dark:bg-stone-900/70 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200/60 dark:border-stone-800 transition-colors shrink-0 cursor-pointer"
                >
                  <Grid className="w-3.5 h-3.5 text-stone-400" />
                  <span>{lang === 'bn' ? 'আরও সেবা...' : 'More tools...'}</span>
                </button>
              </div>

              {/* The tab panels are kept alive across tab switches. This wrapper
                  deliberately has no changing key: remounting it used to
                  destroy the active tab's whole subtree, which threw away a
                  paid AI answer, tore down every Firestore listener and
                  remounted the live video copilot on every bottom-nav tap.
                  The enter animation now lives on each panel (see TabPanel),
                  so it still plays on every switch. */}
              <div className="flex-1 flex flex-col">
                  <Suspense fallback={
                    <div className="flex-1 flex flex-col items-center justify-center p-20 text-emerald-700/60">
                      <Loader2 className="w-10 h-10 animate-spin mb-3 text-emerald-600" />
                      <div className="font-display font-black text-xs uppercase tracking-widest text-emerald-950">
                        {lang === 'bn' ? 'টুল প্রস্তুত করা হচ্ছে...' : 'Loading Tool Module...'}
                      </div>
                    </div>
                  }>
                    <TabPanel id="home" active={activeTab === 'home'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                        <HomeToday
                          lang={lang}
                          onNavigate={(tab) => handleNavigateTab(tab)}
                          onOpenCropDoctor={(mode) => {
                            setAgriCopilotMode(mode);
                            handleNavigateTab('agri-copilot');
                          }}
                          onOpenAllServices={() => {
                            setSelectedPillarFilter('all');
                            setIsMobileMenuOpen(true);
                          }}
                          onSetArea={() => setIsRegionModalOpen(true)}
                          locationName={locationName}
                          unreadExpertCount={unreadExpertCount}
                          onAsk={askFromHome}
                          onRequestExpert={openExpertRequest}
                        />
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="assistant" active={activeTab === 'assistant'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('assistant') && (
                        <AssistantScreen
                          lang={lang}
                          active={activeTab === 'assistant'}
                          initialQuestion={assistantInitialQuestion}
                          onConsumedInitial={() => setAssistantInitialQuestion(null)}
                          onOpenTab={(tab, payload) => handleNavigateTab(tab, payload)}
                          onOpenExpertRequest={openExpertRequest}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="agri-copilot" active={activeTab === 'agri-copilot'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('agri-copilot') && (
                        <AgriCopilot 
                          lang={lang} 
                          globalLocation={globalLocation}
                          setGlobalLocation={setGlobalLocation}
                          persistedImages={agriImages}
                          setPersistedImages={setAgriImages}
                          persistedDiagnosis={agriDiagnosis}
                          setPersistedDiagnosis={setAgriDiagnosis}
                          persistedChatMessages={agriChatMessages}
                          setPersistedChatMessages={keepAgriChatMessages}
                          persistedAudioUrl={agriAudioUrl}
                          setPersistedAudioUrl={setAgriAudioUrl}
                          persistedCropStage={agriCropStage}
                          setPersistedCropStage={setAgriCropStage}
                          persistedCrop={agriCrop}
                          setPersistedCrop={setAgriCrop}
                          persistedAnalysisType={agriAnalysisType}
                          setPersistedAnalysisType={setAgriAnalysisType}
                          persistedCopilotMode={agriCopilotMode}
                          setPersistedCopilotMode={setAgriCopilotMode}
                          onNavigateTab={handleNavigateTab}
                          onlineExpertCount={expertOnlineCount}
                          onRequestExpert={openExpertRequest}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="expert-hub" active={activeTab === 'expert-hub'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('expert-hub') && (
                        <ExpertHub
                          lang={lang}
                          requestSeed={expertRequestSeed}
                          onClearRequestSeed={() => setExpertRequestSeed(null)}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="weather-advisory" active={activeTab === 'weather-advisory'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {!globalLocation && areaNeeded}
                      {visitedTabs.has('weather-advisory') && globalLocation && (
                        <WeatherAdvisory 
                          lang={lang} 
                          globalLocation={globalLocation}
                          setGlobalLocation={setGlobalLocation}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="krishi-profit" active={activeTab === 'krishi-profit'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('krishi-profit') && (
                        <KrishiProfitCalculator 
                          lang={lang} 
                          initialCrop={profitCrop}
                          onCropSelect={setProfitCrop}
                          onNavigateTab={handleNavigateTab}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="climate-resilience" active={activeTab === 'climate-resilience'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('climate-resilience') && (
                        <ClimateResilienceGuide 
                          lang={lang} 
                          onNavigateTab={handleNavigateTab}
                          globalLocation={globalLocation}
                          onSetLocation={() => setIsRegionModalOpen(true)}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="crop-health" active={activeTab === 'crop-health'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {!globalLocation && areaNeeded}
                      {visitedTabs.has('crop-health') && globalLocation && (
                        <SatelliteHealth 
                          lang={lang} 
                          globalLocation={globalLocation}
                          setGlobalLocation={setGlobalLocation}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="smart-grade" active={activeTab === 'smart-grade'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('smart-grade') && <SmartGrade lang={lang} />}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="smart-planting" active={activeTab === 'smart-planting'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {!globalLocation && areaNeeded}
                      {visitedTabs.has('smart-planting') && globalLocation && (
                        <SmartPlanting 
                          lang={lang} 
                          globalLocation={globalLocation}
                          setGlobalLocation={setGlobalLocation}
                          onNavigateTab={handleNavigateTab}
                          onSetArea={() => setIsRegionModalOpen(true)}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="market-connect" active={activeTab === 'market-connect'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('market-connect') && (
                        <MarketConnect 
                          lang={lang} 
                          persistedInsights={marketInsights}
                          setPersistedInsights={setMarketInsights}
                          persistedProduce={marketProduce}
                          setPersistedProduce={setMarketProduce}
                          onNavigateTab={handleNavigateTab}
                          globalLocation={globalLocation}
                          setGlobalLocation={setGlobalLocation}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="community-radar" active={activeTab === 'community-radar'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('community-radar') && <CommunityRadar lang={lang} onSetArea={() => setIsRegionModalOpen(true)} />}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="gov-schemes" active={activeTab === 'gov-schemes'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('gov-schemes') && <GovSchemes lang={lang} globalLocation={globalLocation} />}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="user-guide" active={activeTab === 'user-guide'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('user-guide') && <UserGuide lang={lang} />}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="farmer-dossier" active={activeTab === 'farmer-dossier'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('farmer-dossier') && (
                        <FarmerDossier lang={lang} onNavigateToTab={handleNavigateTab} active={activeTab === 'farmer-dossier'} />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="profile" active={activeTab === 'profile'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {visitedTabs.has('profile') && (
                        <Profile
                          lang={lang}
                          onUpgrade={() => setIsPricingOpen(true)}
                          onNavigateToTab={handleNavigateTab}
                          active={activeTab === 'profile'}
                        />
                      )}
                      </ErrorBoundary>
                    </TabPanel>
                    <TabPanel id="admin-dashboard" active={activeTab === 'admin-dashboard'}>
                      <ErrorBoundary {...tabErrorBoundaryProps}>
                      {/* AdminDashboard shows its own "access restricted" page to everyone else. */}
                      {visitedTabs.has('admin-dashboard') && <AdminDashboard lang={lang} />}
                      </ErrorBoundary>
                    </TabPanel>
                  </Suspense>
              </div>
            </div>
          </main>

          {/* In-app browser warning: camera/mic are blocked inside Messenger/Facebook webviews */}
          <InAppBrowserBanner lang={lang} />

          {/* ================= SLEEK MOBILE BOTTOM ACTION BAR ================= */}
          <MobileBottomNav 
            mode={mode}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            lang={lang}
            onlineExpertCount={expertOnlineCount}
            unreadExpertCount={unreadExpertCount}
            onOpenAllTools={() => {
              setSelectedPillarFilter('all');
              setIsMobileMenuOpen(true);
            }}
            onSelectPillar={(pillar) => {
              setSelectedPillarFilter(pillar);
              setIsMobileMenuOpen(true);
            }}
          />
        </div>

        {/* ================= MODALS ================= */}
        {/* Universal Region / District Selector */}
        {isRegionModalOpen && (
          <Suspense fallback={null}>
            <RegionModal
              isOpen={isRegionModalOpen}
              onClose={() => setIsRegionModalOpen(false)}
              lang={lang}
              globalLocation={globalLocation}
              setGlobalLocation={setGlobalLocation}
              currentLocationName={locationName}
              onPlaceChosen={setPlace}
            />
          </Suspense>
        )}

        {/* Pricing Modal */}
        <PricingModal 
          isOpen={isPricingOpen} 
          onClose={() => setIsPricingOpen(false)} 
          lang={lang} 
          onOpenAuth={() => setIsAuthModalOpen(true)}
        />

        {/* Legal Modal */}
        <LegalModal
          isOpen={isLegalOpen}
          onClose={() => setIsLegalOpen(false)}
          lang={lang}
        />

        {/* Auth Modal */}
        <AuthModal 
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          lang={lang}
        />

        {/* Global Offline Mode Status Indicator */}
        <OfflineIndicator lang={lang} />
      </div>
    </>
  );
}
