import React from 'react';
import { Cpu, Sparkles } from 'lucide-react';
import { Language } from '../utils/translations';

interface Props {
  activeModel: 'weathernext3' | 'standard';
  onModelChange: (model: 'weathernext3' | 'standard') => void;
  lang: Language;
}

/** Which forecast to show. It does not compare the two: only one is loaded at a time. */
export default function DualModelComparison({
  activeModel,
  onModelChange,
  lang
}: Props) {
  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-3 sm:p-4 shadow-xs">
      {/* Segmented Control Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-600 dark:text-cyan-400 rounded-lg">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm sm:text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
              <span>{lang === 'bn' ? 'আবহাওয়া মডেল ইঞ্জিন নির্বাচন' : 'Meteorological Engine'}</span>
              <span className="text-sm text-cyan-600 dark:text-cyan-400 font-mono font-normal">
                {activeModel === 'weathernext3' ? '(AgroCast AI)' : '(ECMWF/GFS Ensemble)'}
              </span>
            </h4>
          </div>
        </div>

        {/* Toggle Switcher Buttons */}
        <div className="flex items-center bg-stone-100 dark:bg-stone-800 p-1 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onModelChange('weathernext3')}
            className={`flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg text-sm font-bold transition-all cursor-pointer ${
              activeModel === 'weathernext3'
                ? 'bg-cyan-500 text-white shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AgroCast AI</span>
          </button>

          <button
            type="button"
            onClick={() => onModelChange('standard')}
            className={`flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg text-sm font-bold transition-all cursor-pointer ${
              activeModel === 'standard'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <span>ECMWF/GFS</span>
          </button>
        </div>
      </div>
    </div>
  );
}
