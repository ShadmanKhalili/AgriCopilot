/**
 * One name for each thing the farmer sees. Navigation, headings, page titles and
 * the Home grid all read from here; never write these names out anywhere else.
 */
import { ASSISTANT_NAME } from './assistant';

export { ASSISTANT_NAME };

type Name = { readonly bn: string; readonly en: string };

export const NAMES = {
  app: { bn: 'স্মার্ট কৃষি সেবা', en: 'Smart Agri-Tools' },
  home: { bn: 'হোম', en: 'Home' },
  cropDoctor: { bn: 'ফসলের ডাক্তার', en: 'Crop doctor' },
  assistant: ASSISTANT_NAME,
  market: { bn: 'বাজার দর', en: 'Market price' },
  farmRecord: { bn: 'খামারের খাতা', en: 'Farm record' },
  schemes: { bn: 'সরকারি সুবিধা', en: 'Government benefits' },
  weather: { bn: 'আবহাওয়া', en: 'Weather' },
  profit: { bn: 'লাভ-খরচ', en: 'Profit and cost' },
  experts: { bn: 'বিশেষজ্ঞ', en: 'Experts' },
  climate: { bn: 'দুর্যোগ ও জলবায়ু গাইড', en: 'Disaster and climate guide' },
  pestRadar: { bn: 'এলাকার রোগ-পোকা', en: 'Pests and diseases nearby' },
  grading: { bn: 'ফসলের মান যাচাই', en: 'Crop quality check' },
} as const satisfies Record<string, Name>;
