import React, { useState } from 'react';
import { 
  Sparkles, Loader2, CheckCircle2, AlertTriangle, 
  Droplet, Sprout, ShieldAlert, Copy, Check, ArrowRight, Activity 
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Language } from '../utils/translations';
import { ParcelSummary } from '../utils/satelliteNdviEngine';
import { generateSatelliteAgronomicAdvice } from '../services/ai';
import toast from 'react-hot-toast';

interface Props {
  parcel: ParcelSummary;
  cropStage: string;
  lang: Language;
}

export default function GeminiSatelliteAdvisor({ parcel, cropStage, lang }: Props) {
  const [loading, setLoading] = useState(false);
  const [advisoryText, setAdvisoryText] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleRunAnalysis = async () => {
    setLoading(true);
    setAdvisoryText(null);
    setIsFallback(false);
    try {
      const result = await generateSatelliteAgronomicAdvice(parcel, cropStage, lang);
      setAdvisoryText(result.text);
      setIsFallback(result.isFallback);
    } catch (err: any) {
      console.warn("Satellite AI Advisor Notice:", err?.message || err);
      const isEn = lang === 'en';
      const fallback = isEn
        ? `### Satellite Canopy Assessment (NDVI ${parcel.meanNdvi})
- **Canopy Biomass**: ${parcel.vigorLabelEn} (Chlorophyll index ~${parcel.chlorophyllIndex} mg/m²).
- **Irrigation Status**: ${parcel.moistureLabelEn} (NDMI ${parcel.meanNdmi}).
- **Nitrogen Recommendation**: Crop in **${cropStage}** stage. Maintain balanced N-P-K dosage; avoid excess Urea if moisture stress is detected.
- **Climate Hazard Alert**: Watch for fungal sporulation during high relative humidity or morning fog.`
        : `### স্যাটেলাইট ক্যানোপি মূল্যায়ন (NDVI ${parcel.meanNdvi})
- **উদ্ভিদের জৈবভর**: ${parcel.vigorLabelBn} (ক্লোরোফিল ইনডেক্স ~${parcel.chlorophyllIndex} মি.গ্রা./বর্গমি.)।
- **সেচ ও আর্দ্রতা পরিস্থিতি**: ${parcel.moistureLabelBn} (NDMI ${parcel.meanNdmi})।
- **ইউরিয়া ও পুষ্টি ব্যবস্থাপনা**: ফসল বর্তমানে **${cropStage}** পর্যায়ে রয়েছে। জমিতে পরিমিত ইউরিয়া প্রয়োগ করুন; আর্দ্রতার ঘাটতি থাকলে সেচের আগে সার প্রয়োগ এড়িয়ে চলুন।
- **জলবায়ু ও বালাই সতর্কতা**: ঘন কুয়াশা ও স্যাঁতসেঁতে আবহাওয়ায় ছত্রাকজনিত রোগ নজরদারিতে রাখুন।`;
      setAdvisoryText(fallback);
      setIsFallback(true);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!advisoryText) return;
    navigator.clipboard.writeText(advisoryText);
    setCopied(true);
    toast.success(lang === 'bn' ? 'পরামর্শ কপি করা হয়েছে' : 'Advisory copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-stone-100 dark:border-stone-800">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100">
                {lang === 'bn' ? 'জেমিনি স্যাটেলাইট এগ্রোনোমিস্ট মূল্যায়ন' : 'Gemini Satellite Agro-Intelligence'}
              </h3>
              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono font-bold">
                gemini-3.5-flash-lite · Free Tier
              </span>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              {lang === 'bn' 
                ? 'স্পেকট্রাল এনডিভিআই ও আর্দ্রতা মান বিশ্লেষণ করে তাৎক্ষণিক মাঠ পর্যায়ের সেচ ও সার ব্যবস্থাপনার পরামর্শ' 
                : 'Empirical agronomic diagnosis from satellite vegetation vigor & canopy water index'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunAnalysis}
          disabled={loading}
          className="px-3.5 py-2 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 min-h-[40px] cursor-pointer shrink-0"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{lang === 'bn' ? 'বিশ্লেষণ চলছে...' : 'Analyzing...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
              <span>{lang === 'bn' ? 'এআই মাঠ মূল্যায়ন করুন' : 'Run Field AI Diagnostic'}</span>
            </>
          )}
        </button>
      </div>

      {/* Instant Metric Badges (Zero-Pill Minimalist) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
        <div className="p-3 bg-stone-50/70 dark:bg-stone-800/60 rounded-xl border border-stone-200/60 dark:border-stone-700">
          <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider block">
            {lang === 'bn' ? 'এনডিভিআই সূচক' : 'NDVI Vigor'}
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
              {parcel.meanNdvi}
            </span>
            <span className="text-[11px] text-stone-400">/ 1.0</span>
          </div>
          <span className="text-[10px] text-stone-600 dark:text-stone-300 line-clamp-1 mt-0.5">
            {lang === 'bn' ? parcel.vigorLabelBn : parcel.vigorLabelEn}
          </span>
        </div>

        <div className="p-3 bg-stone-50/70 dark:bg-stone-800/60 rounded-xl border border-stone-200/60 dark:border-stone-700">
          <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider block">
            {lang === 'bn' ? 'ক্যানোপি আর্দ্রতা (NDMI)' : 'Canopy Moisture'}
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-lg font-bold font-mono text-sky-700 dark:text-sky-400">
              {parcel.meanNdmi}
            </span>
            <span className="text-[11px] text-stone-400">index</span>
          </div>
          <span className="text-[10px] text-stone-600 dark:text-stone-300 line-clamp-1 mt-0.5">
            {lang === 'bn' ? parcel.moistureLabelBn : parcel.moistureLabelEn}
          </span>
        </div>

        <div className="p-3 bg-stone-50/70 dark:bg-stone-800/60 rounded-xl border border-stone-200/60 dark:border-stone-700">
          <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider block">
            {lang === 'bn' ? 'ক্লোরোফিল ঘনত্ব' : 'Chlorophyll'}
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-lg font-bold font-mono text-stone-900 dark:text-stone-100">
              {parcel.chlorophyllIndex}
            </span>
            <span className="text-[10px] text-stone-400 font-mono">mg/m²</span>
          </div>
          <span className="text-[10px] text-stone-600 dark:text-stone-300 line-clamp-1 mt-0.5">
            {lang === 'bn' ? 'ক্যানোপি সক্রিয়তা' : 'Photosynthetic activity'}
          </span>
        </div>

        <div className="p-3 bg-stone-50/70 dark:bg-stone-800/60 rounded-xl border border-stone-200/60 dark:border-stone-700">
          <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider block">
            {lang === 'bn' ? 'ফসলের পর্যায়' : 'Phenology'}
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-sm font-bold capitalize text-stone-800 dark:text-stone-200">
              {cropStage.replace('_', ' ')}
            </span>
          </div>
          <span className="text-[10px] text-stone-500 mt-0.5 block">
            {lang === 'bn' ? 'ইনপুট ক্যালিব্রেশন' : 'Input calibrated'}
          </span>
        </div>
      </div>

      {/* Advisory Output Display */}
      {advisoryText ? (
        <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/80 border border-stone-200/80 dark:border-stone-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200/60 dark:border-stone-700">
            <div className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-stone-200">
              {isFallback ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>{lang === 'bn' ? 'এআই মাঠ পরিদর্শন রিপোর্ট' : 'AI Crop Agronomic Prescription'}</span>
              <span className="text-[10px] font-mono font-normal text-stone-500 dark:text-stone-400">
                · {isFallback
                  ? (lang === 'bn' ? 'স্থানীয় এগ্রো-মডেল (জেমিনি কী সীমিত)' : 'Local Agro-Model Fallback (Gemini API unavailable)')
                  : (lang === 'bn' ? 'লাইভ জেমিনি এআই' : 'Live Gemini AI')}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 text-xs flex items-center gap-1 cursor-pointer transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (lang === 'bn' ? 'কপি হয়েছে' : 'Copied') : (lang === 'bn' ? 'কপি' : 'Copy')}</span>
            </button>
          </div>

          <div className="markdown-body text-xs sm:text-sm text-stone-800 dark:text-stone-200 leading-relaxed prose prose-stone dark:prose-invert max-w-none prose-headings:font-bold prose-headings:text-xs sm:prose-headings:text-sm prose-p:my-1.5">
            <ReactMarkdown>{advisoryText}</ReactMarkdown>
          </div>
        </div>
      ) : (
        <div className="p-3.5 bg-stone-50/60 dark:bg-stone-800/40 rounded-xl border border-dashed border-stone-200 dark:border-stone-700/80 flex items-center gap-2.5 text-xs text-stone-500">
          <Activity className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            {lang === 'bn' 
              ? 'উপরের "এআই মাঠ মূল্যায়ন করুন" বাটনে ক্লিক করে স্যাটেলাইট ডেটাভিত্তিক তাৎক্ষণিক সেচ ও পুষ্টি প্রেসক্রিপশন তৈরি করুন।' 
              : 'Click "Run Field AI Diagnostic" to generate a tailored agronomic prescription based on current satellite vigor.'}
          </span>
        </div>
      )}
    </div>
  );
}
