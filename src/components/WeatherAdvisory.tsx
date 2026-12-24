import React, { useState, useEffect, useMemo } from 'react';
import { Cloud, CloudRain, Sun, Wind, Droplets, Loader2, MapPin, Navigation, Sparkles, AlertTriangle, Thermometer, HelpCircle, Layers, TestTube, History, RefreshCcw, Satellite, Zap, ShieldAlert, ShieldCheck, ArrowUpRight, ChevronDown, ChevronUp, Sliders, Database, WifiOff, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { translations, Language } from '../utils/translations';
import toBn from '../utils/banglaNum';
import { timeLabel } from '../utils/bnTime';
import Tooltip from './Tooltip';
import LocationDisplay from './LocationDisplay';
import { geoData } from '../utils/geoData';
import { detectGpsLocation, gpsFailureMessage } from '../utils/geolocation';
import MicroclimateRadarSimulator, { type HourlyPoint } from './MicroclimateRadarSimulator';
import { saveCachedWeather, getCachedWeather, formatCacheAge, formatExactSyncTime } from '../utils/offlineCache';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import DataStatusBadge from './DataStatusBadge';
import toast from 'react-hot-toast';
import SevereWeatherAlerts, { WeatherAlertItem } from './SevereWeatherAlerts';
import PrecipitationRiskCurve, { HourlySpreadItem } from './PrecipitationRiskCurve';
import DualModelComparison from './DualModelComparison';
import GoogleWeatherMap from './GoogleWeatherMap';
import { useUiMode } from '../context/useUiMode';
import { useAppSettings } from '../context/AppSettingsContext';
import { useLocationName } from '../hooks/useLocationName';
import { todaySignals, todayWeatherFromFeed, weekSignalsFromFeed, type TodayWeather } from '../utils/todaySignals';
import { addDaysToDateString } from '../utils/farmTaskDates';
import { isSafeSprayWindowHour } from '../../netlify/functions/_shared/spray-window';
import Disclosure from './ui/Disclosure';
import Card from './ui/Card';
import TodayCard from './weather/TodayCard';
import WeekStrip from './weather/WeekStrip';
import { useOnReturn } from '../hooks/useOnReturn';

/** A number from the feed, or undefined when it is missing or not a number. */
const numOrUndef = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** A number for display, or a dash when it is missing. */
const fmtNum = (value: number | undefined, digits = 0): string =>
  value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);

/** The sky in Bangla, for the condition words the forecast code uses. */
const CONDITION_BN: Record<string, string> = {
  Sunny: 'রৌদ্রোজ্জ্বল',
  'Partly Cloudy': 'আংশিক মেঘলা',
  Foggy: 'কুয়াশা',
  Rainy: 'বৃষ্টি',
  Snowy: 'তুষারপাত',
  Showers: 'বৃষ্টির ঝাপটা',
  Thunderstorm: 'বজ্রসহ বৃষ্টি',
  Unknown: 'তথ্য নেই',
};

/** The sky from the weather code. No code means no reading: never "Sunny" by default. */
const conditionFromCode = (code: unknown): string => {
  if (typeof code !== 'number' || !Number.isFinite(code)) return 'Unknown';
  if (code >= 95) return 'Thunderstorm';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code >= 71 && code <= 77) return 'Snowy';
  if (code >= 51 && code <= 67) return 'Rainy';
  if (code >= 45 && code <= 48) return 'Foggy';
  if (code >= 1 && code <= 3) return 'Partly Cloudy';
  return code === 0 ? 'Sunny' : 'Unknown';
};

/** What the window holds when no safe time was found. The server sends a similar English sentence. */
const NO_SAFE_WINDOW = 'No safe window in the next 24 hours';

const WEEKDAY_BN: Record<string, string> = {
  Sun: 'রবিবার', Mon: 'সোমবার', Tue: 'মঙ্গলবার', Wed: 'বুধবার', Thu: 'বৃহস্পতিবার', Fri: 'শুক্রবার', Sat: 'শনিবার',
};

