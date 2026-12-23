import React, { useState } from 'react';
import { Search, Loader2, Globe, ExternalLink, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { executeGroundedAgriSearch, getCuratedGroundedFallback } from '../services/ai';
import { Language } from '../utils/translations';

interface PresetQuery {
  labelBn: string;
  labelEn: string;
  query: string;
}

interface GroundedAgriSearchProps {
  topic: 'mandi_prices' | 'pest_outbreak' | 'fertilizer_notices';
  lang: Language;
  title: string;
  subtitle: string;
  placeholder: string;
  presetQueries: PresetQuery[];
  defaultQuery?: string;
  accentColor?: 'emerald' | 'rose' | 'amber';
}

export default function GroundedAgriSearch({
  topic,
  lang,
  title,
  subtitle,
  placeholder,
  presetQueries,
  defaultQuery = '',
  accentColor = 'emerald'
}: GroundedAgriSearchProps) {
  const [queryInput, setQueryInput] = useState(defaultQuery);
  const [isLoading, setIsLoading] = useState(false);
  const [resultText, setResultText] = useState<string | null>(null);
  const [groundingChunks, setGroundingChunks] = useState<Array<{ web?: { uri?: string; title?: string } }>>([]);
  const [searchQueries, setSearchQueries] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (searchTerm?: string) => {
    const q = (searchTerm ?? queryInput).trim();
    if (!q) return;

    setIsLoading(true);
    setError(null);
    setResultText(null);
    setGroundingChunks([]);
    setSearchQueries([]);

    try {
      const response = await executeGroundedAgriSearch(topic, q, lang);
      setResultText(response.text);
      if (response.groundingChunks && response.groundingChunks.length > 0) {
        setGroundingChunks(response.groundingChunks);
      }
      if (response.webSearchQueries && response.webSearchQueries.length > 0) {
        setSearchQueries(response.webSearchQueries);
      }
    } catch (err: any) {
      console.warn('Grounded search notice:', err?.message || err);
      try {
        const fallback = getCuratedGroundedFallback(topic, q, lang);
        setResultText(fallback.text);
        setGroundingChunks(fallback.groundingChunks || []);
        setSearchQueries(fallback.webSearchQueries || []);
      } catch {
        setError(
          lang === 'bn'
            ? 'তথ্য সংগ্রহ করা সম্ভব হয়নি। কিছু সময় পর আবার চেষ্টা করুন।'
            : 'Could not fetch live search results. Please try again shortly.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const getAccentClasses = () => {
    switch (accentColor) {
      case 'rose':
        return {
          bgBadge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900',
          btnBg: 'bg-rose-600 hover:bg-rose-700 text-white',
          iconColor: 'text-rose-600 dark:text-rose-400',
          borderHighlight: 'focus:border-rose-500'
        };
      case 'amber':
        return {
          bgBadge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900',
          btnBg: 'bg-amber-600 hover:bg-amber-700 text-white',
          iconColor: 'text-amber-600 dark:text-amber-400',
          borderHighlight: 'focus:border-amber-500'
        };
      case 'emerald':
      default:
        return {
          bgBadge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
          btnBg: 'bg-emerald-600 hover:bg-emerald-700 text-white',
          iconColor: 'text-emerald-600 dark:text-emerald-400',
          borderHighlight: 'focus:border-emerald-500'
        };
    }
  };

  const accents = getAccentClasses();

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-stone-100 dark:border-stone-800">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 rounded-xl bg-stone-100 dark:bg-stone-800 shrink-0">
            <Globe className={`w-4 h-4 ${accents.iconColor}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100">
                {title}
              </h3>
              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${accents.bgBadge}`}>
                <Sparkles className="w-2.5 h-2.5" />
                <span>Google Search Grounded</span>
              </span>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="space-y-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={placeholder}
              className={`w-full bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 rounded-xl pl-9 pr-3 py-2.5 text-xs sm:text-sm text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none ${accents.borderHighlight} transition-colors min-h-[44px]`}
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || !queryInput.trim()}
            className={`${accents.btnBg} px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px] cursor-pointer`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'bn' ? 'অনুসন্ধান...' : 'Searching...'}</span>
              </>
            ) : (
              <>
                <Search className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সার্চ করুন' : 'Search Web'}</span>
              </>
            )}
          </button>
        </form>

        {/* Preset Quick Chips */}
        {presetQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-stone-400 mr-1">
              {lang === 'bn' ? 'দ্রুত প্রশ্ন:' : 'Suggested:'}
            </span>
            {presetQueries.map((preset, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setQueryInput(preset.query);
                  handleSearch(preset.query);
                }}
                className="px-2.5 py-1 text-[11px] rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700/60 transition-colors cursor-pointer"
              >
                {lang === 'bn' ? preset.labelBn : preset.labelEn}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Error state */}
      {error && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Result Section */}
      {resultText && (
        <div className="mt-4 p-4 rounded-xl bg-stone-50/80 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-stone-200/60 dark:border-stone-700">
            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800 dark:text-stone-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{lang === 'bn' ? 'লাইভ ইন্টারনেট তথ্য' : 'Live Grounded Intelligence'}</span>
            </div>
            {searchQueries.length > 0 && (
              <span className="text-[11px] text-stone-500 font-mono">
                {searchQueries.join(' · ')}
              </span>
            )}
          </div>

          {/* Markdown Content */}
          <div className="markdown-body text-xs sm:text-sm text-stone-800 dark:text-stone-200 leading-relaxed prose prose-stone dark:prose-invert max-w-none prose-headings:font-bold prose-headings:text-xs sm:prose-headings:text-sm prose-p:my-1.5">
            <ReactMarkdown>{resultText}</ReactMarkdown>
          </div>

          {/* Web Sources & Grounding Citations */}
          {groundingChunks.length > 0 && (
            <div className="pt-3 border-t border-stone-200/60 dark:border-stone-700">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-2">
                <Globe className="w-3 h-3" />
                <span>{lang === 'bn' ? 'যাচাইকৃত ওয়েব সূত্রসমূহ' : 'Verified Web Sources'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {groundingChunks
                  .filter((c) => c.web?.uri)
                  .map((chunk, idx) => {
                    const uri = chunk.web?.uri || '#';
                    const titleText = chunk.web?.title || uri;
                    let domain = '';
                    try {
                      domain = new URL(uri).hostname.replace(/^www\./, '');
                    } catch {
                      domain = uri;
                    }
                    return (
                      <a
                        key={idx}
                        href={uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700/80 text-stone-700 dark:text-stone-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors text-xs group"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold truncate text-[11px] leading-tight">
                            {titleText}
                          </p>
                          <span className="text-[10px] text-stone-400 font-mono">
                            {domain}
                          </span>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-stone-400 group-hover:text-emerald-600 shrink-0" />
                      </a>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
