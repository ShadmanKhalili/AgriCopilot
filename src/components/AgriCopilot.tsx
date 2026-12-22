import React, { useState, useRef, useEffect, lazy, Suspense } from 'react';
import { Camera, Loader2, Leaf, Volume2, Sparkles, HelpCircle, Calendar, MapPin, Navigation, Send, User, Bot, MessageSquare, AlertTriangle, CheckCircle2, Plus, X, ShieldAlert, Search, Globe, Radar, ThumbsUp, ThumbsDown, Bug, Activity, Share2, Download, Image as ImageIcon, Copy, Calculator, TrendingUp, Waves, Satellite, Cloud, ArrowRight, ArrowUpRight, Mic, MicOff, Video, Compass, RotateCcw, Briefcase, FileText, Printer, HeartHandshake, BellRing } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { toPng } from 'html-to-image';
import { diagnoseCrop, deepDiagnoseCrop, generateSpeech, translateText, summarizeConversation, isAbortError } from '../services/ai';
import { askAssistant, AssistantError, assistantErrorMessage } from '../services/assistant';
import { getOrCreateMainThread, appendMessage } from '../services/assistantThreads';
import { SOURCE_LABELS, type AssistantProposal, type OpenScreen } from '../constants/assistant';
import { answerToolCalls, lateFailureMessage, proposalToolCall, resultMessage } from '../services/assistantActions';
import { buildDiagnosisHeadline, buildDiagnosisSummary, toAssistantHistory } from './cropDoctorSummary';
import {
  cardOutcome,
  expertSeedFrom,
  hasAnswerExtras,
  openScreenTarget,
  requestLocation,
  screensForHost,
  todayForRequest,
  visibleOpenScreens,
  visibleProposals,
  withoutAnswerExtras,
} from './assistant/assistantView';
import { AnswerExtras } from './assistant/AnswerExtras';
import { useProposalFlow, type CardEnd } from './assistant/useProposalFlow';
import { getTodayReading } from '../hooks/useTodayWeather';
import { collection, addDoc, doc, updateDoc, query, where, getDocs, limit, orderBy } from 'firebase/firestore';
import { db } from '../firestore';
import { auth } from '../firebase';
import { useAuth } from './AuthProvider';
import toast from 'react-hot-toast';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrorHandler';
import { useUsageTracking } from '../hooks/useUsageTracking';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { translations, Language } from '../utils/translations';
import { resizeImage } from '../utils/imageOptimizer';
import { computeFocusCrop } from '../utils/imageCapture';
import { diagnosisConfidence, confidenceValue, normalizeDiseaseCandidates, ESCALATION_THRESHOLD, resolveDiagnosisRecordFields } from '../utils/diagnosisTypes';
import { isSafetyBlockError, safetyBlockMessage } from '../utils/safetyBlock';
import type { DiagnosisImage } from '../utils/diagnosisTypes';
import { motion, AnimatePresence } from 'motion/react';
import Tooltip from './Tooltip';
import LocationDisplay from './LocationDisplay';
import DosageCalculator from './DosageCalculator';
import { geoData } from '../utils/geoData';
import { detectUserLocation } from '../utils/geolocation';
import { recordFarmerInteractionEvent } from '../utils/farmerProfiler';
import { INVESTOR_DEMO_PRESETS, DemoPreset } from '../data/investorDemoPresets';
import toBn from '../utils/banglaNum';
import { aiErrorMessage } from '../utils/aiErrorMessage';
import { describePlace } from '../utils/farmerContext';
import { useUiMode } from '../context/useUiMode';
import { useAppSettings } from '../context/AppSettingsContext';
import { diseaseKeyFor } from '../utils/diseaseKey';
import { sendAreaReport } from '../services/areaReports';
import { addFollowUpTask } from '../services/farmTasks';
import Disclosure from './ui/Disclosure';
import { speakChecked, plainSpeechText } from '../utils/speech';
import { copyText } from '../utils/clipboard';
import ListenButton from './ui/ListenButton';
import {
  buildPrescriptionData,
  topCandidate,
  extractPhiDays,
  type PrescriptionData,
} from '../utils/prescriptionData';

// Heavy, action-triggered panels are split out so the first screen only ships
// what a farmer needs before they interact.
const LiveExpertCall = lazy(() =>
  import('./LiveExpertCall').then((m) => ({ default: m.LiveExpertCall }))
);
const LiveVideoCopilot = lazy(() => import('./LiveVideoCopilot'));
const DigitalPrescriptionModal = lazy(() => import('./DigitalPrescriptionModal'));
const PlantHealthRecoveryTracker = lazy(() => import('./PlantHealthRecoveryTracker'));

const CROPS = ['tomato', 'brinjal', 'paddy', 'chili', 'watermelon', 'potato', 'onion', 'cucumber', 'betelLeaf', 'wheat', 'maize', 'jute', 'sugarcane', 'tea', 'pulse', 'mustard'];

// Visual language: crop emoji for the 20 sample scenario cards (no typing needed)
const SAMPLE_CROP_EMOJI: Record<string, string> = {
  paddy: '🌾', potato: '🥔', tomato: '🍅', brinjal: '🍆', chili: '🌶️', watermelon: '🍉',
  betelLeaf: '🍃', onion: '🧅', maize: '🌽', mustard: '🌼', cucumber: '🥒', jute: '🌿', pulse: '🥣',
};

const SAMPLE_DIAGNOSIS_CASES = [
  {
    crop: 'paddy',
    categoryBn: 'ধান',
    categoryEn: 'Paddy / Rice',
    titleBn: 'ধানের ব্লাস্ট ও পাতা পোড়া রোগ',
    titleEn: 'Rice Blast & Blight',
    descBn: 'পাতায় ডিম্বাকৃতি বাদামি দাগ ও নোড সংক্রমণ',
    descEn: 'Spindle-shaped brown lesions with ash center',
    sampleDiagnosis: {
      disease: 'Rice Blast (Magnaporthe oryzae)',
      diseaseBn: 'ধানের ব্লাস্ট রোগ (ম্যাগনাপর্থে ওরাইজি)',
      confidence: 94,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Fungal infection exacerbated by high humidity and excess nitrogen.',
      organicRemedy: 'Spray neem seed extract (50g/L water) or trichoderma harzianum suspension during early morning.',
      chemicalRemedy: 'Foliar application of Tricyclazole 75 WP @ 0.75g/L water or Nativo 75 WG @ 0.6g/L.',
      verificationAdvice: 'Inspect the leaf collar and panicle neck for characteristic diamond-shaped lesions.',
      symptomsBreakdown: [
        'Spindle-shaped spots with necrotic grey centers on leaf blade',
        'Brown to black discoloration at panicle nodes',
        'Premature leaf senescence and reduced grain filling'
      ]
    }
  },
  {
    crop: 'paddy',
    categoryBn: 'ধান',
    categoryEn: 'Paddy / Rice',
    titleBn: 'ধানের বাদামি গাছফড়িং (বিপিএইচ) ও খোল পোড়া',
    titleEn: 'Rice Brown Plant Hopper & Sheath Blight',
    descBn: 'গাছের গোড়ায় পোকার ঝাঁক ও হপারবার্ন ছোপ',
    descEn: 'Hopper burn circular drying patches with sheath lesions',
    sampleDiagnosis: {
      disease: 'Brown Plant Hopper (BPH) & Sheath Blight (Rhizoctonia solani)',
      diseaseBn: 'বাদামি গাছফড়িং (বিপিএইচ) ও খোল পোড়া রোগ',
      confidence: 92,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Dense planting, stagnant warm water, and excessive urea usage.',
      organicRemedy: 'Drain standing water for 3-4 days to expose base, encourage spiders/mirid bugs, and spray Beauveria bassiana.',
      chemicalRemedy: 'Pymetrozine (Chess 50 WDG) @ 0.6g/L or Dinotefuran 20 SG @ 0.4g/L directed strictly at the plant base.',
      verificationAdvice: 'Part the tillers near ground water level and vigorously shake plants over white paper to count falling nymphs.',
      symptomsBreakdown: [
        'Rapid circular yellowing and drying ("hopper burn") in field patches',
        'Serpentine snake-skin lesions on leaf sheaths just above waterline',
        'Honeydew secretion leading to black sooty mold at tiller bases'
      ]
    }
  },
  {
    crop: 'paddy',
    categoryBn: 'ধান',
    categoryEn: 'Paddy / Rice',
    titleBn: 'ধানের ব্যাক্টেরিয়াল পাতা পোড়া (বিএলবি)',
    titleEn: 'Rice Bacterial Leaf Blight (BLB)',
    descBn: 'পাতার কিনার থেকে ঢেউ খেলানো হলদে দাগ',
    descEn: 'Wavy water-soaked margins turning straw-yellow',
    sampleDiagnosis: {
      disease: 'Bacterial Leaf Blight (Xanthomonas oryzae)',
      diseaseBn: 'ধানের ব্যাক্টেরিয়াল পাতা পোড়া (বিএলবি)',
      confidence: 90,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Bacterial infection spread through storm winds, rain splashing, and injured leaves.',
      organicRemedy: 'Topdress with Muriate of Potash (MoP) 5kg/bigha, spray copper hydroxide 2g/L, and withhold urea application.',
      chemicalRemedy: 'Bismerthiazol (Bactroban) @ 1.5g/L + Copper Oxychloride @ 2g/L or Streptocycline @ 0.2g/L.',
      verificationAdvice: 'Cut freshly infected leaf edge, place in clear glass of water, and look for milky bacterial ooze streaming from cut vein.',
      symptomsBreakdown: [
        'Wavy, undulating lesion margins starting from leaf tips downward',
        'Translucent amber-colored bacterial droplets on early morning dew',
        'Straw-bleached leaves causing complete blighting of upper canopy'
      ]
    }
  },
  {
    crop: 'potato',
    categoryBn: 'আলু',
    categoryEn: 'Potato',
    titleBn: 'আলুর নাবী ধসা (লেসব্লাইট)',
    titleEn: 'Potato Late Blight',
    descBn: 'পাতার কিনারায় ভেজা জলছাপ ও সাদা ছত্রাক',
    descEn: 'Water-soaked lesions with white down on leaf underside',
    sampleDiagnosis: {
      disease: 'Late Blight (Phytophthora infestans)',
      diseaseBn: 'আলুর নাবী ধসা রোগ (ফাইটোপথোরা ইনফেস্ট্যান্স)',
      confidence: 95,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Cold humid weather with persistent fog and prolonged leaf wetness.',
      organicRemedy: 'Apply copper hydroxide dust or Bordeaux mixture (1%) as preventive barrier.',
      chemicalRemedy: 'Mancozeb (Indofil M-45) @ 2g/L or Metalaxyl+Mancozeb (Ridomil Gold) @ 2g/L water.',
      verificationAdvice: 'Check lower leaf undersides in the early morning for delicate white cottony fungal growth.',
      symptomsBreakdown: [
        'Irregular water-soaked spots turning rapidly dark brown to purplish-black',
        'White mildew ring on the underside of infected leaflets',
        'Rotting odor from severely affected foliage canopy'
      ]
    }
  },
  {
    crop: 'potato',
    categoryBn: 'আলু',
    categoryEn: 'Potato',
    titleBn: 'আলুর আগাম ধসা (আর্লি ব্লাইট)',
    titleEn: 'Potato Early Blight',
    descBn: 'পাতায় সমকেন্দ্রিক বলয়াকার বাদামি দাগ',
    descEn: 'Target-board concentric rings on older lower leaves',
    sampleDiagnosis: {
      disease: 'Early Blight (Alternaria solani)',
      diseaseBn: 'আলুর আগাম ধসা রোগ (অল্টারনারিয়া সোলানি)',
      confidence: 89,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Alternating wet and dry periods affecting mature or nitrogen-stressed plants.',
      organicRemedy: 'Apply Trichoderma harzianum or spray garlic extract; remove lower yellow senescent foliage.',
      chemicalRemedy: 'Azoxystrobin + Difenoconazole (Amistar Top) @ 1ml/L or Chlorothalonil @ 2g/L.',
      verificationAdvice: 'Examine dark spots under sunlight to observe clear circular rings like an archery target.',
      symptomsBreakdown: [
        'Dark brown necrotic spots surrounded by chlorotic yellow halos',
        'Characteristic concentric target-board ridges within lesions',
        'Premature defoliation of lower leaves moving upward'
      ]
    }
  },
  {
    crop: 'tomato',
    categoryBn: 'টমেটো',
    categoryEn: 'Tomato',
    titleBn: 'টমেটোর পাতা কোঁকড়ানো ভাইরাস (ToLCV)',
    titleEn: 'Tomato Leaf Curl Virus',
    descBn: 'পাতা উপরের দিকে কুঁকড়ে যাওয়া ও শিরা হলুদ',
    descEn: 'Upward leaf curling, thickening, and stunted terminal growth',
    sampleDiagnosis: {
      disease: 'Tomato Leaf Curl Virus (ToLCV)',
      diseaseBn: 'টমেটোর পাতা কোঁকড়ানো ভাইরাস (ToLCV)',
      confidence: 91,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Whitefly (Bemisia tabaci) transmission under dry warm conditions.',
      organicRemedy: 'Erect yellow sticky traps (1 trap/100 sq meters) and spray soap-water emulsion (5ml/L).',
      chemicalRemedy: 'Imidacloprid (Admire 200 SL) @ 0.5ml/L or Acetamiprid @ 0.5g/L to control vector.',
      verificationAdvice: 'Check young apical shoots for upward cupping and observe whitefly activity on undersides.',
      symptomsBreakdown: [
        'Severe upward curling and crinkling of young leaflets',
        'Interveinal chlorosis with prominent thickened vein networks',
        'Stunted internode elongation with bushy canopy cluster'
      ]
    }
  },
  {
    crop: 'tomato',
    categoryBn: 'টমেটো',
    categoryEn: 'Tomato',
    titleBn: 'টমেটোর নাবী ধসা ও ফল পচা',
    titleEn: 'Tomato Late Blight & Fruit Rot',
    descBn: 'কাঁচা ফলে তামাটে শক্ত দাগ ও পাতার ডগা পচন',
    descEn: 'Greasy bronze blotches on green fruit with stem rotting',
    sampleDiagnosis: {
      disease: 'Late Blight (Phytophthora infestans)',
      diseaseBn: 'টমেটোর নাবী ধসা ও ফল পচা রোগ',
      confidence: 93,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Continuous cloudy overcast skies, high humidity (>90%), and temperatures between 15-22°C.',
      organicRemedy: 'Remove and burn all infected green fruits and lower leaves immediately; spray copper oxychloride 2g/L.',
      chemicalRemedy: 'Dimethomorph + Mancozeb (Acrobat MZ) @ 2g/L or Cymoxanil + Mancozeb (Curzate) @ 2g/L.',
      verificationAdvice: 'Touch infected fruit spots — feel firm, greasy texture without immediate soft watery collapse.',
      symptomsBreakdown: [
        'Dark olivaceous greasy lesions on fruit shoulders',
        'Rapid brown girdling cankers along green stems',
        'White fungal bloom on fruit underside in damp conditions'
      ]
    }
  },
  {
    crop: 'brinjal',
    categoryBn: 'বেগুন',
    categoryEn: 'Brinjal / Eggplant',
    titleBn: 'বেগুনের ডগা ও ফল ছিদ্রকারী পোকা',
    titleEn: 'Brinjal Shoot & Fruit Borer (BSFB)',
    descBn: 'কচি ডগা নুয়ে পড়া ও ফলে ছোট ছিদ্র ও বিষ্ঠা',
    descEn: 'Wilting shoot tips and boreholes plugged with frass',
    sampleDiagnosis: {
      disease: 'Brinjal Fruit & Shoot Borer (Leucinodes orbonalis)',
      diseaseBn: 'বেগুনের ডগা ও ফল ছিদ্রকারী পোকা',
      confidence: 96,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Lepidopteran larvae boring into tender vegetative shoots and developing fruits.',
      organicRemedy: 'Clipping and burying wilted shoots weekly; install Lucin-lure sex pheromone traps @ 4-5 per bigha.',
      chemicalRemedy: 'Spinosad 45 SC (Tracer) @ 0.4ml/L or Chlorantraniliprole 18.5 SC (Coragen) @ 0.3ml/L.',
      verificationAdvice: 'Snap off bent wilted shoot tips — split open lengthwise to spot the pinkish caterpillar inside.',
      symptomsBreakdown: [
        'Sudden wilting and drooping of tender apical shoots',
        'Circular entry boreholes on maturing fruits surrounded by larval frass',
        'Deformed, unmarketable fruits with internal pulp hollowed out'
      ]
    }
  },
  {
    crop: 'brinjal',
    categoryBn: 'বেগুন',
    categoryEn: 'Brinjal / Eggplant',
    titleBn: 'বেগুনের ফোমোপসিস ব্লাইট ও ফল পচা',
    titleEn: 'Brinjal Phomopsis Blight',
    descBn: 'পাতায় বৃত্তাকার দাগ ও ফলে শুকনো বাদামি পচন',
    descEn: 'Concentric lesions with black pycnidia on leaves and fruit',
    sampleDiagnosis: {
      disease: 'Phomopsis Blight (Phomopsis vexans)',
      diseaseBn: 'বেগুনের ফোমোপসিস ব্লাইট ও ফল পচন রোগ',
      confidence: 88,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Fungal spores splashing from old debris under warm rainy conditions.',
      organicRemedy: 'Seed treatment with hot water (50°C for 25 min) and soil drenching with Trichoderma.',
      chemicalRemedy: 'Carbendazim 50 WP @ 1g/L or Mancozeb @ 2.5g/L sprayed every 10-12 days.',
      verificationAdvice: 'Use magnifying lens to see tiny pimple-like black dots (pycnidia) arranged inside leaf spots.',
      symptomsBreakdown: [
        'Circular clearly demarcated brown spots with pale centers on leaves',
        'Sunken brown rotting patches covering large sections of fruit',
        'Mummified black dry fruits clinging to the plant'
      ]
    }
  },
  {
    crop: 'chili',
    categoryBn: 'মরিচ',
    categoryEn: 'Chili / Pepper',
    titleBn: 'মরিচের অ্যানথ্রাকনোজ ও ডাইব্যাক (ফল পচা)',
    titleEn: 'Chili Anthracnose & Dieback',
    descBn: 'পাকা মরিচে গোল দাগ ও ডাল ওপর থেকে শুকানো',
    descEn: 'Sunken necrotic spots on ripe pods and branch dieback',
    sampleDiagnosis: {
      disease: 'Chili Anthracnose (Colletotrichum capsici)',
      diseaseBn: 'মরিচের অ্যানথ্রাকনোজ ও ডাইব্যাক রোগ',
      confidence: 93,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Fungus thriving during high moisture and rainfall when fruits reach turning/red ripe stage.',
      organicRemedy: 'Use disease-free treated seeds, practice 2-year crop rotation, and spray Pseudomonas fluorescens (5g/L).',
      chemicalRemedy: 'Azoxystrobin + Difenoconazole (Amistar Top) @ 1ml/L or Propiconazole (Tilt 250 EC) @ 0.5ml/L.',
      verificationAdvice: 'Inspect ripe pods for concentric rings of tiny black dots surrounded by straw-colored sunken rims.',
      symptomsBreakdown: [
        'Circular, sunken necrotic lesions on ripening and red chili pods',
        'Acervuli forming concentric rings of black dots inside fruit lesions',
        'Twigs drying backward from tip toward the stem axis ("dieback")'
      ]
    }
  },
  {
    crop: 'chili',
    categoryBn: 'মরিচ',
    categoryEn: 'Chili / Pepper',
    titleBn: 'মরিচের থ্রিপস ও মাকড় (পাতা কোঁকড়ানো)',
    titleEn: 'Chili Thrips & Mite Complex (Murda)',
    descBn: 'পাতা নৌকার মতো উল্টে কুঁকড়ে যাওয়া ও খর্বাকৃতি',
    descEn: 'Upward/downward leaf curling with bronzed underside',
    sampleDiagnosis: {
      disease: 'Chili Leaf Curl (Thrips & Yellow Mite Complex)',
      diseaseBn: 'মরিচের থ্রিপস ও মাকড় আক্রমণ (মুড়দা রোগ)',
      confidence: 91,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Combined feeding by tiny sap-sucking yellow mites and thrips in warm weather.',
      organicRemedy: 'Spray neem oil (5ml/L) with soap nut water; dust sulfur (80% WP) @ 2g/L for mites.',
      chemicalRemedy: 'Diafenthiuron 50 WP (Pegasus) @ 1g/L or Fipronil 5 SC @ 1.5ml/L + Abamectin 1.8 EC @ 1ml/L.',
      verificationAdvice: 'Look at the leaf curl: upward boat-shaped = thrips; downward inverted cup = mites.',
      symptomsBreakdown: [
        'Upward boat-shaped curling and brittle leaves caused by thrips',
        'Downward inverted spoon curling and bronzed underside caused by yellow mites',
        'Bud drop and clustering of small terminal rosettes'
      ]
    }
  },
  {
    crop: 'watermelon',
    categoryBn: 'তরমুজ',
    categoryEn: 'Watermelon',
    titleBn: 'তরমুজের আঠা ঝরা রোগ (গামি স্টেম ব্লাইট)',
    titleEn: 'Watermelon Gummy Stem Blight',
    descBn: 'কাণ্ড ফেটে বাদামি আঠালো রস নির্গমন ও পাতা শুকানো',
    descEn: 'Amber gummy exudate oozing from cracked stem crowns',
    sampleDiagnosis: {
      disease: 'Gummy Stem Blight (Didymella bryoniae)',
      diseaseBn: 'তরমুজের আঠা ঝরা রোগ (ডিডিমেলা ব্রায়োনি)',
      confidence: 92,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Soil-borne fungus invading stem wounds during warm temperatures (24-28°C) and high humidity.',
      organicRemedy: 'Avoid stem injuries during weeding; paste Trichoderma harzianum or Bordeaux paste directly onto stem lesions.',
      chemicalRemedy: 'Thiophanate Methyl 70 WP @ 1.5g/L or Tebuconazole + Trifloxystrobin (Nativo) @ 0.6g/L.',
      verificationAdvice: 'Check crown area just above ground line for characteristic cracked bark with dark reddish-brown sticky droplets.',
      symptomsBreakdown: [
        'Water-soaked circular lesions on leaves spreading from margins inward',
        'Stem cracking at ground level with gummy amber fluid exudation',
        'Sudden daytime vine collapse while roots remain structurally intact'
      ]
    }
  },
  {
    crop: 'betelLeaf',
    categoryBn: 'পান',
    categoryEn: 'Betel Leaf / Paan',
    titleBn: 'পানের গোড়া ও মূল পচা রোগ (ফুট রট)',
    titleEn: 'Betel Vine Foot & Root Rot',
    descBn: 'পানের লতা হলদে হয়ে ঢলে পড়া ও গোড়ায় কালো দাগ',
    descEn: 'Sudden vine wilting with black rotting girdles at collar',
    sampleDiagnosis: {
      disease: 'Foot Rot & Leaf Rot (Phytophthora parasitica var. piperina)',
      diseaseBn: 'পানের গোড়া ও লতা পচা রোগ',
      confidence: 94,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Excess dampness, poor drainage in Boroj (pan baroj), and contaminated cuttings.',
      organicRemedy: 'Ensure trench drainage outside Boroj; drench soil with Trichoderma-enriched mustard oil cake.',
      chemicalRemedy: 'Soil drenching with Metalaxyl + Mancozeb (Ridomil Gold) @ 2g/L or Fosetyl-Al (Aliette) @ 2.5g/L.',
      verificationAdvice: 'Gently pull the wilted vine — collar zone slips off easily showing shredded dark brown vascular strands.',
      symptomsBreakdown: [
        'Rapid yellowing and flaccid wilting of leaves from top to bottom',
        'Black collar rot just at soil line that emits foul rotting odor',
        'Wet-oil spot lesions expanding quickly across leaf blades in rainy months'
      ]
    }
  },
  {
    crop: 'onion',
    categoryBn: 'পেঁয়াজ',
    categoryEn: 'Onion',
    titleBn: 'পেঁয়াজের বেগুনি দাগ রোগ (পার্পল ব্লচ)',
    titleEn: 'Onion Purple Blotch',
    descBn: 'পাতায় লম্বাটে বেগুনি কেন্দ্রের দাগ ও ডগা ভাঙা',
    descEn: 'Sunken purplish-brown elliptical leaf spots',
    sampleDiagnosis: {
      disease: 'Purple Blotch (Alternaria porri)',
      diseaseBn: 'পেঁয়াজের বেগুনি দাগ রোগ (অল্টারনারিয়া পরি)',
      confidence: 91,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Spreads during foggy mornings, heavy dews, and temperatures between 21-30°C.',
      organicRemedy: 'Spray garlic clove extract (5%) or copper hydroxide dust; maintain proper furrow drainage.',
      chemicalRemedy: 'Rovral 50 WP (Iprodione) @ 2g/L or Difenoconazole (Score 250 EC) @ 0.5ml/L.',
      verificationAdvice: 'Observe the center of leaf lesions — distinctly purplish or dark violet surrounded by yellow halos.',
      symptomsBreakdown: [
        'Small sunken whitish spots rapidly turning purplish in center',
        'Spots enlarge and girdle the tubular leaf, causing it to snap over',
        'Bulb rot developing in storage starting from infected neck tissues'
      ]
    }
  },
  {
    crop: 'maize',
    categoryBn: 'ভুট্টা',
    categoryEn: 'Maize / Corn',
    titleBn: 'ভুট্টার ফল আর্মিওয়ার্ম কীড়া আক্রমণ',
    titleEn: 'Maize Fall Armyworm (FAW)',
    descBn: 'কচি শিষ ও পাতার গোছায় করাত দিয়ে কাটার মতো ক্ষত',
    descEn: 'Ragged shot-hole defoliation and dense sawdust-like frass in whorl',
    sampleDiagnosis: {
      disease: 'Fall Armyworm (Spodoptera frugiperda)',
      diseaseBn: 'ভুট্টার ফল আর্মিওয়ার্ম কীড়া আক্রমণ',
      confidence: 95,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Invasive noctuid moth larvae actively voracious on young corn whorls.',
      organicRemedy: 'Handpick egg masses; apply fine wood ash or dry sand mixed with neem powder directly inside whorls.',
      chemicalRemedy: 'Emamectin Benzoate 5 SG (Proclaim) @ 1g/L or Spinetoram 11.7 SC (Delegate) @ 0.5ml/L into the whorl.',
      verificationAdvice: 'Look inside the leaf whorl: spot the caterpillar with 4 dark spots arranged in a square on the 8th segment.',
      symptomsBreakdown: [
        'Extensive ragged windowing and "shot-hole" tears in unfurling leaves',
        'Large accumulation of coarse, moist sawdust-like frass inside the central funnel',
        'Bored husks and eaten kernels at the tip of developing ears'
      ]
    }
  },
  {
    crop: 'mustard',
    categoryBn: 'সরিষা',
    categoryEn: 'Mustard',
    titleBn: 'সরিষার জাবপোকা (এফিড) আক্রমণ',
    titleEn: 'Mustard Aphid Infestation',
    descBn: 'মুকুল ও কচি ফলে লাখ লাখ কালচে পোকার আস্তরণ',
    descEn: 'Dense clusters of greenish-black aphids on flowers and pods',
    sampleDiagnosis: {
      disease: 'Mustard Aphid (Lipaphis erysimi)',
      diseaseBn: 'সরিষার জাবপোকা আক্রমণ',
      confidence: 94,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Overcast, calm, cloudy weather with morning fog during flowering and pod development.',
      organicRemedy: 'Spray liquid dish soap solution (5ml/L) or tobacco leaf decoction; conserve ladybird beetles.',
      chemicalRemedy: 'Imidacloprid 200 SL @ 0.5ml/L or Dimethoate 40 EC (Rogor) @ 1.5ml/L in the late afternoon.',
      verificationAdvice: 'Gently shake the flowering twig: sticky honeydew glistening with thousands of tiny sap suckers.',
      symptomsBreakdown: [
        'Curled, yellowed inflorescences incapable of setting healthy pods',
        'Stunted, sickly plants coated with black sooty mold fungus',
        'Shriveled, light grains causing severe oil yield loss'
      ]
    }
  },
  {
    crop: 'cucumber',
    categoryBn: 'শসা ও করলা',
    categoryEn: 'Cucumber / Gourd',
    titleBn: 'শসার ডাউনি মিলডিউ (হলুদ ছোপ রোগ)',
    titleEn: 'Cucumber Downy Mildew',
    descBn: 'পাতার শিরা দিয়ে সীমাবদ্ধ চারকোনা হলুদ ছোপ',
    descEn: 'Angular chlorotic yellow patches delineated by leaf veins',
    sampleDiagnosis: {
      disease: 'Downy Mildew (Pseudoperonospora cubensis)',
      diseaseBn: 'শসা ও লাউ জাতীয় ফসলের ডাউনি মিলডিউ রোগ',
      confidence: 90,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Airborne sporangia germinating rapidly in the presence of free water or morning fog.',
      organicRemedy: 'Trellis vines off wet soil; spray baking soda (5g/L) + neem oil emulsion as preventive.',
      chemicalRemedy: 'Cymoxanil + Mancozeb (Curzate) @ 2g/L or Fenamidone + Mancozeb (Sectin) @ 2g/L.',
      verificationAdvice: 'Flip the leaf over: under every angular yellow spot on the top side, note grayish-purple fuzzy mildew underneath.',
      symptomsBreakdown: [
        'Angular, vein-delimited bright yellow patches on the upper leaf surface',
        'Purplish-brown downy fungal felt on the underside during humid mornings',
        'Leaves crisp and scorch brown, creating a "fired" canopy appearance'
      ]
    }
  },
  {
    crop: 'jute',
    categoryBn: 'পাট',
    categoryEn: 'Jute',
    titleBn: 'পাটের কাণ্ড পচা রোগ (স্টেম রট)',
    titleEn: 'Jute Stem Rot',
    descBn: 'পাটের কাণ্ডে বাদামি ছোপ ও আঁশ ফেটে নষ্ট হওয়া',
    descEn: 'Dark lesions on stem node resulting in shredding fibers',
    sampleDiagnosis: {
      disease: 'Jute Stem Rot (Macrophomina phaseolina)',
      diseaseBn: 'পাটের কাণ্ড পচা রোগ',
      confidence: 89,
      severity: 'Medium',
      qualitativeSeverity: 'Medium',
      cause: 'Seed-borne and soil-borne fungus active in poorly drained soil during monsoon downpours.',
      organicRemedy: 'Seed treatment with Trichoderma; avoid dense broadcast sowing by line sowing with proper spacing.',
      chemicalRemedy: 'Carbendazim 50 WP (Autostin) @ 1.5g/L or Mancozeb @ 2.5g/L sprayed targeting stems.',
      verificationAdvice: 'Peel back bark at infected node: notice charcoal-like black sclerotia embedded in fiber bundles.',
      symptomsBreakdown: [
        'Brown, sunken necrotic spots centered on nodes along the green stem',
        'Fiber decay causing stem lodging and breakage during strong winds',
        'Shredded, black, brittle bark with lost fiber tensile strength'
      ]
    }
  },
  {
    crop: 'watermelon',
    categoryBn: 'তরমুজ',
    categoryEn: 'Watermelon',
    titleBn: 'তরমুজের ফিউজারিয়াম উইল্ট (লতা ঢলে পড়া)',
    titleEn: 'Watermelon Fusarium Wilt',
    descBn: 'হঠাৎ দুপুরের রোদে তরমুজের গাছ নুয়ে পড়ে শুকিয়ে যাওয়া',
    descEn: 'Sudden daytime wilting of runners followed by vine collapse',
    sampleDiagnosis: {
      disease: 'Fusarium Wilt (Fusarium oxysporum f. sp. niveum)',
      diseaseBn: 'তরমুজের ফিউজারিয়াম উইল্ট বা লতা ঢলে পড়া রোগ',
      confidence: 92,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Soil-borne fungal pathogen invading vascular roots in warm sandy soils.',
      organicRemedy: 'Soil solarization; drench root zone with Trichoderma viride enriched vermicompost.',
      chemicalRemedy: 'Carbendazim 50 WP @ 2g/L or Thiophanate-methyl (Topsin-M) @ 1.5g/L drenching around stem base.',
      verificationAdvice: 'Slice base of runner stem vertically: notice reddish-brown vascular discoloration inside.',
      symptomsBreakdown: [
        'Vines wilt during hot midday sun and temporarily recover at night',
        'Permanent yellowing and dry shriveling of runners within 3-4 days',
        'Brown vascular streaks inside stem xylem bundles'
      ]
    }
  },
  {
    crop: 'pulse',
    categoryBn: 'ডাল ও মসুর',
    categoryEn: 'Pulses & Lentil',
    titleBn: 'মসুরের স্টেমফিলিয়াম ব্লাইট (পাতা পোড়া)',
    titleEn: 'Lentil Stemphylium Blight',
    descBn: 'গাছের ডালপালা ও পাতায় বাদামি দাগ হয়ে দ্রুত ঝরে পড়া',
    descEn: 'Small pinhead spots coalescing into brown foliage blight',
    sampleDiagnosis: {
      disease: 'Stemphylium Blight (Stemphylium botryosum)',
      diseaseBn: 'মসুরের স্টেমফিলিয়াম ব্লাইট বা পাতা ঝলসানো রোগ',
      confidence: 91,
      severity: 'High',
      qualitativeSeverity: 'High',
      cause: 'Overcast skies, heavy morning fog, and dense vegetative growth.',
      organicRemedy: 'Avoid dense seed broadcast; spray bio-fungicide Trichoderma suspension early.',
      chemicalRemedy: 'Iprodione (Rovral 50 WP) @ 2g/L or Azoxystrobin @ 1ml/L at first appearance of spots.',
      verificationAdvice: 'Check canopy during morning fog: leaves show water-soaked spots rapidly turning ash-grey.',
      symptomsBreakdown: [
        'Minute pinhead spots on leaflets rapidly expanding to blight the leaf',
        'Twigs and branches turn greyish-white and foliage drops prematurely',
        'Severe pod abortion resulting in empty or shriveled grains'
      ]
    }
  }
];

