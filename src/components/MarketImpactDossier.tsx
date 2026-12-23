import React, { useState } from 'react';
import { 
  Users, AlertTriangle, ShieldCheck, Trophy, Printer, ChevronRight, 
  ExternalLink, Sparkles, Check, X, Minus, Globe, Landmark, MapPin, 
  Briefcase, TrendingUp, Layers, Zap, ArrowUpRight, Search, FileText
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Language } from '../utils/translations';
import { 
  MARKET_PERSONAS, 
  BANGLADESH_AGRI_MACRO_METRICS, 
  MarketPersona, 
  PainPoint 
} from '../data/marketPersonas';
import { 
  COMPETITOR_PROFILES, 
  FEATURE_DIMENSIONS, 
  CompetitorProfile, 
  CompetitorTier,
  FeatureSupportLevel
} from '../data/competitiveLandscape';

interface MarketImpactDossierProps {
  lang: Language;
  onNavigateTab?: (tab: any) => void;
}

type SectionKey = 'personas' | 'pain-points' | 'competitors' | 'executive-brief';

export default function MarketImpactDossier({ lang, onNavigateTab }: MarketImpactDossierProps) {
  const [activeSection, setActiveSection] = useState<SectionKey>('personas');
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(MARKET_PERSONAS[0].id);
  const [competitorTierFilter, setCompetitorTierFilter] = useState<CompetitorTier | 'all'>('all');
  const [expandedCompetitorId, setExpandedCompetitorId] = useState<string | null>('agri-copilot');

  const isBn = lang === 'bn';
  const selectedPersona = MARKET_PERSONAS.find(p => p.id === selectedPersonaId) || MARKET_PERSONAS[0];

  const filteredCompetitors = competitorTierFilter === 'all'
    ? COMPETITOR_PROFILES
    : COMPETITOR_PROFILES.filter(c => c.tier === competitorTierFilter || c.id === 'agri-copilot');

  const handlePrint = () => {
    window.print();
  };

  const renderSupportIcon = (level: FeatureSupportLevel) => {
    switch (level) {
      case 'full':
        return (
          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium text-xs">
            <Check className="w-3.5 h-3.5" />
            <span>{isBn ? 'সম্পূর্ণ' : 'Full'}</span>
          </span>
        );
      case 'partial':
        return (
          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium text-xs">
            <Minus className="w-3.5 h-3.5" />
            <span>{isBn ? 'আংশিক' : 'Partial'}</span>
          </span>
        );
      case 'absent':
        return (
          <span className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500 text-xs">
            <X className="w-3.5 h-3.5" />
            <span>{isBn ? 'নেই' : 'None'}</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-8 pb-16 print:p-0 print:space-y-4">
      {/* ================= TOP STRATEGIC HEADER ================= */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-slate-100 dark:border-slate-800/80 pb-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-2">
              <span>{isBn ? 'স্ট্র্যাটেজিক অডিয়েন্স ও মার্কেট ডসিয়ার' : 'Strategic Audience & Market Dossier'}</span>
              <span aria-hidden="true">·</span>
              <span>{isBn ? 'বাংলাদেশ প্রেক্ষাপট ও বৈশ্বিক বেঞ্চমার্ক' : 'Bangladesh Context & Global Benchmarks'}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isBn 
                ? 'টার্গেট অডিয়েন্স, সিস্টেমিক সংকট ও প্রতিযোগী প্ল্যাটফর্ম বিশ্লেষণ' 
                : 'Target Audience, Systemic Pain Points & Competitive Matrix'}
            </h1>
            <p className="mt-2 text-sm md:text-base text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
              {isBn
                ? 'বাংলাদেশের ১৬.৫ মিলিয়ন খামারি পরিবারের বাস্তব সমস্যা, মধ্যস্বত্বভোগীর শোষণ, ভুল রোগ নিদানের চক্র এবং দেশীয় ও আন্তর্জাতিক এগ্রিটেক প্ল্যাটফর্মের সাথে এগ্রি-কোপাইলটের তুলনামূলক রূপরেখা।'
                : 'A forensic analysis of Bangladesh’s 16.5M farm households, structural value chain vulnerabilities, pesticide misdiagnosis, and how Agri-Copilot positions against domestic and global agritech.'}
            </p>
          </div>

          <div className="flex items-center gap-3 self-start md:self-center">
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors print:hidden"
              title={isBn ? 'প্রিন্ট বা পিডিএফ সেভ করুন' : 'Print or Save as PDF'}
            >
              <Printer className="w-4 h-4" />
              <span>{isBn ? 'ডকুমেন্ট প্রিন্ট / পিডিএফ' : 'Print / Save PDF'}</span>
            </button>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('agri-copilot')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-sm print:hidden"
              >
                <span>{isBn ? 'লাইভ ডাক্তার খুলুন' : 'Launch Live Doctor'}</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Macro Agricultural Vital Signs */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 pt-6">
          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'মোট কৃষক পরিবার' : 'Farm Households'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.totalFarmHouseholdsBn : BANGLADESH_AGRI_MACRO_METRICS.totalFarmHouseholds}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'বিবিএস কৃষি শুমারি' : 'BBS Agri Census'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'জাতীয় কর্মসংস্থান' : 'Labor Force Share'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.laborForceShareBn : BANGLADESH_AGRI_MACRO_METRICS.laborForceShare}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'দেশের বৃহত্তম নিয়োগকারী' : 'Largest national employer'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'জিডিপিতে অবদান' : 'GDP Contribution'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.gdpContributionBn : BANGLADESH_AGRI_MACRO_METRICS.gdpContribution}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'খাদ্য নিরাপত্তা ভিত্তি' : 'National food security'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'ভৌগোলিক কভারেজ' : 'District Reach'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.districtsCoveredBn : BANGLADESH_AGRI_MACRO_METRICS.districtsCovered}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'সকল কৃষি পরিবেশ অঞ্চল' : 'All 30 AEZ Zones'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'মধ্যস্বত্বভোগীর মার্জিন' : 'Middlemen Margin'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.middlemenMarginTakeBn : BANGLADESH_AGRI_MACRO_METRICS.middlemenMarginTake}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'খামারির লাভ থেকে কর্তন' : 'Extracted from farmgate'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase text-slate-400 dark:text-slate-500 font-mono">
              {isBn ? 'ভুল কীটনাশকে অপব্যয়' : 'Pesticide Misspend'}
            </div>
            <div className="text-lg md:text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
              {isBn ? BANGLADESH_AGRI_MACRO_METRICS.pesticideExpenseWasteBn : BANGLADESH_AGRI_MACRO_METRICS.pesticideExpenseWaste}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'ভুল নিদানের আর্থিক ক্ষতি' : 'Wasted on wrong sprays'}
            </div>
          </div>
        </div>
      </div>

      {/* ================= NAVIGATION TABS (SEGMENTED CONTROL) ================= */}
      <div className="flex items-center gap-2 p-1.5 bg-slate-100 dark:bg-slate-800/80 rounded-xl overflow-x-auto print:hidden">
        <button
          onClick={() => setActiveSection('personas')}
          className={`flex items-center gap-2 px-4 py-2 text-xs md:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'personas'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{isBn ? '১. টার্গেট স্টেকহোল্ডার (৫ পারসোনা)' : '1. Target Stakeholders (5 Personas)'}</span>
        </button>

        <button
          onClick={() => setActiveSection('pain-points')}
          className={`flex items-center gap-2 px-4 py-2 text-xs md:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'pain-points'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>{isBn ? '২. সিস্টেমিক সংকট ও সমাধান ম্যাট্রিক্স' : '2. Systemic Pain Points & Solutions'}</span>
        </button>

        <button
          onClick={() => setActiveSection('competitors')}
          className={`flex items-center gap-2 px-4 py-2 text-xs md:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'competitors'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Trophy className="w-4 h-4" />
          <span>{isBn ? '৩. প্রতিযোগী প্ল্যাটফর্ম ও গ্লোবাল বেঞ্চমার্ক' : '3. Competitive Matrix & Benchmarks'}</span>
        </button>

        <button
          onClick={() => setActiveSection('executive-brief')}
          className={`flex items-center gap-2 px-4 py-2 text-xs md:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'executive-brief'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>{isBn ? '৪. এক্সেকিউটিভ স্ট্র্যাটেজিক সামারি' : '4. Executive Strategic Summary'}</span>
        </button>
      </div>

      {/* ================= SECTION 1: 5 ECOSYSTEM PERSONAS ================= */}
      {activeSection === 'personas' && (
        <div className="space-y-6">
          {/* Persona Selection Rail */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {MARKET_PERSONAS.map(p => {
              const isSelected = p.id === selectedPersonaId;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPersonaId(p.id)}
                  className={`text-left p-4 rounded-xl border transition-all ${
                    isSelected
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-500 dark:border-emerald-500/80 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-mono font-medium text-slate-500 dark:text-slate-400">
                    {p.shareOfAgriBase} {isBn ? 'অংশীদারিত্ব' : 'of base'}
                  </div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">
                    {isBn ? p.roleBn : p.roleEn}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-1">
                    {isBn ? p.badgeBn : p.badgeEn}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Deep Persona Canvas */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 space-y-8">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 border-b border-slate-100 dark:border-slate-800 pb-6">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">
                  <span>{isBn ? selectedPersona.badgeBn : selectedPersona.badgeEn}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedPersona.shareOfAgriBase} {isBn ? 'স্টেকহোল্ডার' : 'share'}</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {isBn ? selectedPersona.roleBn : selectedPersona.roleEn}
                </h2>
                <p className="mt-2 text-slate-600 dark:text-slate-300 max-w-3xl text-sm leading-relaxed">
                  {isBn ? selectedPersona.demographicSummaryBn : selectedPersona.demographicSummaryEn}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs font-mono bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 min-w-[260px]">
                <div>
                  <div className="text-slate-400 uppercase">{isBn ? 'জমির গড় আকার' : 'Avg Farm Size'}</div>
                  <div className="font-bold text-slate-900 dark:text-white mt-1">
                    {isBn ? selectedPersona.avgHoldingSizeBn : selectedPersona.avgHoldingSizeEn}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 uppercase">{isBn ? 'ডিজিটাল প্রস্তুতি' : 'Digital Readiness'}</div>
                  <div className="font-bold text-slate-900 dark:text-white mt-1">
                    {isBn ? selectedPersona.digitalReadinessBn : selectedPersona.digitalReadiness}
                  </div>
                </div>
                <div className="col-span-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="text-slate-400 uppercase">{isBn ? 'প্রধান অঞ্চল' : 'Key Locations'}</div>
                  <div className="text-slate-700 dark:text-slate-300 font-sans text-xs mt-0.5">
                    {isBn ? selectedPersona.primaryLocationsBn : selectedPersona.primaryLocationsEn}
                  </div>
                </div>
              </div>
            </div>

            {/* Current Workaround & The Pain Points */}
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>{isBn ? 'বর্তমান কাজের সীমাবদ্ধতা ও প্রধান সংকট' : 'Current Workaround & Primary Pain Points'}</span>
              </h3>
              
              <div className="p-4 bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl text-xs md:text-sm text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-amber-800 dark:text-amber-400">
                  {isBn ? 'বিদ্যমান প্রথাগত প্রক্রিয়া: ' : 'Traditional Workaround: '}
                </span>
                {isBn ? selectedPersona.currentWorkaroundBn : selectedPersona.currentWorkaroundEn}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {selectedPersona.corePainPoints.map(pain => (
                  <div 
                    key={pain.id}
                    className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-semibold text-rose-600 dark:text-rose-400 uppercase">
                        {isBn ? 'সিস্টেমিক সংকট' : 'Systemic Bottleneck'}
                      </span>
                      <span className="text-slate-400 uppercase">
                        {pain.severity}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white text-sm">
                      {isBn ? pain.titleBn : pain.titleEn}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {isBn ? pain.descriptionBn : pain.descriptionEn}
                    </p>
                    <div className="text-xs font-mono text-slate-700 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                      <span className="text-rose-600 font-bold">💸</span>
                      <span className="font-medium">{isBn ? pain.economicTollBn : pain.economicTollEn}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* How Agri-Copilot Solves It */}
            <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>{isBn ? 'এগ্রি-কোপাইলটের সুনির্দিষ্ট ইঞ্জিনিয়ারিং সমাধান' : 'How Agri-Copilot Solves It'}</span>
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {selectedPersona.solutions.map(sol => (
                  <div 
                    key={sol.featureId}
                    className="p-5 rounded-xl border border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/10 space-y-2.5"
                  >
                    <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {isBn ? sol.featureNameBn : sol.featureNameEn}
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn ? sol.howItSolvesBn : sol.howItSolvesEn}
                    </p>
                    <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 pt-2 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{isBn ? sol.quantifiedImpactBn : sol.quantifiedImpactEn}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Authentic Ground Case Vignette */}
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-400 uppercase">
                <span>{isBn ? 'মাঠ পর্যায়ের বাস্তব অভিজ্ঞতা' : 'Ground Field Vignette'}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedPersona.caseStudy.personaName}</span>
                <span aria-hidden="true">·</span>
                <span>{isBn ? selectedPersona.caseStudy.locationBn : selectedPersona.caseStudy.locationEn}</span>
              </div>
              <blockquote className="text-sm italic font-serif text-slate-800 dark:text-slate-200 leading-relaxed">
                {isBn ? selectedPersona.caseStudy.quoteBn : selectedPersona.caseStudy.quoteEn}
              </blockquote>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {isBn ? selectedPersona.caseStudy.storyBn : selectedPersona.caseStudy.storyEn}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================= SECTION 2: SYSTEMIC PAIN POINT MATRIX ================= */}
      {activeSection === 'pain-points' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 space-y-6">
            <div>
              <div className="text-xs font-mono uppercase text-slate-400 mb-1">
                {isBn ? 'কৃষি মূল্য শৃঙ্খলের সংকট' : 'Systemic Value Chain Failures'}
              </div>
              <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white">
                {isBn ? 'পাঁচটি প্রধান কাঠামোগত সমস্যা ও আর্থিক ক্ষতি' : 'The Five Existential Crises in Bangladesh Agriculture'}
              </h2>
              <p className="text-xs md:text-sm text-slate-600 dark:text-slate-300 mt-2 max-w-3xl leading-relaxed">
                {isBn
                  ? 'কীভাবে শতাব্দীপ্রাচীন অসচ্ছতা, অপ্রয়োজনীয় রাসায়নিক ব্যবহার ও তথ্যের অভাব খামারির সম্ভাব্য লাভের সিংহভাগ কেড়ে নিচ্ছে এবং এগ্রি-কোপাইলটের অ্যালগরিদম কীভাবে তা প্রতিহত করে।'
                  : 'How century-old market friction, chemical over-prescription, and information asymmetry wipe out smallholder margins, and the specific technological antidotes built into Agri-Copilot.'}
              </p>
            </div>

            <div className="space-y-4">
              {/* Crisis 1 */}
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 flex items-center justify-center font-mono font-bold text-xs">
                      01
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {isBn ? 'রাসায়নিক কীটনাশকের ফাঁদ ও ভুল নিদান' : 'The "Pesticide Trap" & Misdiagnosis Crisis'}
                    </h3>
                  </div>
                  <div className="text-xs font-mono text-rose-600 dark:text-rose-400 font-semibold">
                    {isBn ? '২৫-৩৫% উৎপাদন খরচ নষ্ট' : '25-35% of Seasonal Budget Wasted'}
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'সংকট' : 'The Problem'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'খামারিরা রোগের লক্ষণ না বুঝে স্থানীয় কীটনাশক ডিলারের দোকানে যান। ডিলারের মূল লক্ষ্য থাকে বেশি লাভজনক বিষ বিক্রি করা, ফলে ভুল রাসায়নিক ছিটানো হয়।'
                        : 'Illiterate farmers rely on commission-motivated chemical retailers who push broad-spectrum fungicides and pesticides regardless of the true biological cause.'}
                    </p>
                  </div>
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'আর্থিক ও স্বাস্থ্য ক্ষতি' : 'Toll on Farmer'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'বিঘায় ৩,৫০০-৬,০০০ টাকার বিষ কেনা সম্পূর্ণ জলে যায়, জমি অম্লীয় হয়ে উর্বরতা হারায় এবং ক্ষতিকর পোকা দ্রুত কীটনাশক প্রতিরোধী হয়ে ওঠে।'
                        : 'Burns BDT 3,500 – 6,000 per bigha, acidifies topsoil, breeds pesticide-resistant super-pests, and exposes sprayers to chronic health hazards.'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                    <div className="font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase mb-1">{isBn ? 'এগ্রি-কোপাইলটের সমাধান' : 'Agri-Copilot Remedy'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'লাইভ ক্যামেরা দিয়ে জেমিনি ৪ লাইভ মডেল তাৎক্ষণিক রোগ চিনে ফেলে এবং বাংলাদেশ কৃষি গবেষণা কাউন্সিলের অনুমোদিত সঠিক ডোজ বাংলায় বলে দেয়।'
                        : 'Gemini 4 Live Video Doctor performs instant sub-second visual triage, delivering independent, brand-neutral prescriptions with exact dilution ratios.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Crisis 2 */}
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center font-mono font-bold text-xs">
                      02
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {isBn ? 'বাজার দরের গোপনীয়তা ও ফড়িয়াদের শোষণ' : 'Opaque Mandi Pricing & Intermediary Exploitation'}
                    </h3>
                  </div>
                  <div className="text-xs font-mono text-amber-600 dark:text-amber-400 font-semibold">
                    {isBn ? '৪০-৬০% ন্যায্য মুনাফা হাতছাড়া' : '40-60% Farmgate Margin Captured'}
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'সংকট' : 'The Problem'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'মাঠের কৃষক জানেন না ঢাকায় বেগুন বা টমেটো কত টাকায় বিক্রি হচ্ছে। ফড়িয়ারা ভুয়া দরপতনের কথা বলে নামমাত্র মূল্যে ফসল কিনে নেয়।'
                        : 'Farmers suffer complete price opacity. Middlemen (Farias/Aratdars) exploit this informational vacuum to enforce distressed farmgate sales.'}
                    </p>
                  </div>
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'আর্থিক ক্ষতি' : 'Toll on Farmer'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'বাজারে ৮০ টাকা কেজির সবজি খামারি বিক্রি করেন ২৫ টাকায়। সমস্ত পরিশ্রমের ফসল খামারির বদলে মধ্যস্বত্বভোগীর পকেটে চলে যায়।'
                        : 'Consumers pay BDT 80/kg while the farmer receives BDT 25/kg, keeping farming families in perpetual seasonal debt cycles.'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                    <div className="font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase mb-1">{isBn ? 'এগ্রি-কোপাইলটের সমাধান' : 'Agri-Copilot Remedy'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'সরকারি কৃষি বিপণন অধিদপ্তরের লাইভ বুলেটিন ও রিয়েল-টাইম ওয়েব সার্চের মাধ্যমে দেশের ৬৪ জেলার বাজার দর তাৎক্ষণিক খামারির স্ক্রিনে দেখা যায়।'
                        : 'Live Web-Grounded Mandi Ticker pulls official daily DAM rates and real-time wholesale search results, arming the grower with unshakeable bargaining power.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Crisis 3 */}
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 flex items-center justify-center font-mono font-bold text-xs">
                      03
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {isBn ? 'জলবায়ুর অনিশ্চয়তা ও উপজেলা পর্যায়ের পূর্বাভাসের অভাব' : 'Microclimate Shocks & Unseasonal Rain Losses'}
                    </h3>
                  </div>
                  <div className="text-xs font-mono text-sky-600 dark:text-sky-400 font-semibold">
                    {isBn ? 'মৌসুমে কোটি কোটি টাকার পাকা ফসল বিনাশ' : 'Catastrophic Harvest Losses'}
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'সংকট' : 'The Problem'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'হাওরে পাহাড়ি ঢল, বরেন্দ্রে তীব্র খরা বা উপকূলের লোনা পানি। সাধারণ টিভি পূর্বাভাস উপজেলা বা ইউনিয়ন পর্যায়ের সুনির্দিষ্ট বিপদের সংকেত দেয় না।'
                        : 'Broad weather alerts fail to predict localized convective thunderstorms, flash floods in Haor basins, or coastal salinity surges in Khulna.'}
                    </p>
                  </div>
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'ক্ষতি' : 'Toll on Farmer'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'কাটার মাত্র ২ দিন আগে পুরো ধানক্ষেত তলিয়ে যায় বা শিলাবৃষ্টিতে সবজির ফুল ঝরে গিয়ে সম্পূর্ণ বিনিয়োগ নষ্ট হয়।'
                        : 'Ripe paddy and sensitive winter vegetables are destroyed 48 hours prior to harvest, wiping out an entire season of capital.'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                    <div className="font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase mb-1">{isBn ? 'এগ্রি-কোপাইলটের সমাধান' : 'Agri-Copilot Remedy'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'ওপেন-মেটিও ও গুগল ওয়েদার রাডার দিয়ে হাইপার-লোকাল বৃষ্টিপাতের সম্ভাবনা এবং কখন ফসল কাটতে হবে তার সুনির্দিষ্ট ট্রাফিক লাইট অ্যালার্ট দেয়।'
                        : 'Hyper-local weather radar, precipitation risk curves, and the Farm Action Traffic Light clearly instruct: "Harvest Now" or "Delay Irrigation".'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Crisis 4 */}
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 flex items-center justify-center font-mono font-bold text-xs">
                      04
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {isBn ? 'ফসলের মান নির্ধারণে চোখ দিয়ে অনুমানের বিরোধ' : 'Subjective Quality Grading & Discounting'}
                    </h3>
                  </div>
                  <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                    {isBn ? '১০-২০% অন্যায্য দাম কর্তন' : '10-20% Value Discount'}
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'সংকট' : 'The Problem'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'ফসল ভালো হলেও বায়াররা নিজেদের সুবিধামতো "মান খারাপ" বলে দাম কেটে রাখে। খামারির কোনো প্রমাণপত্র থাকে না।'
                        : 'Produce is inspected manually by traders who arbitrarily claim "Grade C quality" to enforce price cuts ("Karat").'}
                    </p>
                  </div>
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'ক্ষতি' : 'Toll on Farmer'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'প্রিমিয়াম মানের আলু বা আম বিক্রি করলেও গড়পড়তা দাম পেতে বাধ্য হতে হয়। বড় সুপারশপে বিক্রির সুযোগ থাকে না।'
                        : 'Farmers miss out on institutional premiums at supermarkets (Shwapno) or export packaging houses due to lack of certification.'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                    <div className="font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase mb-1">{isBn ? 'এগ্রি-কোপাইলটের সমাধান' : 'Agri-Copilot Remedy'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'স্মার্ট গ্রেড এআই ক্যামেরা দিয়ে কয়েক সেকেন্ডে ফলের আকার, দাগহীনতা ও পরিপক্বতা পরিমাপ করে ডিজিটাল মান সনদ জারি করা হয়।'
                        : 'Smart Grade Computer Vision audits crates on size uniformity and blemish ratio, generating an objective digital certificate.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Crisis 5 */}
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-teal-100 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400 flex items-center justify-center font-mono font-bold text-xs">
                      05
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {isBn ? 'ডিজিটাল প্রযুক্তির ভাষা ও জটিল টেক্সটের বাধা' : 'The Literacy & Dialect Digital Divide'}
                    </h3>
                  </div>
                  <div className="text-xs font-mono text-teal-600 dark:text-teal-400 font-semibold">
                    {isBn ? '৮০%+ প্রান্তিক খামারি ডিজিটাল অ্যাপ থেকে বঞ্চিত' : '80%+ Farmers Excluded from Apps'}
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'সংকট' : 'The Problem'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'বিদ্যমান বেশিরভাগ সরকারি বা বেসরকারি অ্যাপ ইংরেজি বা কঠিন প্রাতিষ্ঠানিক বাংলায় লেখা। টাইপ করতে না পারায় সাধারণ কৃষক তা ব্যবহার করতে পারেন না।'
                        : 'Most agritech apps require typing and reading long technical documents, alienating farmers who rely exclusively on verbal communication.'}
                    </p>
                  </div>
                  <div>
                    <div className="font-mono text-slate-400 uppercase mb-1">{isBn ? 'ক্ষতি' : 'Toll on Farmer'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'স্মার্টফোন থাকলেও কৃষক শুধুমাত্র ইউটিউব বিনোদনেই সীমাবদ্ধ থাকেন; উৎপাদনশীল কোনো ডিজিটাল সুবিধা পৌঁছায় না।'
                        : 'Millions of 4G smartphones remain passive entertainment screens rather than productive income-enhancing tools.'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                    <div className="font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase mb-1">{isBn ? 'এগ্রি-কোপাইলটের সমাধান' : 'Agri-Copilot Remedy'}</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {isBn
                        ? 'ক্যামেরা চালু করে স্বাভাবিক আঞ্চলিক বাংলায় কথা বললেই চলে। কোনো টাইপিং বা পড়ার দরকার নেই; এআই সরাসরি মুখে কথা বলে উত্তর দেয়।'
                        : 'Native voice-to-voice interaction in regional Bengali dialects. The farmer simply speaks and shows the camera; zero typing is required.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SECTION 3: COMPETITIVE MATRIX ================= */}
      {activeSection === 'competitors' && (
        <div className="space-y-6">
          {/* Header & Filter Controls */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-mono uppercase text-slate-400 mb-1">
                  {isBn ? 'প্রতিযোগী প্ল্যাটফর্ম বিশ্লেষণ' : 'Comparative Agritech Intelligence'}
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white">
                  {isBn 
                    ? 'দেশীয়, দক্ষিণ এশীয় ও বৈশ্বিক প্ল্যাটফর্মের সাথে তুলনা' 
                    : 'Agri-Copilot vs Domestic, South Asian & Global Solutions'}
                </h2>
                <p className="text-xs md:text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-3xl">
                  {isBn
                    ? 'প্ল্যান্টিক্স, দেহাত, আইফারমার ও সরকারি সার্ভিসের সাথে এগ্রি-কোপাইলটের ফিচার ও কার্যকারিতার নিরপেক্ষ তুলনা।'
                    : 'A granular feature audit comparing Agri-Copilot against Plantix, DeHaat, iFarmer, and state portals.'}
                </p>
              </div>

              {/* Tier Filter Buttons */}
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                <button
                  onClick={() => setCompetitorTierFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    competitorTierFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isBn ? 'সব প্ল্যাটফর্ম' : 'All Platforms'}
                </button>
                <button
                  onClick={() => setCompetitorTierFilter('bangladesh')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    competitorTierFilter === 'bangladesh'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isBn ? 'বাংলাদেশ' : 'Bangladesh'}
                </button>
                <button
                  onClick={() => setCompetitorTierFilter('south-asia')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    competitorTierFilter === 'south-asia'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isBn ? 'দক্ষিণ এশিয়া' : 'South Asia'}
                </button>
                <button
                  onClick={() => setCompetitorTierFilter('global')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    competitorTierFilter === 'global'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isBn ? 'বৈশ্বিক' : 'Global'}
                </button>
              </div>
            </div>

            {/* Feature Comparison Table */}
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                    <th className="p-3.5 font-mono uppercase text-slate-500 dark:text-slate-400 min-w-[200px]">
                      {isBn ? 'প্রধান প্রযুক্তিগত সক্ষমতা' : 'Core Technology Capability'}
                    </th>
                    {filteredCompetitors.map(c => (
                      <th 
                        key={c.id} 
                        className={`p-3.5 font-bold whitespace-nowrap min-w-[140px] ${
                          c.id === 'agri-copilot'
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-x border-emerald-200 dark:border-emerald-800'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {isBn ? c.nameBn : c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {FEATURE_DIMENSIONS.map(dim => (
                    <tr key={dim.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="p-3.5 font-medium text-slate-800 dark:text-slate-200">
                        <div>{isBn ? dim.labelBn : dim.labelEn}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 max-w-xs">
                          {isBn ? dim.descriptionBn : dim.descriptionEn}
                        </div>
                      </td>
                      {filteredCompetitors.map(c => {
                        const level = c.scores[dim.id];
                        const isApp = c.id === 'agri-copilot';
                        return (
                          <td 
                            key={c.id}
                            className={`p-3.5 ${
                              isApp 
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-x border-emerald-200/60 dark:border-emerald-800/40 font-semibold' 
                                : ''
                            }`}
                          >
                            {renderSupportIcon(level)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Deep Competitor Teardown Cards */}
          <div className="space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {isBn ? 'প্রতিযোগীদের বিশদ বিশ্লেষণ ও এগ্রি-কোপাইলটের সুবিধা' : 'Granular Competitor Teardown & Defensive Moats'}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredCompetitors.map(c => {
                const isExpanded = expandedCompetitorId === c.id;
                const isApp = c.id === 'agri-copilot';
                return (
                  <div 
                    key={c.id}
                    className={`rounded-2xl border transition-all ${
                      isApp
                        ? 'bg-emerald-50/20 dark:bg-emerald-950/10 border-emerald-500/80 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div 
                      className="p-5 cursor-pointer flex items-start justify-between gap-4"
                      onClick={() => setExpandedCompetitorId(isExpanded ? null : c.id)}
                    >
                      <div>
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-400 mb-1">
                          <span>{isBn ? c.tierLabelBn : c.tierLabelEn}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.headquarters}</span>
                          <span aria-hidden="true">·</span>
                          <span>{isBn ? `প্রতিষ্ঠা: ${c.foundedYear}` : `Est. ${c.foundedYear}`}</span>
                        </div>
                        <h4 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{isBn ? c.nameBn : c.name}</span>
                          {isApp && (
                            <span className="text-[10px] uppercase font-mono px-2 py-0.5 bg-emerald-600 text-white rounded">
                              {isBn ? 'আমাদের অ্যাপ' : 'Our Platform'}
                            </span>
                          )}
                        </h4>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {isBn ? c.primaryBusinessModelBn : c.primaryBusinessModelEn}
                        </div>
                      </div>

                      <div className="text-slate-400 mt-1">
                        <ChevronRight className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-4 text-xs">
                        {/* Strengths */}
                        <div>
                          <div className="font-mono text-emerald-700 dark:text-emerald-400 uppercase font-semibold mb-1.5 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBn ? 'মূল শক্তি ও অর্জন' : 'Key Core Strengths'}</span>
                          </div>
                          <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc list-inside">
                            {(isBn ? c.coreStrengthsBn : c.coreStrengthsEn).map((str, idx) => (
                              <li key={idx} className="leading-relaxed">{str}</li>
                            ))}
                          </ul>
                        </div>

                        {/* Critical Limitations */}
                        {!isApp && (
                          <div>
                            <div className="font-mono text-rose-700 dark:text-rose-400 uppercase font-semibold mb-1.5 flex items-center gap-1.5">
                              <X className="w-3.5 h-3.5" />
                              <span>{isBn ? 'সীমাবদ্ধতা (এগ্রি-কোপাইলটের তুলনায়)' : 'Critical Shortcomings vs Agri-Copilot'}</span>
                            </div>
                            <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc list-inside">
                              {(isBn ? c.criticalLimitationsBn : c.criticalLimitationsEn).map((lim, idx) => (
                                <li key={idx} className="leading-relaxed">{lim}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Defensive Moat */}
                        <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                          <div className="font-mono text-slate-500 dark:text-slate-400 uppercase font-semibold mb-1">
                            {isBn ? 'এগ্রি-কোপাইলটের কৌশলগত শ্রেষ্ঠত্ব' : 'Agri-Copilot Defensive Moat'}
                          </div>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                            {isBn ? c.agriCopilotMoatBn : c.agriCopilotMoatEn}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= SECTION 4: EXECUTIVE STRATEGIC BRIEF ================= */}
      {activeSection === 'executive-brief' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-10 space-y-8 print:border-none print:shadow-none">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
            <div className="text-xs font-mono uppercase text-slate-500 dark:text-slate-400">
              {isBn ? 'নীতি ও বিনিয়োগ সারসংক্ষেপ' : 'Policy & Investment Executive Dossier'}
            </div>
            <h2 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white mt-1">
              {isBn ? 'এগ্রি-কোপাইলট: বাংলাদেশের কৃষির জন্য জেনারেটিভ এআই বিপ্লব' : 'Agri-Copilot: Generative AI for Agricultural Sovereignty in Bangladesh'}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono flex items-center gap-2">
              <span>{isBn ? 'প্রকাশকাল: ২০২৬' : 'Published: 2026'}</span>
              <span aria-hidden="true">·</span>
              <span>{isBn ? 'অধ্যায়: কৌশলগত অডিয়েন্স ও মার্কেট ডসিয়ার' : 'Strategic Market Intelligence'}</span>
            </div>
          </div>

          {/* Section 1: The Core Thesis */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? '১. মূল প্রতিপাদ্য ও ভিশন' : '1. Executive Thesis'}
            </h3>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isBn
                ? 'বাংলাদেশের কৃষি ১৬.৫ মিলিয়ন ক্ষুদ্র খামারির ঘামে টিকে থাকলেও কাঠামোগত তথ্য গোপনীয়তা ও অসাধু কীটনাশক ডিলারদের ওপর নির্ভরতার কারণে প্রতি মৌসুমে হাজার কোটি টাকার অপচয়ের শিকার হচ্ছে। বিদ্যমান বৈশ্বিক অ্যাপগুলো (যেমন জার্মানির প্ল্যান্টিক্স বা আমেরিকার ক্লাইমেট ফিল্ডভিউ) বাংলাদেশের জটিল সামাজিক ও উপভাষাগত বাস্তবতায় খাপ খায় না—তারা হয় স্থির ছবি আপলোডের ওপর নির্ভরশীল অথবা চড়া মূল্যের ট্র্যাক্টর সেন্সর চায়।'
                : 'Bangladesh’s agricultural backbone of 16.5M smallholders is crippled by information opacity and predatory pesticide retail reliance. Existing global tools (Plantix, Climate FieldView) fail in the local context—they are either restricted to static single-shot photo guessing or engineered for expensive industrial tractor IoT setups completely foreign to 1-acre Asian farms.'}
            </p>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isBn
                ? 'এগ্রি-কোপাইলট এই শূন্যতা পূরণ করেছে বিশ্বের প্রথম রিয়েল-টাইম মাল্টিমোডাল লাইভ ভিডিও ডাক্তারের মাধ্যমে। ক্যামেরা চালু করলেই জেমিনি ৩.৮ লাইভ এক্সটেন্ডেড থিংকিং মডেল বাংলায় কথা বলে রোগ চিনে ফেলে, সরকারি গবেষণার আলোকে নিরপেক্ষ প্রেসক্রিপশন দেয় এবং দেশের ৬৪ জেলার লাইভ পাইকারি দর খামারির হাতে এনে দেয়।'
                : 'Agri-Copilot solves this with the world’s first real-time multimodal Live Video Doctor. By pointing a camera and speaking natural Bengali, farmers receive sub-second clinical triage, vendor-neutral prescriptions backed by BARI/BRRI standards, and live wholesale market rates across all 64 districts.'}
            </p>
          </div>

          {/* Section 2: Quantified Impact Blueprint */}
          <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? '২. পরিমাপযোগ্য অর্থনৈতিক প্রভাব (প্রতি একরে)' : '2. Quantified Economic Impact (Per Acre Annual Basis)'}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="text-xs font-mono text-slate-400 uppercase">{isBn ? 'কীটনাশক অপচয় রোধ' : 'Pesticide Savings'}</div>
                <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {isBn ? '৳ ৪,৫০০ - ৭,০০০' : 'BDT 4,500 – 7,000'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn ? 'ভুল ও অপ্রয়োজনীয় স্প্রে কেনা বন্ধ' : 'Eliminating ineffective spray purchases'}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="text-xs font-mono text-slate-400 uppercase">{isBn ? 'ন্যায্য দর নিশ্চিতকরণ' : 'Fair Price Discovery'}</div>
                <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {isBn ? '+ ২৫% থেকে ৩৫%' : '+25% to +35%'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn ? 'ফড়িয়ার শোষণমুক্ত বিক্রয় মূল্য' : 'Higher realized farmgate gross revenue'}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="text-xs font-mono text-slate-400 uppercase">{isBn ? 'পচন ও চালান বাতিল রোধ' : 'Waste & Dispute Reduction'}</div>
                <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {isBn ? '৮৫% কম বিরোধ' : '85% Fewer Disputes'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn ? 'স্মার্ট গ্রেড ডিজিটাল সনদের সুবিধা' : 'Smart Grade objective digital quality proof'}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Strategic Call to Action */}
          <div className="pt-6 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 print:hidden">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isBn 
                ? 'এই নথিটি নীতি নির্ধারক, কৃষিবিদ ও বিনিয়োগকারী অংশীদারদের জন্য উন্মুক্ত।' 
                : 'This dossier serves agricultural policymakers, agronomists, and agribusiness partners.'}
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handlePrint}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors flex items-center gap-2"
              >
                <Printer className="w-4 h-4" />
                <span>{isBn ? 'পিডিএফ ফরম্যাটে সংরক্ষণ' : 'Save PDF Executive Brief'}</span>
              </button>
              {onNavigateTab && (
                <button
                  onClick={() => onNavigateTab('agri-copilot')}
                  className="px-5 py-2.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-sm"
                >
                  {isBn ? 'সরাসরি এআই ডাক্তার চালান' : 'Run Live Crop Doctor'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
