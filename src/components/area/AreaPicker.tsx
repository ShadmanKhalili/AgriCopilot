import React, { useEffect, useState } from 'react';
import { Loader2, MapPin, Navigation } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { detectUserLocation } from '../../utils/geolocation';
import { sortByName } from '../../utils/sortByName';
import ListenButton from '../ui/ListenButton';
import { areaLocation, type Spot } from '../../utils/areaPoint';
import { savedAreaIds } from '../../utils/savedArea';

export const AREA_TEXT = {
  areaTitle: { bn: 'আপনার এলাকা কোথায়?', en: 'Where is your farm?' },
  areaHint: {
    bn: 'আপনার এলাকার আবহাওয়া ও বাজারদর দেখাতে এটি লাগবে।',
    en: 'We use this to show the weather and prices for your area.',
  },
  useGps: { bn: 'আমার অবস্থান ব্যবহার করুন', en: 'Use my location' },
  gpsFailed: {
    bn: 'অবস্থান পাওয়া যায়নি। নিচে থেকে জেলা বেছে নিন।',
    en: 'Could not find your location. Please choose your district below.',
  },
  or: { bn: 'অথবা নিজে বেছে নিন', en: 'Or choose it yourself' },
  district: { bn: 'জেলা', en: 'District' },
  upazila: { bn: 'উপজেলা বা সিটি', en: 'Upazila or city' },
  chooseDistrict: { bn: 'জেলা বেছে নিন', en: 'Choose district' },
  chooseUpazila: { bn: 'এখানে চাপ দিয়ে বেছে নিন', en: 'Tap here to choose' },
  gpsKept: {
    bn: 'আপনার জিপিএস অবস্থান অনুযায়ী আবহাওয়া দেখানো হবে।',
    en: 'The weather will be for your GPS position.',
  },
};

export interface AreaResult {
  location: { latitude: number; longitude: number };
  place: { district: string; districtBn: string; upazila?: string; upazilaBn?: string };
}

interface Props {
  lang: Language;
  /** Called with the chosen area when the farmer taps the save button. */
  onSave: (result: AreaResult) => void;
  saveLabel: string;
  /** Skip / back buttons shown under the save button. */
  footer?: React.ReactNode;
  /** The current area name, shown above the picker when set. */
  currentName?: string | null;
  /** The area saved now, so an earlier GPS spot is not lost when the farmer only adds the upazila. */
  saved?: { location: Spot | null; place: { district: string; upazila?: string } | null };
}

const primaryClass =
  'w-full min-h-[60px] rounded-2xl bg-emerald-700 text-white text-xl font-bold active:scale-[0.98] transition-transform disabled:opacity-50';
const selectClass =
  'w-full min-h-[56px] rounded-2xl border-2 border-stone-300 bg-white px-4 text-lg font-bold text-stone-900 focus:border-emerald-700 focus:outline-none dark:bg-stone-900 dark:border-stone-600 dark:text-stone-100';

/**
 * The area step shared by the welcome screens and the area window: a GPS
 * button (never a guessed city when GPS fails), district and upazila lists
 * in Bangla order, and the Listen button.
 */