/** The safe-window text in the farmer's language (the server's day names and "no window" sentence are English). */
const localizeSprayWindow = (raw: string | undefined, bn: boolean): string | undefined => {
  if (!raw) return raw;
  if (/^no safe window/i.test(raw)) {
    return bn ? 'আগামী ২৪ ঘণ্টায় নিরাপদ স্প্রের সময় নেই' : NO_SAFE_WINDOW;
  }
  if (!bn) return raw;
  // "Today, 11:00 AM - 1:00 PM" -> "আজ, সকাল ১১:০০ - দুপুর ১:০০" (the window is daytime only).
  const part = (h: number) => (h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : 'সন্ধ্যা');
  return raw
    .replace(/^Today,/, 'আজ,')
    .replace(/^Tomorrow,/, 'আগামীকাল,')
    .replace(/^(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day,/, (m) => `${WEEKDAY_BN[m.slice(0, 3)]},`)
    .replace(/(\d{1,2}):(\d{2})\s*(AM|PM)/gi, (_m, h, mm, ap) => {
      const hour12 = Number(h);
      const hour24 = (hour12 % 12) + (ap.toUpperCase() === 'PM' ? 12 : 0);
      return `${part(hour24)} ${toBn(`${hour12}:${mm}`)}`;
    });
};

/**
 * In the simple view the dashboard sits behind one "More details" row; in
 * the full view it is shown as before.
 */
function DetailsWrap({ simple, label, children }: { simple: boolean; label: string; children: React.ReactNode }) {
  if (!simple) return <>{children}</>;
  return (
    <Disclosure label={label} keepMounted>
      <div className="space-y-3 sm:space-y-4">{children}</div>
    </Disclosure>
  );
}

interface Props {
  lang: Language;
  globalLocation: { latitude: number; longitude: number } | null;
  setGlobalLocation: (loc: { latitude: number; longitude: number }) => void;
}

interface HourlyForecastItem {
  time: string;
  // Undefined when the feed does not have the value; shown as a dash.
  temp?: number;
  humidity?: number;
  rainProb?: number;
  wind?: number;
  condition: string;
  dni?: number;
  rawTime?: string;
}

interface WeatherData {
  // Undefined when the feed does not have the reading; shown as a dash, never as 0.
  temp?: number;
  condition: string;
  humidity?: number;
  windSpeed?: number;
  rainfall?: number;
  rainChance?: number;
  uvIndex?: number;
  locationName: string;
  /** Average daily high for this month over the last 5 years. */
  historicalAvgMax?: number;
  historicalToday?: {
    maxTemp: number;
    minTemp: number;
    rain: number;
  };
  soilMoisture?: number;
  evapotranspiration?: number;
  soilPH?: number;
  soilNitrogen?: number;
  soilCarbon?: number;
  safeSprayingWindow?: string;
  safeWindowDetail?: any;
  // High-resolution AI forecast fields
  isWeatherNext3?: boolean;
  weatherNext3?: any;
  alerts?: WeatherAlertItem[];
  hourlySpread?: HourlySpreadItem[];
  source?: string;
  provider?: string;
  boundaryWind100m?: number;
  solarRadiationDNI?: number;
  dewPoint?: number;
  dewPointDepression?: number;
  fungalBlightRisk?: 'low' | 'moderate' | 'high';
  /** Forecast rain total for today, mm, from the feed's daily data. */
  expectedRainToday?: number;
  hourlyForecast?: HourlyForecastItem[];
}

export default function WeatherAdvisory({ lang, globalLocation, setGlobalLocation }: Props) {
  const [isLoading, setIsLoading] = useState(false);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isManualLocation, setIsManualLocation] = useState(false);
  const [selectedDistrict, setSelectedDistrict] = useState(geoData[0].id);
  const [selectedUpazila, setSelectedUpazila] = useState(geoData[0].upazilas[0]?.id || '');
  const [forecastModel, setForecastModel] = useState<'weathernext3' | 'standard'>('weathernext3');
  const [showSensorMetrology, setShowSensorMetrology] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [cacheInfo, setCacheInfo] = useState<{ isCached: boolean; timestamp?: number; isFallback?: boolean } | null>(null);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const [configStatus, setConfigStatus] = useState<{ googleMapsConfigured: boolean; weatherNextConfigured: boolean; activeProviders?: any } | null>(null);
  // Set when the last request failed and there was no saved forecast to show.
  const [loadError, setLoadError] = useState(false);
  const simple = useUiMode() === 'simple';
  const bn = lang === 'bn';
  /** A number for display: Bangla numerals in Bangla. */
  const nb = (value: number | string | null | undefined): string =>
    value === null || value === undefined || value === '' ? '—' : bn ? toBn(value) : String(value);
  // The area's name, worked out the same way as the header and Home do.
  const { place } = useAppSettings();
  const { locationName: lookedUpName } = useLocationName(globalLocation, lang);
  const placeName = place
    ? [bn ? place.upazilaBn : place.upazila, bn ? place.districtBn : place.district].filter(Boolean).join(', ')
    : lookedUpName;
  const prevCoordsRef = React.useRef<string | null>(null);
  // Monotonic id of the latest weather request. The farmer can move the map
  // pin (or the GPS can resolve again) while a request is still in flight.
  // Without this guard a slower response for the previous location can land
  // last and overwrite the newer one, so the card would show one district's
  // weather and spray window while the map shows another.
  const weatherRequestRef = React.useRef(0);
  // The active forecast model, readable from callbacks that outlive the render
  // that created them — the force-refresh listener is registered once, so it
  // would otherwise keep using whichever model was active back then.
  const forecastModelRef = React.useRef(forecastModel);
  forecastModelRef.current = forecastModel;
  const t = translations[lang];

  useEffect(() => {
    fetchWithTimeout('/api/config-status', { timeoutMs: 8000, retries: 0 })
      .then(res => readJsonWithTimeout<any>(res, 8000))
      .then(data => setConfigStatus(data))
      .catch(() => {});
  }, []);

  const activeDistrict = geoData.find(d => d.id === selectedDistrict);
  const activeUpazila = activeDistrict?.upazilas.find(u => u.id === selectedUpazila);

  const handleDetectLocation = async () => {
    setIsDetecting(true);
    setLocationError(null);
    setIsManualLocation(false);

    try {
      // Real GPS only: no IP or Dhaka guess is ever saved as the farmer's area.
      const coords = await detectGpsLocation();
      setGlobalLocation(coords);
      setIsDetecting(false);
    } catch (error: any) {
      console.warn("Location detection notice in WeatherAdvisory:", error?.message || error);
      const msg = gpsFailureMessage(error, bn ? 'bn' : 'en');
      setLocationError(msg);
      setIsDetecting(false);
      setIsManualLocation(true);
    }
  };

  const handleManualLocationChange = (upazilaId: string) => {
    setSelectedUpazila(upazilaId);
    const upazila = activeDistrict?.upazilas.find(u => u.id === upazilaId);
    if (upazila) {
      setGlobalLocation({
        latitude: upazila.lat,
        longitude: upazila.lng
      });
    }
  };

  const fetchWeatherAndAdvisory = async (overrideModel?: 'weathernext3' | 'standard', forceFresh: boolean = false) => {
    if (!globalLocation) return;
    const requestId = ++weatherRequestRef.current;
    const activeModel = overrideModel || forecastModelRef.current;
    setIsLoading(true);
    setLoadError(false);
    if (forceFresh) {
      setIsRefreshingLive(true);
    }
    
    try {
      let newWeather: WeatherData;
      let safeSprayingWindow = NO_SAFE_WINDOW;
      let currentIndex = 0;

      // Real-time request headers with strict cache-busting to guarantee live data
      const cacheBustParam = `&_t=${Date.now()}`;
      const liveFetchOptions: RequestInit = {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
        }
      };

      // 1. Fetch Forecast Data based on activeModel with multi-tier failover
      let wnData: any = null;
      let usedFallbackStandard = false;

      if (activeModel === 'weathernext3') {
        try {
          const wnRes = await fetchWithTimeout(
            `/api/weathernext-3?latitude=${globalLocation.latitude}&longitude=${globalLocation.longitude}&timezone=auto${cacheBustParam}`,
            { ...liveFetchOptions, timeoutMs: 10000, retries: 0 }
          );
          if (wnRes.ok) {
            wnData = await readJsonWithTimeout<any>(wnRes, 10000);
            if (!wnData?.current) {
              console.warn("WeatherNext-3 returned incomplete data structure, engaging daily-forecast fallback");
              wnData = null;
            }
          } else {
            console.warn(`WeatherNext-3 returned status ${wnRes.status}, switching to multi-model backup`);
          }
        } catch (wnFetchErr) {
          console.warn("WeatherNext-3 network error, switching to multi-model backup:", wnFetchErr);
        }
      }

      if (activeModel === 'weathernext3' && wnData && wnData.current) {
        const condition = conditionFromCode(wnData.current?.weather_code);

        // Extract Hourly timeline
        const hourlyItems: HourlyForecastItem[] = [];
        if (wnData.hourly?.time) {
          const refTime = wnData.current.time;
          for (let i = 0; i < wnData.hourly.time.length; i++) {
            if (wnData.hourly.time[i] >= refTime) {
              currentIndex = i;
              break;
            }
          }

          const maxHours = Math.min(currentIndex + 48, wnData.hourly.time.length);
          for (let i = currentIndex; i < maxHours; i++) {
            const hTime = new Date(wnData.hourly.time[i]).toLocaleTimeString([], { hour: 'numeric' });
            // No weather code: show a neutral cloud, not an invented sunny hour.
            const hCodeRaw = numOrUndef(wnData.hourly.weather_code?.[i]);
            const hCode = hCodeRaw ?? 0;
            let hCond = hCodeRaw === undefined ? 'Unknown' : 'Sunny';
            if (hCode >= 1 && hCode <= 3) hCond = 'Partly Cloudy';
            else if (hCode >= 51 && hCode <= 67) hCond = 'Rainy';
            else if (hCode >= 80 && hCode <= 82) hCond = 'Showers';
            else if (hCode >= 95) hCond = 'Thunderstorm';

            hourlyItems.push({
              time: hTime,
              temp: numOrUndef(wnData.hourly.temperature_2m?.[i]),
              humidity: numOrUndef(wnData.hourly.relative_humidity_2m?.[i]),
              rainProb: numOrUndef(wnData.hourly.precipitation_probability?.[i]),
              wind: numOrUndef(wnData.hourly.wind_speed_10m?.[i]),
              condition: hCond,
              dni: numOrUndef(wnData.hourly.direct_normal_irradiance?.[i]),
              rawTime: wnData.hourly.time[i]
            });
          }
        }

        safeSprayingWindow = wnData.agro_metrics?.safe_spraying_window || safeSprayingWindow;

        newWeather = {
          // A missing reading stays undefined (shown as a dash). A made-up 0 would read as calm, dry air.
          temp: numOrUndef(wnData.current?.temperature_2m),
          condition: condition,
          humidity: numOrUndef(wnData.current?.relative_humidity_2m),
          windSpeed: numOrUndef(wnData.current?.wind_speed_10m),
          rainfall: numOrUndef(wnData.current?.precipitation),
          rainChance: numOrUndef(wnData.daily?.precipitation_probability_max?.[0]),
          uvIndex: numOrUndef(wnData.daily?.uv_index_max?.[0]),
          locationName: "Local Area",
          soilMoisture: wnData.agro_metrics?.soil_moisture_0_7cm,
          evapotranspiration: wnData.agro_metrics?.evapotranspiration_et0_mm,
          safeSprayingWindow,
          safeWindowDetail: wnData.agro_metrics?.safe_spraying_window_detail,
          // High-resolution AI forecast fields
          isWeatherNext3: true,
          weatherNext3: wnData,
          alerts: wnData.alerts || [],
          hourlySpread: wnData.hourly_spread || [],
          source: wnData.source,
          provider: wnData.provider,
          boundaryWind100m: wnData.agro_metrics?.boundary_layer_wind_100m_kmh,
          solarRadiationDNI: wnData.agro_metrics?.direct_normal_irradiance_wm2,
          dewPoint: wnData.agro_metrics?.dew_point_celsius,
          dewPointDepression: wnData.agro_metrics?.dew_point_depression_celsius,
          fungalBlightRisk: wnData.agro_metrics?.fungal_blight_risk,
          expectedRainToday: numOrUndef(wnData.daily?.precipitation_sum?.[0]),
          hourlyForecast: hourlyItems
        };
      } else {
        if (activeModel === 'weathernext3') {
          usedFallbackStandard = true;
        }
        // Standard Multi-Model Open-Meteo
        const weatherRes = await fetchWithTimeout(
          `/api/daily-forecast?latitude=${globalLocation.latitude}&longitude=${globalLocation.longitude}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_speed_100m,soil_moisture_0_to_7cm&daily=uv_index_max,precipitation_probability_max,precipitation_sum,et0_fao_evapotranspiration&timezone=auto${cacheBustParam}`,
          { ...liveFetchOptions, timeoutMs: 12000, retries: 1 }
        );
        
        if (!weatherRes.ok) {
          const errJson = await readJsonWithTimeout<any>(weatherRes, 12000).catch(() => ({}));
          console.error("Weather API Error Response:", weatherRes.status, errJson);
          throw new Error(errJson.error || `Weather server returned ${weatherRes.status}`);
        }

        const weatherData = await readJsonWithTimeout<any>(weatherRes, 12000);
        
        if (!weatherData.current) {
          throw new Error("Invalid weather data format received from Open-Meteo");
        }

        const standardHourlyItems: HourlyForecastItem[] = [];

        // Calculate Safe Spraying Window & Current hour-based data
        if (weatherData.hourly) {
          const times = weatherData.hourly.time;
          const temps = weatherData.hourly.temperature_2m;
          const rainProbs = weatherData.hourly.precipitation_probability;
          const windSpeeds = weatherData.hourly.wind_speed_10m;
          
          const referenceTime = weatherData.current.time;
          for (let i = 0; i < times.length; i++) {
            if (times[i] >= referenceTime) {
              currentIndex = i;
              break;
            }
          }

          const maxHours = Math.min(currentIndex + 48, times.length);
          for (let i = currentIndex; i < maxHours; i++) {
            const hTime = new Date(times[i]).toLocaleTimeString([], { hour: 'numeric' });
            const hCodeRaw = numOrUndef(weatherData.hourly.weather_code?.[i]);
            const hCode = hCodeRaw ?? 0;
            let hCond = hCodeRaw === undefined ? 'Unknown' : 'Sunny';
            if (hCode >= 1 && hCode <= 3) hCond = 'Partly Cloudy';
            else if (hCode >= 51 && hCode <= 67) hCond = 'Rainy';
            else if (hCode >= 80 && hCode <= 82) hCond = 'Showers';
            else if (hCode >= 95) hCond = 'Thunderstorm';

            const hTemp = numOrUndef(temps?.[i]);
            const hRain = numOrUndef(rainProbs?.[i]);
            const hWind = numOrUndef(windSpeeds?.[i]);
            standardHourlyItems.push({
              time: hTime,
              temp: hTemp === undefined ? undefined : Math.round(hTemp),
              humidity: numOrUndef(weatherData.hourly.relative_humidity_2m?.[i]),
              rainProb: hRain === undefined ? undefined : Math.round(hRain),
              wind: hWind === undefined ? undefined : Math.round(hWind),
              condition: hCond,
              rawTime: times[i]
            });
          }

          for (let i = currentIndex; i < Math.min(currentIndex + 24, times.length - 2); i++) {
            let isSafe = true;
            for (let j = 0; j < 3; j++) {
              const idx = i + j;
              const tt = numOrUndef(temps?.[idx]);
              // The same rule as the server and the spray advice (shared engine), daytime only.
              // A missing reading cannot show the hour is safe.
              if (
                tt === undefined ||
                !isSafeSprayWindowHour({
                  time: times[idx],
                  temp: tt,
                  windSpeed: numOrUndef(windSpeeds?.[idx]),
                  rainChance: numOrUndef(rainProbs?.[idx]),
                })
              ) {
                isSafe = false;
                break;
              }
            }
            
            if (isSafe) {
              const startWindow = new Date(times[i]);
              const endWindow = new Date(times[i + 2]);
              const formatTime = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
              
              // The feed's times are Dhaka-local, so compare its calendar dates, not the phone's.
              const startKey = String(times[i]).slice(0, 10);
              const refKey = String(referenceTime).slice(0, 10);
              const dayStr = startKey === refKey
                ? 'Today'
                : startKey === addDaysToDateString(refKey, 1)
                  ? 'Tomorrow'
                  : new Date(`${startKey}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
              safeSprayingWindow = `${dayStr}, ${formatTime(startWindow)} - ${formatTime(endWindow)}`;
              break;
            }
          }
        }

        const condition = conditionFromCode(weatherData.current?.weather_code);

        const currentSoilMoisture = weatherData.hourly?.soil_moisture_0_to_7cm ? weatherData.hourly.soil_moisture_0_to_7cm[currentIndex] : undefined;

        // The rain curve from the feed's own hourly rain amounts. This path has
        // no spread, so the low and high edges equal the forecast amount.
        // Hours missing a reading are left out rather than drawn as zero.
        const hourlyRainMm: unknown[] = weatherData.hourly?.precipitation || [];
        const hourlyWind100: unknown[] = weatherData.hourly?.wind_speed_100m || [];
        const stdHourlySpread: HourlySpreadItem[] = [];
        standardHourlyItems.forEach((h, i) => {
          const rQpf = numOrUndef(hourlyRainMm[currentIndex + i]);
          const w100 = numOrUndef(hourlyWind100[currentIndex + i]);
          if (h.rainProb === undefined || h.wind === undefined || h.temp === undefined || rQpf === undefined || w100 === undefined) return;
          stdHourlySpread.push({
            time: h.rawTime || new Date(Date.now() + i * 3600000).toISOString(),
            displayTime: h.time,
            temp: h.temp,
            p10: rQpf,
            p50: rQpf,
            p90: rQpf,
            rainProb: h.rainProb,
            rainQpf: rQpf,
            windSpeed: h.wind,
            wind100m: w100,
            condition: h.condition,
            isSafeSpray: isSafeSprayWindowHour({ time: h.rawTime, temp: h.temp, windSpeed: h.wind, rainChance: h.rainProb })
          });
        });

        newWeather = {
          // A missing reading stays undefined (shown as a dash), never a made-up 0.
          temp: numOrUndef(weatherData.current?.temperature_2m),
          condition: condition,
          humidity: numOrUndef(weatherData.current?.relative_humidity_2m),
          windSpeed: numOrUndef(weatherData.current?.wind_speed_10m),
          rainfall: numOrUndef(weatherData.current?.precipitation),
          rainChance: numOrUndef(weatherData.daily?.precipitation_probability_max?.[0]),
          uvIndex: numOrUndef(weatherData.daily?.uv_index_max?.[0]),
          locationName: "Local Area",
          soilMoisture: currentSoilMoisture,
          evapotranspiration: weatherData.daily?.et0_fao_evapotranspiration?.[0],
          expectedRainToday: numOrUndef(weatherData.daily?.precipitation_sum?.[0]),
          safeSprayingWindow,
          isWeatherNext3: false,
          hourlyForecast: standardHourlyItems,
          hourlySpread: stdHourlySpread,
          source: usedFallbackStandard ? 'open_meteo_client_fallback' : 'open_meteo_standard',
          provider: usedFallbackStandard 
            ? 'ECMWF / GFS Ensemble (AgroCast AI Failover)' 
            : 'ECMWF / GFS Multi-Model Ensemble (9km NWP)'
        };
      }
      
      // 2. Fetch Historical Climate Data (Last 5 years for the current month)
      const date = new Date();
      const currentMonth = String(date.getMonth() + 1).padStart(2, '0');
      const endYear = date.getFullYear() - 1;
      const startYear = endYear - 4;
      const lastDay = new Date(startYear, date.getMonth() + 1, 0).getDate();
      
      const startDate = `${startYear}-${currentMonth}-01`;
      const endDate = `${endYear}-${currentMonth}-${lastDay}`;
      
      // Calculate exactly one year ago today
      const lastYearToday = new Date();
      lastYearToday.setFullYear(lastYearToday.getFullYear() - 1);
      const lastYearTodayStr = lastYearToday.toISOString().split('T')[0];

      let historicalAvgMax = undefined;
      let historicalToday = undefined;

      try {
        // Daily highs, not daily means: the card compares them with the
        // forecast high. A mean mixes in the night, so any afternoon reading
        // looked several degrees "above normal".
        const climateRes = await fetchWithTimeout(`/api/historical-data?latitude=${globalLocation.latitude}&longitude=${globalLocation.longitude}&start_date=${startDate}&end_date=${endDate}&daily=temperature_2m_max&timezone=auto`, { timeoutMs: 8000, retries: 0 });

        if (climateRes.ok) {
          const climateData = await readJsonWithTimeout<any>(climateRes, 8000);
          if (climateData.daily?.temperature_2m_max && climateData.daily?.time) {
            const temps = climateData.daily.temperature_2m_max;
            const times = climateData.daily.time;
            
            let sum = 0;
            let count = 0;
            for (let i = 0; i < times.length; i++) {
              if (times[i].split('-')[1] === currentMonth && temps[i] !== null) {
                sum += temps[i];
                count++;
              }
            }
            if (count > 0) {
              historicalAvgMax = sum / count;
            }
          }
        }
      } catch (e) {
        console.error("Failed to fetch historical climate data", e);
      }

      try {
        const lastYearRes = await fetchWithTimeout(`/api/historical-data?latitude=${globalLocation.latitude}&longitude=${globalLocation.longitude}&start_date=${lastYearTodayStr}&end_date=${lastYearTodayStr}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`, { timeoutMs: 8000, retries: 0 });
        
        if (lastYearRes.ok) {
          const lastYearData = await readJsonWithTimeout<any>(lastYearRes, 8000);
          if (lastYearData.daily && lastYearData.daily.temperature_2m_max.length > 0) {
            historicalToday = {
              maxTemp: lastYearData.daily.temperature_2m_max[0],
              minTemp: lastYearData.daily.temperature_2m_min[0],
              rain: lastYearData.daily.precipitation_sum[0]
            };
          }
        }
      } catch (e) {
        console.error("Failed to fetch last year's data", e);
      }

      // 3. Fetch SoilGrids Data
      let soilPH, soilNitrogen, soilCarbon;
      try {
        const soilRes = await fetchWithTimeout(`/api/soil-properties?lon=${globalLocation.longitude}&lat=${globalLocation.latitude}&property=phh2o&property=nitrogen&property=soc&depth=0-5cm&value=mean`, { timeoutMs: 8000, retries: 0 });
        const soilData = await readJsonWithTimeout<any>(soilRes, 8000);
        
        const layers = soilData.properties?.layers || [];
        const phLayer = layers.find((l: any) => l.name === 'phh2o');
        const nLayer = layers.find((l: any) => l.name === 'nitrogen');
        const cLayer = layers.find((l: any) => l.name === 'soc');
        
        if (phLayer && phLayer.depths[0].values.mean) soilPH = phLayer.depths[0].values.mean / 10;
        if (nLayer && nLayer.depths[0].values.mean) soilNitrogen = nLayer.depths[0].values.mean / 100;
        if (cLayer && cLayer.depths[0].values.mean) soilCarbon = cLayer.depths[0].values.mean / 10;
      } catch (e) {
        console.error("Failed to fetch soil data", e);
      }

      newWeather.historicalAvgMax = historicalAvgMax;
      newWeather.historicalToday = historicalToday;
      if (soilPH !== undefined) newWeather.soilPH = soilPH;
      if (soilNitrogen !== undefined) newWeather.soilNitrogen = soilNitrogen;
      if (soilCarbon !== undefined) newWeather.soilCarbon = soilCarbon;
      
      // A newer request superseded this one while it was in flight. Applying
      // its result would show the wrong district's weather and spray window.
      if (requestId !== weatherRequestRef.current) return;

      setWeather(newWeather);
      setCacheInfo(null);
      const locKey = `${globalLocation.latitude.toFixed(2)}_${globalLocation.longitude.toFixed(2)}`;
      saveCachedWeather(locKey, newWeather, activeModel);
      setLastUpdated(Date.now());

      if (usedFallbackStandard) {
        toast(
          lang === 'bn' 
            ? 'AgroCast AI সংযোগ বিলম্বিত হওয়ায় ECMWF/GFS ব্যাকআপ থেকে তথ্য দেখানো হচ্ছে' 
            : 'AgroCast AI delayed; loaded forecast via ECMWF/GFS multi-model backup',
          { icon: '🛡️', id: 'weather-fallback-active', duration: 3000 }
        );
      } else if (forceFresh) {
        toast.success(
          lang === 'bn' ? 'সরাসরি আবহাওয়া তথ্য আপডেট হয়েছে' : 'Live weather forecast updated',
          { id: 'live-weather-updated', duration: 2500 }
        );
      }
    } catch (error: any) {
      // A superseded request must not overwrite the newer result, nor raise an
      // error about a location the farmer has already moved away from.
      if (requestId !== weatherRequestRef.current) return;
      console.error("Weather data fetch error, retrieving offline cache:", error);
      const locKey = `${globalLocation.latitude.toFixed(2)}_${globalLocation.longitude.toFixed(2)}`;
      const cached = getCachedWeather(locKey, activeModel, true);
      if (cached) {
        setWeather(cached.data);
        setCacheInfo({ isCached: true, timestamp: cached.timestamp, isFallback: cached.isFallback });
        setLastUpdated(cached.timestamp);
        if (forceFresh) {
          toast(
            lang === 'bn' ? 'অফলাইন মোড: সংরক্ষিত ক্যাশ ডেটা দেখানো হচ্ছে' : 'Offline mode: displaying saved cache',
            { icon: '💾', id: 'weather-cache-notice' }
          );
        }
      } else {
        setLoadError(true);
        toast.error(
          lang === 'bn' ? 'আবহাওয়া তথ্য লোড করা যায়নি' : 'Unable to load weather forecast',
          { id: 'weather-fetch-error' }
        );
      }
    } finally {
      // Only the newest request may clear the loading state; a superseded one
      // would hide the spinner while the newer request is still running.
      if (requestId === weatherRequestRef.current) {
        setIsLoading(false);
        setIsRefreshingLive(false);
      }
    }
  };

  useEffect(() => {
    if (globalLocation) {
      const locKey = `${globalLocation.latitude.toFixed(2)}_${globalLocation.longitude.toFixed(2)}`;
      
      // If coordinates changed, clear old weather data to avoid flashing the wrong region
      if (prevCoordsRef.current && prevCoordsRef.current !== locKey) {
        setWeather(null);
        setCacheInfo(null);
      }
      prevCoordsRef.current = locKey;

      // Only display cache if it is fresh (< 20 mins)
      const cached = getCachedWeather(locKey, forecastModel, false);
      if (cached && !weather) {
        setWeather(cached.data);
        setCacheInfo({ isCached: true, timestamp: cached.timestamp, isFallback: false });
        setLastUpdated(cached.timestamp);
      }
      
      // Always immediately query live API in the background
      fetchWeatherAndAdvisory();
    }
    // With no saved location nothing is guessed: the "Set your area" panel below asks
    // the farmer to find their area or choose a district.

    const handleForceRefresh = () => {
      fetchWeatherAndAdvisory(undefined, true);
    };
    window.addEventListener('agri:force-refresh-cache', handleForceRefresh);
    return () => {
      window.removeEventListener('agri:force-refresh-cache', handleForceRefresh);
    };
  }, [globalLocation?.latitude, globalLocation?.longitude]);

  // Back in the app after a while: read the weather again, so an old forecast never stands as today's.
  useOnReturn(() => {
    if (globalLocation && !isLoading && (!lastUpdated || Date.now() - lastUpdated > 15 * 60 * 1000)) fetchWeatherAndAdvisory();
  });

  const getHumidityTooltip = (val: number | undefined) => {
    if (val === undefined) return undefined;
    if (val < 30) return t.weatherTooltips?.humidityLow;
    if (val <= 60) return t.weatherTooltips?.humidityComfortable;
    return t.weatherTooltips?.humidityHigh;
  };

  const getWindTooltip = (val: number | undefined) => {
    if (val === undefined) return undefined;
    if (val < 10) return t.weatherTooltips?.windCalm;
    if (val <= 25) return t.weatherTooltips?.windModerate;
    return t.weatherTooltips?.windStrong;
  };

  const getRainTooltip = (val: number | undefined) => {
    if (val === undefined) return undefined;
    if (val === 0) return t.weatherTooltips?.rainNone;
    if (val <= 30) return t.weatherTooltips?.rainSlight;
    if (val <= 70) return t.weatherTooltips?.rainModerate;
    return t.weatherTooltips?.rainHigh;
  };

  const getUvTooltip = (val: number | undefined) => {
    if (val === undefined) return undefined;
    if (val < 3) return t.weatherTooltips?.uvLow;
    if (val <= 5) return t.weatherTooltips?.uvModerate;
    if (val <= 7) return t.weatherTooltips?.uvHigh;
    return t.weatherTooltips?.uvVeryHigh;
  };

  // --- Simple view data -------------------------------------------------
  // The raw /api/weathernext-3 response, kept on the weather object (and in
  // the offline cache) as `weatherNext3`. Undefined on the standard model.
  const feed = weather?.weatherNext3;
  const todayWeather: TodayWeather | null = useMemo(() => {
    if (!weather) return null;
    const fromFeed = feed ? todayWeatherFromFeed(feed) : null;
    if (fromFeed) return fromFeed;
    // Standard model: the same numbers from the reshaped data. A missing reading
    // stays missing (the rules then say "check the sky"), and without a
    // temperature there is no reading to show at all.
    if (weather.temp === undefined) return null;
    const next12 = (weather.hourlyForecast || [])
      .slice(0, 12)
      .map((h) => h.rainProb)
      .filter((p): p is number => typeof p === 'number');
    return {
      temp: weather.temp,
      humidity: weather.humidity,
      windSpeed: weather.windSpeed,
      rainChanceToday: weather.rainChance,
      rainChanceNext12h: next12.length > 0 ? Math.max(...next12) : weather.rainChance,
      soilMoisture: numOrUndef(weather.soilMoisture),
    };
  }, [weather, feed]);
  const signals = useMemo(() => (todayWeather ? todaySignals(todayWeather) : []), [todayWeather]);
  const weekDays = useMemo(() => {
    if (!feed) return [];
    try {
      return weekSignalsFromFeed(feed);
    } catch (error) {
      console.warn('Could not read the week from the forecast:', error);
      return [];
    }
  }, [feed]);

  // The hourly rows for the hour-by-hour forecast, which marks NaN as missing.
  const hourlyPoints: HourlyPoint[] | undefined = weather?.hourlyForecast?.map((h) => ({
    ...h,
    temp: h.temp ?? NaN,
    humidity: h.humidity ?? NaN,
    rainProb: h.rainProb ?? NaN,
    wind: h.wind ?? NaN,
  }));

  const retryLoad = () => fetchWeatherAndAdvisory(forecastModel, true);

  const simpleToday = !weather ? (
    loadError && !isLoading ? (
      <Card>
        <div className="text-center space-y-3 py-2">
          <p className="text-lg font-bold text-stone-900 dark:text-white">
            {bn ? 'আবহাওয়া আনা যায়নি' : 'Could not load the weather'}
          </p>
          <p className="text-base text-stone-700 dark:text-stone-300">
            {bn ? 'ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।' : 'Check your connection and try again.'}
          </p>
          <button
            type="button"
            onClick={retryLoad}
            className="w-full min-h-[56px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-lg font-bold active:scale-[0.98] transition-transform"
          >
            {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
          </button>
        </div>
      </Card>
    ) : (
      <Card>
        <div className="flex items-center justify-center gap-3 py-8 text-stone-700 dark:text-stone-300" role="status">
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
          <span className="text-base font-bold">{bn ? 'আবহাওয়া আনা হচ্ছে...' : 'Loading the weather...'}</span>
        </div>
      </Card>
    )
  ) : (
    <>
      <TodayCard
        lang={lang}
        placeName={placeName}
        temp={todayWeather ? todayWeather.temp : null}
        rainChance={todayWeather ? todayWeather.rainChanceToday : null}
        signals={signals}
      />
      {cacheInfo?.isCached && cacheInfo.timestamp && (
        <p className="flex items-center gap-2 text-base text-stone-700 dark:text-stone-300">
          <Clock className="w-5 h-5 shrink-0 text-amber-600" aria-hidden="true" />
          <span>
            {bn ? 'আগে সংরক্ষিত পূর্বাভাস দেখানো হচ্ছে' : 'Showing a saved forecast'} ({formatCacheAge(cacheInfo.timestamp, lang)})
          </span>
        </p>
      )}
      <WeekStrip lang={lang} days={weekDays} />
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4 md:space-y-6 w-full"
    >
      {simple ? (
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">{bn ? 'আবহাওয়া ও খামারের কাজ' : 'Weather and farm work'}</h1>
      ) : (
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 md:p-6 border border-stone-200/80 dark:border-stone-800 mb-4 md:mb-6 shadow-xs">
        <div className="flex items-center space-x-3 md:space-x-4">
          <div className="bg-blue-50 dark:bg-blue-950/60 p-2 md:p-3 rounded-xl flex-shrink-0 text-blue-600 dark:text-blue-400">
            <Cloud className="w-6 h-6 md:w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight leading-tight">{t.weatherAdvisory}</h2>
            <p className="text-stone-500 dark:text-stone-400 text-xs md:text-sm font-normal mt-0.5">{t.weatherAdvisoryDesc}</p>
          </div>
        </div>
      </div>
      )}

      {!globalLocation && simple ? (
        <Card>
          <div className="text-center space-y-3 py-2">
            <MapPin className="w-10 h-10 mx-auto text-amber-600" aria-hidden="true" />
            <p className="text-lg font-bold text-stone-900 dark:text-white">
              {bn ? 'আপনার এলাকা ঠিক করুন' : 'Set your area'}
            </p>
            <p className="text-base text-stone-700 dark:text-stone-300">
              {bn ? 'তাহলে আবহাওয়া ও করণীয় দেখাতে পারব।' : 'Then we can show the weather and what to do.'}
            </p>
            {isManualLocation && (
              <div className="space-y-2">
                <select
                  value={selectedDistrict}
                  aria-label={bn ? 'জেলা' : 'District'}
                  onChange={(e) => {
                    setSelectedDistrict(e.target.value);
                    const newDistrict = geoData.find(d => d.id === e.target.value);
                    if (newDistrict && newDistrict.upazilas.length > 0) {
                      handleManualLocationChange(newDistrict.upazilas[0].id);
                    } else {
                      setSelectedUpazila('');
                    }
                  }}
                  className="w-full min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#0c1c13] px-4 text-lg font-bold text-stone-900 dark:text-white"
                >
                  {geoData.map(d => (
                    <option key={d.id} value={d.id}>{bn ? d.bn_name : d.name}</option>
                  ))}
                </select>
                <select
                  value={selectedUpazila}
                  aria-label={bn ? 'উপজেলা' : 'Upazila'}
                  onChange={(e) => handleManualLocationChange(e.target.value)}
                  disabled={!activeDistrict || activeDistrict.upazilas.length === 0}
                  className="w-full min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#0c1c13] px-4 text-lg font-bold text-stone-900 dark:text-white"
                >
                  {activeDistrict?.upazilas.map(u => (
                    <option key={u.id} value={u.id}>{bn ? u.bn_name : u.name}</option>
                  ))}
                </select>
              </div>
            )}
            {locationError && <p className="text-base text-red-700 dark:text-red-400">{locationError}</p>}
            <button
              type="button"
              onClick={handleDetectLocation}
              disabled={isDetecting}
              className="flex items-center justify-center gap-2 w-full min-h-[56px] rounded-2xl bg-emerald-700 text-white text-lg font-bold active:scale-[0.98] transition-transform"
            >
              {isDetecting ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> : <Navigation className="w-6 h-6" aria-hidden="true" />}
              <span>{isDetecting ? (bn ? 'এলাকা খোঁজা হচ্ছে...' : 'Finding your area...') : (bn ? 'আমার এলাকা খুঁজুন' : 'Find my area')}</span>
            </button>
            {!isManualLocation && (
              <button
                type="button"
                onClick={() => setIsManualLocation(true)}
                className="w-full min-h-[56px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-lg font-bold active:scale-[0.98] transition-transform"
              >
                {bn ? 'তালিকা থেকে বেছে নিন' : 'Choose from a list'}
              </button>
            )}
          </div>
        </Card>
      ) : !globalLocation ? (
        <motion.div 
          whileHover={{ y: -5 }}
          className="bg-white p-16 rounded-[40px] border border-blue-100 shadow-xl shadow-blue-50/50 text-center relative overflow-hidden group"
        >
          <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-blue-50/80 to-transparent rounded-full -translate-y-1/2 translate-x-1/3 opacity-80 transition-opacity"></div>
          <div className="relative z-10">
            <div className="bg-blue-50 w-20 h-20 rounded-3xl flex items-center justify-center mx-auto mb-6">
              <MapPin className="w-10 h-10 text-blue-500" />
            </div>
            <h3 className="text-2xl font-bold text-gray-900 mb-3">{t.location}</h3>
            
            {isManualLocation ? (
              <div className="mb-8 flex flex-col items-center gap-4">
                <div className="flex flex-col sm:flex-row gap-4 w-full justify-center">
                  <select
                    value={selectedDistrict}
                    onChange={(e) => {
                      setSelectedDistrict(e.target.value);
                      const newDistrict = geoData.find(d => d.id === e.target.value);
                      if (newDistrict && newDistrict.upazilas.length > 0) {
                        handleManualLocationChange(newDistrict.upazilas[0].id);
                      } else {
                        setSelectedUpazila('');
                      }
                    }}
                    className="bg-white border-2 border-blue-100 rounded-2xl px-6 py-3 text-lg font-bold text-gray-900 focus:ring-4 focus:ring-blue-500/20 outline-none shadow-sm"
                  >
                    {geoData.map(d => (
                      <option key={d.id} value={d.id}>{lang === 'bn' ? d.bn_name : d.name}</option>
                    ))}
                  </select>
                  <select
                    value={selectedUpazila}
                    onChange={(e) => handleManualLocationChange(e.target.value)}
                    className="bg-white border-2 border-blue-100 rounded-2xl px-6 py-3 text-lg font-bold text-gray-900 focus:ring-4 focus:ring-blue-500/20 outline-none shadow-sm"
                    disabled={!activeDistrict || activeDistrict.upazilas.length === 0}
                  >
                    {activeDistrict?.upazilas.map(u => (
                      <option key={u.id} value={u.id}>{lang === 'bn' ? u.bn_name : u.name}</option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={() => setIsManualLocation(false)}
                  className="text-blue-600 font-bold text-sm hover:underline"
                >
                  {t.tryGpsAgain}
                </button>
              </div>
            ) : (
              <p className="text-gray-500 mb-8 text-lg max-w-md mx-auto">{t.tooltips.locationDesc}</p>
            )}

            {locationError && <p className="text-sm text-red-500 mb-4">{locationError}</p>}

            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <button 
                onClick={handleDetectLocation}
                disabled={isDetecting}
                className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold py-4 px-10 rounded-2xl hover:shadow-lg hover:shadow-blue-200 transition-all flex items-center justify-center space-x-3 group"
              >
                {isDetecting ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <Navigation className="w-6 h-6 group-hover:rotate-12 transition-transform" />
                )}
                <span className="text-lg">{isDetecting ? t.tooltips.detecting : t.tooltips.detectLocation}</span>
              </button>

              {!isManualLocation && (
                <button 
                  onClick={() => setIsManualLocation(true)}
                  className="bg-white border-2 border-blue-100 text-blue-600 font-bold py-4 px-10 rounded-2xl hover:bg-blue-50 transition-all"
                >
                  {t.setManually}
                </button>
              )}
            </div>
          </div>
        </motion.div>
      ) : (
        <div className="space-y-3 sm:space-y-4 w-full">
          {/* Severe Weather Alerts Ribbon Banner */}
          {weather?.alerts && weather.alerts.length > 0 && (
            <SevereWeatherAlerts alerts={weather.alerts} lang={lang} />
          )}

          {/* Simple view: today, the week, then everything else one tap away */}
          {simple && simpleToday}

          <DetailsWrap
            simple={simple}
            label={bn ? 'আরও বিস্তারিত (ঘণ্টাভিত্তিক, মাটি, মানচিত্র)' : 'More details (hourly, soil, map)'}
          >
          {/* Dual-Model Comparison Toggle Bar */}
          <DualModelComparison
            activeModel={forecastModel}
            onModelChange={(m) => {
              setForecastModel(m);
              fetchWeatherAndAdvisory(m);
            }}
            lang={lang}
            weatherNextData={weather?.weatherNext3}
            standardData={weather}
          />

          {/* Weather Dashboard Card - TOP (Squeezed & Reduced Whitespace) */}
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white dark:bg-stone-900 p-4 sm:p-5 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs relative overflow-hidden"
          >
            {/* Header: Title, Live Status, Location Display & Refresh */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3.5 pb-2.5 border-b border-stone-100 dark:border-stone-800">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-stone-900 dark:text-stone-100 text-lg sm:text-xl tracking-tight">
                    {t.weatherForecast}
                  </h3>
                  <DataStatusBadge
                    status={cacheInfo?.isCached ? 'cached' : 'forecast'}
                    lang={lang}
                    source={weather?.isWeatherNext3 ? (weather.source === 'google_weather_api' ? 'Google Maps Weather API' : 'AgroCast AI (Open-Meteo)') : 'Open-Meteo ECMWF/GFS Ensemble'}
                    timestamp={formatExactSyncTime(cacheInfo?.timestamp || Date.now(), lang)}
                    cacheAge={cacheInfo?.isCached ? formatCacheAge(cacheInfo.timestamp || Date.now(), lang) : undefined}
                    compact={false}
                  />
                </div>
                {globalLocation && (
                  <div className="mt-1.5">
                    <LocationDisplay coords={globalLocation} lang={lang} color="emerald" />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
                <button 
                  onClick={() => fetchWeatherAndAdvisory(forecastModel, true)} 
                  disabled={isLoading || isRefreshingLive}
                  className="flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 rounded-xl transition-all cursor-pointer text-xs font-semibold shadow-xs"
                  title={lang === 'bn' ? 'লাইভ আবহাওয়া পূর্বাভাস আপডেট করুন' : 'Force Refresh Live Weather Data'}
                  aria-label="Refresh Live Weather"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 ${isLoading || isRefreshingLive ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`} />
                  <span>{isLoading || isRefreshingLive ? (lang === 'bn' ? 'আপডেট হচ্ছে...' : 'Updating...') : (lang === 'bn' ? 'লাইভ রিফ্রেশ' : 'Live Refresh')}</span>
                </button>

                <button 
                  onClick={handleDetectLocation} 
                  disabled={isDetecting}
                  className="flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 rounded-xl transition-all cursor-pointer text-xs font-semibold shadow-xs"
                  title={lang === 'bn' ? 'জিপিএস অবস্থান রিফ্রেশ করুন' : 'Refresh GPS Location'}
                  aria-label="Refresh GPS Location"
                >
                  <Navigation className={`w-3.5 h-3.5 ${isDetecting ? 'animate-spin' : ''}`} />
                  <span>{isDetecting ? (lang === 'bn' ? 'শনাক্ত হচ্ছে...' : 'Detecting...') : (lang === 'bn' ? 'জিপিএস রিফ্রেশ' : 'Refresh GPS')}</span>
                </button>
              </div>
            </div>

            {weather ? (
              <div className="space-y-3 sm:space-y-3.5">
                {/* High-resolution AI weather banner */}
                {weather.isWeatherNext3 && (
                  <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 text-white p-3 rounded-xl border border-blue-400/25 shadow-xs relative overflow-hidden">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="p-1.5 bg-blue-500/20 rounded-lg border border-blue-400/30 shrink-0">
                          <Satellite className="w-3.5 h-3.5 text-blue-300 animate-pulse" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-black tracking-widest uppercase text-blue-300">
                              {weather.source === 'google_weather_api' ? 'Google Maps Live API' : 'AgroCast AI (Open-Meteo)'}
                            </span>
                            <span className="text-[11px] bg-emerald-500/25 text-emerald-300 px-1.5 py-0.2 rounded font-bold border border-emerald-400/30">
                              {weather.source === 'google_weather_api' ? 'Live API' : '5 km grid'}
                            </span>
                          </div>
                          <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                            {weather.source === 'google_weather_api'
                              ? (lang === 'bn' ? 'গুগল ম্যাপস লাইভ ওয়েদার এপিআই' : 'Google Maps Platform Live Weather')
                              : (lang === 'bn' ? 'এগ্রোকাস্ট এআই আবহাওয়া মডেল' : 'AgroCast AI Weather Model')}
                          </h4>
                          <div className="mt-0.5 text-[11px] text-blue-200 flex items-center gap-1 font-medium">
                            <span>🔒</span>
                            <span className="truncate">
                              {weather.source === 'google_weather_api'
                                ? (lang === 'bn' ? 'আপনার গুগল ম্যাপস এপিআই কি দ্বারা সরাসরি সংযুক্ত' : 'Live Google Weather API · Authenticated via Secret Key')
                                : (lang === 'bn' ? 'Open-Meteo মডেলের পূর্বাভাস তথ্য' : 'Forecast data from Open-Meteo models')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Primary Temp & Condition Display (Squeezed) */}
                <div className="flex items-center justify-between p-3 sm:p-3.5 rounded-xl bg-stone-50/70 dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-800">
                  <div className="flex items-center space-x-3 sm:space-x-4">
                    <motion.div 
                      animate={{ 
                        y: [0, -3, 0],
                        rotate: [0, 2, 0]
                      }}
                      transition={{ 
                        duration: 4,
                        repeat: Infinity,
                        ease: "easeInOut"
                      }}
                      className="shrink-0"
                    >
                      {weather.condition === 'Sunny' ? (
                        <Sun className="w-12 h-12 sm:w-14 sm:h-14 text-amber-500 drop-shadow-sm" />
                      ) : ['Rainy', 'Showers', 'Thunderstorm'].includes(weather.condition) ? (
                        <CloudRain className="w-12 h-12 sm:w-14 sm:h-14 text-sky-500 drop-shadow-sm" />
                      ) : (
                        <Cloud className="w-12 h-12 sm:w-14 sm:h-14 text-stone-400 drop-shadow-sm" />
                      )}
                    </motion.div>
                    <div>
                      <div className="flex items-baseline">
                        <span className="text-3xl sm:text-4xl font-extrabold text-stone-900 dark:text-stone-100 tabular-nums">
                          {nb(fmtNum(weather.temp, 1))}
                        </span>
                        <span className="text-lg sm:text-xl font-bold text-blue-600 dark:text-blue-400 ml-1">°C</span>
                      </div>
                      <p className="text-xs sm:text-sm font-bold text-stone-600 dark:text-stone-400 uppercase tracking-wide mt-0.5">
                        {bn ? (CONDITION_BN[weather.condition] ?? weather.condition) : weather.condition === 'Unknown' ? 'No data' : weather.condition}
                      </p>
                    </div>
                  </div>

                  {(weather.rainfall ?? 0) > 0 && (
                    <div className="text-right hidden sm:block">
                      <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                        {lang === 'bn' ? 'বৃষ্টিপাত' : 'Precipitation'}
                      </span>
                      <span className="text-sm font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                        {nb(fmtNum(weather.rainfall, 1))} mm
                      </span>
                    </div>
                  )}
                </div>

                {/* 4 Primary Weather Metrics Grid (Squeezed) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                  <Tooltip content={getHumidityTooltip(weather.humidity) || ""}>
                    <motion.div 
                      whileHover={{ y: -1 }}
                      className="bg-stone-50/70 dark:bg-stone-800/60 p-2.5 sm:p-3 rounded-xl border border-stone-200/80 dark:border-stone-700/70 shadow-xs h-full"
                    >
                      <div className="flex items-center text-blue-600 dark:text-blue-400 mb-1">
                        <div className="p-1 bg-white dark:bg-stone-700 rounded-lg shadow-xs mr-1.5 shrink-0">
                          <Droplets className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-xs font-semibold text-stone-600 dark:text-stone-300 truncate">{t.humidity}</span>
                      </div>
                      <span className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                        {weather.humidity === undefined ? '—' : `${nb(weather.humidity.toFixed(1))}%`}
                      </span>
                    </motion.div>
                  </Tooltip>
                
                  <Tooltip content={getWindTooltip(weather.windSpeed) || ""}>
                    <motion.div 
                      whileHover={{ y: -1 }}
                      className="bg-stone-50/70 dark:bg-stone-800/60 p-2.5 sm:p-3 rounded-xl border border-stone-200/80 dark:border-stone-700/70 shadow-xs h-full"
                    >
                      <div className="flex items-center text-indigo-600 dark:text-indigo-400 mb-1">
                        <div className="p-1 bg-white dark:bg-stone-700 rounded-lg shadow-xs mr-1.5 shrink-0">
                          <Wind className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-xs font-semibold text-stone-600 dark:text-stone-300 truncate">{t.windSpeed}</span>
                      </div>
                      <div className="flex items-baseline">
                        <span className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                          {nb(fmtNum(weather.windSpeed, 1))}
                        </span>
                        <span className="text-[11px] font-medium text-stone-400 ml-1">km/h</span>
                      </div>
                    </motion.div>
                  </Tooltip>

                  <Tooltip content={getRainTooltip(weather.rainChance) || ""}>
                    <motion.div 
                      whileHover={{ y: -1 }}
                      className="bg-stone-50/70 dark:bg-stone-800/60 p-2.5 sm:p-3 rounded-xl border border-stone-200/80 dark:border-stone-700/70 shadow-xs h-full"
                    >
                      <div className="flex items-center text-cyan-600 dark:text-cyan-400 mb-1">
                        <div className="p-1 bg-white dark:bg-stone-700 rounded-lg shadow-xs mr-1.5 shrink-0">
                          <CloudRain className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-xs font-semibold text-stone-600 dark:text-stone-300 truncate">{t.rainChance}</span>
                      </div>
                      <span className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                        {weather.rainChance === undefined ? '—' : `${nb(weather.rainChance)}%`}
                      </span>
                    </motion.div>
                  </Tooltip>

                  <Tooltip content={getUvTooltip(weather.uvIndex) || ""}>
                    <motion.div 
                      whileHover={{ y: -1 }}
                      className="bg-stone-50/70 dark:bg-stone-800/60 p-2.5 sm:p-3 rounded-xl border border-stone-200/80 dark:border-stone-700/70 shadow-xs h-full"
                    >
                      <div className="flex items-center text-amber-600 dark:text-amber-400 mb-1">
                        <div className="p-1 bg-white dark:bg-stone-700 rounded-lg shadow-xs mr-1.5 shrink-0">
                          <Sun className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-xs font-semibold text-stone-600 dark:text-stone-300 truncate">{t.uvIndex}</span>
                      </div>
                      <span className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                        {weather.uvIndex === undefined ? '—' : nb(weather.uvIndex)}
                      </span>
                    </motion.div>
                  </Tooltip>
                </div>

                {/* High-resolution agro-meteorology cards */}
                {weather.isWeatherNext3 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-300 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        {lang === 'bn' ? 'কৃষি-আবহাওয়া ও মাইক্রোক্লাইমেট' : 'Agro-Microclimate Insights'}
                      </h4>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                      {/* 100m Canopy Wind */}
                      <div className="bg-sky-50/60 dark:bg-sky-950/30 p-2.5 rounded-xl border border-sky-100 dark:border-sky-900/40">
                        <div className="flex items-center gap-1 text-sky-700 dark:text-sky-300 mb-1">
                          <Wind className="w-3 h-3" />
                          <span className="text-[11px] font-bold uppercase tracking-wider truncate">
                            {lang === 'bn' ? '১০০মি বাতাস' : 'Wind at 100 m'}
                          </span>
                        </div>
                        <div className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 tabular-nums">
                          {nb(fmtNum(numOrUndef(weather.boundaryWind100m), 1))}
                          <span className="text-[11px] text-gray-500 ml-0.5 font-normal">km/h</span>
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {lang === 'bn' ? 'স্প্রে ড্রিফট ঝুঁকি' : 'Spray drift risk'}
                        </p>
                      </div>

                      {/* Solar Irradiance DNI */}
                      <div className="bg-amber-50/60 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-100 dark:border-amber-900/40">
                        <div className="flex items-center gap-1 text-amber-700 dark:text-amber-300 mb-1">
                          <Sun className="w-3 h-3" />
                          <span className="text-[11px] font-bold uppercase tracking-wider truncate">
                            {lang === 'bn' ? 'সৌর বিকিরণ' : 'Solar DNI'}
                          </span>
                        </div>
                        <div className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 tabular-nums">
                          {nb(fmtNum(numOrUndef(weather.solarRadiationDNI)))}
                          <span className="text-[11px] text-gray-500 ml-0.5 font-normal">W/m²</span>
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {lang === 'bn' ? 'সোলার পাম্প/সালোকসংশ্লেষণ' : 'Solar pump/photosynthesis'}
                        </p>
                      </div>

                      {/* Dew Point & Blight Risk */}
                      <div className="bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                            <ShieldAlert className="w-3 h-3" />
                            <span className="text-[11px] font-bold uppercase tracking-wider truncate">
                              {lang === 'bn' ? 'ছত্রাক ঝুঁকি' : 'Blight Risk'}
                            </span>
                          </div>
                          {/* Shown only when the feed assessed it; a missing value is not "low". */}
                          {weather.fungalBlightRisk ? (
                            <span className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold uppercase ${
                              weather.fungalBlightRisk === 'high'
                                ? 'bg-red-100 text-red-700'
                                : weather.fungalBlightRisk === 'moderate'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}>
                              {weather.fungalBlightRisk}
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold text-stone-500">—</span>
                          )}
                        </div>
                        <div className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 tabular-nums">
                          {weather.dewPoint !== undefined ? `${nb(weather.dewPoint.toFixed(1))}°C` : '—'}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {weather.dewPointDepression !== undefined 
                            ? (lang === 'bn' ? `শিশিরাঙ্ক ${nb(weather.dewPointDepression.toFixed(1))}°C` : `Depr: ${weather.dewPointDepression.toFixed(1)}°C`)
                            : (lang === 'bn' ? 'তথ্য নেই' : 'Depression: N/A')}
                        </p>
                      </div>

                      {/* Rain Range */}
                      <div className="bg-sky-50/60 dark:bg-sky-950/30 p-2.5 rounded-xl border border-sky-100 dark:border-sky-900/40">
                        <div className="flex items-center gap-1 text-sky-700 dark:text-sky-300 mb-1">
                          <CloudRain className="w-3 h-3" />
                          <span className="text-[11px] font-bold uppercase tracking-wider truncate">
                            {lang === 'bn' ? 'আজকের বৃষ্টি' : 'Rain today'}
                          </span>
                        </div>
                        <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                          {nb(fmtNum(numOrUndef(weather.expectedRainToday), 1))}
                          <span className="text-[11px] text-stone-500 ml-0.5 font-normal">mm</span>
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {lang === 'bn' ? 'আজকের মোট পূর্বাভাস' : 'Forecast total today'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 48-Hour Probabilistic Precipitation Risk Envelope */}
                <PrecipitationRiskCurve
                  data={weather.hourlySpread || []}
                  lang={lang}
                  safeSprayingWindow={localizeSprayWindow(weather.safeSprayingWindow, bn)}
                  safeWindowDetail={weather.safeWindowDetail}
                />

                {/* 24-Hour AI Hourly Timeline (Squeezed) */}
                {weather.hourlyForecast && weather.hourlyForecast.length > 0 && (
                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-300 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        <span>{t.hourlyForecastTrend || '24-Hour AI Weather Trend'}</span>
                      </h4>
                      <span className="text-[11px] font-medium text-stone-400 uppercase tracking-wider">
                        {lang === 'bn' ? 'প্রতি ঘণ্টা' : 'Hourly'}
                      </span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-2 pt-0.5 scrollbar-thin">
                      {weather.hourlyForecast.map((hour, idx) => (
                        <div 
                          key={idx} 
                          className={`shrink-0 flex flex-col items-center justify-between p-2 rounded-xl border text-center min-w-[62px] transition-all ${
                            idx === 0 
                              ? 'bg-blue-600 text-white border-blue-700 shadow-sm' 
                              : 'bg-stone-50 dark:bg-stone-800/60 text-stone-800 dark:text-stone-200 border-stone-200/70 dark:border-stone-700/70'
                          }`}
                        >
                          <span className={`text-[11px] font-semibold ${idx === 0 ? 'text-blue-100' : 'text-stone-500 dark:text-stone-400'}`}>
                            {idx === 0 ? (lang === 'bn' ? 'এখন' : 'Now') : (timeLabel(hour.rawTime, bn) ?? hour.time)}
                          </span>
                          <div className="my-1">
                            {hour.condition === 'Sunny' ? (
                              <Sun className={`w-4 h-4 ${idx === 0 ? 'text-yellow-300' : 'text-yellow-500'}`} />
                            ) : hour.condition === 'Rainy' || hour.condition === 'Showers' ? (
                              <CloudRain className={`w-4 h-4 ${idx === 0 ? 'text-cyan-200' : 'text-blue-500'}`} />
                            ) : (
                              <Cloud className={`w-4 h-4 ${idx === 0 ? 'text-blue-200' : 'text-blue-400'}`} />
                            )}
                          </div>
                          <span className="text-xs font-bold tabular-nums">{hour.temp === undefined ? '—' : `${nb(Math.round(hour.temp))}°C`}</span>
                          <div className="mt-0.5 flex items-center gap-0.5 text-[11px]">
                            <Droplets className={`w-2 h-2 ${idx === 0 ? 'text-cyan-200' : 'text-blue-500'}`} />
                            <span className={idx === 0 ? 'text-blue-100 font-bold' : 'text-blue-600 dark:text-blue-400 font-bold'}>
                              {hour.rainProb === undefined ? '—' : `${nb(hour.rainProb)}%`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Soil & Hydrology Insights Section (Squeezed) */}
                {(weather.soilMoisture !== undefined || weather.soilPH !== undefined || weather.safeSprayingWindow) && (
                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800">
                    <h4 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-2 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                      {lang === 'bn' ? 'মাটি ও সেচ সংক্রান্ত অন্তর্দৃষ্টি' : 'Soil & Hydrology Insights'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {weather.soilMoisture !== undefined && (
                        <div className="flex items-start gap-2 bg-stone-50 dark:bg-stone-800/50 p-2.5 rounded-xl border border-stone-200/60 dark:border-stone-700/60">
                          <Droplets className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-stone-800 dark:text-stone-200">
                              {lang === 'bn' ? 'মাটির আর্দ্রতা (০-৭ সেমি)' : 'Soil Moisture (0-7cm)'}
                            </p>
                            <p className="text-stone-600 dark:text-stone-400 mt-0.5">
                              <span className="font-bold">{nb(weather.soilMoisture)} m³/m³</span>
                              {weather.evapotranspiration !== undefined && ` • বাষ্পীভবন: ${nb(weather.evapotranspiration)} mm/দিন`}
                            </p>
                          </div>
                        </div>
                      )}
                      {weather.soilPH !== undefined && (
                        <div className="flex items-start gap-2 bg-stone-50 dark:bg-stone-800/50 p-2.5 rounded-xl border border-stone-200/60 dark:border-stone-700/60">
                          <Thermometer className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-stone-800 dark:text-stone-200">
                              {lang === 'bn' ? 'মাটির গুণমান' : 'Soil Properties'}
                            </p>
                            <p className="text-stone-600 dark:text-stone-400 mt-0.5">
                              pH: <span className="font-bold">{nb(weather.soilPH)}</span> | 
                              নাইট্রোজেন: <span className="font-bold">{nb(weather.soilNitrogen)} g/kg</span>
                            </p>
                          </div>
                        </div>
                      )}
                      {weather.safeSprayingWindow && (
                        <div className="sm:col-span-2 flex items-start gap-2 bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                          <TestTube className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                              {lang === 'bn' ? 'নিরাপদ স্প্রে উইন্ডো' : 'Safe Spraying Window'}
                            </p>
                            <p className="text-stone-600 dark:text-stone-300 mt-0.5 font-medium">
                              {localizeSprayWindow(weather.safeSprayingWindow, bn)}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Historical Climate Comparison (Squeezed) */}
                {(weather.historicalAvgMax !== undefined || weather.historicalToday !== undefined) && (
                  <div className="bg-blue-50/40 dark:bg-blue-950/20 p-2.5 sm:p-3 rounded-xl border border-blue-100/70 dark:border-blue-900/40 text-xs">
                    <div className="flex items-center gap-2 mb-1.5">
                      <History className="w-3.5 h-3.5 text-blue-600" />
                      <h4 className="font-bold text-stone-800 dark:text-stone-200">
                        {lang === 'bn' ? 'ঐতিহাসিক জলবায়ু তুলনা' : 'Historical Climate Comparison'}
                      </h4>
                    </div>
                    {weather.historicalToday && (
                      <div className="flex flex-wrap gap-3 text-stone-700 dark:text-stone-300 mb-1.5 font-medium">
                        <span className="text-stone-500 dark:text-stone-400">
                          {lang === 'bn' ? 'গত বছর এই দিনে:' : 'This day last year:'}
                        </span>
                        <span className="flex items-center gap-1">
                          <Thermometer className="w-3 h-3 text-red-500" /> {bn ? 'সর্বোচ্চ' : 'Max'}: {nb(weather.historicalToday.maxTemp)}°C
                        </span>
                        <span className="flex items-center gap-1">
                          <Thermometer className="w-3 h-3 text-blue-500" /> {bn ? 'সর্বনিম্ন' : 'Min'}: {nb(weather.historicalToday.minTemp)}°C
                        </span>
                        <span className="flex items-center gap-1">
                          <CloudRain className="w-3 h-3 text-cyan-500" /> {bn ? 'বৃষ্টি' : 'Rain'}: {nb(weather.historicalToday.rain)}mm
                        </span>
                      </div>
                    )}
                    {weather.historicalAvgMax !== undefined && (() => {
                      // Compare like with like: the highest temperature expected
                      // over the next 24 hours against this month's average daily
                      // high, not the current reading against a day-and-night mean.
                      const avgMax = weather.historicalAvgMax;
                      const forecastHigh = Math.max(
                        ...(weather.temp === undefined ? [] : [weather.temp]),
                        ...(weather.hourlyForecast || []).slice(0, 24).map(h => h.temp).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
                      );
                      const diff = forecastHigh - avgMax;
                      const nearNormal = Math.abs(diff) < 0.5;
                      return (
                        <p className="text-stone-600 dark:text-stone-400 leading-relaxed">
                          {lang === 'bn'
                            ? `গত ৫ বছরে এই মাসে দিনের গড় সর্বোচ্চ তাপমাত্রা ছিল ${nb(avgMax.toFixed(1))}°C। আগামী ২৪ ঘণ্টার সর্বোচ্চ তাপমাত্রা (${nb(forecastHigh.toFixed(1))}°C) ${nearNormal ? 'স্বাভাবিকের কাছাকাছি' : `স্বাভাবিকের চেয়ে ${nb(Math.abs(diff).toFixed(1))}°C ${diff > 0 ? 'বেশি' : 'কম'}`}।`
                            : `Over the last 5 years, days this month reached an average high of ${avgMax.toFixed(1)}°C. The high over the next 24 hours (${forecastHigh.toFixed(1)}°C) is ${nearNormal ? 'close to normal' : `${Math.abs(diff).toFixed(1)}°C ${diff > 0 ? 'above' : 'below'} that`}.`}
                        </p>
                      );
                    })()}
                  </div>
                )}

                {lastUpdated && (
                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-[11px] text-stone-400">
                    <span className="font-medium uppercase tracking-wider">{lang === 'bn' ? 'সর্বশেষ আপডেট' : 'Last Updated'}</span>
                    <span className="font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-full">{timeLabel(lastUpdated, bn)}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                <p className="text-stone-400 font-semibold text-xs tracking-wider">
                  {lang === 'bn' ? 'আবহাওয়া ডেটা লোড হচ্ছে...' : 'Fetching Weather...'}
                </p>
              </div>
            )}
          </motion.div>

          {/* Hour-by-hour forecast in a toggle below the top card */}
          {globalLocation && weather && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowSensorMetrology(!showSensorMetrology)}
                className="w-full flex items-center justify-between p-3 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800/60 transition-all cursor-pointer shadow-xs text-left"
              >
                <div className="flex items-center space-x-2.5">
                  <div className="p-1.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 shrink-0">
                    <Sliders className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="font-semibold text-xs sm:text-sm text-stone-900 dark:text-stone-100">
                      {lang === 'bn' ? 'ঘণ্টাভিত্তিক পূর্বাভাস দেখুন' : 'Show hour-by-hour forecast'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center space-x-1 text-stone-500">
                  <span className="text-xs font-medium hidden sm:inline">
                    {showSensorMetrology 
                      ? (lang === 'bn' ? 'লুকান' : 'Hide') 
                      : (lang === 'bn' ? 'দেখুন' : 'Show')}
                  </span>
                  {showSensorMetrology ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </button>

              <AnimatePresence>
                {showSensorMetrology && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden pt-3"
                  >
                    <MicroclimateRadarSimulator
                      lang={lang}
                      coords={globalLocation}
                      hourlyForecast={hourlyPoints}
                      currentTemp={weather?.temp}
                      currentWind={weather?.windSpeed}
                      currentRainProb={weather?.rainChance}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Interactive Google Maps Farm Location & Weather Pin */}
          {globalLocation && (
            <GoogleWeatherMap
              coords={globalLocation}
              temp={weather?.temp}
              condition={weather?.condition}
              rainChance={weather?.rainChance}
              lang={lang}
            />
          )}
          </DetailsWrap>
        </div>
      )}
    </motion.div>
  );
}
