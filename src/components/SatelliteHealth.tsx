import React, { useState } from 'react';
import { AlertTriangle, CloudOff, MapPin, RefreshCw, Satellite } from 'lucide-react';
import { translations, Language } from '../utils/translations';
import { detectFieldSpot, fieldSpotFailureMessage } from '../utils/geolocation';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { noReadingText, type CropStage } from '../utils/satelliteAdvice';
import SatelliteReading from './satellite/SatelliteReading';

interface Props {
  lang: Language;
}

type View =
  | { kind: 'start' }
  | { kind: 'locating' }
  | { kind: 'reading' }
  | { kind: 'gps_failed'; error: unknown }
  | { kind: 'no_reading'; reason: unknown }
  | { kind: 'result'; ndvi: number; ndmi: number; imageDate: string | null };

/**
 * A satellite reading of the spot where the farmer is standing.
 *
 * The spot always comes from GPS at the moment of the tap. The saved area is
 * not used: every upazila in the list has its district's one map point, so a
 * reading there would show the district town. The spot is not saved either,
 * because changing the saved position clears the upazila that area warnings need.
 *
 * Only a real Sentinel-2 reading is shown. An estimate is never a reading.
 */
const SatelliteHealth: React.FC<Props> = ({ lang }) => {
  const t = translations[lang];
  const bn = lang === 'bn';
  const [view, setView] = useState<View>({ kind: 'start' });
  const [stage, setStage] = useState<CropStage | null>(null);
  const busy = view.kind === 'locating' || view.kind === 'reading';

  const takeReading = async () => {
    setView({ kind: 'locating' });
    let spot: { latitude: number; longitude: number };
    try {
      spot = await detectFieldSpot();
    } catch (error) {
      setView({ kind: 'gps_failed', error });
      return;
    }

    setView({ kind: 'reading' });
    try {
      const response = await fetchWithTimeout('/api/sentinel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: spot.latitude, lng: spot.longitude }),
        timeoutMs: 30000,
      });
      const data = await readJsonWithTimeout<any>(response, 30000);
      const real = data?.source === 'sentinel_2' && data.isEstimated === false
        && Number.isFinite(data.ndvi) && Number.isFinite(data.ndmi);
      setView(real
        ? { kind: 'result', ndvi: data.ndvi, ndmi: data.ndmi, imageDate: typeof data.imageDate === 'string' ? data.imageDate : null }
        : { kind: 'no_reading', reason: data?.reason });
    } catch (err: any) {
      console.warn('Sentinel fetch notice:', err?.message || err);
      setView({ kind: 'no_reading', reason: 'unavailable' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-5 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
        <div className="flex items-center gap-3">
          <div className="bg-stone-100 dark:bg-stone-800 p-2.5 rounded-xl shrink-0">
            <Satellite className="w-5 h-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 leading-tight">{t.cropHealth}</h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">{t.cropHealthDesc}</p>
          </div>
        </div>

        <p className="flex items-start gap-2 text-base leading-relaxed text-stone-800 dark:text-stone-200">
          <MapPin className="w-5 h-5 mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>
            {bn
              ? 'আগে জমির মাঝখানে গিয়ে দাঁড়ান, তারপর নিচের বাটনে চাপ দিন। বাড়ি বা বাজার থেকে নিলে সেই জায়গার ছবি আসবে।'
              : 'Stand in the middle of your field first, then press the button. From home or the market, you would get a picture of that place.'}
          </span>
        </p>

        <button
          type="button"
          onClick={takeReading}
          disabled={busy}
          className="w-full min-h-[56px] py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white rounded-xl font-bold text-base flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {busy
            ? <RefreshCw className="w-5 h-5 animate-spin" aria-hidden="true" />
            : <Satellite className="w-5 h-5" aria-hidden="true" />}
          <span>
            {view.kind === 'locating'
              ? (bn ? 'আপনার জায়গা খোঁজা হচ্ছে...' : 'Finding where you are...')
              : view.kind === 'reading'
                ? (bn ? 'স্যাটেলাইট ছবি আনা হচ্ছে...' : 'Getting the satellite picture...')
                : t.fetchSatelliteData}
          </span>
        </button>
      </div>

      {view.kind === 'gps_failed' && (
        <div role="alert" className="flex items-start gap-3 p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100">
          <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-base leading-relaxed">{fieldSpotFailureMessage(view.error, lang)}</p>
        </div>
      )}

      {view.kind === 'no_reading' && (
        <div role="status" className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-6 text-center space-y-2 shadow-xs">
          <CloudOff className="w-8 h-8 mx-auto text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <p className="text-base leading-relaxed text-stone-800 dark:text-stone-200">{noReadingText(view.reason)[lang]}</p>
        </div>
      )}

      {view.kind === 'result' && (
        <SatelliteReading ndvi={view.ndvi} ndmi={view.ndmi} imageDate={view.imageDate} stage={stage} onStage={setStage} lang={lang} />
      )}
    </div>
  );
};

export default SatelliteHealth;