type SampleDiagnosis = typeof SAMPLE_DIAGNOSIS_CASES[number]['sampleDiagnosis'];

/**
 * What the speaker button reads out: the problem name, then the start of the
 * answer (the steps), cut at a sentence end so it stays short.
 */
const buildDiagnosisSpeech = (d: any): string => {
  const problem = String(topCandidate(d)?.disease || d?.disease || '').trim();
  const body = plainSpeechText(String(d?.diagnosis || ''));
  const LIMIT = 450;
  let short = body;
  if (body.length > LIMIT) {
    const head = body.slice(0, LIMIT);
    const cut = Math.max(head.lastIndexOf('।'), head.lastIndexOf('. '), head.lastIndexOf('?'));
    short = cut > 120 ? head.slice(0, cut + 1) : head;
  }
  if (problem && !short.includes(problem)) return `${problem}। ${short}`;
  return short;
};

/**
 * In the simple view the content sits one tap away behind a labelled row;
 * in the full view it is shown as before. Nothing is removed in either.
 */
function Layered({ simple, label, innerClassName, children }: {
  simple: boolean;
  label: string;
  innerClassName?: string;
  children: React.ReactNode;
}) {
  if (!simple) return <>{children}</>;
  return (
    <Disclosure label={label} keepMounted className="w-full">
      <div className={innerClassName}>{children}</div>
    </Disclosure>
  );
}

/**
 * The result card renders `diagnosis` as its main text, but the sample cases
 * only carry structured fields, so every sample opened onto an empty card with
 * no disease name and no treatment. Compose that text from the sample itself.
 */
const buildSampleDiagnosisText = (sample: SampleDiagnosis, lang: Language): string => {
  const bn = lang === 'bn';
  return [
    `### ${bn ? sample.diseaseBn : sample.disease}`,
    `**${bn ? 'কারণ' : 'Cause'}:** ${sample.cause}`,
    `**${bn ? 'জৈব সমাধান' : 'Organic treatment'}:** ${sample.organicRemedy}`,
    `**${bn ? 'রাসায়নিক সমাধান' : 'Chemical treatment'}:** ${sample.chemicalRemedy}`,
    bn
      ? '> স্প্রে করার আগে অপেক্ষমাণ সময় (PHI) জেনে নিন এবং স্থানীয় উপ-সহকারী কৃষি কর্মকর্তার (SAAO) পরামর্শ নিন।'
      : '> Check the pre-harvest interval (PHI) and confirm with your local Sub-Assistant Agriculture Officer (SAAO) before spraying.',
  ].join('\n\n');
};

/** One bubble of the follow-up chat. `sources` come from the assistant's answer. */
interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  sources?: string[];
  /** What the assistant offers to save with a yes/no card. On screen only, never stored. */
  proposals?: AssistantProposal[];
  /** Screens the assistant offers to open. On screen only. */
  openScreens?: OpenScreen[];
}

/** What a card tap hands over: which chat it was (see chatEpochRef) and whose account. */
interface CardContext {
  epoch: number;
  uid: string | null;
}

interface Props {
  lang: Language;
  globalLocation: { latitude: number; longitude: number } | null;
  setGlobalLocation: (loc: { latitude: number; longitude: number }) => void;
  persistedImages?: { base64: string; mimeType: string }[];
  setPersistedImages?: (images: { base64: string; mimeType: string }[]) => void;
  persistedDiagnosis?: any | null;
  setPersistedDiagnosis?: (diagnosis: any | null) => void;
  persistedDeepDiagnosis?: any | null;
  setPersistedDeepDiagnosis?: (diagnosis: any | null) => void;
  persistedChatMessages?: { role: 'user' | 'model'; text: string }[];
  setPersistedChatMessages?: (messages: { role: 'user' | 'model'; text: string }[]) => void;
  /** Unused since the follow-up chat moved to the assistant (no client chat session any more). */
  persistedAudioUrl?: string | null;
  setPersistedAudioUrl?: (url: string | null) => void;
  persistedCropStage?: string;
  setPersistedCropStage?: (stage: string) => void;
  persistedCrop?: string;
  setPersistedCrop?: (crop: string) => void;
  persistedAnalysisType?: string;
  setPersistedAnalysisType?: (type: string) => void;
  persistedDescription?: string;
  setPersistedDescription?: (desc: string) => void;
  /** The farmer's chosen copilot mode (static upload / live stream). */
  persistedCopilotMode?: 'static_upload' | 'live_stream';
  setPersistedCopilotMode?: (mode: 'static_upload' | 'live_stream') => void;
  onNavigateTab?: (tab: any, payload?: any) => void;
  /** Live count of experts accepting requests (null = unknown, e.g. guest). */
  onlineExpertCount?: number | null;
  /** Human expert layer: hand a pre-filled request seed to the Expert Hub. */
  onRequestExpert?: (seed: {
    category?: string;
    crop?: string;
    cropStage?: string;
    diagnosisSummary?: string;
    severity?: string;
    confidence?: number;
    photosCount?: number;
  }) => void;
}

