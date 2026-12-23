import React from 'react';
import { 
  AlertTriangle, Droplets, Flame, Bug, Snowflake, 
  MapPin, ArrowUpRight, ShieldAlert, Sparkles 
} from 'lucide-react';
import { Language } from '../utils/translations';
import { BANGLADESH_AGRI_HOTSPOTS, RegionalRiskZone } from '../data/regionalRiskZones';

interface Props {
  selectedZoneId?: string;
  onSelectZone: (zone: RegionalRiskZone) => void;
  lang: Language;
}

export default function RegionalRiskHotspots({ selectedZoneId, onSelectZone, lang }: Props) {
  const getRiskIcon = (type: RegionalRiskZone['riskType']) => {
    switch (type) {
      case 'salinity':
        return <Droplets className="w-3.5 h-3.5 text-cyan-600" />;
      case 'waterlogging':
        return <Droplets className="w-3.5 h-3.5 text-blue-600" />;
      case 'drought':
        return <Flame className="w-3.5 h-3.5 text-amber-600" />;
      case 'pest_susceptibility':
        return <Bug className="w-3.5 h-3.5 text-rose-600" />;
      case 'cold_injury':
        return <Snowflake className="w-3.5 h-3.5 text-sky-600" />;
      default:
        return <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />;
    }
  };

  const getSeverityBadgeClass = (severity: RegionalRiskZone['severityLevel']) => {
    switch (severity) {
      case 'high':
        return 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-900';
      case 'medium':
        return 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-900';
      case 'low':
      default:
        return 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-900';
    }
  };

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
            <ShieldAlert className="w-4 h-4 text-emerald-600" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100">
              {lang === 'bn' ? 'জাতীয় কৃষি ও জলবায়ু ঝুঁকি হটস্পট স্ক্যানার' : 'National Agri & Climate Risk Hotspot Radar'}
            </h4>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              {lang === 'bn' 
                ? 'কক্সবাজারসহ বাংলাদেশের প্রধান কৃষি বেল্টের সরাসরি উপগ্রহ নজরদারি' 
                : 'Satellite monitoring across Cox’s Bazar and major Bangladesh production belts'}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-mono text-stone-400 hidden sm:inline">
          {BANGLADESH_AGRI_HOTSPOTS.length} Active Zones
        </span>
      </div>

      {/* Hotspots Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 pt-1">
        {BANGLADESH_AGRI_HOTSPOTS.map((zone) => {
          const isSelected = selectedZoneId === zone.id;
          return (
            <button
              key={zone.id}
              type="button"
              onClick={() => onSelectZone(zone)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between group ${
                isSelected 
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-500 dark:border-emerald-600 shadow-xs' 
                  : 'bg-stone-50/60 dark:bg-stone-800/40 border-stone-200/80 dark:border-stone-800 hover:border-emerald-300 dark:hover:border-emerald-800 hover:bg-stone-100/70'
              }`}
            >
              <div>
                {/* Title & Pan Action */}
                <div className="flex items-start justify-between gap-1 mb-1">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-stone-900 dark:text-stone-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors line-clamp-1">
                      {lang === 'bn' ? zone.nameBn : zone.nameEn}
                    </span>
                    <span className="text-[10px] text-stone-500 font-mono">
                      {lang === 'bn' ? zone.districtBn : zone.districtEn}
                    </span>
                  </div>
                  <ArrowUpRight className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                    isSelected ? 'text-emerald-600 rotate-45' : 'text-stone-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                  }`} />
                </div>

                {/* Risk Indicator */}
                <div className="flex items-center gap-1.5 my-1.5">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${getSeverityBadgeClass(zone.severityLevel)}`}>
                    {getRiskIcon(zone.riskType)}
                    <span>{lang === 'bn' ? zone.riskLabelBn : zone.riskLabelEn}</span>
                  </span>
                </div>

                {/* Crop & Advisory Line */}
                <p className="text-[11px] text-stone-600 dark:text-stone-300 line-clamp-2 leading-relaxed">
                  {lang === 'bn' ? zone.advisorySummaryBn : zone.advisorySummaryEn}
                </p>
              </div>

              {/* Bottom Telemetry Strip */}
              <div className="mt-2.5 pt-2 border-t border-stone-200/60 dark:border-stone-700 flex items-center justify-between text-[10px] text-stone-400 font-mono">
                <span>NDVI {zone.ndviAverage}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-sans font-semibold">
                  {lang === 'bn' ? 'ম্যাপে দেখুন' : 'Pan Camera'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