export default function AreaPicker({ lang, onSave, saveLabel, footer, currentName, saved }: Props) {
  const tr = (entry: { bn: string; en: string }) => entry[lang];
  const [geo, setGeo] = useState<typeof import('../../utils/geoData') | null>(null);
  const [geoFailed, setGeoFailed] = useState(false);
  const [districtId, setDistrictId] = useState('');
  const [upazilaId, setUpazilaId] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [gpsFailed, setGpsFailed] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<Spot | null>(null);

  // The district list is large, so it is fetched only when the picker opens.
  useEffect(() => {
    let cancelled = false;
    import('../../utils/geoData')
      .then((m) => {
        if (cancelled) return;
        setGeo(m);
        // The saved area is already filled in, so a farmer who only has the
        // district sees the upazila list straight away.
        const ids = savedAreaIds(m, saved);
        setDistrictId((now) => now || ids.districtId);
        setUpazilaId((now) => now || ids.upazilaId);
      })
      .catch(() => {
        if (!cancelled) setGeoFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // Only the area saved when the picker opens is filled in.
  }, []);

  const districts = geo?.geoData ?? (geoFailed ? [] : null);
  const sorted = React.useMemo(() => (districts ? sortByName(districts, lang) : null), [districts, lang]);
  const district = districts?.find((d) => d.id === districtId) || null;
  const upazilas = React.useMemo(() => (district ? sortByName(district.upazilas, lang) : []), [district, lang]);
  const upazila = district?.upazilas.find((u) => u.id === upazilaId) || null;

  const detect = async () => {
    setDetecting(true);
    setGpsFailed(false);
    try {
      // No IP-address guess here: it often names the internet provider's city,
      // not the farm. If GPS fails the farmer picks the district instead.
      const found = await detectUserLocation({ allowFallback: false, timeout: 10000 });
      if (found.isFallback || found.isWithinBangladesh === false) throw new Error('outside Bangladesh');
      const coords = { latitude: Number(found.latitude.toFixed(5)), longitude: Number(found.longitude.toFixed(5)) };
      setGpsCoords(coords);
      const { findNearestLocation } = await import('../../utils/geoData');
      setDistrictId(findNearestLocation(coords.latitude, coords.longitude, 'en').district.id);
      setUpazilaId('');
    } catch {
      setGpsFailed(true);
    } finally {
      setDetecting(false);
    }
  };

  // The farm's own GPS spot stays, also when the upazila is picked as well; an
  // area picked only by name gives the upazila's (or district's) town.
  const gpsSpot = gpsCoords ?? (geo && district && saved ? geo.savedFarmSpot(saved, district, upazila) : null);
  const location = district ? areaLocation(district, upazila, gpsSpot) : null;

  const save = () => {
    if (!district || !location) return;
    onSave({
      location,
      place: {
        district: district.name,
        districtBn: district.bn_name,
        upazila: upazila?.name,
        upazilaBn: upazila?.bn_name,
      },
    });
  };

  const name = (x: { name: string; bn_name: string }) => (lang === 'bn' ? x.bn_name : x.name);

  return (
    <div className="flex-1 flex flex-col gap-4 text-stone-900 dark:text-stone-100">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold leading-snug">{tr(AREA_TEXT.areaTitle)}</h1>
          <p className="text-base text-stone-700 dark:text-stone-300 mt-1">{tr(AREA_TEXT.areaHint)}</p>
          {currentName && (
            <p className="text-base font-bold text-emerald-800 dark:text-emerald-300 mt-1">
              {lang === 'bn' ? 'এখন: ' : 'Now: '}
              {currentName}
            </p>
          )}
        </div>
        <ListenButton text={`${tr(AREA_TEXT.areaTitle)} ${tr(AREA_TEXT.areaHint)}`} lang={lang} variant="icon" />
      </div>

      <button type="button" onClick={detect} disabled={detecting} className={`${primaryClass} flex items-center justify-center gap-3`}>
        {detecting ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> : <Navigation className="w-6 h-6" aria-hidden="true" />}
        <span>{tr(AREA_TEXT.useGps)}</span>
      </button>
      {gpsFailed && (
        <p role="alert" className="text-base font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-2xl p-3 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-700">
          {tr(AREA_TEXT.gpsFailed)}
        </p>
      )}

      <p className="text-center text-base font-bold text-stone-600 dark:text-stone-400">{tr(AREA_TEXT.or)}</p>

      <label className="block">
        <span className="block text-base font-bold mb-1">{tr(AREA_TEXT.district)}</span>
        <select
          value={districtId}
          onChange={(e) => {
            setDistrictId(e.target.value);
            setUpazilaId('');
            setGpsCoords(null);
          }}
          disabled={!sorted}
          className={selectClass}
        >
          <option value="">{sorted ? tr(AREA_TEXT.chooseDistrict) : '…'}</option>
          {sorted?.map((d) => (
            <option key={d.id} value={d.id}>{name(d)}</option>
          ))}
        </select>
      </label>

      {district && upazilas.length > 0 && (
        <label className="block">
          <span className="block text-base font-bold mb-1">{tr(AREA_TEXT.upazila)}</span>
          <select value={upazilaId} onChange={(e) => setUpazilaId(e.target.value)} className={selectClass}>
            <option value="">{tr(AREA_TEXT.chooseUpazila)}</option>
            {upazilas.map((u) => (
              <option key={u.id} value={u.id}>{name(u)}</option>
            ))}
          </select>
        </label>
      )}

      {district && (
        <p className="flex items-center gap-2 text-base font-bold text-emerald-800 dark:text-emerald-300">
          <MapPin className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            {upazila ? `${name(upazila)}, ` : ''}
            {name(district)}
          </span>
        </p>
      )}
      {gpsSpot && location === gpsSpot && (
        <p className="text-base text-stone-700 dark:text-stone-300">{tr(AREA_TEXT.gpsKept)}</p>
      )}

      <div className="mt-auto pt-4 space-y-2">
        <button type="button" onClick={save} disabled={!district} className={primaryClass}>
          {saveLabel}
        </button>
        {footer}
      </div>
    </div>
  );
}