export default function AgriCopilot({ 
  lang,
  globalLocation,
  setGlobalLocation,
  persistedImages,
  setPersistedImages,
  persistedDiagnosis,
  setPersistedDiagnosis,
  persistedDeepDiagnosis,
  setPersistedDeepDiagnosis,
  persistedChatMessages,
  setPersistedChatMessages,
  persistedAudioUrl,
  setPersistedAudioUrl,
  persistedCropStage,
  setPersistedCropStage,
  persistedCrop,
  setPersistedCrop,
  persistedAnalysisType,
  setPersistedAnalysisType,
  persistedDescription,
  setPersistedDescription,
  persistedCopilotMode,
  setPersistedCopilotMode,
  onNavigateTab,
  onlineExpertCount,
  onRequestExpert
}: Props) {
  const [images, setImages] = useState<DiagnosisImage[]>(persistedImages || []);
  const [cropStage, setCropStage] = useState(persistedCropStage || '');
  const [crop, setCrop] = useState(persistedCrop || '');
  // The analysis-type picker has no empty option — it always DISPLAYS
  // "disease" first — so the state must start there too. It used to start as
  // an empty string, which meant the picker showed "disease" while the state
  // said "": the farmer picked a disease type, the record said nothing, and
  // the Firestore rule rejected the save.
  const [analysisType, setAnalysisType] = useState(persistedAnalysisType || 'disease');
  const [description, setDescription] = useState(persistedDescription || '');
  const [isLoading, setIsLoading] = useState(false);
  const [isFindingExpert, setIsFindingExpert] = useState(false);
  const [diagnosis, setDiagnosis] = useState<any | null>(persistedDiagnosis || null);
  const [deepDiagnosis, setDeepDiagnosis] = useState<any | null>(persistedDeepDiagnosis || null);
  const [isDeepAnalyzing, setIsDeepAnalyzing] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(persistedAudioUrl || null);
  const [isAdvanced, setIsAdvanced] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isManualLocation, setIsManualLocation] = useState(false);
  const isOnline = useNetworkStatus();
  const [selectedDistrict, setSelectedDistrict] = useState(geoData[0]?.id || '1');
  const [selectedUpazila, setSelectedUpazila] = useState(geoData[0]?.upazilas[0]?.id || '');
  const [locationAccuracy, setLocationAccuracy] = useState<number | undefined>(undefined);
  // Cards never come back from the holder above: they live in this component's state
  // only, next to the record of which ones were answered.
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => (persistedChatMessages || []).map(withoutAnswerExtras));
  // True when the question now in the box was spoken, not typed.
  const questionWasSpokenRef = useRef(false);
  const [currentChatMessage, setCurrentChatMessage] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [isVoiceProcessing, setIsVoiceProcessing] = useState(false);
  const speechRecognitionRef = useRef<any>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [chatSummary, setChatSummary] = useState<string | null>(null);
  const simple = useUiMode() === 'simple';
  const { place } = useAppSettings();
  const [lastDiagnosisId, setLastDiagnosisId] = useState<string | null>(null);
  const [reminderState, setReminderState] = useState<'idle' | 'saving' | 'saved'>('idle');
  // Why the last analysis did not give an answer, shown as a card under the button.
  const [diagError, setDiagError] = useState<{ kind: 'offline' | 'failed'; message: string } | null>(null);
  const diagErrorRef = useRef<HTMLDivElement>(null);
  const [isAudioGenerating, setIsAudioGenerating] = useState(false);
  const [copilotMode, setCopilotMode] = useState<'static_upload' | 'live_stream'>(persistedCopilotMode || (simple ? 'static_upload' : 'live_stream'));
  // Which sample scenario card is currently loaded (visual selection ring)
  const [activeSampleIdx, setActiveSampleIdx] = useState<number | null>(null);
  const [customContextText, setCustomContextText] = useState('');
  const [isRxModalOpen, setIsRxModalOpen] = useState(false);
  const [rxModalData, setRxModalData] = useState<PrescriptionData | null>(null);

  // --- Cancellation of in-flight AI work ---------------------------------
  // A paid model call must not keep running (and must not have its answer
  // applied) after the screen that asked for it is gone.
  const isMountedRef = useRef(true);
  const aiAbortControllersRef = useRef<Set<AbortController>>(new Set());

  const beginAiRequest = () => {
    const controller = new AbortController();
    aiAbortControllersRef.current.add(controller);
    return controller;
  };

  const endAiRequest = (controller: AbortController) => {
    aiAbortControllersRef.current.delete(controller);
  };

  const handleOpenPrescriptionModal = () => {
    if (!diagnosis) return;

    // NOTE: district objects expose `bn_name` (not `bn`), so Bangla must read that key.
    const districtName = geoData.find(d => d.id === selectedDistrict)?.[lang === 'bn' ? 'bn_name' : 'name'] || 'Bangladesh';
    const upazilaName = geoData.find(d => d.id === selectedDistrict)?.upazilas?.find(u => u.id === selectedUpazila)?.[lang === 'bn' ? 'bn_name' : 'name'] || '';

    // Every field on the card comes from what the model actually returned.
    // The old builder read `disease`, `chemicalRemedy`, `organicRemedy` and
    // `pathogen` — fields the current schema does not produce — so the card
    // fell back to the whole diagnosis paragraph as the "disease name" and
    // to a hardcoded copper oxychloride spray for every single disease.
    setRxModalData(buildPrescriptionData({
      diagnosis,
      deepDiagnosis,
      crop,
      cropStage,
      district: districtName,
      upazila: upazilaName,
      farmerName: user?.displayName || (lang === 'bn' ? 'নিবন্ধিত কৃষক' : 'Registered Farmer'),
      lang,
    }));
    setIsRxModalOpen(true);
  };

  const handleLoadInvestorPresetInAgri = (preset: DemoPreset) => {
    const mime = 'image/svg+xml';
    const svgCode = decodeURIComponent(preset.svgImage.replace('data:image/svg+xml;utf8,', ''));
    const base64 = btoa(unescape(encodeURIComponent(svgCode)));

    setImages([{ base64, mimeType: mime }]);
    setCrop(preset.cropEn.split(' ')[0].toLowerCase());
    setCropStage(lang === 'bn' ? preset.stageBn : preset.stageEn);
    setDescription(lang === 'bn' ? preset.pitchNoteBn : preset.pitchNoteEn);

    const sampleDiag = {
      status: 'Valid',
      disease: preset.diseaseEn,
      diseaseBn: preset.diseaseBn,
      diagnosis: `${preset.diseaseBn} (${preset.diseaseEn})\n\n**লক্ষণসমূহ:**\n${preset.symptomsBn.map(s => `- ${s}`).join('\n')}\n\n**ব্যবস্থাপনা ও চিকিৎসা:**\n${preset.chemicalStepsBn.join(' ')}`,
      confidence: preset.confidence,
      severity: preset.severityEn,
      qualitativeSeverity: preset.severityEn,
      cause: preset.pathogen,
      organicRemedy: preset.organicStepsBn.join(' '),
      chemicalRemedy: preset.chemicalStepsBn.join(' '),
      verificationAdvice: preset.culturalStepsBn.join(' '),
      symptomsBreakdown: lang === 'bn' ? preset.symptomsBn : preset.symptomsEn
    };

    setDiagnosis(sampleDiag);
    setDeepDiagnosis({
      severityScore: preset.severityScore,
      hypothesesEvaluation: preset.culturalStepsBn.join(' '),
      differentialReasoning: preset.symptomsBn.join('. '),
      possibleAlternatives: [preset.diseaseEn, 'Physiological Blight'],
      detailedDiagnosis: `${preset.diseaseBn} (${preset.pathogen})`,
      advancedTreatment: preset.chemicalStepsBn.join('\n\n')
    });

    toast.success(lang === 'bn' 
      ? `💼 ডেমো লোড হয়েছে: ${preset.nameBn}` 
      : `💼 Demo loaded: ${preset.nameEn}`);
  };

  const scrollToContextSection = () => {
    const el = document.getElementById('agri-additional-context-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      const input = document.getElementById('custom-context-input-field');
      input?.focus();
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const { user, userRole } = useAuth();
  const { canUse, incrementUsage, tier, currentUsage, limit } = useUsageTracking();
  const t = translations[lang];

  // Cards under a follow-up answer that ask before saving something (Phase 10).
  // The epoch moves on whenever the follow-up chat is emptied, so a card answered
  // after that does not add a line to a chat it no longer belongs to.
  const chatEpochRef = useRef(0);
  const assistantUid = (user ?? auth.currentUser)?.uid ?? null;
  const assistantUidRef = useRef(assistantUid);
  assistantUidRef.current = assistantUid;
  const proposalCards = useProposalFlow<CardContext>(assistantUid, (end: CardEnd<CardContext>) => onFollowUpCardEnd(end));
  // Capital letters and wide spacing suit English labels only; Bangla letters read worse with them.
  const caps = (cls: string) => (lang === 'bn' ? '' : cls);

  // An offline notice is out of date the moment the phone is back online.
  React.useEffect(() => {
    if (isOnline) setDiagError((cur) => (cur?.kind === 'offline' ? null : cur));
  }, [isOnline]);

  // Bring a new error card into view so the farmer does not have to look for it.
  React.useEffect(() => {
    if (diagError) diagErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [diagError]);

  // Sync with persisted state
  React.useEffect(() => {
    if (setPersistedImages) setPersistedImages(images);
  }, [images, setPersistedImages]);

  useEffect(() => {
    if (setPersistedDiagnosis) setPersistedDiagnosis(diagnosis);
  }, [diagnosis, setPersistedDiagnosis]);

  useEffect(() => {
    if (setPersistedDeepDiagnosis) setPersistedDeepDiagnosis(deepDiagnosis);
  }, [deepDiagnosis, setPersistedDeepDiagnosis]);

  // The holder above keeps the messages when this screen is left. The cards (and
  // which of them were answered) stay here, so a screen shown again has none.
  useEffect(() => {
    if (setPersistedChatMessages) setPersistedChatMessages(chatMessages.map(withoutAnswerExtras));
  }, [chatMessages, setPersistedChatMessages]);

  // The follow-up chat was emptied: cards that were on it belong to a chat that is gone.
  useEffect(() => {
    if (chatMessages.length === 0) chatEpochRef.current += 1;
  }, [chatMessages.length]);

  // Another farmer signed in (or this one signed out): the cards on screen were
  // offered to the earlier account. Drop them, and let a card answered after this
  // point write nothing into the chat (its epoch is out of date).
  const lastAssistantUidRef = useRef(assistantUid);
  useEffect(() => {
    if (lastAssistantUidRef.current === assistantUid) return;
    lastAssistantUidRef.current = assistantUid;
    chatEpochRef.current += 1;
    setChatMessages(prev => (prev.some(m => m.proposals || m.openScreens) ? prev.map(withoutAnswerExtras) : prev));
  }, [assistantUid]);

  useEffect(() => {
    if (setPersistedAudioUrl) setPersistedAudioUrl(audioUrl);
  }, [audioUrl, setPersistedAudioUrl]);

  useEffect(() => {
    if (setPersistedCropStage) setPersistedCropStage(cropStage);
  }, [cropStage, setPersistedCropStage]);

  useEffect(() => {
    if (setPersistedCrop) setPersistedCrop(crop);
  }, [crop, setPersistedCrop]);

  useEffect(() => {
    if (setPersistedAnalysisType) setPersistedAnalysisType(analysisType);
  }, [analysisType, setPersistedAnalysisType]);

  useEffect(() => {
    if (setPersistedDescription) setPersistedDescription(description);
  }, [description, setPersistedDescription]);

  useEffect(() => {
    if (setPersistedCopilotMode) setPersistedCopilotMode(copilotMode);
  }, [copilotMode, setPersistedCopilotMode]);

  // Home's Camera / Live video buttons set the mode from outside (via Layout).
  useEffect(() => {
    if (persistedCopilotMode) setCopilotMode(persistedCopilotMode);
  }, [persistedCopilotMode]);

  // Cancel every in-flight AI request when this screen goes away, and ignore
  // any state update that arrives after that point.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      aiAbortControllersRef.current.forEach((controller) => {
        try { controller.abort(); } catch (e) { /* already aborted */ }
      });
      aiAbortControllersRef.current.clear();
    };
  }, []);

  const handleClearAll = () => {
    setImages([]);
    setCropStage('');
    setCrop('');
    // The analysis-type picker has no empty option, so it must go back to its
    // first real option — otherwise the picker renders blank after a clear.
    setAnalysisType('disease');
    setDescription('');
    setDiagnosis(null);
    setDeepDiagnosis(null);
    setChatMessages([]);
    setAudioUrl(null);
    setChatSummary(null);
    setLastDiagnosisId(null);
    setDiagError(null);
    toast.success(lang === 'bn' ? 'ফলাফল মুছে নতুন রোগ নির্ণয়ের জন্য প্রস্তুত করা হয়েছে' : 'Ready for fresh diagnosis');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectSampleDiagnosis = (sc: typeof SAMPLE_DIAGNOSIS_CASES[0]) => {
    setCrop(sc.crop);
    if (setPersistedCrop) setPersistedCrop(sc.crop);
    const sampleDiag = {
      ...sc.sampleDiagnosis,
      status: 'Valid',
      diagnosis: buildSampleDiagnosisText(sc.sampleDiagnosis, lang),
    };
    setDiagnosis(sampleDiag);
    if (setPersistedDiagnosis) setPersistedDiagnosis(sampleDiag);
    
    setChatMessages([]);
    setChatSummary(null);

    toast.success(lang === 'bn' ? `${sc.titleBn} নমুনা লোড হয়েছে` : `Loaded ${sc.titleEn} sample`);
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const remainingSlots = 5 - images.length;
      const filesToProcess = Array.from(files).slice(0, remainingSlots);

      try {
        const processedImages = await Promise.all(
          filesToProcess.map(async (file) => {
            const optimizedDataUrl = await resizeImage(file, 1280);
            const base64Data = optimizedDataUrl.split(',')[1];
            // Also crop out the most detailed region of the photo. A disease
            // shows up as texture — speckling, necrotic edges, mould — so the
            // busiest patch is usually the lesion. It is sent as an EXTRA
            // image alongside the full frame, never instead of it.
            const focusCrop = await computeFocusCrop(optimizedDataUrl);
            return {
              base64: base64Data,
              mimeType: 'image/jpeg',
              focusCropBase64: focusCrop ? focusCrop.split(',')[1] : undefined
            };
          })
        );
        
        setImages(prev => [...prev, ...processedImages]);
        setDiagnosis(null);
        setDeepDiagnosis(null);
        setAudioUrl(null);
      } catch (error) {
        console.error("Error optimizing images:", error);
        toast.error(lang === 'bn' ? "ছবি প্রক্রিয়া করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।" : "Failed to process one or more images. Please try again.");
      }
    }
  };

  const removeImage = (index: number) => {
    setImages(prev => prev.filter((_, i) => i !== index));
  };

  const handleVerifyWithExpert = () => {
    setIsFindingExpert(true);
    // Open maps directly with coordinates if available, otherwise general search
    let mapsUrl = '';
    if (globalLocation) {
      const query = encodeURIComponent("Department of Agricultural Extension");
      mapsUrl = `https://www.google.com/maps/search/${query}/@${globalLocation.latitude},${globalLocation.longitude},12z`;
    } else {
      const query = encodeURIComponent("Department of Agricultural Extension Bangladesh");
      mapsUrl = `https://www.google.com/maps/search/?api=1&query=${query}`;
    }
    
    setTimeout(() => {
      window.open(mapsUrl, '_blank');
      setIsFindingExpert(false);
    }, 1500);
  };

  const handleRemindFollowUp = async () => {
    const uid = (user ?? auth.currentUser)?.uid;
    if (!uid) {
      toast.error(lang === 'bn' ? 'মনে করিয়ে দিতে আগে সাইন ইন করুন।' : 'Please sign in to set a reminder.');
      return;
    }
    setReminderState('saving');
    try {
      const cropLabel = crop ? String((t.crops as Record<string, string>)[crop] || crop) : '';
      await addFollowUpTask(uid, {
        title: lang === 'bn'
          ? `${cropLabel || 'ফসল'} আবার দেখুন: সমস্যা কমেছে কি না`
          : `Check your ${cropLabel || 'crop'} again: is the problem getting better?`,
        inDays: 3,
        ...(lastDiagnosisId ? { diagnosisId: lastDiagnosisId } : {}),
        ...(crop ? { crop } : {}),
      });
      setReminderState('saved');
    } catch (error) {
      console.warn('The reminder could not be saved:', error);
      setReminderState('idle');
      toast.error(lang === 'bn' ? 'মনে করিয়ে দেওয়া ঠিক করা যায়নি। আবার চেষ্টা করুন।' : 'Could not set the reminder. Please try again.');
    }
  };

  const activeDistrict = geoData.find(d => d.id === selectedDistrict);
  const activeUpazila = activeDistrict?.upazilas.find(u => u.id === selectedUpazila);

  const handleDetectLocation = async () => {
    setIsDetectingLocation(true);
    setLocationError(null);
    setIsManualLocation(false);

    try {
      const coords = await detectUserLocation();
      setGlobalLocation({
        latitude: coords.latitude,
        longitude: coords.longitude
      });
      setLocationAccuracy(coords.accuracy);
      if (coords.permissionDenied) {
        setLocationError(lang === 'bn' ? "জিপিএস অনুমতি পাওয়া যায়নি; আঞ্চলিক কেন্দ্র ব্যবহার করা হচ্ছে।" : "GPS permission not granted; using approximate regional hub.");
      }
      setIsDetectingLocation(false);
    } catch (error: any) {
      const errorMsg = error?.message || (error?.code ? `Location error (code ${error.code})` : "Failed to detect location.");
      console.warn("Location detection notice in AgriCopilot:", errorMsg);
      let msg = t.tooltips?.locationError || "Failed to detect location.";
      if (error?.code === 1) msg = lang === 'bn' ? "জিপিএস অনুমতি দেওয়া হয়নি। ব্রাউজার পারমিশন চেক করুন অথবা ম্যানুয়ালি জেলা/উপজেলা নির্বাচন করুন।" : "Permission denied. Please allow location access in your browser or select your region manually.";
      else if (error?.code === 3) msg = lang === 'bn' ? "জিপিএস সংযোগ সময়সীমা অতিক্রম করেছে। অনুগ্রহ করে ম্যানুয়ালি এলাকা নির্বাচন করুন।" : "Location request timed out. Please select your region manually.";
      setLocationError(msg);
      setIsDetectingLocation(false);
      setIsManualLocation(true);
    }
  };

  const handleDistrictChange = (districtId: string) => {
    setSelectedDistrict(districtId);
    const dist = geoData.find(d => d.id === districtId);
    if (dist) {
      const firstUpazila = dist.upazilas[0];
      setSelectedUpazila(firstUpazila?.id || '');
      setGlobalLocation({
        latitude: firstUpazila?.lat || dist.lat,
        longitude: firstUpazila?.lng || dist.lng
      });
      setLocationAccuracy(undefined);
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
      setLocationAccuracy(undefined);
    }
  };

  const [isTranslating, setIsTranslating] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<'up' | 'down' | null>(null);

  const handleTranslate = async () => {
    if (!diagnosis) return;
    setIsTranslating(true);
    const controller = beginAiRequest();
    try {
      const targetLang = lang === 'en' ? 'English' : 'Bengali';
      
      // Translate diagnosis
      const translatedDiagnosis = await translateText(diagnosis.diagnosis, targetLang, controller.signal);
      const translatedAdvice = await translateText(diagnosis.verificationAdvice, targetLang, controller.signal);
      
      if (!isMountedRef.current) return;
      
      setDiagnosis(prev => prev ? {
        ...prev,
        diagnosis: translatedDiagnosis,
        verificationAdvice: translatedAdvice
      } : null);

      // Generate new TTS
      try {
        const base64Audio = await generateSpeech(translatedDiagnosis, controller.signal);
        if (base64Audio && isMountedRef.current) {
          const binary = atob(base64Audio);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          
          const blob = new Blob([bytes], { type: 'audio/wav' });
          setAudioUrl(URL.createObjectURL(blob));
        }
      } catch (ttsError) {
        if (!isAbortError(ttsError)) {
          console.error("TTS generation failed after translation:", ttsError);
        }
      }
    } catch (error) {
      if (isAbortError(error)) {
        console.info('Translation cancelled.');
        toast.error(lang === 'bn' ? 'অনুবাদ বাতিল করা হ\u09DFেছে।' : 'Translation cancelled.');
        return;
      }
      console.error("Translation error:", error);
      toast.error(lang === 'bn' ? "অনুবাদ করতে সমস্যা হয়েছে।" : "Failed to translate content.");
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsTranslating(false);
    }
  };

  // Save one follow-up exchange into the farmer's shared assistant thread, so
  // the Ask tab sees it. Best effort: the chat on screen never depends on it.
  const saveFollowUpTurn = async (
    userText: string,
    answer: { text: string; toolCalls?: { name: string; status: string }[] },
    userChannel: 'photo' | 'text' | 'voice',
    // Set on the first turn: a short line saying what the follow-ups are about,
    // saved before them so the Ask tab's history has the context.
    diagnosisLine?: string,
  ) => queueFollowUpSave(async () => {
    const uid = (user ?? auth.currentUser)?.uid;
    if (!uid) return;
    try {
      const threadId = await getOrCreateMainThread(uid, lang);
      if (diagnosisLine && diagnosisLine.trim()) {
        await appendMessage(uid, threadId, { role: 'assistant', text: diagnosisLine.trim().slice(0, 4000), channel: 'photo' });
      }
      await appendMessage(uid, threadId, { role: 'user', text: userText.slice(0, 4000), channel: userChannel });
      await appendMessage(uid, threadId, {
        role: 'assistant',
        text: answer.text.slice(0, 4000),
        channel: 'text',
        ...(answer.toolCalls && answer.toolCalls.length > 0 ? { toolCalls: answer.toolCalls } : {}),
      });
    } catch (error) {
      console.warn('Follow-up chat could not be saved to the assistant thread:', error);
    }
  });

  // Saves to the shared thread go one after another, so the line about a card
  // (saved / not saved) never lands before the answer it sits under.
  const followUpSavesRef = useRef<Promise<unknown>>(Promise.resolve());
  function queueFollowUpSave(job: () => Promise<void>): Promise<void> {
    const next = followUpSavesRef.current.then(job, job);
    followUpSavesRef.current = next;
    return next;
  }

  // A card under a follow-up answer ended (saved, "no", or failed): say so in the
  // chat and in the shared thread. The farmer's data was saved by the card
  // itself; this is only the record of it.
  const onFollowUpCardEnd = (end: CardEnd<CardContext>) => {
    // The answer belongs to the farmer who tapped: nothing is said to another account.
    if (end.ctx.uid !== assistantUidRef.current) return;
    // A save kept on the phone was refused in the end: tell the farmer (the card goes back to a failure too).
    if (end.late) toast.error(lateFailureMessage(end.proposal, lang));
    if (!end.record) return;
    const outcome = cardOutcome(end.state);
    if (!outcome) return;
    const queued = end.state.status === 'saved' && end.state.queued === true;
    const text = end.late ? lateFailureMessage(end.proposal, lang) : resultMessage(end.proposal, outcome, lang, queued);
    const toolCall = proposalToolCall(end.proposal, outcome, queued);
    if (isMountedRef.current && end.ctx.epoch === chatEpochRef.current) {
      setChatMessages(prev => [...prev, { role: 'model', text }]);
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
    void queueFollowUpSave(async () => {
      const uid = (user ?? auth.currentUser)?.uid;
      if (!uid || uid !== end.ctx.uid) return;
      try {
        const threadId = await getOrCreateMainThread(uid, lang);
        await appendMessage(uid, threadId, { role: 'assistant', text: text.slice(0, 4000), channel: 'text', toolCalls: [toolCall] });
      } catch (error) {
        console.warn('The result of a card could not be saved to the assistant thread:', error);
      }
    });
  };

  // Buttons under a follow-up answer. The crop doctor is already the camera and
  // the dose calculator, so those two are not offered here (see screensForHost).
  const openFollowUpScreen = (screen: OpenScreen) => {
    if (screen.screen === 'expert_request' && onRequestExpert) {
      onRequestExpert(expertSeedFrom(screen.seed));
      return;
    }
    const target = openScreenTarget(screen);
    onNavigateTab?.(target.tab, target.payload);
  };

  /**
   * One follow-up question, answered by the shared assistant. The server keeps
   * no conversation, so each call carries the last turns and a summary of the
   * diagnosis on screen. Returns true when an answer was added.
   */
  const askFollowUp = async (question: string, channel: 'text' | 'voice'): Promise<boolean> => {
    if (!diagnosis || isChatLoading) return false;
    const message = question.trim().slice(0, 2000);
    if (!message) return false;

    const history = toAssistantHistory(chatMessages);
    const isFirstTurn = chatMessages.length === 0;
    const summary = buildDiagnosisSummary({ diagnosis, deepDiagnosis, crop, cropStage, lang });
    const diagnosisLine = isFirstTurn ? buildDiagnosisHeadline({ diagnosis, crop, lang }) : '';
    const position = requestLocation(globalLocation);

    setChatMessages(prev => [...prev, { role: 'user', text: message }]);
    setIsChatLoading(true);

    const controller = beginAiRequest();
    try {
      // The same weather reading the Home card shows, when there is one.
      const today = todayForRequest(await getTodayReading(globalLocation));
      if (controller.signal.aborted) return false;
      const response = await askAssistant({
        message,
        lang,
        channel,
        history,
        ...(position ? { location: position } : {}),
        ...(today ? { today } : {}),
        ...(summary ? { attachment: { kind: 'diagnosis' as const, summary } } : {}),
      }, controller.signal);
      if (!isMountedRef.current) return false;
      const text = (response.text || '').trim();
      const proposals = visibleProposals(response.proposals);
      const openScreens = screensForHost(visibleOpenScreens(response.openScreens), 'crop_doctor');
      setChatMessages(prev => [
        ...prev,
        {
          role: 'model',
          text,
          sources: response.sources,
          ...(proposals.length > 0 ? { proposals } : {}),
          ...(openScreens.length > 0 ? { openScreens } : {}),
        },
      ]);
      void saveFollowUpTurn(message, { text: text || '…', toolCalls: answerToolCalls(response.toolCalls) }, isFirstTurn ? 'photo' : channel, diagnosisLine);
      return true;
    } catch (error) {
      if (isAbortError(error)) {
        console.info('Chat request cancelled.');
        return false;
      }
      console.error("Chat error:", error);
      toast.error(isSafetyBlockError(error) ? safetyBlockMessage(lang) : followUpErrorMessage(error));
      return false;
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsChatLoading(false);
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  };

  // The assistant's error kinds (offline, limit, capacity, auth, server) show
  // in the same toast the chat always used, with the service's own wording.
  const followUpErrorMessage = (error: unknown): string =>
    error instanceof AssistantError ? assistantErrorMessage(error.kind, lang) : t.tooltips.chatError;

  const sourceLabel = (source: string): string =>
    (SOURCE_LABELS as Record<string, { bn: string; en: string } | undefined>)[source]?.[lang] ?? source;

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentChatMessage.trim() || isChatLoading || !diagnosis) return;

    const userMessage = currentChatMessage.trim();
    const channel = questionWasSpokenRef.current ? 'voice' : 'text';
    questionWasSpokenRef.current = false;
    setCurrentChatMessage('');
    await askFollowUp(userMessage, channel);
  };

  const handleAddContextPrompt = async (contextSnippet: string) => {
    if (!diagnosis || isChatLoading) return;

    const formattedPrompt = lang === 'bn'
      ? `আমার ফসলে নতুন লক্ষণ ও ফিল্ড পরিস্থিতি: "${contextSnippet}"। এই নতুন তথ্য অনুযায়ী আমার তাৎক্ষণিক কী সতর্কতা ও ব্যবস্থা নেওয়া উচিত?`
      : `Additional field context for this crop: "${contextSnippet}". Based on this specific condition, what immediate measures should I take and what should I apply or avoid?`;

    const answered = await askFollowUp(formattedPrompt, 'text');
    if (answered && isMountedRef.current) {
      toast.success(lang === 'bn' ? 'নতুন তথ্যের আলোকে পরামর্শ যোগ করা হ\u09DFেছে' : 'Advisory updated with new context');
    }
  };

  const toggleVoiceRecording = () => {
    if (isVoiceListening) {
      if (speechRecognitionRef.current) {
        try { speechRecognitionRef.current.stop(); } catch (e) {}
      }
      setIsVoiceListening(false);
      return;
    }

    const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionClass) {
      toast.error(lang === 'bn' 
        ? 'আপনার ব্রাউজারে স্পিচ রিকগনিশন সমর্থিত নয়' 
        : 'Speech recognition is not supported in this browser');
      return;
    }

    try {
      const recognition = new SpeechRecognitionClass();
      recognition.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsVoiceListening(true);
        setIsVoiceProcessing(false);
      };

      recognition.onresult = (event: any) => {
        setIsVoiceListening(false);
        setIsVoiceProcessing(true);
        const transcript = event?.results?.[0]?.[0]?.transcript;
        if (transcript) {
          questionWasSpokenRef.current = true;
          setCurrentChatMessage(prev => prev ? `${prev} ${transcript}` : transcript);
        }
        setTimeout(() => {
          setIsVoiceProcessing(false);
        }, 600);
      };

      recognition.onerror = (event: any) => {
        setIsVoiceListening(false);
        setIsVoiceProcessing(false);
        if (event?.error !== 'no-speech') {
          toast.error(lang === 'bn' ? 'ভয়েস শনাক্ত করা যায়নি, আবার চেষ্টা করুন' : 'Could not detect voice, please try again');
        }
      };

      recognition.onend = () => {
        setIsVoiceListening(false);
        setIsVoiceProcessing(false);
      };

      speechRecognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('Speech recognition error:', err);
      setIsVoiceListening(false);
      setIsVoiceProcessing(false);
    }
  };

  useEffect(() => {
    return () => {
      if (speechRecognitionRef.current) {
        try { speechRecognitionRef.current.abort(); } catch (e) {}
      }
    };
  }, []);

  const handleSummarizeAndSave = async () => {
    if (chatMessages.length < 2 || isSummarizing) return;
    
    setIsSummarizing(true);
    const controller = beginAiRequest();
    try {
      const summary = await summarizeConversation(chatMessages, lang, controller.signal);
      if (!isMountedRef.current) return;
      setChatSummary(summary);
      
      if (user && lastDiagnosisId) {
        try {
          const diagRef = doc(db, 'diagnoses', lastDiagnosisId);
          await updateDoc(diagRef, {
            chatSummary: summary
          });
          toast.success(t.tooltips.summarySaved);
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, 'diagnoses');
        }
      } else if (!user) {
        toast.success(lang === 'bn' ? 'সারাংশ তৈরি হ\u09DFেছে! সেভ করতে লগ-ইন করুন।' : 'Summary generated! Sign in to save permanently.');
      } else {
        toast.success(t.tooltips.summarySaved);
      }
    } catch (error) {
      if (isAbortError(error)) {
        console.info('Summary cancelled.');
        toast.error(lang === 'bn' ? 'সারাংশ তৈরি বাতিল করা হ\u09DFেছে।' : 'Summary generation cancelled.');
        return;
      }
      console.error("Summarization Error:", error);
      toast.error(lang === 'bn' ? 'সারাংশ তৈরিতে সমস্যা হ\u09DFেছে।' : 'Failed to generate summary.');
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsSummarizing(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!diagnosis || isAudioGenerating) return;
    setIsAudioGenerating(true);
    const controller = beginAiRequest();
    try {
      const audioBase64 = await generateSpeech(diagnosis.diagnosis, controller.signal);
      if (audioBase64 && isMountedRef.current) {
        const binary = atob(audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        
        const blob = new Blob([bytes], { type: 'audio/wav' });
        setAudioUrl(URL.createObjectURL(blob));
      }
    } catch (error) {
      // A cancelled request must not fall back to the on-device voice: the
      // farmer is no longer waiting for this answer.
      if (isAbortError(error)) {
        console.info('Audio generation cancelled.');
        toast.error(lang === 'bn' ? 'অডিও তৈরি বাতিল করা হ\u09DFেছে।' : 'Audio generation cancelled.');
        return;
      }
      console.error("Audio generation failed, trying Web Speech fallback:", error);
      const spoken = await speakChecked(diagnosis.diagnosis, lang, { rate: 1 });
      if (spoken === 'started') {
        toast.success(lang === 'bn' ? 'অডিও চালানো হচ্ছে...' : 'Playing voice advisory...');
      } else if (spoken === 'no-voice') {
        toast.error(lang === 'bn' ? 'এই ফোনে বাংলা কণ্ঠ নেই। ফোনের সেটিংসে Text-to-speech-এ গিয়ে বাংলা ভাষা যোগ করুন।' : 'This phone has no Bangla voice. In your phone settings, open Text-to-speech and add Bangla.', { id: 'no-bangla-voice', duration: 7000 });
      } else {
        toast.error(lang === 'bn' ? 'অডিও তৈরিতে সমস্যা হয়েছে।' : 'Failed to generate audio advisory.');
      }
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsAudioGenerating(false);
    }
  };

  // Voice-first: read a chat answer aloud with Web Speech (one tap per bubble).
  const speakChatMessage = async (rawText: string) => {
    const spoken = await speakChecked(rawText, lang);
    if (spoken === 'started') {
      toast.success(lang === 'bn' ? 'উত্তরটি পড়ে শোনানো হচ্ছে...' : 'Reading the answer aloud...');
    } else if (spoken === 'no-voice') {
      toast.error(lang === 'bn' ? 'এই ফোনে বাংলা কণ্ঠ নেই। ফোনের সেটিংসে Text-to-speech-এ গিয়ে বাংলা ভাষা যোগ করুন।' : 'This phone has no Bangla voice. In your phone settings, open Text-to-speech and add Bangla.', { id: 'no-bangla-voice', duration: 7000 });
    } else {
      toast.error(lang === 'bn' ? 'এই ফোনে কণ্ঠস্বর সমর্থিত নয়।' : 'Speech is not supported on this device.');
    }
  };

  const handleDiagnose = async () => {
    if (images.length === 0) return;
    
    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setDiagError({
        kind: 'offline',
        message: lang === 'bn'
          ? 'ইন্টারনেট সংযোগ নেই। সংযোগ এলে আবার চেষ্টা করুন।'
          : 'No internet connection. Try again when you are connected.',
      });
      return;
    }

    if (!canUse()) {
      toast.error(t.limitReached);
      return;
    }

    setDiagError(null);
    setIsLoading(true);
    setAudioUrl(null); // Reset audio for new diagnosis
    // Everything below belongs to the previous diagnosis. Left in place, the old
    // deep analysis stays on screen, and later ratings or summaries are saved to
    // the old record if this one can't be saved.
    setDeepDiagnosis(null);
    setChatSummary(null);
    setLastDiagnosisId(null);
    const controller = beginAiRequest();
    try {
      const analysisTypeStr = analysisType === 'disease' ? t.disease : analysisType === 'pest' ? t.pest : t.abiotic;
      // Use English values for the AI prompt to ensure consistency, but we can pass the translated ones too
      const cropName = translations.en.crops[crop as keyof typeof translations.en.crops];
      const stageName = translations.en.stages[cropStage as keyof typeof translations.en.stages];
      
      const result = await diagnoseCrop(
        images, 
        cropName, 
        stageName, 
        analysisTypeStr, 
        lang, 
        isAdvanced,
        globalLocation || undefined,
        description.trim() || undefined,
        controller.signal
      );
      
      // The screen may have gone away while the model was thinking: do not
      // write the answer into a component that no longer exists.
      if (!isMountedRef.current) return;
      
      setDiagnosis(result);

      // A refused photo is not a diagnosis: the red card explains why, and
      // nothing goes into the history, the farm record or the follow-up chat.
      // The call is still counted, because the model really ran and the server
      // charges it to the daily allowance either way.
      if (result.status === 'Invalid') {
        setChatMessages([]);
        setDeepDiagnosis(null);
        setChatSummary(null);
        setLastDiagnosisId(null);
        try {
          await incrementUsage();
        } catch (usageError) {
          console.warn('Usage counter could not be updated:', usageError);
        }
        return;
      }

      // A new diagnosis starts a new follow-up chat; each question carries a
      // summary of this result to the assistant, so nothing is set up here.
      setChatMessages([]);
      
      // Counting the usage is bookkeeping, not part of the answer. A failure
      // here must never wipe the diagnosis the farmer is about to see.
      try {
        await incrementUsage();
      } catch (usageError) {
        console.warn('Usage counter could not be updated:', usageError);
      }

      // ── The history record must satisfy the Firestore rule ────────────────
      // `isValidDiagnosis` requires a NON-EMPTY crop, cropStage and
      // analysisType (`isStr(val, 1, 128)`), and a symptomsBreakdown of at
      // most 25 items.
      //
      // The crop and the crop-stage picker both offer "Auto detect" as their
      // first option, and that option's value is an empty string — so an
      // "auto detect" diagnosis legitimately has no crop. Writing the empty
      // string made Firestore refuse the whole record with "Missing or
      // insufficient permissions". `resolveDiagnosisRecordFields` resolves
      // the values instead: the farmer's own choice when they made one, an
      // honest marker when they did not.
      const recordFields = resolveDiagnosisRecordFields({
        crop,
        cropStage,
        analysisType,
        severity: result.qualitativeSeverity,
        symptoms: result.symptomsBreakdown,
      });

      // The AI request may have just created this visitor's guest account, and `user`
      // still holds the value from before it. Saving under that would lose the record.
      const sessionUser = user ?? auth.currentUser;
      setReminderState('idle');

      // Where the problem was seen and which known disease it matches. These let
      // the app later warn an area when several farmers report the same problem.
      // The picked area wins; a GPS position gives the district only.
      const savedPlace = place ?? describePlace(globalLocation);
      let diseaseKey: string | null = null;
      try {
        diseaseKey = diseaseKeyFor({
          crop,
          text: `${topCandidate(result)?.disease || result.disease || ''}\n${result.diagnosis || ''}`,
        });
      } catch (keyError) {
        console.warn('Could not match the diagnosis to a known disease:', keyError);
      }

      // Save to Firestore if user is logged in
      if (sessionUser) {
        try {
          const diagDoc = await addDoc(collection(db, 'diagnoses'), {
            userId: String(sessionUser.uid),
            crop: recordFields.crop,
            cropStage: recordFields.cropStage,
            analysisType: recordFields.analysisType,
            diagnosisText: String(result.diagnosis || 'No diagnosis provided'),
            qualitativeSeverity: recordFields.qualitativeSeverity,
            symptomsBreakdown: recordFields.symptomsBreakdown,
            verificationAdvice: String(result.verificationAdvice || 'Consult an expert.'),
            createdAt: new Date().toISOString(),
            ...(savedPlace?.district ? { district: savedPlace.district.slice(0, 64) } : {}),
            ...(savedPlace?.upazila ? { upazila: savedPlace.upazila.slice(0, 64) } : {}),
            ...(diseaseKey ? { diseaseKey } : {}),
          });
          setLastDiagnosisId(diagDoc.id);
          // Tell the area, without a name, that a farmer here saw this problem. Never blocks.
          if (diseaseKey && savedPlace?.district && savedPlace.upazila) {
            void sendAreaReport({
              kind: 'problem',
              district: savedPlace.district,
              upazila: savedPlace.upazila,
              crop: diseaseKey.split(':')[0],
              diseaseKey,
            });
          }
        } catch (error) {
          // A failed history write must never destroy the answer. The farmer
          // has already been given a diagnosis; losing it because a
          // background write was refused is far worse than losing the
          // history entry. The detail goes to the console; the farmer gets a
          // sentence in their own language.
          console.warn('The diagnosis could not be saved to the history:', error);
          toast.error(lang === 'bn'
            ? 'রোগ নির্ণয়টি সম্পন্ন হয়েছে, তবে ইতিহাসে সংরক্ষণ করা যায়নি।'
            : 'Your diagnosis is complete, but it could not be saved to your history.');
        }
      }

      // Record in Farmer Credit & Insurance Dossier (both for logged in and guest users)
      // This is a background write: it must never be able to throw into the
      // outer catch, because the outer catch clears the diagnosis the farmer
      // has already been given.
      const effectiveUid = sessionUser?.uid || 'guest_farmer_demo';
      const cropTitle = crop ? crop.trim() : '';
      const severityBn = ({ Low: 'কম', Medium: 'মাঝারি', High: 'বেশি' } as Record<string, string>)[
        String(recordFields.qualitativeSeverity)
      ];
      try {
        recordFarmerInteractionEvent({
          userId: effectiveUid,
          fullName: sessionUser?.displayName || '',
          eventType: 'crop_diagnosis',
          title: cropTitle 
            ? (lang === 'bn' ? `${cropTitle} রোগ নির্ণয় ও স্বাস্থ্য মূল্যায়ন` : `${cropTitle} Disease Diagnosis & Health Scan`)
            : (lang === 'bn' ? 'ফসল রোগ নির্ণয় ও স্বাস্থ্য মূল্যায়ন' : 'Crop Health & Disease Evaluation'),
          summary: String(result.diagnosis || 'Diagnosis completed').substring(0, 1000),
          keyFacts: [
            ...(cropTitle ? [`ফসল: ${cropTitle}`] : []),
            // Unknown severity is left out rather than shown as "Not Assessed".
            ...(severityBn ? [`রোগের তীব্রতা: ${severityBn}`] : []),
            `লক্ষণ: ${recordFields.symptomsBreakdown.slice(0, 2).join(', ') || 'পাতার দাগ/ক্ষতি'}`,
            `পরামর্শ: ${String(result.verificationAdvice || 'সঠিক বালাইনাশক ও সার ব্যবস্থাপনা').substring(0, 120)}`
          ],
          crop: cropTitle || undefined,
          district: selectedDistrict || undefined,
          insight: severityBn
            ? `নিয়মিত ফসলের স্বাস্থ্য পরীক্ষা করছেন (তীব্রতা: ${severityBn})`
            : 'নিয়মিত ফসলের স্বাস্থ্য পরীক্ষা করছেন'
        }).then(() => {
          toast.success(lang === 'bn' ? 'রোগ নির্ণয়ের তথ্য আপনার খামারের খাতায় সংরক্ষিত হয়েছে!' : 'Logged to your farm record!');
        }).catch(err => console.warn('Dossier event could not be recorded:', err));
      } catch (dossierError) {
        console.warn('Dossier event could not be recorded:', dossierError);
      }
    } catch (error: any) {
      // A cancelled request is not a failure: it was stopped on purpose, so it
      // is neither retried nor reported as a broken AI service.
      if (isAbortError(error)) {
        console.info('Diagnosis cancelled.');
        toast.error(lang === 'bn' ? 'রোগ নির্ণ\u09DF বাতিল করা হ\u09DFেছে।' : 'Diagnosis cancelled.');
        return;
      }
      console.error("Diagnosis failed:", error);
      const isQuotaError = error.message?.includes('429') || error.message?.includes('RESOURCE_EXHAUSTED');
      const errorMsg = isSafetyBlockError(error)
        ? safetyBlockMessage(lang)
        : isQuotaError
        ? (lang === 'bn' ? 'সিস্টেমের চাপ বেশি, দ\u09DFা করে কিছুক্ষণ পর আবার চেষ্টা করুন।' : 'AI limit reached. Please try again in 5 minutes.')
        : aiErrorMessage(error, lang);

      setDiagnosis(null);
      setDiagError({ kind: 'failed', message: errorMsg });
      toast.error(errorMsg);
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsLoading(false);
    }
  };

  const [isSharing, setIsSharing] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const infographicRef = useRef<HTMLDivElement>(null);

  const handleShareImage = async () => {
    if (!infographicRef.current || isGeneratingImage) return;
    setIsGeneratingImage(true);
    try {
      // Small delay to ensure any layout shifts are settled
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const dataUrl = await toPng(infographicRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        width: 800,
        height: 1200,
        style: {
          transform: 'scale(1)',
          opacity: '1',
          visibility: 'visible',
        },
        fontEmbedCSS: '', // Try to avoid remote CSS if it causes issues, or leave default
      });
      
      // Convert dataUrl to Blob without using fetch
      const arr = dataUrl.split(',');
      const mimeMatch = arr[0].match(/:(.*?);/);
      if (!mimeMatch) throw new Error("Invalid data URL");
      const mime = mimeMatch[1];
      const bstr = atob(arr[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const blob = new Blob([u8arr], { type: mime });
      const file = new File([blob], 'agri-copilot-report.png', { type: 'image/png' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: lang === 'bn' ? 'আমার ফসলের রিপোর্ট' : 'My Crop Report',
          text: lang === 'bn' ? 'কৃষি-কপিলট দিয়ে উৎপন্ন ফসল রিপোর্ট' : 'Crop report generated by Agri-Copilot',
        });
      } else {
        const link = document.createElement('a');
        link.download = `agri-report-${new Date().getTime()}.png`;
        link.href = dataUrl;
        link.click();
        toast.success(lang === 'bn' ? 'রিপোর্ট কার্ডটি সেভ হয়েছে!' : 'Report card saved!');
      }
    } catch (err) {
      console.error("Image generation failed:", err);
      toast.error(lang === 'bn' ? 'ছবি তৈরিতে সমস্যা হয়েছে।' : 'Failed to generate image.');
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // Sharing logic
  const handleShare = async () => {
    if (!diagnosis) return;

    const shareTitle = lang === 'bn' ? `কৃষি-কপিলট রিপোর্ট: ${diagnosis.diagnosis}` : `Agri-Copilot Report: ${diagnosis.diagnosis}`;
    
    let shareBody = lang === 'bn' 
      ? `🌱 *কৃষি-কপিলট ডায়াগনসিস রিপোর্ট*\n\n`
      : `🌱 *Agri-Copilot Diagnosis Report*\n\n`;

    shareBody += `📸 ${lang === 'bn' ? 'ফসল' : 'Crop'}: ${diagnosis.crop || 'Plant'}\n`;
    shareBody += `📍 ${lang === 'bn' ? 'অবস্থা' : 'Status'}: ${diagnosis.status}\n`;
    shareBody += `⚠️ ${lang === 'bn' ? 'তীব্রতা' : 'Severity'}: ${['High', 'Medium', 'Low'].includes(diagnosis.qualitativeSeverity) ? diagnosis.qualitativeSeverity : (lang === 'bn' ? 'জানা নেই — কৃষি অফিসারকে দেখান' : 'unknown — show an agriculture officer')}\n`;
    shareBody += `📋 ${lang === 'bn' ? 'লক্ষণ' : 'Symptoms'}: ${diagnosis.symptomsBreakdown?.join(', ')}\n`;
    shareBody += `🔍 ${lang === 'bn' ? 'নির্ণয়' : 'Diagnosis'}: ${diagnosis.diagnosis}\n\n`;

    if (deepDiagnosis) {
      shareBody += `🔬 *${lang === 'bn' ? 'গভীর বিশ্লেষণ' : 'Deep Analysis'}*\n`;
      shareBody += `📊 ${lang === 'bn' ? 'তীব্রতা স্কোর' : 'Severity Score'}: ${lang === 'bn' ? toBn(deepDiagnosis.severityScore) : deepDiagnosis.severityScore}/${lang === 'bn' ? toBn(10) : 10}\n`;
      shareBody += `💡 ${lang === 'bn' ? 'পরামর্শ' : 'Expert Conclusion'}: ${deepDiagnosis.detailedDiagnosis.substring(0, 200)}...\n\n`;
    }

    shareBody += `${lang === 'bn' ? 'আরও জানতে দেখুন' : 'View more at'}: ${window.location.href}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareBody,
          url: window.location.href,
        });
      } catch (err) {
        console.error("Share failed:", err);
      }
    } else {
      // Fallback to clipboard
      if (await copyText(shareBody)) {
        setIsSharing(true);
        setTimeout(() => setIsSharing(false), 2000);
        toast.success(lang === 'bn' ? 'কপি হয়েছে' : 'Copied');
      } else {
        toast.error(lang === 'bn' ? 'কপি করা যায়নি' : 'Could not copy');
      }
    }
  };

  const handleDeepDiagnose = async () => {
    if (!diagnosis || images.length === 0) return;
    
    if (!isOnline) {
      toast.error(lang === 'bn' ? 'অফলাইনে কাজ হবে না। দয়া করে ইন্টারনেট সংযোগ চালু করুন।' : 'You are currently offline. Please connect to the internet to run this diagnosis.');
      return;
    }

    if (!canUse()) {
      toast.error(t.limitReached);
      return;
    }

    setIsDeepAnalyzing(true);
    const controller = beginAiRequest();
    try {
      const analysisTypeStr = analysisType === 'disease' ? t.disease : analysisType === 'pest' ? t.pest : t.abiotic;
      const cropName = translations.en.crops[crop as keyof typeof translations.en.crops];
      const stageName = translations.en.stages[cropStage as keyof typeof translations.en.stages];
      
      const result = await deepDiagnoseCrop(
        images, 
        cropName, 
        stageName, 
        analysisTypeStr, 
        lang, 
        diagnosis,
        globalLocation || undefined,
        description.trim() || undefined,
        controller.signal
      );
      
      if (!isMountedRef.current) return;
      
      setDeepDiagnosis(result);
      await incrementUsage();

      // Save deep diagnosis to Firestore
      if (user && lastDiagnosisId) {
        try {
          await updateDoc(doc(db, 'diagnoses', lastDiagnosisId), {
            deepDiagnosis: result,
            deepDiagnosedAt: new Date().toISOString()
          });
        } catch (error) {
          console.error("Failed to update diagnosis with deep analysis:", error);
        }
      }
    } catch (error: any) {
      if (isAbortError(error)) {
        console.info('Deep analysis cancelled.');
        toast.error(lang === 'bn' ? 'গভীর বিশ্লেষণ বাতিল করা হ\u09DFেছে।' : 'Deep analysis cancelled.');
        return;
      }
      console.error("Deep Diagnosis failed:", error);
      toast.error(lang === 'bn' ? 'গভীর বিশ্লেষণে সমস্যা হ\u09DFেছে।' : 'Error performing deep analysis. Please try again.');
    } finally {
      endAiRequest(controller);
      if (isMountedRef.current) setIsDeepAnalyzing(false);
    }
  };

  // `possibleDiseases` can be the new scored-candidate array or the old flat
  // string array still sitting in Firestore — normalise once, here.
  const diseaseCandidates = normalizeDiseaseCandidates(diagnosis?.possibleDiseases);

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4 md:space-y-6 w-full"
    >
      {simple && (
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          {lang === 'bn' ? 'ফসল দেখান' : 'Check my crop'}
        </h1>
      )}

      {/* Ultra-Compact Main Header with Predictive Glow */}
      {!simple && (
      <div className="bg-white rounded-[24px] p-3 md:p-5 shadow-sm border border-gray-100 mb-4 relative overflow-hidden group w-full">
        {/* Predictive UI Glow Layer */}
        <motion.div 
          animate={{ 
            x: [0, 100, 0, -100, 0],
            y: [0, -50, 0, 50, 0],
            scale: [1, 1.2, 1, 0.8, 1],
            opacity: [0.1, 0.2, 0.1]
          }}
          transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
          className="absolute -top-1/2 -left-1/2 w-full h-full bg-green-400 blur-[100px] pointer-events-none"
        />
        
        <div className="flex items-center justify-between gap-4 relative z-10">
          <div className="flex items-center space-x-3 md:space-x-5">
            <div className="bg-green-600 p-2 md:p-3 rounded-xl shadow-lg shadow-green-100 flex-shrink-0">
              <Radar className="w-5 h-5 md:w-7 h-7 text-white" />
            </div>
            <div>
              <h1 className={`text-lg md:text-2xl font-display font-black text-gray-900 tracking-tight leading-none ${caps('uppercase')}`}>
                {t.agriCopilot}
              </h1>
              <p className="text-xs text-gray-500 font-medium mt-1">{t.agriCopilotDesc}</p>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Simple view: photo first, live video one tap away */}
      {simple && (
        <div className="grid grid-cols-2 gap-2 w-full" role="tablist" aria-label={lang === 'bn' ? 'ফসল দেখানোর উপায়' : 'How to show your crop'}>
          {([
            { id: 'static_upload' as const, icon: Camera, bn: 'ছবি তুলুন', en: 'Take a photo' },
            { id: 'live_stream' as const, icon: Video, bn: 'লাইভ ভিডিও', en: 'Live video' },
          ]).map((option) => {
            const active = copilotMode === option.id;
            const OptionIcon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCopilotMode(option.id)}
                className={`flex items-center justify-center gap-2 min-h-[56px] px-3 rounded-2xl border-2 text-base font-bold active:scale-[0.98] transition-transform ${
                  active
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white dark:bg-[#0c1c13] border-stone-300 dark:border-emerald-900/60 text-stone-800 dark:text-stone-100'
                }`}
              >
                <OptionIcon className="w-6 h-6 shrink-0" aria-hidden="true" />
                <span>{lang === 'bn' ? option.bn : option.en}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Dual Mode Switcher: Live Video Multimodal Stream (Primary) vs Photo Prescription */}
      {!simple && (
      <div className="bg-emerald-950/5 dark:bg-emerald-950/20 p-1 rounded-2xl border border-emerald-500/20 w-full flex gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setCopilotMode('live_stream')}
          className={`flex-1 min-w-0 min-h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-2 sm:px-4 rounded-xl font-display font-bold text-[11px] sm:text-xs uppercase tracking-wide transition-all cursor-pointer relative whitespace-nowrap ${
            copilotMode === 'live_stream'
              ? 'bg-gradient-to-r from-emerald-700 to-teal-800 text-white shadow-sm shadow-emerald-600/30'
              : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 hover:bg-white/50'
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
          </span>
          <Video className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="truncate">{lang === 'bn' ? 'লাইভ ভিডিও এআই (প্রধান)' : 'Live Video AI (Primary)'}</span>
        </button>

        <button
          type="button"
          onClick={() => setCopilotMode('static_upload')}
          className={`flex-1 min-w-0 min-h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-2 sm:px-4 rounded-xl font-display font-bold text-[11px] sm:text-xs uppercase tracking-wide transition-all cursor-pointer whitespace-nowrap ${
            copilotMode === 'static_upload'
              ? 'bg-white dark:bg-stone-800 text-emerald-950 dark:text-emerald-300 shadow-sm border border-emerald-200 dark:border-emerald-800'
              : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 hover:bg-white/50'
          }`}
        >
          <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="truncate">{lang === 'bn' ? 'ফটো প্রেসক্রিপশন' : 'Photo Prescription'}</span>
        </button>
      </div>
      )}

      {copilotMode === 'live_stream' ? (
        <div className="w-full">
          <Suspense fallback={null}>
          <LiveVideoCopilot 
            lang={lang} 
            locationContext={activeDistrict ? `${lang === 'bn' ? activeDistrict.bn_name : activeDistrict.name}, Bangladesh` : "Bangladesh"}
            globalLocation={
              globalLocation ||
              (activeUpazila
                ? { latitude: activeUpazila.lat, longitude: activeUpazila.lng }
                : activeDistrict
                  ? { latitude: activeDistrict.lat, longitude: activeDistrict.lng }
                  : null)
            }
            onCaptureFrameForDeepDiagnosis={(dataUrl: string) => {
              const arr = dataUrl.split(',');
              const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
              const base64 = arr[1];
              if (base64) {
                setImages(prev => [{ base64, mimeType: mime }, ...prev.slice(0, 4)]);
                setCopilotMode('static_upload');
                toast.success(lang === 'bn' 
                  ? '📸 লাইভ ফ্রেম যুক্ত হয়েছে! এখন ডায়াগনসিস বাটনে চাপুন।'
                  : '📸 Live frame captured! Ready for full prescription.');
                // Compute the detail crop for the captured frame as well.
                void computeFocusCrop(dataUrl).then((crop) => {
                  if (!crop) return;
                  const cropBase64 = crop.split(',')[1];
                  if (!cropBase64) return;
                  setImages(prev => {
                    // Only attach it if this frame is still the newest one.
                    if (!prev[0] || prev[0].base64 !== base64) return prev;
                    const next = [...prev];
                    next[0] = { ...next[0], focusCropBase64: cropBase64 };
                    return next;
                  });
                });
              }
            }}
            onNavigateTab={onNavigateTab}
            onRequestExpert={onRequestExpert}
          />
          </Suspense>
        </div>
      ) : (
        <div className={`flex flex-col space-y-4 md:space-y-6 w-full ${simple ? 'easy-read' : ''}`}>
          {/* Input Section */}
        <motion.div 
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.1 }}
          className="space-y-4 bg-white p-4 md:p-6 rounded-[24px] md:rounded-[28px] border border-green-100 shadow-xl shadow-green-50/50 dark:shadow-none relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 w-32 h-32 bg-green-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-50 pointer-events-none"></div>
          
          <div className="relative z-10 space-y-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
                <label className={`block font-display font-black text-gray-700 text-xs sm:text-sm ${caps('uppercase tracking-wider')}`}>{t.captureImage}</label>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                    {lang === 'bn' ? `${toBn(images.length)}/${toBn(5)} টি ছবি` : `${images.length}/5 Photos`}
                  </span>
                  {(simple ? (images.length > 0 && !diagnosis) : (images.length > 0 || crop || cropStage || analysisType || description || diagnosis)) && (
                    <button
                      onClick={handleClearAll}
                      type="button"
                      className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer"
                      aria-label={lang === 'bn' ? 'সব মুছুন' : 'Clear all inputs'}
                    >
                      {lang === 'bn' ? 'সব মুছুন' : 'Clear All'}
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Investor Pitch Sample Injector: for the owner's demos, not farmers */}
              {userRole === 'admin' && (
              <div className="mb-4 p-3 rounded-2xl bg-amber-50/80 border border-amber-200/90 shadow-2xs">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center space-x-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-amber-700" />
                    <span className={`text-[11px] font-black text-amber-900 ${caps('uppercase tracking-wider')}`}>
                      {lang === 'bn' ? '💼 ইনভেস্টর ডেমো প্রিসেট (১-ক্লিক লোড)' : '💼 Investor Pitch Demo Presets (1-Click)'}
                    </span>
                  </div>
                  <span className="text-[11px] text-amber-800 font-bold bg-amber-100/90 px-2 py-0.5 rounded-full border border-amber-300/60">
                    {lang === 'bn' ? 'বোর্ডরুম ব্যাকআপ' : 'Pitch Backup'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {INVESTOR_DEMO_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleLoadInvestorPresetInAgri(p)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-amber-100 text-stone-800 rounded-xl border border-amber-300/80 shadow-2xs transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
                    >
                      <span>{p.category === 'staple' ? '🌾' : p.category === 'cash_crop' ? '🍅' : p.category === 'rooftop' ? '🍋' : '🪴'}</span>
                      <span>{lang === 'bn' ? p.nameBn.split(' ')[0] : p.nameEn.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>
              )}

              {images.length > 0 && (
                <div 
                  className="space-y-4 mb-4" 
                  role="region" 
                  aria-label={lang === 'bn' ? 'আপলোড করা ছবিগুলো' : 'Uploaded photos'}
                >
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5 sm:gap-3">
                    {images.map((img, idx) => (
                      <motion.div 
                        key={idx} 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="relative aspect-square rounded-2xl overflow-hidden border-2 border-green-100 group shadow-xs"
                      >
                        <img 
                          src={`data:${img.mimeType};base64,${img.base64}`} 
                          alt={lang === 'bn' ? `ফসলের ছবি ${idx + 1}` : `Crop photo ${idx + 1}`} 
                          className="w-full h-full object-cover transition-transform group-hover:scale-105"
                          referrerPolicy="no-referrer"
                        />
                        <button 
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeImage(idx);
                          }}
                          aria-label={lang === 'bn' ? 'ছবিটি মুছুন' : 'Remove image'}
                          className="absolute top-0 right-0 bg-red-600/90 backdrop-blur-xs text-white p-1.5 rounded-xl opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all hover:bg-red-700 focus:opacity-100 focus:ring-2 focus:ring-red-400 outline-none shadow-xs"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </motion.div>
                    ))}
                  </div>
                  {images.length < 5 && (
                    <motion.label 
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                      className="w-full min-h-[48px] py-3 rounded-2xl border-2 border-dashed border-green-200 flex items-center justify-center cursor-pointer hover:bg-green-50 hover:border-green-400 transition-all bg-green-50/30 focus-within:ring-2 focus-within:ring-green-500 outline-none"
                    >
                      <Plus className="w-5 h-5 text-green-500 mr-2" aria-hidden="true" />
                      <span className={`text-xs font-black text-green-600 ${caps('uppercase tracking-widest')}`}>{t.addPhoto}</span>
                      <input 
                        type="file" 
                        accept="image/*" 
                        onChange={handleImageUpload} 
                        className="sr-only" 
                        multiple={images.length === 0} 
                        aria-label={t.addPhoto}
                      />
                    </motion.label>
                  )}
                </div>
              )}

              {images.length === 0 && (
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  className="w-full bg-gradient-to-br from-green-50/70 to-white dark:from-emerald-950/60 dark:to-[#0c1c13] rounded-3xl p-6 sm:p-8 border-2 border-dashed border-green-200 flex flex-col items-center justify-center text-center group hover:border-green-400 transition-all cursor-pointer shadow-inner focus:ring-2 focus:ring-green-500 outline-none" 
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={t.captureImage}
                >
                  <div className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm mb-3 group-hover:scale-105 transition-transform text-green-600 border border-green-100">
                    <Camera className="w-8 h-8 sm:w-10 sm:h-10" aria-hidden="true" />
                  </div>
                  <p className="text-sm sm:text-base font-bold text-gray-900 mb-1 tracking-tight">
                    {lang === 'bn' ? 'ক্যামেরা চালু করুন বা ছবি নির্বাচন করুন' : 'Tap to capture or select crop photo'}
                  </p>
                  <p className="text-xs text-gray-500 font-medium">
                    {lang === 'bn' ? 'আক্রান্ত পাতা, কাণ্ড বা ফলের পরিষ্কার ছবি দিন (সর্বোচ্চ ৫টি)' : 'Clear photos of affected plant leaf or fruit (up to 5)'}
                  </p>
                  <input 
                    type="file" 
                    ref={fileInputRef}
                    accept="image/*" 
                    onChange={handleImageUpload} 
                    className="sr-only" 
                    multiple
                    aria-hidden="true"
                  />
                </motion.button>
              )}
            </div>

            {diagnosis ? (
              <div className="space-y-2 pt-1">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleDiagnose}
                  disabled={images.length === 0 || isLoading}
                  aria-busy={isLoading}
                  className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black py-3.5 sm:py-4 px-5 rounded-2xl hover:shadow-lg hover:shadow-emerald-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2.5 transition-all text-sm sm:text-base tracking-tight focus:ring-4 focus:ring-emerald-400 outline-none cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      <span>{t.analyzing}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'নতুন লক্ষণ/ছবি দিয়ে আপডেট' : 'Update with New Context'}</span>
                    </>
                  )}
                </motion.button>

                {!simple && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="w-full py-2.5 px-4 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-rose-700 dark:text-rose-300 font-bold text-xs rounded-xl flex items-center justify-center space-x-2 transition-all cursor-pointer border border-stone-200 dark:border-stone-700 active:scale-98"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{lang === 'bn' ? 'ফলাফল মুছে নতুন পরীক্ষা শুরু করুন' : 'Clear Results & Start Over'}</span>
                </button>
                )}
              </div>
            ) : (
              <motion.button
                type="button"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                onClick={simple && images.length === 0 ? () => fileInputRef.current?.click() : handleDiagnose}
                disabled={(images.length === 0 && !simple) || isLoading}
                aria-busy={isLoading}
                className="w-full bg-gradient-to-r from-green-600 to-emerald-600 text-white font-black py-4 sm:py-5 px-6 rounded-2xl hover:shadow-lg hover:shadow-green-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-3 transition-all text-base sm:text-lg tracking-tight focus:ring-4 focus:ring-green-400 outline-none relative overflow-hidden cursor-pointer"
              >
                {isLoading && (
                  <motion.div 
                    initial={{ x: "-100%" }}
                    animate={{ x: "100%" }}
                    transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
                    className="absolute inset-0 bg-white/20 skew-x-12"
                  />
                )}
                {isLoading ? (
                  <>
                    <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
                    <span>{t.analyzing}</span>
                  </>
                ) : (
                  <>
                    <Leaf className="w-7 h-7" aria-hidden="true" />
                    <span>{simple && images.length === 0 ? (lang === 'bn' ? 'আগে ছবি দিন' : 'Add a photo first') : t.diagnoseDisease}</span>
                  </>
                )}
              </motion.button>
            )}

            {simple && (
              <p className="text-sm text-stone-700 dark:text-stone-300 text-center leading-snug">
                {lang === 'bn'
                  ? 'এটি এআই-এর পরামর্শ। বড় সিদ্ধান্তের আগে কৃষি অফিসারের সাথে কথা বলুন।'
                  : 'This is AI advice. Talk to an agriculture officer before a big decision.'}
              </p>
            )}

          </div>
        </motion.div>

        {/* Results Section with Monochromatic Skeleton & Flat Depth (Rank 8 & Rank 2) */}
        <div className="space-y-6 w-full">
          {diagError && !isLoading && (
            <div
              ref={diagErrorRef}
              role="alert"
              className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-5 flex flex-col gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-7 h-7 shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-lg font-bold text-red-900 dark:text-red-100 leading-snug">
                    {diagError.kind === 'offline'
                      ? (lang === 'bn' ? 'ইন্টারনেট সংযোগ নেই' : 'No internet connection')
                      : (lang === 'bn' ? 'ফসল দেখা যায়নি' : 'Could not check your crop')}
                  </p>
                  <p className="mt-1 text-base text-red-900 dark:text-red-100 leading-relaxed">{diagError.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDiagnose}
                className="w-full min-h-[56px] px-5 rounded-2xl bg-red-700 hover:bg-red-800 text-white text-lg font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <RotateCcw className="w-6 h-6" aria-hidden="true" />
                <span>{lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Try again'}</span>
              </button>
            </div>
          )}
          <AnimatePresence mode="wait">
            {isLoading ? (
              <motion.div 
                key="skeleton"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-5 sm:p-7 space-y-6 shadow-xs"
              >
                {/* Header Skeleton */}
                <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 animate-pulse" />
                    <div className="space-y-1.5">
                      <div className="h-4 w-44 bg-stone-200 dark:bg-stone-700 rounded-md animate-pulse" />
                      <div className="h-3 w-24 bg-stone-100 dark:bg-stone-800 rounded-md animate-pulse" />
                    </div>
                  </div>
                  <div className="h-6 w-20 bg-stone-100 dark:bg-stone-800 rounded-full animate-pulse" />
                </div>

                {/* Analysis Body Wireframe */}
                <div className="space-y-2.5">
                  <div className="h-3.5 w-4/5 bg-stone-100 dark:bg-stone-800 rounded animate-pulse" />
                  <div className="h-3.5 w-full bg-stone-100 dark:bg-stone-800 rounded animate-pulse" />
                  <div className="h-3.5 w-5/6 bg-stone-100 dark:bg-stone-800 rounded animate-pulse" />
                  <div className="h-3.5 w-2/3 bg-stone-100 dark:bg-stone-800 rounded animate-pulse" />
                </div>

                {/* Metric Cards Skeleton */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <div className="p-4 rounded-xl border border-stone-200/60 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/40 space-y-2">
                    <div className="h-3 w-28 bg-stone-200 dark:bg-stone-700 rounded animate-pulse" />
                    <div className="h-5 w-16 bg-stone-200 dark:bg-stone-700 rounded animate-pulse" />
                  </div>
                  <div className="p-4 rounded-xl border border-stone-200/60 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/40 space-y-2">
                    <div className="h-3 w-32 bg-stone-200 dark:bg-stone-700 rounded animate-pulse" />
                    <div className="h-5 w-24 bg-stone-200 dark:bg-stone-700 rounded animate-pulse" />
                  </div>
                </div>

                {/* Micro-Progress status */}
                <div className="flex items-center justify-center space-x-2 pt-2 text-stone-400 text-xs font-mono">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'ফসলের লক্ষণ ও ক্ষত পরীক্ষা করা হচ্ছে...' : 'Analyzing crop pathology & disease markers...'}</span>
                </div>
              </motion.div>
            ) : diagnosis ? (
              <motion.div 
                key="result"
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-5 md:p-8 shadow-xs relative overflow-hidden h-full flex flex-col"
              >
                  <div ref={resultsRef} className="absolute top-0 left-0 w-1 h-1 pointer-events-none opacity-0" />
                  <div className="absolute top-0 right-0 w-64 h-64 bg-green-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-30 pointer-events-none"></div>
                  
                  {/* Translation Loading Overlay */}
                  <AnimatePresence>
                    {isTranslating && (
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 z-50 bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center space-y-4"
                      >
                        <div className="relative">
                          <Loader2 className="w-12 h-12 animate-spin text-blue-600" />
                          <Globe className="w-6 h-6 text-blue-400 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                        </div>
                        <p className={`text-blue-600 font-black text-xs animate-pulse ${caps('uppercase tracking-widest')}`}>
                          {lang === 'bn' ? 'অনুবাদ করা হচ্ছে...' : 'Translating...'}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  
                  <div className="relative z-10 flex flex-col h-full">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 sm:mb-10">
                      <div className="flex items-center space-x-3 sm:space-x-5">
                        <div className="bg-gradient-to-br from-green-500 to-emerald-600 p-3 sm:p-4 rounded-2xl shadow-xl shadow-green-100 shrink-0" aria-hidden="true">
                          <Leaf className="w-5 h-5 sm:w-7 sm:h-7 text-white" />
                        </div>
                        <div>
                          <h3 className="text-xl sm:text-3xl font-black text-gray-900 tracking-tight leading-tight mb-0.5 sm:mb-1">{t.diagnosisResult}</h3>
                          <div className="flex items-center">
                            <Calendar className="w-3.5 h-3.5 mr-1.5 text-green-500" aria-hidden="true" />
                            <span className={`text-[11px] sm:text-[11px] font-black text-gray-400 ${caps('uppercase tracking-[0.2em]')}`}>
                              <span className="sr-only">{lang === 'bn' ? 'তারিখ:' : 'Date:'}</span>
                              {new Date().toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          </div>
                        </div>
                      </div>
                      {simple ? (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-emerald-800">
                          {lang === 'bn' ? 'এআই পরামর্শ — যাচাই করে নিন' : 'AI suggestion — please verify'}
                        </p>
                        <button
                          type="button"
                          onClick={handleClearAll}
                          className="w-full min-h-[48px] px-4 rounded-2xl border-2 border-emerald-700 text-emerald-800 text-base font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                        >
                          <RotateCcw className="w-5 h-5" aria-hidden="true" />
                          <span>{lang === 'bn' ? 'নতুন পরীক্ষা' : 'New check'}</span>
                        </button>
                      </div>
                      ) : (
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 self-start sm:self-auto">
                        <button 
                          type="button"
                          onClick={handleClearAll}
                          aria-label={lang === 'bn' ? 'নতুন রোগ নির্ণয় শুরু করুন' : 'Start fresh diagnosis'}
                          title={lang === 'bn' ? 'বর্তমান ফলাফল মুছে নতুন রোগ পরীক্ষা শুরু করুন' : 'Clear results and start over'}
                          className={`flex items-center space-x-1.5 text-[11px] sm:text-[11px] font-black text-rose-700 bg-rose-50 hover:bg-rose-100 px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl border border-rose-200 transition-all focus:ring-2 focus:ring-rose-400 outline-none shadow-xs active:scale-95 cursor-pointer ${caps('uppercase tracking-widest')}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{lang === 'bn' ? 'নতুন পরীক্ষা' : 'Start Over'}</span>
                        </button>

                        <button 
                          type="button"
                          onClick={scrollToContextSection}
                          aria-label={lang === 'bn' ? 'নতুন লক্ষণ বা তথ্য যোগ করুন' : 'Add new symptoms or context'}
                          title={lang === 'bn' ? 'ফসলের বর্তমান অবস্থা বা নতুন পরিস্থিতি যোগ করে পরামর্শ আপডেট করুন' : 'Add new field context or symptoms'}
                          className={`flex items-center space-x-1.5 text-[11px] sm:text-[11px] font-black text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-800 transition-all focus:ring-2 focus:ring-emerald-400 outline-none shadow-xs active:scale-95 cursor-pointer ${caps('uppercase tracking-widest')}`}
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span>{lang === 'bn' ? 'নতুন তথ্য যোগ' : 'Add Context'}</span>
                        </button>

                        <button 
                          type="button"
                          onClick={handleTranslate}
                          disabled={isTranslating}
                          aria-label={lang === 'en' ? 'বাংলায় অনুবাদ করুন' : 'Translate to English'}
                          className={`flex items-center space-x-1.5 sm:space-x-2 text-[11px] sm:text-[11px] font-black text-blue-700 bg-blue-50/80 hover:bg-blue-100 px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl border border-blue-100 transition-all focus:ring-2 focus:ring-blue-400 outline-none shadow-xs active:scale-95 cursor-pointer ${caps('uppercase tracking-widest')}`}
                        >
                          {isTranslating ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Globe className="w-3.5 h-3.5" aria-hidden="true" />}
                          <span>{lang === 'en' ? 'বাংলায় দেখুন' : 'View in English'}</span>
                        </button>
                        <div className="flex items-center space-x-1.5 sm:space-x-2 bg-green-50 px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl border border-green-100 shadow-xs transition-all">
                          <div className="w-2 sm:w-2.5 h-2 sm:h-2.5 rounded-full bg-green-500 animate-pulse" aria-hidden="true"></div>
                          <span className={`text-[11px] sm:text-[11px] font-black text-green-700 leading-none ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'এআই পরামর্শ — যাচাই করে নিন' : 'AI suggestion — please verify'}</span>
                        </div>
                      </div>
                      )}
                    </div>

                    {/* Quick Guidance Ribbon: Start Over or Add Context */}
                    {!simple && (
                    <div className="bg-emerald-50/60 dark:bg-emerald-950/40 p-3 sm:p-3.5 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs mb-2">
                      <div className="flex items-center space-x-2 text-xs text-stone-700 dark:text-stone-300">
                        <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-bold text-stone-900 dark:text-stone-100">
                          {lang === 'bn' ? 'ফলাফল পরবর্তী করণীয়:' : 'Next steps:'}
                        </span>
                        <span className="text-[11px] text-stone-600 dark:text-stone-400">
                          {lang === 'bn' 
                            ? 'প্রথম ব্যাচের ফলাফল পেয়েছেন? নতুন লক্ষণ/সার প্রয়োগের তথ্য যোগ করতে পারেন, অথবা অন্য ফসলের জন্য নতুন পরীক্ষা শুরু করতে পারেন।' 
                            : 'Got first batch results? Add new symptoms/fertilizer context to refine or start fresh for another crop.'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={scrollToContextSection}
                          className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 bg-white dark:bg-stone-800 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-700 flex items-center gap-1 active:scale-95 transition-all shadow-2xs cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'নতুন লক্ষণ যোগ' : 'Add Context'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAll}
                          className="text-xs font-bold text-rose-700 dark:text-rose-400 hover:text-rose-800 bg-white dark:bg-stone-800 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-700 flex items-center gap-1 active:scale-95 transition-all shadow-2xs cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'নতুন পরীক্ষা' : 'Start Over'}</span>
                        </button>
                      </div>
                    </div>
                    )}

                    <div
                      className="flex-1 space-y-10"
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      {diagnosis.status === 'Invalid' ? (
                        <motion.div 
                          initial={{ scale: 0.9, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className={`bg-red-50 border border-red-100 flex items-start shadow-inner ${simple ? 'rounded-3xl p-4 space-x-3' : 'rounded-[2.5rem] p-10 space-x-6'}`}
                        >
                          <div className="bg-white p-4 rounded-2xl shadow-sm text-red-500" aria-hidden="true">
                            <AlertTriangle className="w-10 h-10" />
                          </div>
                          <p className="text-red-900 font-bold text-xl leading-relaxed">{diagnosis.diagnosis}</p>
                        </motion.div>
                      ) : (
                        <>
                          {/* 1. AI Suggestion (Diagnosis Text) */}
                          <motion.div 
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className={`text-gray-800 relative overflow-hidden ${simple ? '' : 'bg-white rounded-[2.5rem] p-10 md:p-14 border border-green-100/60 shadow-sm'}`}
                            role="article"
                            aria-labelledby="diagnosis-heading"
                          >
                            <h4 id="diagnosis-heading" className="sr-only">{t.diagnosisResult}</h4>
                            <div className="absolute top-0 right-0 w-full h-full pointer-events-none opacity-[0.03]" aria-hidden="true" style={{ backgroundImage: 'radial-gradient(#166534 0.5px, transparent 0.5px)', backgroundSize: '20px 20px' }}></div>
                            
                            <div className="relative z-10">
                              <div className={`flex items-center justify-between border-b border-green-50 ${simple ? 'flex-wrap gap-3 mb-5 pb-4' : 'mb-8 pb-5'}`}>
                                <span className={`font-display font-black text-sm text-green-800 ${caps('uppercase tracking-wider')}`}>
                                  {lang === 'bn' ? 'রোগ নির্ণয় ও সমাধান' : 'Crop Diagnosis & Treatment'}
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={handleOpenPrescriptionModal}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-700 to-teal-800 hover:from-emerald-600 hover:to-teal-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-900/20 active:scale-95 transition-all cursor-pointer"
                                    title={lang === 'bn' ? 'পরামর্শপত্র ডাউনলোড বা প্রিন্ট করুন' : 'Download or print the advice sheet'}
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>{simple ? (lang === 'bn' ? 'পরামর্শপত্র' : 'Advice sheet') : lang === 'bn' ? 'ডিজিটাল প্রেসক্রিপশন (Rx)' : 'Digital Krishi Rx'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (await copyText(diagnosis.diagnosis)) {
                                        toast.success(lang === 'bn' ? 'কপি সফল হয়েছে' : 'Copied to clipboard');
                                      } else {
                                        toast.error(lang === 'bn' ? 'কপি করা যায়নি' : 'Could not copy');
                                      }
                                    }}
                                    className="flex items-center justify-center bg-gray-50 text-gray-500 hover:text-green-600 hover:bg-green-50 p-2 rounded-full transition-all border border-gray-100 outline-none focus:ring-2 focus:ring-green-100"
                                    aria-label={lang === 'bn' ? 'রোগ নির্ণয় কপি করুন' : 'Copy Diagnosis'}
                                    title={lang === 'bn' ? 'রোগ নির্ণয় কপি করুন' : 'Copy Diagnosis'}
                                  >
                                    <Copy className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              <ListenButton
                                text={buildDiagnosisSpeech(diagnosis)}
                                lang={lang}
                                className="mb-5 min-h-[48px]!"
                              />
                              <div className="markdown-body text-[1.25rem] md:text-[1.5rem] leading-[1.4] font-medium prose prose-green max-w-none text-gray-900 tracking-tight">
                                <ReactMarkdown>{diagnosis.diagnosis}</ReactMarkdown>
                              </div>

                              {/* Helpfulness Rating Section */}
                              <div className="mt-8 pt-6 border-t border-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="space-y-1">
                                  <div className={`text-[11px] font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'আপনার মতামত' : 'Your feedback'}</div>
                                  <p className="text-xs font-bold text-gray-500">{lang === 'en' ? 'Was this diagnosis helpful?' : 'এই পরামর্শটি কি আপনার উপকারে এসেছে?'}</p>
                                </div>
                                <div className="flex items-center space-x-2">
                                  <button 
                                    aria-label={lang === 'bn' ? 'উপকার হয়েছে' : 'Helpful'}
                                    disabled={feedbackGiven !== null}
                                    onClick={async () => {
                                      setFeedbackGiven('up');
                                      if (lastDiagnosisId) {
                                        try {
                                          await updateDoc(doc(db, 'diagnoses', lastDiagnosisId), { helpful: true });
                                          toast.success(lang === 'en' ? 'Thanks for your feedback!' : 'আপনার মতামতের জন্য ধন্যবাদ!');
                                        } catch (e) {
                                          console.error(e);
                                        }
                                      }
                                    }}
                                    className={`p-3 rounded-xl border flex items-center space-x-2 transition-all ${feedbackGiven === 'up' ? 'bg-green-100 border-green-500 text-green-700' : 'bg-white border-gray-100 hover:bg-gray-50 text-gray-500 hover:text-green-600 disabled:opacity-50'}`}
                                  >
                                    <ThumbsUp className={`w-4 h-4 ${feedbackGiven === 'up' ? 'fill-current' : ''}`} />
                                    {feedbackGiven === 'up' && <span className="text-xs font-bold pr-1">{lang === 'bn' ? 'উপকারী' : 'Helpful'}</span>}
                                  </button>
                                  <button 
                                    aria-label={lang === 'bn' ? 'উপকার হয়নি' : 'Not helpful'}
                                    disabled={feedbackGiven !== null}
                                    onClick={async () => {
                                      setFeedbackGiven('down');
                                      if (lastDiagnosisId) {
                                        try {
                                          await updateDoc(doc(db, 'diagnoses', lastDiagnosisId), { helpful: false });
                                          toast.success(lang === 'en' ? 'Thanks for your feedback!' : 'আপনার মতামতের জন্য ধন্যবাদ!');
                                        } catch (e) {
                                          console.error(e);
                                        }
                                      }
                                    }}
                                    className={`p-3 rounded-xl border flex items-center space-x-2 transition-all ${feedbackGiven === 'down' ? 'bg-red-100 border-red-500 text-red-700' : 'bg-white border-gray-100 hover:bg-gray-50 text-gray-500 hover:text-red-600 disabled:opacity-50'}`}
                                  >
                                    <ThumbsDown className={`w-4 h-4 ${feedbackGiven === 'down' ? 'fill-current' : ''}`} />
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* TTS audio: Full view only; in Simple the Listen button above does this. */}
                            {simple ? null : !audioUrl ? (
                              <div className="mt-8 flex justify-center">
                                <motion.button
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.98 }}
                                  onClick={handleGenerateAudio}
                                  disabled={isAudioGenerating}
                                  className={`flex items-center space-x-3 bg-green-50 text-green-700 font-black py-4 px-8 rounded-2xl border border-green-200 hover:bg-green-100 transition-all text-xs disabled:opacity-50 ${caps('uppercase tracking-widest')}`}
                                >
                                  {isAudioGenerating ? (
                                    <>
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                      <span>{lang === 'bn' ? 'অডিও তৈরি হচ্ছে...' : 'Generating Audio...'}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-5 h-5" />
                                      <span>{lang === 'bn' ? 'অডিও অডভাইজরি তৈরি করুন' : 'Generate Audio Advisory'}</span>
                                    </>
                                  )}
                                </motion.button>
                              </div>
                            ) : (
                              <motion.div 
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="mt-10 bg-gradient-to-r from-emerald-100 to-green-100 rounded-[2rem] p-6 md:p-8 border-2 border-green-200/50 shadow-xl shadow-green-900/5 flex flex-col md:flex-row items-center space-y-4 md:space-y-0 md:space-x-6 relative overflow-hidden"
                                role="region"
                                aria-label={lang === 'bn' ? 'এআই অডিও বিশ্লেষণ' : 'AI audio analysis'}
                              >
                                <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-5"></div>
                                <motion.div 
                                  animate={{ scale: [1, 1.1, 1], rotate: [0, 5, -5, 0] }}
                                  transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                                  className="bg-white p-5 rounded-2xl text-green-600 shadow-md relative z-10 border border-green-50"
                                  aria-hidden="true"
                                >
                                  <Volume2 className="w-10 h-10" />
                                </motion.div>
                                <div className="flex-1 w-full text-center md:text-left relative z-10">
                                  <p id="audio-analysis-label" className={`text-sm font-black text-green-900 mb-3 drop-shadow-sm ${caps('uppercase tracking-widest')}`}>
                                    {lang === 'bn' ? 'এআই অডিও শুনুন' : 'Listen to AI Analysis'}
                                  </p>
                                  <div className="bg-white/60 p-2 rounded-2xl shadow-inner border border-green-100/50">
                                    <audio 
                                      controls 
                                      src={audioUrl} 
                                      className="w-full h-12 rounded-xl"
                                      aria-labelledby="audio-analysis-label"
                                    />
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </motion.div>

                          {/* 2. Verification Advice */}
                          <div className="bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700 rounded-2xl p-5 shadow-xs">
                            <div className="flex items-center space-x-2.5 mb-3">
                              <div className="bg-white dark:bg-stone-700 p-2 rounded-xl shadow-2xs">
                                <ShieldAlert className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              </div>
                              <p className="text-xs font-bold text-stone-800 dark:text-stone-200">{t.confidenceAdvice}</p>
                            </div>
                            <div className="markdown-body text-xs sm:text-sm text-stone-700 dark:text-stone-300 font-normal mb-3 prose-stone dark:prose-invert leading-relaxed">
                              <ReactMarkdown>{diagnosis.verificationAdvice}</ReactMarkdown>
                            </div>
                            
                            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-stone-200/80 dark:border-stone-700 text-sm text-stone-800 dark:text-stone-200 font-medium">
                              <span>{lang === 'bn' ? '🏛️ স্থানীয় উপ-সহকারী কৃষি কর্মকর্তা (SAAO) বা কৃষি কল সেন্টারের ১৬১২৩ নম্বরে বিনামূল্যে পরামর্শ নিন' : '🏛️ Consult your local SAAO or dial toll-free Krishi Hotline 16123'}</span>
                              {diagnosisConfidence(diagnosis).score < ESCALATION_THRESHOLD && (
                                <div className="flex items-center space-x-1.5 text-amber-700 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/50 px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span className={`text-sm font-bold ${caps('uppercase tracking-wider')}`}>{t.lowConfidenceWarning}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 3. Symptoms and Severity */}
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 relative z-10">
                            {/* Severity */}
                            <motion.div 
                              whileHover={{ y: -2 }}
                              className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-stone-200/90 dark:border-stone-800 shadow-xs flex flex-col justify-center relative overflow-hidden"
                            >
                              <div className="flex items-center space-x-2.5 mb-3.5">
                                <div className="p-2 bg-amber-50 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                                  <AlertTriangle className="w-4 h-4" />
                                </div>
                                <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">{lang === 'bn' ? 'সংক্রমণের মাত্রা' : 'Severity Level'}</p>
                              </div>
                              
                              <div className="flex items-center space-x-3">
                                <div className="flex-1 h-2.5 rounded-full overflow-hidden bg-stone-100 dark:bg-stone-800">
                                  <motion.div 
                                    initial={{ width: 0 }}
                                    animate={{ width: diagnosis.qualitativeSeverity === 'High' ? '100%' : diagnosis.qualitativeSeverity === 'Medium' ? '60%' : diagnosis.qualitativeSeverity === 'Low' ? '30%' : '100%' }}
                                    transition={{ duration: 0.8, ease: 'easeOut' }}
                                    className={`h-full ${
                                      diagnosis.qualitativeSeverity === 'High' ? 'bg-red-500' : 
                                      diagnosis.qualitativeSeverity === 'Medium' ? 'bg-amber-500' : 
                                      diagnosis.qualitativeSeverity === 'Low' ? 'bg-emerald-500' : 
                                      'bg-stone-300 dark:bg-stone-600'
                                    }`}
                                  />
                                </div>
                                <div className={`px-3.5 py-1.5 rounded-xl font-bold text-sm tabular-nums ${
                                  diagnosis.qualitativeSeverity === 'High' ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/60 dark:text-red-300' : 
                                  diagnosis.qualitativeSeverity === 'Medium' ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300' : 
                                  diagnosis.qualitativeSeverity === 'Low' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300' : 
                                  'bg-stone-100 text-stone-700 border border-stone-300 dark:bg-stone-800 dark:text-stone-200 dark:border-stone-600'
                                }`}>
                                  {diagnosis.qualitativeSeverity === 'High' && lang === 'bn' ? 'উচ্চ' : 
                                   diagnosis.qualitativeSeverity === 'Medium' && lang === 'bn' ? 'মাঝারি' : 
                                   diagnosis.qualitativeSeverity === 'Low' && lang === 'bn' ? 'নিম্ন' : 
                                   (diagnosis.qualitativeSeverity === 'High' || diagnosis.qualitativeSeverity === 'Medium' || diagnosis.qualitativeSeverity === 'Low') ? diagnosis.qualitativeSeverity : 
                                   (lang === 'bn' ? 'তীব্রতা জানা নেই — কৃষি অফিসারকে দেখান' : 'Severity unknown — show an agriculture officer')}
                                </div>
                              </div>
                            </motion.div>

                            {/* Symptoms Breakdown */}
                            <motion.div 
                              whileHover={{ y: -2 }}
                              className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-stone-200/90 dark:border-stone-800 shadow-xs relative overflow-hidden flex flex-col"
                            >
                              <div className="flex items-center space-x-2.5 mb-3.5">
                                <div className="p-2 bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 rounded-xl border border-stone-200 dark:border-stone-700">
                                  <Bug className="w-4 h-4" />
                                </div>
                                <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">{lang === 'bn' ? 'শনাক্তকৃত লক্ষণ' : 'Visible Symptoms'}</p>
                              </div>
                              <ul className="space-y-2 flex-1 font-normal">
                                {diagnosis.symptomsBreakdown?.slice(0, 4).map((symptom: string, idx: number) => (
                                  <motion.li 
                                    initial={{ opacity: 0, x: -6 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.06 }}
                                    key={idx} 
                                    className="flex items-start text-xs text-stone-700 dark:text-stone-300"
                                  >
                                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-500 mt-1.5 shrink-0 mr-2"></div>
                                    <span className="leading-relaxed">{symptom}</span>
                                  </motion.li>
                                ))}
                              </ul>
                            </motion.div>
                          </div>

                          {/* Follow-up: a reminder to look at the crop again */}
                          <div className="rounded-[28px] border-2 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-5 relative z-10">
                            <p className="text-base font-bold text-stone-900 dark:text-white leading-snug">
                              {lang === 'bn' ? 'পরামর্শ মেনে ৩ দিন পর ফসল আবার দেখুন।' : 'Follow the advice, then check the crop again in 3 days.'}
                            </p>
                            {reminderState === 'saved' ? (
                              <p className="mt-3 flex items-center gap-2 text-base font-bold text-emerald-800 dark:text-emerald-300" role="status">
                                <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden="true" />
                                <span>{lang === 'bn' ? 'ঠিক আছে। ৩ দিন পর হোম পাতায় মনে করিয়ে দেব।' : 'Done. We will remind you on the Home screen in 3 days.'}</span>
                              </p>
                            ) : (
                              <button
                                type="button"
                                onClick={handleRemindFollowUp}
                                disabled={reminderState === 'saving'}
                                className="mt-3 w-full min-h-[56px] px-5 rounded-2xl bg-amber-700 hover:bg-amber-800 text-white text-lg font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60"
                              >
                                {reminderState === 'saving'
                                  ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                                  : <BellRing className="w-6 h-6" aria-hidden="true" />}
                                <span>{lang === 'bn' ? '৩ দিন পর মনে করিয়ে দিন' : 'Remind me in 3 days'}</span>
                              </button>
                            )}
                          </div>

                          {/* Human Expert Layer — the step after AI advice.
                              Consent-first: opens the expert request wizard with
                              everything the farmer already diagnosed prefilled. */}
                          {onRequestExpert && (
                            <motion.div
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="rounded-[28px] border-2 border-emerald-300 dark:border-emerald-800 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/60 dark:to-stone-900 p-5 shadow-sm relative z-10"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-emerald-700 dark:bg-emerald-300 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
                                  <HeartHandshake className="w-6 h-6" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="font-black text-base text-slate-900 dark:text-white tracking-tight">
                                      {lang === 'bn' ? 'মানুষ বিশেষজ্ঞের সাথে কথা বলুন' : 'Talk to a human expert'}
                                    </h4>
                                    {(diagnosis.qualitativeSeverity === 'High' || diagnosisConfidence(diagnosis).score < ESCALATION_THRESHOLD) && (
                                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800 ${caps('uppercase tracking-wider')}`}>
                                        {lang === 'bn' ? 'প্রস্তাবিত' : 'Recommended'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    {lang === 'bn'
                                      ? 'এআই-এর পরের ধাপ — উপজেলা কৃষি অফিসার বা যাচাইকৃত বিশেষজ্ঞ। আপনি ঠিক করবেন তিনি কী কী তথ্য দেখতে পাবেন, আর যেকোনো সময় সম্মতি বাতিল করতে পারবেন।'
                                      : 'The layer after AI — a verified Upazila officer or agronomist. You decide what they see, and you can revoke consent any time.'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const category =
                                      analysisType === 'soil' || analysisType === 'nutrient'
                                        ? 'soil_fertilizer'
                                        : analysisType === 'market' || analysisType === 'yield'
                                        ? 'market_credit'
                                        : 'crop_disease';
                                    onRequestExpert({
                                      category,
                                      crop,
                                      cropStage,
                                      diagnosisSummary: String(
                                        diagnosis.disease || diagnosis.diagnosis || ''
                                      ).slice(0, 600),
                                      severity: diagnosis.qualitativeSeverity || diagnosis.severity,
                                      confidence: confidenceValue(diagnosis),
                                      photosCount: images.length,
                                    });
                                  }}
                                  className="w-full sm:w-auto min-h-[52px] px-5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shrink-0"
                                >
                                  <HeartHandshake className="w-5 h-5" />
                                  {lang === 'bn' ? 'বিশেষজ্ঞ চাই' : 'Request expert'}
                                </button>
                              </div>
                              {/* Live availability line — honest: only claims
                                  experts are online when the count confirms it. */}
                              <p className="mt-3 text-sm font-bold flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200">
                                <span className="relative flex h-2 w-2 shrink-0">
                                  {onlineExpertCount != null && onlineExpertCount > 0 ? (
                                    <>
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                                    </>
                                  ) : (
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                                  )}
                                </span>
                                {onlineExpertCount != null && onlineExpertCount > 0
                                  ? lang === 'bn'
                                    ? `এখন ${toBn(onlineExpertCount)} জন বিশেষজ্ঞ অনুরোধ নিচ্ছেন • জরুরি হলে ফোন করুন ১৬১২৩`
                                    : `${onlineExpertCount} expert${onlineExpertCount > 1 ? 's' : ''} accepting requests now • if urgent, call 16123`
                                  : lang === 'bn'
                                    ? 'কৃষি বিশেষজ্ঞের সাহায্য চান • জরুরি হলে ফোন করুন ১৬১২৩'
                                    : 'Ask an agriculture expert — if urgent, call 16123'}
                              </p>
                            </motion.div>
                          )}

                          <Layered simple={simple} label={lang === 'bn' ? 'আরও বিস্তারিত দেখুন' : 'More details'} innerClassName="space-y-10">
                          {/* Differential Diagnosis (Chain of Thought Output) */}
                          {(diagnosis.possibleDiseases?.length > 0 || diagnosis.differentialDiagnosis) && (
                            <motion.div 
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="bg-white dark:bg-stone-900 rounded-2xl p-5 border border-stone-200/90 dark:border-stone-800 shadow-xs relative z-10"
                            >
                              <h4 className="text-xs font-semibold text-stone-600 dark:text-stone-400 mb-3 flex items-center">
                                <Activity className="w-4 h-4 mr-2 text-stone-400" />
                                {lang === 'bn' ? 'সম্ভাব্য অন্যান্য রোগ ও লক্ষণ তুলনা' : 'Differential Diagnosis & Comparison'}
                              </h4>
                              
                              {diseaseCandidates.length > 0 && (
                                <div className="flex flex-wrap gap-2 mb-4">
                                  {diseaseCandidates.map((candidate, idx) => (
                                    <span
                                      key={idx}
                                      title={candidate.evidence || undefined}
                                      className="bg-gray-50 text-gray-600 border border-gray-200 px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
                                    >
                                      {candidate.disease}
                                      {candidate.score !== null && (
                                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                                          {lang === 'bn' ? toBn(Math.round(candidate.score)) : Math.round(candidate.score)}%
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                              
                              {diagnosis.differentialDiagnosis && (
                                <div className="bg-orange-50/50 p-4 rounded-2xl border border-orange-100">
                                  <p className="text-sm font-medium text-gray-700 leading-relaxed">
                                    <span className="font-bold text-orange-600 mr-2">{lang === 'bn' ? 'কেন এই রোগ নির্ণয়?' : 'Why this diagnosis?'}</span>
                                    {diagnosis.differentialDiagnosis}
                                  </p>
                                </div>
                              )}
                            </motion.div>
                          )}

                          {/* 7-Day Plant Health Recovery Tracker (Like Apple Health for Crops) */}
                          <div className="mt-6 relative z-10">
                            <Suspense fallback={null}>
                            <PlantHealthRecoveryTracker
                              lang={lang}
                              cropName={crop || (lang === 'bn' ? 'ফসল' : 'Crop')}
                              diseaseName={
                                topCandidate(diagnosis)?.disease
                                || diagnosis.disease
                                || diagnosis.diagnosis?.split('\n')[0]
                                || (lang === 'bn' ? 'রোগ শনাক্ত করা যায়নি' : 'No condition identified')
                              }
                              severity={diagnosis.qualitativeSeverity || diagnosis.severity || 'Not Assessed'}
                              harvestIntervalDays={extractPhiDays(deepDiagnosis?.advancedTreatment)}
                              initialPathway="organic"
                              onRequestExpert={onRequestExpert}
                              diagnosisId={lastDiagnosisId}
                              userId={(user ?? auth.currentUser)?.uid ?? null}
                            />
                            </Suspense>
                          </div>

                          {/* Deep Analysis Result or Button */}
                          {deepDiagnosis ? (
                            <motion.div 
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="mt-8 bg-white border border-blue-100 rounded-[32px] p-4 md:p-8 shadow-md relative overflow-hidden"
                            >
                              <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 opacity-80 pointer-events-none"></div>
                              <div className="relative z-10 space-y-6">
                                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                                    <div className="flex flex-col md:flex-row md:items-center justify-between w-full">
                                      <div className="flex items-center space-x-3">
                                        <div className="bg-blue-600 p-3 rounded-2xl shadow-xl shadow-blue-200 flex-shrink-0">
                                          <ShieldAlert className="w-7 h-7 text-white" />
                                        </div>
                                        <div>
                                          <h3 className={`font-display font-black text-blue-900 tracking-tight text-xl leading-none ${caps('uppercase')}`}>{lang === 'bn' ? 'গভীর কৃষি বিশ্লেষণ' : 'Detailed Field Analysis'}</h3>
                                          <span className="text-xs font-semibold text-blue-600 mt-1 inline-block">
                                            {lang === 'bn' ? 'এআই বিশ্লেষণ — যাচাই করে নিন' : 'AI analysis — please verify'}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center space-x-4 bg-blue-50/50 px-6 py-3 rounded-2xl border border-blue-100 shadow-sm">
                                      <span className={`text-[11px] font-black text-blue-800 leading-none ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'তীব্রতা স্কোর' : 'Severity Score'}</span>
                                      <div className="flex items-center space-x-1.5">
                                        <span className="text-2xl font-black text-blue-900 leading-none">{deepDiagnosis.severityScore ? (lang === 'bn' ? toBn(deepDiagnosis.severityScore) : deepDiagnosis.severityScore) : (lang === 'bn' ? 'নেই' : 'N/A')}</span>
                                        <span className="text-xs font-bold text-blue-400">/ {lang === 'bn' ? toBn(10) : 10}</span>
                                      </div>
                                    </div>
                                  </div>

                                <div className="space-y-10">
                                  {/* Severity Meter */}
                                  <div className="bg-gray-50/50 p-6 rounded-[2rem] border border-gray-100 shadow-inner">
                                    <div className="flex items-center justify-between mb-3 px-1">
                                      <span className={`text-[11px] font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'নিরাপদ' : 'Safe'}</span>
                                      <span className={`text-[11px] font-black text-red-500 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'মারাত্মক' : 'Critical'}</span>
                                    </div>
                                    <div className="w-full h-4 bg-gray-200 rounded-full overflow-hidden flex shadow-inner">
                                      <div 
                                        className={`h-full transition-all duration-1000 shadow-sm ${
                                          (deepDiagnosis.severityScore || 0) <= 3 ? 'bg-gradient-to-r from-green-400 to-green-500' : 
                                          (deepDiagnosis.severityScore || 0) <= 7 ? 'bg-gradient-to-r from-yellow-400 to-amber-500' : 'bg-gradient-to-r from-orange-500 to-red-600'
                                        }`}
                                        style={{ width: `${(deepDiagnosis.severityScore || 0) * 10}%` }}
                                      ></div>
                                    </div>
                                  </div>

                                  {/* Step 1: Hypothesis Verification */}
                                  <div className="bg-blue-50/40 p-8 rounded-[2.5rem] border border-blue-100 shadow-sm relative overflow-hidden group hover:bg-blue-50/60 transition-colors">
                                    <div className="absolute top-0 right-0 w-32 h-32 bg-blue-100/50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 opacity-50 pointer-events-none group-hover:scale-110 transition-transform"></div>
                                    <h4 className={`flex items-center text-[11px] font-black text-blue-800 mb-6 ${caps('uppercase tracking-[0.3em]')}`}>
                                      <CheckCircle2 className="w-4 h-4 mr-2.5 text-blue-600" />
                                      {lang === 'bn' ? 'প্রাথমিক অনুমান যাচাই' : 'Initial Hypothesis Verification'}
                                    </h4>
                                    <div className="markdown-body text-[15px] text-blue-950 font-medium leading-relaxed">
                                      <ReactMarkdown>{deepDiagnosis.hypothesesEvaluation}</ReactMarkdown>
                                    </div>
                                  </div>

                                  {/* Step 2: Deductive Reasoning & Alternatives */}
                                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                                    <div className="lg:col-span-2 space-y-6">
                                      <h4 className={`flex items-center text-[11px] font-black text-gray-500 pl-2 ${caps('uppercase tracking-[0.3em]')}`}>
                                        <Activity className="w-4 h-4 mr-2.5 text-indigo-500" />
                                        {lang === 'bn' ? 'ডিফারেনশিয়াল যুক্তি এবং প্রমাণ' : 'Differential Reasoning & Evidence'}
                                      </h4>
                                      <div className="markdown-body text-[15px] text-gray-800 leading-relaxed bg-white p-7 rounded-[2rem] border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
                                        <ReactMarkdown>{deepDiagnosis.differentialReasoning}</ReactMarkdown>
                                      </div>
                                    </div>
                                    <div className="space-y-6">
                                      <h4 className={`flex items-center text-[11px] font-black text-gray-500 pl-2 ${caps('uppercase tracking-[0.3em]')}`}>
                                        <HelpCircle className="w-4 h-4 mr-2.5 text-gray-400" />
                                        {lang === 'bn' ? 'বিকল্প সম্ভাবনা' : 'Possible Alternatives'}
                                      </h4>
                                      <div className="space-y-3">
                                        {deepDiagnosis.possibleAlternatives?.map((alt: string, idx: number) => (
                                          <motion.div 
                                            key={idx}
                                            whileHover={{ x: 4 }}
                                            className="bg-gray-50/80 px-5 py-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-3 group"
                                          >
                                            <div className="w-1.5 h-1.5 rounded-full bg-gray-300 group-hover:bg-indigo-400 transition-colors"></div>
                                            <span className="text-xs font-black text-gray-700 tracking-tight">{alt}</span>
                                          </motion.div>
                                        ))}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Step 3: Final Detailed Diagnosis */}
                                  <div className="bg-white p-8 md:p-10 rounded-[3rem] border-2 border-green-50 shadow-sm relative overflow-hidden">
                                    <div className="absolute top-0 right-0 w-40 h-40 bg-green-50 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 opacity-40 pointer-events-none"></div>
                                    <h4 className={`flex items-center text-[11px] font-black text-green-700 mb-6 ${caps('uppercase tracking-[0.3em]')}`}>
                                      <Plus className="w-4 h-4 mr-2.5 text-green-600" />
                                      {lang === 'bn' ? 'চূড়ান্ত বিস্তারিত নির্ণয়' : 'Final Detailed Diagnosis'}
                                    </h4>
                                    <div className="markdown-body text-lg text-gray-950 font-black leading-tight tracking-tight mb-4">
                                      <ReactMarkdown>{deepDiagnosis.detailedDiagnosis}</ReactMarkdown>
                                    </div>
                                  </div>

                                  {/* Step 4: Advanced Treatment (Exact Dosages) & Precision Spray Engine */}
                                  <div className="space-y-6">
                                    <div className="bg-emerald-600/95 backdrop-blur-md p-8 md:p-10 rounded-[3.5rem] shadow-2xl shadow-emerald-200/50 text-white relative overflow-hidden group">
                                      <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
                                      <h4 className={`flex items-center text-[11px] font-black text-emerald-100 mb-8 ${caps('uppercase tracking-[0.4em]')}`}>
                                        <ShieldAlert className="w-5 h-5 mr-3 text-white" />
                                        {lang === 'bn' ? 'চিকিৎসার উপায়' : 'Treatment options'}
                                      </h4>
                                      <div className="markdown-body text-white/95 text-[15px] font-medium leading-relaxed space-y-4">
                                        <ReactMarkdown>{deepDiagnosis.advancedTreatment}</ReactMarkdown>
                                      </div>
                                    </div>

                                    {/* Integrated Precision Spray & Knapsack Dosage Engine */}
                                    <DosageCalculator 
                                      lang={lang}
                                      cropName={crop ? t.crops[crop as keyof typeof t.crops] || crop : 'Crop'}
                                      treatmentText={deepDiagnosis.advancedTreatment || deepDiagnosis.detailedDiagnosis || diagnosis.diagnosis}
                                    />
                                  </div>

                                  {/* Step 5: Timeline & Context */}
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                    <div className="bg-amber-50/50 p-7 rounded-[2.5rem] border border-amber-100 shadow-sm hover:bg-amber-50/80 transition-colors">
                                      <h4 className={`flex items-center text-[11px] font-black text-amber-800 mb-5 ${caps('uppercase tracking-[0.3em]')}`}>
                                        <Calendar className="w-4 h-4 mr-2.5 text-amber-600" />
                                        {lang === 'bn' ? 'সফলতার সময়সীমা' : 'Actionable Timeline'}
                                      </h4>
                                      <div className="markdown-body text-[13px] text-amber-950 font-bold leading-relaxed">
                                        <ReactMarkdown>{deepDiagnosis.recoveryTimeline}</ReactMarkdown>
                                      </div>
                                    </div>
                                    <div className="bg-indigo-50/50 p-7 rounded-[2.5rem] border border-indigo-100 shadow-sm hover:bg-indigo-50/80 transition-colors">
                                      <h4 className={`flex items-center text-[11px] font-black text-indigo-800 mb-5 ${caps('uppercase tracking-[0.3em]')}`}>
                                        <Globe className="w-4 h-4 mr-2.5 text-indigo-600" />
                                        {lang === 'bn' ? 'মৌসুম ও পরিবেশ' : 'Season & conditions'}
                                      </h4>
                                      <div className="markdown-body text-[13px] text-indigo-950 font-bold leading-relaxed">
                                        <ReactMarkdown>{deepDiagnosis.environmentalContext}</ReactMarkdown>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Technical Details (Pathogen) - Moved to bottom */}
                                  <div className="bg-gray-50/50 p-5 rounded-2xl border border-gray-200 opacity-60 hover:opacity-100 transition-opacity">
                                    <h4 className={`flex items-center text-[11px] font-black text-gray-400 mb-2 ${caps('uppercase tracking-[0.2em]')}`}>
                                      <Bug className="w-3 h-3 mr-2" />
                                      {lang === 'bn' ? 'প্রযুক্তিগত তথ্য (প্যাথোজেন)' : 'Technical Pathogen Data'}
                                    </h4>
                                    <p className="text-[11px] font-bold text-gray-500 leading-relaxed italic">
                                      {deepDiagnosis.biologicalCause}
                                    </p>
                                  </div>
                                  
                                </div>
                              </div>
                            </motion.div>
                          ) : (
                            <div className="mt-8 flex justify-center">
                              <motion.button 
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.98 }}
                                onClick={handleDeepDiagnose}
                                disabled={isDeepAnalyzing}
                                className="group relative inline-flex items-center justify-center space-x-3 bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-black py-4 px-8 rounded-2xl hover:shadow-xl hover:shadow-blue-200 disabled:opacity-50 transition-all focus:ring-4 focus:ring-blue-400 outline-none w-full sm:w-auto"
                              >
                                {isDeepAnalyzing ? (
                                  <>
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                    <span className={`${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'বিশ্লেষণ করা হচ্ছে...' : 'Performing Deep Analysis...'}</span>
                                  </>
                                ) : (
                                  <>
                                    <div className="absolute inset-0 bg-white/20 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity"></div>
                                    <Globe className="w-5 h-5 relative z-10" />
                                    <span className={`relative z-10 ${caps('uppercase tracking-widest')}`}>
                                      {lang === 'bn' ? 'যাচাই ও গভীর বিশ্লেষণ করুন' : 'Verify & Deep Analysis'}
                                    </span>
                                  </>
                                )}
                              </motion.button>
                            </div>
                          )}

                          </Layered>

                          {/* Chatbot Section (Moved after Deep Analysis) */}
                          <div className="mt-8">
                            <div className="mt-8 pt-8 border-t border-gray-100">
                              <div className="flex items-center justify-between mb-6">
                                <div className="flex items-center space-x-3">
                                  <div className="bg-green-100 p-2.5 rounded-xl shadow-inner">
                                    <MessageSquare className="w-5 h-5 text-green-600" />
                                  </div>
                                  <div>
                                    <h4 className="font-black text-gray-900 text-lg tracking-tight">{lang === 'bn' ? 'এআই কৃষি সহায়কের সাথে কথা বলুন' : 'Chat with AI Agri Assistant'}</h4>
                                    <p className={`text-[11px] text-gray-400 font-black mt-0.5 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'এই রোগ সম্পর্কে আরও কিছু জানতে চান?' : 'Want to know more about this disease?'}</p>
                                  </div>
                                </div>
                                <div className="flex items-center space-x-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
                                  <span className={`text-[11px] font-black text-green-600 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'এআই সহায়ক' : 'AI assistant'}</span>
                                </div>
                              </div>

                              {diagnosis && (
                                <div className="space-y-4 mb-6">
                                  <Suspense fallback={null}>
                                  <LiveExpertCall 
                                    diagnosisContext={`Crop: ${crop}. Stage: ${cropStage}. Diagnosis: ${diagnosis.diagnosis}. Symptoms recognized: ${diagnosis.symptomsBreakdown?.join(', ')}. Action plan: ${diagnosis.verificationAdvice}`} 
                                    lang={lang} 
                                    locationContext={globalLocation ? `GPS: ${globalLocation.latitude}, ${globalLocation.longitude}` : "Bangladesh"} 
                                    onNavigateTab={onNavigateTab}
                                    onRequestExpert={onRequestExpert}
                                  />
                                  </Suspense>

                                   {/* Quick Field Context Injector */}
                                  <div 
                                    id="agri-additional-context-section"
                                    className="bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/90 dark:border-emerald-800/60 rounded-2xl p-3.5 sm:p-4 shadow-2xs scroll-mt-24"
                                  >
                                    <div className="flex items-center justify-between gap-2 mb-2.5">
                                      <div className="flex items-center space-x-2">
                                        <div className="p-1 rounded-lg bg-emerald-600 text-white">
                                          <Sparkles className="w-3.5 h-3.5" />
                                        </div>
                                        <h5 className="text-xs font-black text-emerald-950 dark:text-emerald-200 tracking-tight">
                                          {lang === 'bn' ? 'জমির নতুন লক্ষণ বা তথ্য যোগ করুন:' : 'Add Field Context & Symptoms:'}
                                        </h5>
                                      </div>
                                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
                                        {lang === 'bn' ? 'এক চাপে পরামর্শ হালনাগাদ' : '1-Click Refine'}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80 mb-2.5 leading-snug">
                                      {lang === 'bn' 
                                        ? 'জমির সাম্প্রতিক অবস্থা বা লক্ষণ নির্বাচন করুন, অথবা নিচে লিখে পাঠান। এআই তাত্ক্ষণিকভাবে নতুন পরিস্থিতির আলোকে করণীয় আপডেট করে দেবে:' 
                                        : 'Select recent observations or type below to immediately refine advisory with new context:'}
                                    </p>
                                    <div className="flex flex-wrap gap-1.5 sm:gap-2 mb-3">
                                      {[
                                        { bn: 'মাটিতে অতিরিক্ত পানি জমে আছে', en: 'Waterlogged soil condition' },
                                        { bn: '২ দিন আগে কীটনাশক স্প্রে করা হয়েছে', en: 'Sprayed pesticide 2 days ago' },
                                        { bn: 'পাতা দ্রুত হলুদ হয়ে ঝরে পড়ছে', en: 'Leaves turning yellow and falling rapidly' },
                                        { bn: 'পাতার নিচে সাদা মাছি বা কীড়া দেখা যাচ্ছে', en: 'Whiteflies or caterpillars visible under leaf' },
                                        { bn: 'আশেপাশের জমিতেও একই সংক্রমণ ছড়িয়েছে', en: 'Spreading across neighboring fields' },
                                        { bn: 'ইউরিয়া সার বেশি প্রয়োগ করা হয়েছিল', en: 'Excess urea fertilizer applied recently' },
                                        { bn: 'গাছের বয়স ৩০-৪০ দিন (ফুল ধরার পর্যায়)', en: 'Plant age 30-40 days (flowering stage)' }
                                      ].map((tag, tagIdx) => (
                                        <button
                                          key={tagIdx}
                                          type="button"
                                          onClick={() => handleAddContextPrompt(lang === 'bn' ? tag.bn : tag.en)}
                                          disabled={isChatLoading}
                                          className="text-[11px] font-medium bg-white dark:bg-stone-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-stone-700 dark:text-stone-300 hover:text-emerald-900 dark:hover:text-emerald-200 px-2.5 py-1.5 rounded-xl border border-emerald-200/70 dark:border-emerald-800/80 transition-all active:scale-95 text-left flex items-center space-x-1 cursor-pointer disabled:opacity-50 shadow-2xs"
                                        >
                                          <span className="text-emerald-600 font-black">+</span>
                                          <span>{lang === 'bn' ? tag.bn : tag.en}</span>
                                        </button>
                                      ))}
                                    </div>

                                    {/* Custom Context Field Input Form */}
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        if (!customContextText.trim() || isChatLoading) return;
                                        handleAddContextPrompt(customContextText.trim());
                                        setCustomContextText('');
                                      }}
                                      className="flex items-center gap-2 pt-1 border-t border-emerald-200/60 dark:border-emerald-800/40"
                                    >
                                      <input
                                        id="custom-context-input-field"
                                        type="text"
                                        value={customContextText}
                                        onChange={(e) => setCustomContextText(e.target.value)}
                                        placeholder={lang === 'bn' ? 'অথবা আপনার নিজস্ব লক্ষণ বা তথ্য লিখুন (যেমন: গতকাল বৃষ্টি হয়েছে)...' : 'Or type custom symptoms/context (e.g., heavy rain yesterday)...'}
                                        className="flex-1 bg-white dark:bg-stone-900 border border-emerald-200 dark:border-emerald-700/80 rounded-xl px-3 py-2 text-xs text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none focus:border-emerald-500 shadow-2xs"
                                      />
                                      <button
                                        type="submit"
                                        disabled={!customContextText.trim() || isChatLoading}
                                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold shrink-0 transition-all flex items-center space-x-1 cursor-pointer active:scale-95 shadow-xs"
                                      >
                                        <span>{lang === 'bn' ? 'যুক্ত করুন' : 'Apply'}</span>
                                        <ArrowRight className="w-3.5 h-3.5" />
                                      </button>
                                    </form>
                                  </div>
                                </div>
                              )}

                              <div 
                                className="bg-gray-50/50 backdrop-blur-sm rounded-[24px] border border-gray-100 overflow-hidden flex flex-col h-[400px] shadow-inner relative"
                                role="log"
                                aria-live="polite"
                                aria-label={lang === 'bn' ? 'চ্যাট ইতিহাস' : 'Chat history'}
                              >
                                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                  {chatMessages.length === 0 && !chatSummary && (
                                    <div className="h-full flex flex-col items-center justify-center text-center p-6 text-stone-600 dark:text-gray-300">
                                      <motion.div 
                                        animate={{ y: [0, -5, 0] }}
                                        transition={{ duration: 3, repeat: Infinity }}
                                        className="bg-white p-4 rounded-[24px] shadow-sm mb-4"
                                        aria-hidden="true"
                                      >
                                        <Bot className="w-8 h-8 opacity-40" />
                                      </motion.div>
                                      <p className="text-xs font-bold max-w-[200px] leading-relaxed">{lang === 'bn' ? 'আপনার প্রশ্ন জিজ্ঞাসা করুন...' : 'Ask your follow-up questions here......'}</p>
                                    </div>
                                  )}

                                  {chatSummary && (
                                    <motion.div 
                                      initial={{ opacity: 0, scale: 0.95 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      className="bg-green-50 border border-green-100 p-6 rounded-[32px] mb-4 shadow-sm"
                                      role="article"
                                      aria-label={t.tooltips.chatSummaryTitle}
                                    >
                                      <div className="flex items-center space-x-2 text-green-700 mb-3">
                                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                                        <h4 className={`text-xs font-black leading-none ${caps('uppercase tracking-widest')}`}>{t.tooltips.chatSummaryTitle}</h4>
                                      </div>
                                      <div className="markdown-body prose-sm prose-green leading-relaxed text-green-900 text-xs">
                                        <ReactMarkdown>{chatSummary}</ReactMarkdown>
                                      </div>
                                    </motion.div>
                                  )}

                                  {!chatSummary && chatMessages.map((msg, idx) => (
                                    <React.Fragment key={idx}>
                                    <motion.div
                                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                      animate={{ opacity: 1, y: 0, scale: 1 }}
                                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                                    >
                                      <div className={`max-w-[85%] p-4 rounded-[20px] text-xs shadow-md relative ${
                                        msg.role === 'user' 
                                          ? 'bg-gradient-to-br from-green-600 to-emerald-600 text-white rounded-tr-none' 
                                          : 'bg-white text-gray-800 border border-gray-50 rounded-tl-none'
                                      }`}>
                                        <div className={`flex items-center space-x-1.5 mb-1.5 opacity-70 text-[11px] font-black ${msg.role === 'user' ? 'text-green-100' : 'text-gray-400'} ${caps('uppercase tracking-widest')}`}>
                                          {msg.role === 'user' ? <User className="w-3 h-3" aria-hidden="true" /> : <Bot className="w-3 h-3" aria-hidden="true" />}
                                          <span>{msg.role === 'user' ? (lang === 'bn' ? 'আপনি' : 'You') : (lang === 'bn' ? 'এআই সহায়ক' : 'AI Assistant')}</span>
                                          {msg.role !== 'user' && (
                                            <button
                                              type="button"
                                              onClick={() => speakChatMessage(msg.text)}
                                              className="ml-auto p-2 -mr-2 -mt-2 shrink-0 rounded-lg text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:text-emerald-300 dark:hover:bg-emerald-900/30 transition-colors cursor-pointer"
                                              aria-label={lang === 'bn' ? 'উত্তরটি শুনুন' : 'Listen to the answer'}
                                              title={lang === 'bn' ? 'উত্তরটি শুনুন' : 'Listen to the answer'}
                                            >
                                              <Volume2 className="w-4 h-4" aria-hidden="true" />
                                            </button>
                                          )}
                                        </div>
                                        <div className="markdown-body leading-relaxed text-xs prose-sm prose-invert">
                                          <ReactMarkdown>{msg.text}</ReactMarkdown>
                                        </div>
                                        {msg.role !== 'user' && msg.sources && msg.sources.length > 0 && (
                                          <ul className="flex flex-wrap gap-1.5 mt-2.5 list-none p-0" aria-label={lang === 'bn' ? 'তথ্যের উৎস' : 'Sources'}>
                                            {msg.sources.map((source) => (
                                              <li key={source} className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-100">
                                                {sourceLabel(source)}
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                    </motion.div>
                                    {/* Cards that ask before saving, and buttons that open a screen (Phase 10). */}
                                    {msg.role !== 'user' && hasAnswerExtras(msg) && (
                                      <AnswerExtras
                                        uid={assistantUid}
                                        proposals={msg.proposals ?? []}
                                        openScreens={msg.openScreens ?? []}
                                        lang={lang}
                                        stateOf={proposalCards.stateOf}
                                        onAnswer={(proposal, yes) => void proposalCards.answer(proposal, yes, { epoch: chatEpochRef.current, uid: assistantUid })}
                                        onOpenScreen={openFollowUpScreen}
                                      />
                                    )}
                                    </React.Fragment>
                                  ))}
                                  {isChatLoading && (
                                    <motion.div 
                                      initial={{ opacity: 0, x: -10 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      className="flex justify-start items-end space-x-2"
                                      aria-label={t.tooltips.aiThinking}
                                    >
                                      <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center border border-green-200">
                                        <Bot className="w-4 h-4 text-green-600" />
                                      </div>
                                      <div className="bg-white border border-gray-100 p-4 rounded-[20px] rounded-bl-none shadow-md flex flex-col space-y-2">
                                        <div className="flex space-x-1.5 ml-1">
                                          <motion.div 
                                            animate={{ y: [0, -5, 0], opacity: [0.3, 1, 0.3] }} 
                                            transition={{ repeat: Infinity, duration: 1 }} 
                                            className="w-1.5 h-1.5 bg-green-500 rounded-full"
                                          ></motion.div>
                                          <motion.div 
                                            animate={{ y: [0, -5, 0], opacity: [0.3, 1, 0.3] }} 
                                            transition={{ repeat: Infinity, duration: 1, delay: 0.2 }} 
                                            className="w-1.5 h-1.5 bg-green-500 rounded-full"
                                          ></motion.div>
                                          <motion.div 
                                            animate={{ y: [0, -5, 0], opacity: [0.3, 1, 0.3] }} 
                                            transition={{ repeat: Infinity, duration: 1, delay: 0.4 }} 
                                            className="w-1.5 h-1.5 bg-green-500 rounded-full"
                                          ></motion.div>
                                        </div>
                                        <span className={`text-[11px] font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{t.tooltips.aiThinking}</span>
                                      </div>
                                    </motion.div>
                                  )}
                                  <div ref={chatEndRef} />
                                </div>
                                
                                <div className="p-3 bg-white border-t border-gray-100 flex flex-col space-y-2">
                                  {chatMessages.length >= 2 && !chatSummary && (
                                    <button
                                      type="button"
                                      onClick={handleSummarizeAndSave}
                                      disabled={isSummarizing || isChatLoading}
                                      className={`w-full flex items-center justify-center space-x-3 py-3 bg-gradient-to-r from-indigo-50 to-blue-50 hover:from-indigo-100 hover:to-blue-100 text-indigo-700 rounded-xl border border-indigo-200/50 shadow-sm transition-all text-[11px] font-black disabled:opacity-50 mb-2 focus:ring-2 focus:ring-indigo-400 outline-none group ${caps('uppercase tracking-widest')}`}
                                    >
                                      {isSummarizing ? (
                                        <>
                                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                          <span>{t.tooltips.summarizing}</span>
                                        </>
                                      ) : (
                                        <>
                                          <div className="bg-indigo-600 p-1.5 rounded-lg group-hover:scale-110 transition-transform">
                                            <Sparkles className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                                          </div>
                                          <span>{t.tooltips.saveSummary}</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                  
                                  <div className="relative flex items-center">
                                    <label htmlFor="chat-input" className="sr-only">{lang === 'bn' ? 'আপনার প্রশ্ন' : 'Your question'}</label>
                                    <input
                                      id="chat-input"
                                      type="text"
                                      value={currentChatMessage}
                                      onChange={(e) => setCurrentChatMessage(e.target.value)}
                                      onKeyPress={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleSendMessage(e as any);
                                        }
                                      }}
                                      placeholder={
                                        isVoiceListening 
                                          ? (lang === 'bn' ? 'শুনছি... আপনার প্রশ্ন বলুন...' : 'Listening... Speak your question...')
                                          : isVoiceProcessing 
                                            ? (lang === 'bn' ? 'প্রসেসিং হচ্ছে...' : 'Processing voice...') 
                                            : (lang === 'bn' ? 'আপনার প্রশ্ন লিখুন বা মুখে বলুন...' : 'Type or speak your question...')
                                      }
                                      disabled={!diagnosis || isChatLoading || !!chatSummary}
                                      className="w-full bg-gray-50 border border-gray-100 rounded-2xl py-3 pl-4 pr-24 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent disabled:opacity-50 transition-all font-medium"
                                    />
                                    <div className="absolute right-2 flex items-center space-x-1.5">
                                      {/* Voice recording button with subtle Framer Motion feedback */}
                                      <div className="relative flex items-center justify-center">
                                        {isVoiceListening && (
                                          <>
                                            <motion.span
                                              className="absolute -inset-1.5 rounded-xl border border-red-500/60 pointer-events-none"
                                              animate={{ scale: [1, 1.4], opacity: [0.7, 0] }}
                                              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeOut' }}
                                            />
                                            <motion.span
                                              className="absolute -inset-0.5 rounded-xl bg-red-500/20 pointer-events-none"
                                              animate={{ scale: [1, 1.2], opacity: [0.5, 0] }}
                                              transition={{ duration: 1.5, delay: 0.3, repeat: Infinity, ease: 'easeOut' }}
                                            />
                                          </>
                                        )}
                                        {isVoiceProcessing && (
                                          <motion.span
                                            className="absolute -inset-1 rounded-xl border-2 border-dashed border-teal-500/70 pointer-events-none"
                                            animate={{ rotate: 360 }}
                                            transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                                          />
                                        )}
                                        <motion.button
                                          type="button"
                                          onClick={toggleVoiceRecording}
                                          disabled={!diagnosis || isChatLoading || !!chatSummary}
                                          aria-label={
                                            isVoiceListening
                                              ? (lang === 'bn' ? 'রেকর্ডিং বন্ধ করুন' : 'Stop voice recording')
                                              : (lang === 'bn' ? 'ভয়েসে প্রশ্ন বলুন' : 'Ask question by voice')
                                          }
                                          title={
                                            isVoiceListening
                                              ? (lang === 'bn' ? 'শুনছে... বন্ধ করতে চাপুন' : 'Listening... tap to finish')
                                              : isVoiceProcessing
                                                ? (lang === 'bn' ? 'প্রসেসিং হচ্ছে...' : 'Processing voice...')
                                                : (lang === 'bn' ? 'ভয়েসে প্রশ্ন বলুন' : 'Ask question by voice')
                                          }
                                          whileHover={{ scale: 1.08 }}
                                          whileTap={{ scale: 0.92 }}
                                          animate={
                                            isVoiceListening
                                              ? {
                                                  scale: [1, 1.1, 1],
                                                  boxShadow: [
                                                    '0 0 6px rgba(239, 68, 68, 0.3)',
                                                    '0 0 14px rgba(239, 68, 68, 0.6)',
                                                    '0 0 6px rgba(239, 68, 68, 0.3)'
                                                  ]
                                                }
                                              : isVoiceProcessing
                                              ? {
                                                  scale: [1, 0.95, 1],
                                                  boxShadow: '0 0 10px rgba(20, 184, 166, 0.4)'
                                                }
                                              : { scale: 1 }
                                          }
                                          transition={{
                                            duration: isVoiceProcessing ? 1.2 : 1.6,
                                            repeat: (isVoiceListening || isVoiceProcessing) ? Infinity : 0,
                                            ease: 'easeInOut'
                                          }}
                                          className={`p-2 rounded-xl transition-colors shadow-sm focus:ring-2 focus:ring-green-400 outline-none relative z-10 ${
                                            isVoiceListening
                                              ? 'bg-red-500 text-white'
                                              : isVoiceProcessing
                                              ? 'bg-teal-600 text-white'
                                              : 'bg-gray-100 text-gray-600 hover:bg-green-50 hover:text-green-600'
                                          } disabled:opacity-40`}
                                        >
                                          {isVoiceProcessing ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                          ) : (
                                            <Mic className={`w-4 h-4 ${isVoiceListening ? 'animate-pulse' : ''}`} />
                                          )}
                                        </motion.button>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={handleSendMessage}
                                        disabled={!currentChatMessage.trim() || !diagnosis || isChatLoading || !!chatSummary}
                                        aria-label={lang === 'bn' ? 'বার্তা পাঠান' : 'Send message'}
                                        className="p-2 bg-green-500 text-white rounded-xl hover:bg-green-600 disabled:opacity-50 disabled:hover:bg-green-500 transition-all shadow-sm focus:ring-2 focus:ring-green-400 outline-none"
                                      >
                                        <Send className="w-4 h-4" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* 4-6: Full view only. Simple already has the expert card, one "new check" button and the bottom bar. */}
                          {!simple && (
                          <>
                          {/* 4. Chat with Expert (Search DAE) - Indicative */}
                          <div className="flex justify-center pt-2 pb-4">
                            <motion.button 
                              whileHover={{ scale: 1.02 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={handleVerifyWithExpert}
                              disabled={isFindingExpert}
                              className={`text-gray-500 hover:text-blue-600 py-3 px-6 rounded-full text-xs font-bold flex items-center justify-center space-x-2 transition-all border border-transparent hover:border-blue-100 hover:bg-blue-50 cursor-pointer ${caps('uppercase tracking-widest')}`}
                            >
                              {isFindingExpert ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Search className="w-4 h-4" />
                              )}
                              <span>{isFindingExpert ? t.findingExpert : t.verifyWithExpert} {lang === 'bn' ? '(আনুমানিক)' : '(Indicative)'}</span>
                            </motion.button>
                          </div>

                          {/* 5. Start Fresh / Reset Card */}
                          <div className="p-4 sm:p-5 rounded-2xl bg-stone-100/90 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left mt-4 shadow-2xs">
                            <div className="min-w-0">
                              <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center justify-center sm:justify-start space-x-1.5">
                                <RotateCcw className="w-3.5 h-3.5 text-stone-500" />
                                <span>{lang === 'bn' ? 'অন্য কোনো ফসলের রোগ নির্ণয় করতে চান?' : 'Need to diagnose another plant or crop?'}</span>
                              </h4>
                              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                                {lang === 'bn' 
                                  ? 'বর্তমান ফলাফল মুছে নতুন ছবি, লাইভ ভিডিও বা নমুনা দিয়ে শুরু করতে পারেন।' 
                                  : 'Reset current results to capture fresh photos, use live video AI, or test sample cases.'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={handleClearAll}
                              className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center space-x-2 shrink-0 transition-all cursor-pointer shadow-sm active:scale-95"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{lang === 'bn' ? 'নতুন পরীক্ষা শুরু করুন' : 'Start Fresh Scan'}</span>
                            </button>
                          </div>

                          {/* 6. Cross-Module Deep-Links & Connected Services (Always placed at the absolute end) */}
                          {onNavigateTab && (
                            <motion.div 
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-green-950 rounded-[2.2rem] p-5 sm:p-6 text-white shadow-xl border border-emerald-800/80 my-4 relative overflow-hidden"
                            >
                              <div className="flex items-center justify-between mb-4">
                                <div className="flex items-center space-x-2.5">
                                  <div className="p-2 bg-emerald-500/20 text-emerald-300 rounded-xl border border-emerald-400/30">
                                    <Sparkles className="w-4 h-4" />
                                  </div>
                                  <div>
                                    <h4 className={`font-display font-black text-xs text-white leading-tight ${caps('uppercase tracking-widest')}`}>
                                      {lang === 'bn' ? 'সম্পর্কিত ডিজিটাল কৃষি সেবা' : 'Linked Agricultural Modules'}
                                    </h4>
                                    <p className="text-[11px] text-emerald-300 font-medium">
                                      {lang === 'bn' ? 'এই ফসলের বাজার ও রোগ প্রতিরোধে সরাসরি যুক্ত হোন' : 'Seamlessly connect with market and diagnostic tools'}
                                    </p>
                                  </div>
                                </div>
                                <span className={`text-[11px] bg-emerald-500 text-emerald-950 font-black px-2.5 py-1 rounded-full shadow-sm shrink-0 ${caps('uppercase tracking-wider')}`}>
                                  {crop ? (t.crops[crop as keyof typeof t.crops] || crop) : (lang === 'bn' ? 'স্মার্ট সেবা' : 'Smart Action')}
                                </span>
                              </div>
                              
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                {/* 1. Krishi Profit */}
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab('krishi-profit', { crop: crop || 'potato' })}
                                  className="flex items-center space-x-3 p-3 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
                                >
                                  <div className="p-2.5 bg-emerald-400 text-emerald-950 rounded-xl group-hover:scale-105 transition-transform shrink-0 shadow-sm">
                                    <Calculator className="w-4 h-4 stroke-[2.5]" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-black text-xs text-white leading-tight truncate flex items-center justify-between">
                                      <span>{lang === 'bn' ? 'উৎপাদন ব্যয় ও লাভ' : 'Cost & Profit'}</span>
                                      <ArrowRight className="w-3 h-3 text-emerald-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <div className="text-[11px] text-emerald-200 truncate mt-0.5 font-medium">
                                      {lang === 'bn' ? 'ব্রেক-ইভেন ও খরচের হিসাব' : 'Estimate profit margin'}
                                    </div>
                                  </div>
                                </button>

                                {/* 2. Market Connect */}
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab('market-connect', { produce: crop || 'tomato' })}
                                  className="flex items-center space-x-3 p-3 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
                                >
                                  <div className="p-2.5 bg-amber-400 text-amber-950 rounded-xl group-hover:scale-105 transition-transform shrink-0 shadow-sm">
                                    <TrendingUp className="w-4 h-4 stroke-[2.5]" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-black text-xs text-white leading-tight truncate flex items-center justify-between">
                                      <span>{lang === 'bn' ? 'পাইকারি বাজারদর' : 'Mandi Rates'}</span>
                                      <ArrowRight className="w-3 h-3 text-amber-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <div className="text-[11px] text-amber-200 truncate mt-0.5 font-medium">
                                      {lang === 'bn' ? 'আড়তের লাইভ দর ও ট্রেন্ড' : 'Wholesale price trends'}
                                    </div>
                                  </div>
                                </button>

                                {/* 3. Climate Resilience */}
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab('climate-resilience')}
                                  className="flex items-center space-x-3 p-3 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
                                >
                                  <div className="p-2.5 bg-sky-400 text-sky-950 rounded-xl group-hover:scale-105 transition-transform shrink-0 shadow-sm">
                                    <Waves className="w-4 h-4 stroke-[2.5]" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-black text-xs text-white leading-tight truncate flex items-center justify-between">
                                      <span>{lang === 'bn' ? 'সহনশীল জাত গাইড' : 'Resilient Seeds'}</span>
                                      <ArrowRight className="w-3 h-3 text-sky-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <div className="text-[11px] text-sky-200 truncate mt-0.5 font-medium">
                                      {lang === 'bn' ? 'বন্যা/খরা/লবণাক্ততা' : 'Flood/saline varieties'}
                                    </div>
                                  </div>
                                </button>

                                {/* 4. Satellite Health */}
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab('crop-health')}
                                  className="flex items-center space-x-3 p-3 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/15 rounded-2xl text-left transition-all group min-h-[48px] cursor-pointer"
                                >
                                  <div className="p-2.5 bg-teal-400 text-teal-950 rounded-xl group-hover:scale-105 transition-transform shrink-0 shadow-sm">
                                    <Satellite className="w-4 h-4 stroke-[2.5]" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-black text-xs text-white leading-tight truncate flex items-center justify-between">
                                      <span>{lang === 'bn' ? 'স্যাটেলাইট স্ক্যান' : 'Satellite Scan'}</span>
                                      <ArrowRight className="w-3 h-3 text-teal-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <div className="text-[11px] text-teal-200 truncate mt-0.5 font-medium">
                                      {lang === 'bn' ? 'জমির NDVI স্বাস্থ্য সূচক' : 'Field vegetation index'}
                                    </div>
                                  </div>
                                </button>
                              </div>
                            </motion.div>
                          )}
                          </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Settings and Info Section */}
        <Layered simple={simple} label={lang === 'bn' ? 'আরও অপশন (ফসল, এলাকা, বিবরণ)' : 'More options (crop, area, notes)'}>
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-8 space-y-6 bg-white/50 backdrop-blur-sm p-6 sm:p-8 rounded-[32px] border border-gray-100 shadow-sm"
        >
          <div className="flex items-center space-x-2 mb-2">
            <h3 className={`font-black text-gray-700 text-sm ${caps('uppercase tracking-wider')}`}>
              {lang === 'bn' ? 'অতিরিক্ত তথ্য ও বিবরণ' : 'Additional Details & Settings'}
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <label className={`block text-xs font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{t.produceType}</label>
                <select 
                  value={crop} 
                  onChange={(e) => setCrop(e.target.value)}
                  className="w-full rounded-2xl border-green-100 shadow-sm focus:border-green-500 focus:ring-green-500 bg-green-50/30 p-4 border text-base font-bold text-gray-900 transition-all cursor-pointer"
                >
                  <option value="">{lang === 'bn' ? 'স্বয়ংক্রিয় সনাক্তকরণ' : 'Auto detect'}</option>
                  {CROPS.map(c => (
                    <option key={c} value={c}>
                      {t.crops[c as keyof typeof t.crops] || c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2 col-span-2">
                <label className={`block text-xs font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{t.cropStage}</label>
                <select 
                  value={cropStage} 
                  onChange={(e) => setCropStage(e.target.value)}
                  className="w-full rounded-2xl border-green-100 shadow-sm focus:border-green-500 focus:ring-green-500 bg-green-50/30 p-4 border text-base font-bold text-gray-900 transition-all"
                >
                  <option value="">{lang === 'bn' ? 'স্বয়ংক্রিয় সনাক্তকরণ' : 'Auto detect'}</option>
                  {Object.keys(translations.en.stages).map(s => (
                    <option key={s} value={s}>
                      {t.stages[s as keyof typeof t.stages]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Location & GPS Controls */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <label className={`block text-xs font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>
                  {lang === 'bn' ? 'ফসলের মাঠের অবস্থান (জিপিএস / এলাকা)' : 'Crop Field Location (GPS / Region)'}
                </label>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleDetectLocation}
                    disabled={isDetectingLocation}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {isDetectingLocation ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{lang === 'bn' ? 'সনাক্ত হচ্ছে...' : 'Detecting...'}</span>
                      </>
                    ) : (
                      <>
                        <Compass className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'জিপিএস রিফ্রেশ' : 'Detect GPS'}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsManualLocation(!isManualLocation)}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition-colors"
                  >
                    <span>{isManualLocation ? (lang === 'bn' ? 'লুকান' : 'Hide') : (lang === 'bn' ? 'জেলা/উপজেলা' : 'Select District')}</span>
                  </button>
                </div>
              </div>

              {locationError && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p>{locationError}</p>
                    <button
                      type="button"
                      onClick={() => setIsManualLocation(true)}
                      className="mt-1.5 font-bold text-amber-900 underline hover:no-underline"
                    >
                      {lang === 'bn' ? 'এখান থেকে জেলা ও উপজেলা বেছে নিন' : 'Choose District & Upazila here'}
                    </button>
                  </div>
                </div>
              )}

              {isManualLocation && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-gray-50/80 rounded-2xl border border-gray-200"
                >
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 mb-1">
                      {lang === 'bn' ? 'জেলা' : 'District'}
                    </label>
                    <select
                      value={selectedDistrict}
                      onChange={(e) => handleDistrictChange(e.target.value)}
                      className="w-full text-sm font-bold bg-white rounded-xl border border-gray-200 p-2.5 outline-none focus:border-green-500"
                    >
                      {geoData.map(d => (
                        <option key={d.id} value={d.id}>
                          {lang === 'bn' ? d.bn_name : d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 mb-1">
                      {lang === 'bn' ? 'উপজেলা' : 'Upazila'}
                    </label>
                    <select
                      value={selectedUpazila}
                      onChange={(e) => handleManualLocationChange(e.target.value)}
                      className="w-full text-sm font-bold bg-white rounded-xl border border-gray-200 p-2.5 outline-none focus:border-green-500"
                    >
                      {activeDistrict?.upazilas.map(u => (
                        <option key={u.id} value={u.id}>
                          {lang === 'bn' ? u.bn_name : u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </motion.div>
              )}

              {globalLocation && (
                <LocationDisplay 
                  coords={globalLocation} 
                  lang={lang} 
                  color="green" 
                  accuracy={locationAccuracy}
                  isManual={isManualLocation}
                />
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label id="analysis-type-label" className={`block text-xs font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{t.analysisType}</label>
                <Tooltip content={t.tooltips[analysisType as keyof typeof t.tooltips]}>
                  <button type="button" aria-label={t.tooltips[analysisType as keyof typeof t.tooltips]} className="focus:outline-none">
                    <HelpCircle className="w-4 h-4 text-gray-300 cursor-help" aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
              <select 
                value={analysisType} 
                onChange={(e) => setAnalysisType(e.target.value)}
                aria-labelledby="analysis-type-label"
                className="w-full rounded-2xl border-green-100 shadow-sm focus:border-green-500 focus:ring-green-500 bg-green-50/30 p-4 border text-base font-bold text-gray-900 transition-all outline-none"
              >
                <option value="disease">{t.disease}</option>
                <option value="pest">{t.pest}</option>
                <option value="abiotic">{t.abiotic}</option>
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label id="description-label" className={`block text-xs font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? 'অতিরিক্ত তথ্য ও বিবরণ' : 'Description & Notes'}</label>
              </div>
              <textarea 
                value={description} 
                onChange={(e) => setDescription(e.target.value)}
                aria-labelledby="description-label"
                placeholder={lang === 'bn' ? 'ফসলের সমস্যা সম্পর্কে আরও কোনো তথ্য বা লক্ষণ লিখতে পারেন...' : 'Any extra details on when it started, fertilizers applied, or other symptoms...'}
                className="w-full rounded-2xl border-green-100 shadow-sm focus:border-green-500 focus:ring-green-500 bg-green-50/30 p-4 border text-sm font-medium text-gray-900 transition-all outline-none resize-none h-24"
              />
            </div>

            <div className="flex items-center justify-between bg-gradient-to-r from-green-50 to-white p-4 rounded-2xl border border-green-100 shadow-inner">
              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  role="switch"
                  id="advanced-toggle"
                  aria-checked={isAdvanced}
                  aria-label={t.advancedAnalysis}
                  disabled={tier !== 'premium'}
                  onClick={() => tier === 'premium' && setIsAdvanced(!isAdvanced)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      tier === 'premium' && setIsAdvanced(!isAdvanced);
                    }
                  }}
                  className={`relative inline-block w-10 h-6 transition duration-200 ease-in-out rounded-full cursor-pointer focus:ring-2 focus:ring-green-500 outline-none ${tier !== 'premium' ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <div className={`block h-6 overflow-hidden bg-gray-200 rounded-full transition-colors ${isAdvanced ? 'bg-green-400' : ''}`}></div>
                  <div className={`absolute left-0.5 top-0.5 w-5 h-5 transition duration-200 ease-in-out transform bg-white border-2 border-gray-300 rounded-full ${isAdvanced ? 'translate-x-4 border-green-500' : ''}`}></div>
                </button>
                <label htmlFor="advanced-toggle" className={`text-sm font-black flex items-center cursor-pointer ${tier === 'premium' ? 'text-gray-700' : 'text-gray-400'} ${caps('uppercase tracking-widest')}`}>
                  <Sparkles className="w-4 h-4 mr-1.5 text-yellow-500" aria-hidden="true" />
                  {t.advancedAnalysis}
                </label>
              </div>
              <Tooltip content={t.tooltips.advanced}>
                <button type="button" aria-label={t.tooltips.advanced} className="focus:outline-none">
                  <HelpCircle className="w-4 h-4 text-gray-300 cursor-help" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>

            <div className="pt-2">
              <div className="flex justify-between items-center mb-2">
                <div className="flex items-center space-x-1">
                  <span id="usage-label" className={`text-[11px] font-black text-gray-400 ${caps('uppercase tracking-widest')}`}>{t.usage} {lang === 'bn' ? '(প্রতিদিন)' : '(Daily)'}</span>
                  <Tooltip content={t.tooltips.usage}>
                    <button type="button" aria-label={t.tooltips.usage} className="focus:outline-none">
                      <HelpCircle className="w-3 h-3 text-gray-300" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </div>
                <span className={`text-[11px] font-black text-green-600 ${caps('uppercase tracking-widest')}`}>{lang === 'bn' ? `${toBn(currentUsage)} / ${toBn(limit)}` : `${currentUsage} / ${limit}`}</span>
              </div>
              <div 
                className="w-full bg-green-100/50 rounded-full h-2 overflow-hidden shadow-inner"
                role="progressbar"
                aria-labelledby="usage-label"
                aria-valuenow={currentUsage}
                aria-valuemin={0}
                aria-valuemax={limit}
              >
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: `${(currentUsage / limit) * 100}%` }}
                  className="bg-gradient-to-r from-green-500 to-emerald-500 h-full rounded-full"
                />
              </div>
            </div>

            

            {/* Safety Disclaimer */}
            <div className="mt-6 bg-amber-50/50 backdrop-blur-sm border border-amber-100 rounded-2xl p-5 shadow-inner">
              <div className="flex items-center space-x-3 mb-2">
                <div className="bg-amber-100 p-1.5 rounded-lg">
                  <ShieldAlert className="w-5 h-5 text-amber-600" />
                </div>
                <h4 className={`font-black text-amber-900 text-xs ${caps('uppercase tracking-widest')}`}>{t.disclaimerTitle}</h4>
              </div>
              <p className="text-[11px] text-amber-800/80 leading-relaxed font-medium">
                {t.disclaimerText}
              </p>
            </div>
            
        </motion.div>
        </Layered>

      </div>
      )}

      {/* Sample Crop Disease Diagnosis & Symptoms Dropdown (Last item of tab) */}
      <Layered simple={simple} label={lang === 'bn' ? 'নমুনা রোগ দেখুন' : 'See example diseases'} innerClassName="easy-read">
      <div className="mt-4 pt-3 border-t border-stone-200/60 dark:border-stone-800 w-full">
        <div className="bg-stone-50/90 dark:bg-stone-900/90 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-3 sm:p-3.5 flex flex-col gap-3 shadow-2xs">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="p-1.5 rounded-xl bg-emerald-100/70 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 shrink-0">
              <Leaf className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-stone-800 dark:text-stone-200 block truncate">
                {lang === 'bn' ? 'নমুনা ফসল রোগ নির্ণয় ও লক্ষণ পরিস্থিতি' : 'Sample Crop Disease Scenarios'}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {lang === 'bn' ? 'নিচের কার্ডে চাপ দিন ( ২০ টি আঞ্চ্লিক রোগ )' : 'Tap a sample card below (20 regional cases)'}
              </p>
            </div>
          </div>

          <div className="w-full">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2" aria-label="Sample disease scenario cards (20)">
              {SAMPLE_DIAGNOSIS_CASES.map((sc, originalIdx) => (
                <button
                  key={originalIdx}
                  type="button"
                  onClick={() => {
                    setActiveSampleIdx(originalIdx);
                    handleSelectSampleDiagnosis(sc);
                    setCopilotMode('static_upload');
                  }}
                  title={lang === 'bn' ? sc.descBn : sc.descEn}
                  aria-label={(lang === 'bn' ? sc.titleBn : sc.titleEn) + '. ' + (lang === 'bn' ? sc.categoryBn : sc.categoryEn)}
                  className={`flex items-center gap-2 w-full p-2.5 min-h-[64px] rounded-xl border text-left transition-all active:scale-[0.98] cursor-pointer ${
                    activeSampleIdx === originalIdx
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-600 shadow-xs'
                      : 'bg-white dark:bg-stone-800 border-stone-200/90 dark:border-stone-700 hover:border-emerald-300 hover:bg-emerald-50/40 dark:hover:bg-stone-700/60'
                  }`}
                >
                  <span aria-hidden="true" className="text-xl leading-none shrink-0 w-8 text-center">{SAMPLE_CROP_EMOJI[sc.crop] || '🌱'}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 leading-none truncate">{lang === 'bn' ? sc.categoryBn : sc.categoryEn}</span>
                    <span className="block text-[11px] font-bold text-stone-800 dark:text-stone-100 leading-snug line-clamp-2 mt-0.5">{lang === 'bn' ? sc.titleBn : sc.titleEn}</span>
                  </span>
                  {activeSampleIdx === originalIdx && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      </Layered>

      {/* 1-Click Certified Digital Krishi Prescription Modal */}
      {rxModalData && (
        <Suspense fallback={null}>
        <DigitalPrescriptionModal
          isOpen={isRxModalOpen}
          onClose={() => setIsRxModalOpen(false)}
          data={rxModalData}
          lang={lang}
        />
        </Suspense>
      )}
    </motion.div>
  );
}
