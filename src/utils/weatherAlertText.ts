import type { Language } from './translations';
import { toBn } from './banglaNum';
import { timeLabel } from './bnTime';

/**
 * Plain words for a weather warning, shared by the Weather screen and the
 * warning card on Home, so both say the same thing.
 */

export type WeatherAlertKind = 'heavy_rain' | 'storm' | 'blight' | 'heat' | 'wind' | 'official';

export interface WeatherAlertFacts {
  rainChance?: number;
  humidity?: number;
  dewPointDepression?: number;
  heatIndex?: number;
  wind?: number;
  gust?: number;
}

export interface WeatherAlertItem {
  id: string;
  event: string;
  severity: 'minor' | 'moderate' | 'severe' | 'extreme';
  headline: string;
  description: string;
  effective: string;
  expires: string;
  agroImpact: string;
  kind?: WeatherAlertKind;
  facts?: WeatherAlertFacts;
  dataSource?: {
    name: string;
    authorityUri: string;
  };
}

export interface LocalText {
  title: string;
  explain: string;
  advice: string;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Farmer-level text per generated alert kind, in both languages. Returns null for official/unknown kinds. */
export function localText(alert: WeatherAlertItem, lang: Language): LocalText | null {
  const f = alert.facts || {};
  const bn = lang === 'bn';
  const n = (v: number) => (bn ? toBn(Math.round(v)) : String(Math.round(v)));
  const n1 = (v: number) => (bn ? toBn(v.toFixed(1)) : v.toFixed(1));

  switch (alert.kind) {
    case 'heavy_rain':
      return bn
        ? {
            title: 'ভারী বৃষ্টির সম্ভাবনা',
            explain: `${isNum(f.rainChance) ? `বৃষ্টির সম্ভাবনা ${n(f.rainChance)}%। ` : ''}নিচু জমিতে পানি জমতে পারে।`,
            advice: 'জমির নালা পরিষ্কার রাখুন। আজ স্প্রে বা সার দেবেন না।',
          }
        : {
            title: 'Heavy rain likely',
            explain: `${isNum(f.rainChance) ? `Chance of rain is ${n(f.rainChance)}%. ` : ''}Water may collect in low fields.`,
            advice: 'Keep field drains clear. Do not spray or apply fertilizer today.',
          };
    case 'storm':
      return bn
        ? {
            title: 'ঝড়ো বৃষ্টির সতর্কতা',
            explain: `আগামী দুই দিনে ঝড়ের সঙ্গে ভারী বৃষ্টি হতে পারে।${isNum(f.rainChance) ? ` বৃষ্টির সম্ভাবনা ${n(f.rainChance)}%।` : ''}`,
            advice: 'জমির নালা পরিষ্কার রাখুন। কাটা ফসল ঢেকে রাখুন। বৃষ্টির আগে সার দেবেন না।',
          }
        : {
            title: 'Storm and heavy rain warning',
            explain: `Heavy rain with storms may come in the next 2 days.${isNum(f.rainChance) ? ` Chance of rain is ${n(f.rainChance)}%.` : ''}`,
            advice: 'Keep field drains clear. Cover harvested crops. Do not apply fertilizer before the rain.',
          };
    case 'blight':
      return bn
        ? {
            title: 'রোগের ঝুঁকি বেশি (ব্লাইট)',
            explain: `${isNum(f.humidity) ? `বাতাসে আর্দ্রতা ${n(f.humidity)}%। ` : ''}এমন আবহাওয়ায় আলু ও ধানে ছত্রাকের রোগ দ্রুত ছড়ায়।`,
            advice: 'আজই আলু ও বোরো বীজতলা দেখুন। রোগের লক্ষণ দেখলে কৃষি কর্মকর্তাকে দেখান বা ১৬১২৩ নম্বরে ফোন করুন।',
          }
        : {
            title: 'High risk of blight disease',
            explain: `${isNum(f.humidity) ? `Air humidity is ${n(f.humidity)}%. ` : ''}In this weather, fungal diseases spread fast in potato and rice.`,
            advice: 'Check potato and boro seedbeds today. If you see signs of disease, show your agriculture officer or call 16123.',
          };
    case 'heat':
      return bn
        ? {
            title: 'তীব্র গরম',
            explain: `${isNum(f.heatIndex) ? `অনুভূত তাপমাত্রা ${n1(f.heatIndex)}°সে। ` : ''}গরমে মাটি তাড়াতাড়ি শুকায়। ফুল আসা ফসল ও গবাদি পশুর ক্ষতি হতে পারে।`,
            advice: 'ধানের জমিতে ৫-৭ সেমি পানি রাখুন (ধান কাটার আগের দুই সপ্তাহে নয়)। দুপুরে স্প্রে করবেন না। পশুকে ছায়া ও পানি দিন।',
          }
        : {
            title: 'Very hot weather',
            explain: `${isNum(f.heatIndex) ? `It feels like ${n1(f.heatIndex)}°C. ` : ''}Soil dries fast. Flowering crops and farm animals can be hurt.`,
            advice: 'Keep 5-7 cm of water in paddy fields (not in the last two weeks before harvest). Do not spray at midday. Give animals shade and water.',
          };
    case 'wind':
      return bn
        ? {
            title: 'জোর বাতাস, স্প্রে করবেন না',
            explain: `${isNum(f.wind) ? `বাতাসের গতি ঘণ্টায় ${n(f.wind)} কিমি` : 'বাতাস জোরে বইছে'}${isNum(f.gust) ? `, দমকা বাতাস ${n(f.gust)} কিমি পর্যন্ত` : ''}। স্প্রে উড়ে যাবে।`,
            advice: 'এখন কীটনাশক বা সার স্প্রে করবেন না। বাতাস কমলে করুন।',
          }
        : {
            title: 'Strong wind, do not spray',
            explain: `${isNum(f.wind) ? `Wind speed is ${n(f.wind)} km/h` : 'The wind is strong'}${isNum(f.gust) ? `, gusts up to ${n(f.gust)} km/h` : ''}. Spray will blow away.`,
            advice: 'Do not spray pesticide or fertilizer now. Wait until the wind is calmer.',
          };
    case 'official':
      return bn
        ? {
            title: 'আবহাওয়া দপ্তরের সতর্কতা',
            explain: `সরকারি সতর্কতা জারি হয়েছে (ইংরেজিতে): ${alert.headline || alert.event}`,
            advice: 'বাইরের কাজ ও স্প্রে বন্ধ রাখুন। জমির নালা পরিষ্কার রাখুন। কাটা ফসল ও পশু নিরাপদ জায়গায় রাখুন।',
          }
        : null;
    default:
      return null;
  }
}

const RANK: Record<string, number> = { extreme: 3, severe: 2, moderate: 1, minor: 0 };

/** Most severe first; equal ones keep the order they came in. */
export const sortAlerts = (alerts: WeatherAlertItem[] | undefined | null): WeatherAlertItem[] =>
  (Array.isArray(alerts) ? alerts : [])
    .map((a, i) => ({ a, i }))
    .sort((x, y) => (RANK[y.a.severity] ?? 0) - (RANK[x.a.severity] ?? 0) || x.i - y.i)
    .map((x) => x.a);

const DAY_MS = 86_400_000;
const dhakaDayNumber = (ms: number): number => Math.floor((ms + 6 * 3_600_000) / DAY_MS);

/** "আগামীকাল দুপুর ২টা পর্যন্ত" / "Until tomorrow 2 PM", or null when the time cannot be read. */
export function validUntilText(expires: string, bn: boolean, now: number = Date.now()): string | null {
  const at = Date.parse(expires);
  if (!Number.isFinite(at)) return null;
  // To the nearest hour: minutes would pretend to an accuracy a forecast does not have.
  const rounded = Math.round(at / 3_600_000) * 3_600_000;
  const clock = timeLabel(new Date(rounded).toISOString(), bn);
  const days = dhakaDayNumber(rounded) - dhakaDayNumber(now);
  if (!clock || rounded < now - 3_600_000) return null;
  const day = days <= 0 ? (bn ? 'আজ' : 'today')
    : days === 1 ? (bn ? 'আগামীকাল' : 'tomorrow')
    : (bn ? `${toBn(days)} দিন পর` : `in ${days} days`);
  return bn ? `${day} ${clock} পর্যন্ত` : `Until ${day} ${clock}`;
}
