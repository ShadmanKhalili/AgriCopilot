/**
 * Comprehensive Competitive Landscape & Feature Matrix
 * Cross-benchmarking Agri-Copilot against domestic, South Asian, and global solutions.
 */

export type CompetitorTier = 'bangladesh' | 'south-asia' | 'global';

export type FeatureSupportLevel = 'full' | 'partial' | 'absent' | 'planned';

export interface CompetitorProfile {
  id: string;
  name: string;
  nameBn: string;
  tier: CompetitorTier;
  tierLabelEn: string;
  tierLabelBn: string;
  headquarters: string;
  foundedYear: string;
  marketReach: string;
  primaryBusinessModelEn: string;
  primaryBusinessModelBn: string;
  coreStrengthsEn: string[];
  coreStrengthsBn: string[];
  criticalLimitationsEn: string[];
  criticalLimitationsBn: string[];
  agriCopilotMoatEn: string;
  agriCopilotMoatBn: string;
  scores: {
    liveMultimodalVideo: FeatureSupportLevel;
    differentialPathology: FeatureSupportLevel;
    realtimeMandiPrices: FeatureSupportLevel;
    bengaliVoiceDialect: FeatureSupportLevel;
    offlinePwaFieldUse: FeatureSupportLevel;
    satelliteNdviRemote: FeatureSupportLevel;
    digitalQualityGrading: FeatureSupportLevel;
    smallholderAffordability: FeatureSupportLevel;
  };
}

export interface FeatureMatrixDimension {
  id: keyof CompetitorProfile['scores'];
  labelEn: string;
  labelBn: string;
  descriptionEn: string;
  descriptionBn: string;
  importanceEn: 'High' | 'Critical';
  importanceBn: 'উচ্চ' | 'অতীব গুরুত্বপূর্ণ';
}

export const FEATURE_DIMENSIONS: FeatureMatrixDimension[] = [
  {
    id: 'liveMultimodalVideo',
    labelEn: 'Real-Time Multimodal Live Video Doctor',
    labelBn: 'লাইভ মাল্টিমোডাল ভিডিও ও ভয়েস ডাক্তার',
    descriptionEn: 'Streaming sub-second video frames and native audio via Gemini 4 Live directly from field cameras.',
    descriptionBn: 'মাঠের ক্যামেরা থেকে সরাসরি সাব-সেকেন্ডে ভিডিও ও দ্বিমুখী বাংলা ভয়েস পরামর্শ।',
    importanceEn: 'Critical',
    importanceBn: 'অতীব গুরুত্বপূর্ণ'
  },
  {
    id: 'differentialPathology',
    labelEn: 'Differential Forensic Crop Pathology',
    labelBn: 'তুলনামূলক বৈজ্ঞানিক রোগ নিদান (বারী/ব্রি মান)',
    descriptionEn: 'Multi-pass clinical diagnosis benchmarking DAE, BARI, and BRRI research bulletins, ruling out lookalike diseases.',
    descriptionBn: 'একক অনুমান নয়, বরং শীর্ষ ৩টি সম্ভাব্য রোগ যাচাই করে সরকারি কৃষি গবেষণা মানের সমাধান।',
    importanceEn: 'Critical',
    importanceBn: 'অতীব গুরুত্বপূর্ণ'
  },
  {
    id: 'realtimeMandiPrices',
    labelEn: 'Real-Time Web-Grounded Mandi Discovery',
    labelBn: 'লাইভ পাইকারি আড়ত দর ও ইন্টারনেট অনুসন্ধান',
    descriptionEn: 'Direct integration with official DAM/DAE agricultural market bulletins and live web search for all 64 districts.',
    descriptionBn: 'দেশের ৬৪ জেলার সরকারি পাইকারি বাজার বুলেটিন ও তাৎক্ষণিক ইন্টারনেট অনুসন্ধান ডাটা।',
    importanceEn: 'Critical',
    importanceBn: 'অতীব গুরুত্বপূর্ণ'
  },
  {
    id: 'bengaliVoiceDialect',
    labelEn: 'Bengali Voice & Dialect Accessibility',
    labelBn: 'বাংলা ভয়েস ও আঞ্চলিক উপভাষা সক্ষমতা',
    descriptionEn: 'Native text-to-speech and speech-to-speech interaction accommodating regional Bangladeshi farmer dialects.',
    descriptionBn: 'নিরক্ষর কৃষকের জন্য মাতৃভাষায় স্বাভাবিক কথোপকথন ও উপভাষা বোঝার ক্ষমতা।',
    importanceEn: 'Critical',
    importanceBn: 'অতীব গুরুত্বপূর্ণ'
  },
  {
    id: 'offlinePwaFieldUse',
    labelEn: 'Offline-Resilient PWA Architecture',
    labelBn: 'অফলাইন ও দুর্বল নেটওয়ার্ক সহনশীল পিডব্লিউএ',
    descriptionEn: 'Service workers caching critical treatment guides and calculating dosages even when 4G drops in remote fields.',
    descriptionBn: 'মাঠে ইন্টারনেট না থাকলেও সার্ভিস ওয়ার্কারের মাধ্যমে অফলাইন নিদান ও হিসাব সুবিধা।',
    importanceEn: 'High',
    importanceBn: 'উচ্চ'
  },
  {
    id: 'satelliteNdviRemote',
    labelEn: 'Copernicus Satellite NDVI & NDMI Health',
    labelBn: 'কোপারনিকাস স্যাটেলাইট বায়োমাস ও আর্দ্রতা সূচক',
    descriptionEn: '10-meter spatial resolution European Space Agency Sentinel-2 multispectral vegetation and soil moisture mapping.',
    descriptionBn: '১০ মিটার রেজোলিউশনের ইউরোপিয়ান স্যাটেলাইট দিয়ে খামারের সবুজায়ন ও মাটির রস পরিমাপ।',
    importanceEn: 'High',
    importanceBn: 'উচ্চ'
  },
  {
    id: 'digitalQualityGrading',
    labelEn: 'Produce Computer Vision Quality Grading',
    labelBn: 'কম্পিউটার ভিশন দিয়ে ফসলের মান গ্রেডিং সনদ',
    descriptionEn: 'Automated crate scanning to determine Grade A/B/C uniformity, blemish ratio, and digital certificates for B2B selling.',
    descriptionBn: 'ক্রেটের ছবির মাধ্যমে ফসলের আকার, দাগ ও মান নির্ণয় করে রফতানি ও প্রাতিষ্ঠানিক বিক্রির সনদ।',
    importanceEn: 'High',
    importanceBn: 'উচ্চ'
  },
  {
    id: 'smallholderAffordability',
    labelEn: 'Free Smallholder Accessibility (Zero Paywall)',
    labelBn: 'প্রান্তিক কৃষকের জন্য উন্মুক্ত (শূন্য আর্থিক বাধা)',
    descriptionEn: 'Core diagnostic features remain 100% free and ad-supported for farmers, eliminating subscription barriers.',
    descriptionBn: 'সাধারণ কৃষকের জন্য কোনো সাবস্ক্রিপশন ফি বা হিডেন চার্জ নেই, বিজ্ঞাপন ও অনুদান সমর্থিত।',
    importanceEn: 'Critical',
    importanceBn: 'অতীব গুরুত্বপূর্ণ'
  }
];

export const COMPETITOR_PROFILES: CompetitorProfile[] = [
  {
    id: 'agri-copilot',
    name: 'Agri-Copilot (This Application)',
    nameBn: 'এগ্রি-কোপাইলট (এই প্ল্যাটফর্ম)',
    tier: 'bangladesh',
    tierLabelEn: 'Flagship Platform (Bangladesh)',
    tierLabelBn: 'মূল প্ল্যাটফর্ম (বাংলাদেশ)',
    headquarters: 'Dhaka, Bangladesh',
    foundedYear: '2025',
    marketReach: 'All 64 Districts of Bangladesh & Agro-Ecological Zones',
    primaryBusinessModelEn: 'Free tier for smallholders with ad-supported sustainability, premium micro-SaaS for commercial agribusinesses and exporters.',
    primaryBusinessModelBn: 'প্রান্তিক খামারির জন্য বিনামূল্যে উন্মুক্ত, করপোরেট প্রকিউরমেন্ট ও রফতানিকারকদের জন্য প্রিমিয়াম ডিজিটাল সনদ।',
    coreStrengthsEn: [
      'Sub-second multimodal Live Video Doctor powered by Gemini 4 Live.',
      'Dual-layer forensic clinical audit preventing misdiagnosis and pesticide over-prescription.',
      'Real-time live web-grounded wholesale mandi prices across all 64 districts.',
      'End-to-end integration: Live Copilot + Smart Grade + Sentinel Satellite + Market Connect.'
    ],
    coreStrengthsBn: [
      'জেমিনি ৪ লাইভ চালিত সাব-সেকেন্ডের লাইভ ভিডিও পরামর্শ।',
      'দ্বি-স্তরবিশিষ্ট বৈজ্ঞানিক রোগ অডিট, যা ভুল ওষুধ ও অতিরিক্ত বিষ প্রয়োগ পুরোপুরি বন্ধ করে।',
      'দেশের ৬৪ জেলার লাইভ পাইকারি আড়তের দর অনুসন্ধান ও দাম তুলনা।',
      'এক অ্যাপেই রোগ নিদান, মান গ্রেডিং, স্যাটেলাইট পর্যবেক্ষণ ও সরাসরি পাইকারি বেচাকেনা।'
    ],
    criticalLimitationsEn: [
      'Continues expanding offline AI model caching for areas with zero connectivity.'
    ],
    criticalLimitationsBn: [
      'সম্পূর্ণ নেটওয়ার্কহীন প্রত্যন্ত চরাঞ্চলের জন্য অফলাইন এআই ক্যাশ ক্রমাগত সমৃদ্ধ করা হচ্ছে।'
    ],
    agriCopilotMoatEn: 'The only agritech platform combining sub-second live video clinical triage with deep regional research benchmarking and fair price discovery.',
    agriCopilotMoatBn: 'একমাত্র প্ল্যাটফর্ম যা লাইভ ভিডিও কথোপকথন, সরকারি গবেষণা মানের প্রেসক্রিপশন ও ন্যায্য বাজার দরকে একক সূত্রে গেঁথেছে।',
    scores: {
      liveMultimodalVideo: 'full',
      differentialPathology: 'full',
      realtimeMandiPrices: 'full',
      bengaliVoiceDialect: 'full',
      offlinePwaFieldUse: 'full',
      satelliteNdviRemote: 'full',
      digitalQualityGrading: 'full',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'ifarmer',
    name: 'iFarmer (আইফারমার)',
    nameBn: 'আইফারমার',
    tier: 'bangladesh',
    tierLabelEn: 'Domestic Pioneer (Bangladesh)',
    tierLabelBn: 'দেশীয় পথিকৃৎ (বাংলাদেশ)',
    headquarters: 'Dhaka, Bangladesh',
    foundedYear: '2019',
    marketReach: '100,000+ Farmers across 30+ Districts',
    primaryBusinessModelEn: 'Agri-Fintech (crowd/institutional farm financing), input retail distribution, and B2B produce supply chain.',
    primaryBusinessModelBn: 'কৃষি অর্থায়ন (ঋণ ও বিনিয়োগ), পাইকারি সার-বীজ বিক্রি এবং করপোরেট সাপ্লাই চেইন।',
    coreStrengthsEn: [
      'Strong financial inclusion network connecting urban investors with rural cattle and crop farms.',
      'Extensive physical network of input micro-dealers (iFarmer Centers).',
      'Well-funded institutional presence with strong local brand recognition.'
    ],
    coreStrengthsBn: [
      'শহুরে বিনিয়োগকারীদের সাথে গ্রামীণ খামারিদের যুক্ত করে গরু ও ফসল অর্থায়ন।',
      'গ্রাম পর্যায়ে নিজস্ব ইনপুট ডিলার ও কালেকশন হাবের শক্তিশালী নেটওয়ার্ক।',
      'দেশীয় বাজারে সুপরিচিত প্রাতিষ্ঠানিক অবস্থান।'
    ],
    criticalLimitationsEn: [
      'No multimodal live video doctoring; farmers cannot hold a live voice/camera conversation with AI.',
      'Agronomy advisory is a secondary add-on rather than a real-time autonomous clinical engine.',
      'Primarily structured around credit distribution and physical supply chain rather than instant edge AI.'
    ],
    criticalLimitationsBn: [
      'কোনো লাইভ ভিডিও কল বা ক্যামেরা চালিত এআই ডাক্তার নেই।',
      'কৃষি পরামর্শ তাদের মূল সেবা নয়, বরং ঋণ ও পণ্য বিক্রির সহায়ক ফিচার।',
      'অটোনোমাস এআই-এর বদলে মানব অফিসার ও কল সেন্টারের ওপর নির্ভরশীল।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot provides autonomous, instantaneous live camera triage in Bengali at zero cost, without requiring loan applications or physical store visits.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট কোনো ঋণ বা কেনাকাটার শর্ত ছাড়াই সম্পূর্ণ বিনামূল্যে মুহূর্তের মধ্যে লাইভ ক্যামেরা দিয়ে সরাসরি রোগ সমাধান করে।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'partial',
      bengaliVoiceDialect: 'partial',
      offlinePwaFieldUse: 'partial',
      satelliteNdviRemote: 'partial',
      digitalQualityGrading: 'absent',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'krishi-batayon',
    name: 'Krishi Batayon & 3331 (DAE AIS)',
    nameBn: 'কৃষি বাতায়ন ও ৩৩৩-১ (ডিএই)',
    tier: 'bangladesh',
    tierLabelEn: 'Government Public Service (Bangladesh)',
    tierLabelBn: 'সরকারি জনসেবা (বাংলাদেশ)',
    headquarters: 'Khamarbari, Dhaka, Bangladesh',
    foundedYear: '2018',
    marketReach: 'National Coverage across 495 Upazilas',
    primaryBusinessModelEn: 'State-funded public agricultural extension, toll-free government telephone hotline (3331 / 16123).',
    primaryBusinessModelBn: 'সরকারি অর্থায়নে পরিচালিত জাতীয় সম্প্রসারণ সেবা ও ফ্রি কল সেন্টার।',
    coreStrengthsEn: [
      'Highest institutional credibility as the official portal of the Ministry of Agriculture.',
      'Free telephone helpline accessible from basic feature phones (no smartphone needed).',
      'Authoritative repository of verified national crop varieties and subsidy schemes.'
    ],
    coreStrengthsBn: [
      'কৃষি মন্ত্রণালয়ের অফিশিয়াল প্ল্যাটফর্ম হিসেবে সর্বোচ্চ সরকারি নির্ভরযোগ্যতা।',
      'সাধারণ বাটন ফোন থেকেও ফ্রি কল করার সুবিধা।',
      'সরকারি প্রণোদনা, বীজ ও সারের হালনাগাদ তথ্যের মূল ভাণ্ডার।'
    ],
    criticalLimitationsEn: [
      'Long phone wait times during peak morning hours; calls often drop or disconnect.',
      'Web portal is text-heavy and PDF-dominated, presenting a steep literacy barrier for illiterate smallholders.',
      'Zero computer vision capabilities: farmers cannot visually show diseased leaves to the system.'
    ],
    criticalLimitationsBn: [
      'সকালের ব্যস্ত সময়ে দীর্ঘক্ষণ লাইনে অপেক্ষা করতে হয়, অনেক সময় কল কেটে যায়।',
      'ওয়েবসাইটটি অত্যন্ত টেক্সট ও পিডিএফ নির্ভর, সাধারণ কৃষকের জন্য পড়া কঠিন।',
      'কোনো ক্যামেরা বা কম্পিউটার ভিশন সুবিধা নেই; মুখে বর্ণনা করে জটিল রোগ বোঝানো অসম্ভব।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot replaces lengthy telephone queues with instantaneous visual AI and spoken Bengali voice, resolving visual symptoms in under 5 seconds.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট ফোনে দীর্ঘ অপেক্ষার অবসান ঘটিয়ে ক্যামেরার সামনে পাতা ধরতেই ৫ সেকেন্ডে বাংলায় কথা বলে সমাধান দেয়।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'partial',
      bengaliVoiceDialect: 'partial',
      offlinePwaFieldUse: 'absent',
      satelliteNdviRemote: 'absent',
      digitalQualityGrading: 'absent',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'fashol',
    name: 'Fashol.com (ফসল.কম)',
    nameBn: 'ফসল.কম',
    tier: 'bangladesh',
    tierLabelEn: 'Wholesale B2B Supply Chain (Bangladesh)',
    tierLabelBn: 'পাইকারি কৃষি সরবরাহ শৃঙ্খল (বাংলাদেশ)',
    headquarters: 'Dhaka, Bangladesh',
    foundedYear: '2020',
    marketReach: 'Dhaka Metro Urban Retailers & Central Aggregation Centers',
    primaryBusinessModelEn: 'B2B agri-commerce: Procures produce directly from village hubs and distributes to urban grocers and restaurants.',
    primaryBusinessModelBn: 'বি২বি পাইকারি সাপ্লাই চেইন: মোকাম থেকে সবজি কিনে ঢাকার খুচরা দোকান ও রেস্তোরাঁয় সরবরাহ।',
    coreStrengthsEn: [
      'Modernized sorting, grading, and logistics centers reducing physical post-harvest losses.',
      'Guaranteed next-day delivery to thousands of urban micro-grocers.',
      'Transparent buying rates at designated rural collection hubs.'
    ],
    coreStrengthsBn: [
      'আধুনিক বাছাই ও প্যাকেজিং সুবিধার মাধ্যমে ফসল নষ্ট হওয়ার হার হ্রাস।',
      'ঢাকার হাজার হাজার মুদি ও সবজির দোকানে পরদিন ভোরে পৌঁছে দেওয়ার লজিস্টিকস।',
      'নির্ধারিত কালেকশন পয়েন্টে নির্দিষ্ট ক্রয়ে স্বচ্ছতা।'
    ],
    criticalLimitationsEn: [
      'Pure commerce and logistics: completely lacks agronomy advisory, disease diagnostics, and climate alerts.',
      'Only procures from select registered clusters, leaving 90%+ of independent farmers unserved.',
      'No farmer-facing diagnostic tools or farm management software.'
    ],
    criticalLimitationsBn: [
      'সম্পূর্ণ বাণিজ্যিক সাপ্লাই চেইন; এতে কোনো রোগ নিদান বা আবহাওয়া পরামর্শ নেই।',
      'শুধুমাত্র নির্দিষ্ট কিছু ক্লাস্টারের সাথে কাজ করায় দেশের ৯০% কৃষক এর বাইরে।',
      'কৃষকের খামার ব্যবস্থাপনায় কোনো ডিজিটাল টুল প্রদান করে না।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot serves the farm at the production phase—protecting yield, grading crates objectively, and opening open market access nationwide.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট ফসল উৎপাদনের শুরু থেকেই রোগবালাই প্রতিরোধ করে ফলন বাড়ায় এবং সবার জন্য উন্মুক্ত বাজার উন্মোচন করে।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'absent',
      realtimeMandiPrices: 'partial',
      bengaliVoiceDialect: 'absent',
      offlinePwaFieldUse: 'absent',
      satelliteNdviRemote: 'absent',
      digitalQualityGrading: 'partial',
      smallholderAffordability: 'partial'
    }
  },
  {
    id: 'dehaat',
    name: 'DeHaat (দেহাত)',
    nameBn: 'দেহাত',
    tier: 'south-asia',
    tierLabelEn: 'South Asian Unicorn Benchmark (India)',
    tierLabelBn: 'দক্ষিণ এশীয় সফল মডেল (ভারত)',
    headquarters: 'Gurugram / Patna, India',
    foundedYear: '2012',
    marketReach: '2.5M+ Farmers, 11,000+ DeHaat Centers across India',
    primaryBusinessModelEn: 'Phygital ecosystem: rural micro-entrepreneur franchise centers offering input sales, customized advisory, and output off-take.',
    primaryBusinessModelBn: 'ফ্র্যাঞ্চাইজি কেন্দ্র মডেল: গ্রামীণ সেন্টারের মাধ্যমে বীজ-সার বিক্রি, কৃষি পরামর্শ ও ফসল ক্রয়।',
    coreStrengthsEn: [
      'Massive physical footprint through 11,000+ village micro-entrepreneurs.',
      'End-to-end full-stack ecosystem covering the entire crop lifecycle.',
      'Large AI/ML team utilizing satellite and crop telemetry data.'
    ],
    coreStrengthsBn: [
      '১১ হাজারের বেশি গ্রামীণ উদ্যোক্তা কেন্দ্রের মাধ্যমে বিশাল মাঠ পর্যায়ের নেটওয়ার্ক।',
      'বীজ থেকে বাজার পর্যন্ত পূর্ণাঙ্গ কৃষি সমাধান।',
      'স্যাটেলাইট ও রিমোট সেন্সিং নিয়ে গভীর গবেষণা ও ডাটা ভাণ্ডার।'
    ],
    criticalLimitationsEn: [
      'High operational capex and personnel overhead running physical retail franchise networks.',
      'Does not operate in Bangladesh; lacks Bengali regional dialect speech models and local DAE/BARI disease registries.',
      'App relies heavily on human agronomist escalation rather than real-time live video edge AI.'
    ],
    criticalLimitationsBn: [
      'বিশাল ভৌত ফ্র্যাঞ্চাইজি নেটওয়ার্ক চালানোর কারণে পরিচালনা খরচ অত্যন্ত বেশি।',
      'বাংলাদেশে কোনো কার্যক্রম নেই; বাংলাদেশের স্থানীয় ফসলের জাত ও উপভাষার কোনো মডেল নেই।',
      'রিয়েল-টাইম লাইভ ভিডিওর বদলে মূলত মানব বিশেষজ্ঞের প্রতিক্রিয়ার ওপর নির্ভর করে।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot delivers DeHaat-grade intelligence without the costly physical store footprint, optimized specifically for Bangladesh agro-ecological zones.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট কোনো ভারী স্টোর খরচ ছাড়াই বাংলাদেশের ভৌগোলিক বাস্তবতায় সরাসরি মোবাইল স্ক্রিনে তাৎক্ষণিক সুপার-ইন্টেলিজেন্স এনে দেয়।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'partial',
      bengaliVoiceDialect: 'absent',
      offlinePwaFieldUse: 'partial',
      satelliteNdviRemote: 'full',
      digitalQualityGrading: 'partial',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'agrostar',
    name: 'AgroStar (এগ্রোস্টার)',
    nameBn: 'এগ্রোস্টার',
    tier: 'south-asia',
    tierLabelEn: 'Agronomy m-Commerce (India)',
    tierLabelBn: 'কৃষি ই-কমার্স ও পরামর্শ (ভারত)',
    headquarters: 'Pune, India',
    foundedYear: '2013',
    marketReach: '5M+ App Users in Western and Central India',
    primaryBusinessModelEn: 'Direct-to-farmer m-commerce: provides agronomy content and doorstep delivery of seeds, fertilizers, and equipment.',
    primaryBusinessModelBn: 'কৃষকের দোরগোড়ায় ইনপুট পণ্য ডেলিভারি ও অ্যাপভিত্তিক কৃষি কনটেন্ট।',
    coreStrengthsEn: [
      'Highly engaging vernacular agricultural content, video tutorials, and active farmer community.',
      'Doorstep delivery logistics for rural agricultural inputs.',
      'Dedicated call-center staffed by trained agronomists ("Agri Doctors").'
    ],
    coreStrengthsBn: [
      'স্থানীয় ভাষায় সমৃদ্ধ ভিডিও টিউটোরিয়াল ও কৃষকদের সক্রিয় সোশ্যাল কমিউনিটি।',
      'গ্রামে সরাসরি মানসম্মত সার ও বীজ পৌঁছে দেওয়ার লজিস্টিকস।',
      'প্রশিক্ষিত কৃষিবিদদের কল সেন্টার সহায়তা।'
    ],
    criticalLimitationsEn: [
      'Business model is primarily designed to drive product sales (e-commerce catalog).',
      'No real-time camera-based live video triage; users submit photos and wait for call-backs.',
      'Geographically restricted to India; zero Bangladesh market presence.'
    ],
    criticalLimitationsBn: [
      'মূল লক্ষ্য নিজেদের প্ল্যাটফর্ম থেকে পণ্য বিক্রি বাড়ানো।',
      'কোনো লাইভ ভিডিও কনভারসেশন নেই; ছবি তুলে আপলোড করে উত্তরের অপেক্ষায় থাকতে হয়।',
      'বাংলাদেশে কোনো কার্যক্রম বা সমর্থন নেই।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot is vendor-neutral and independent, never pushing sponsored pesticide brands, and provides immediate sub-second voice/video diagnosis.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট কোনো ব্র্যান্ডের বিজ্ঞাপনী বিষ চাপায় না, সম্পূর্ণ নিরপেক্ষ ও সরকারি নির্দেশিকা মেনে সঠিক ডোজ জানায়।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'partial',
      bengaliVoiceDialect: 'absent',
      offlinePwaFieldUse: 'partial',
      satelliteNdviRemote: 'partial',
      digitalQualityGrading: 'absent',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'plantix',
    name: 'Plantix (প্ল্যান্টিক্স - PEAT GmbH)',
    nameBn: 'প্ল্যান্টিক্স',
    tier: 'global',
    tierLabelEn: 'Global Computer Vision Leader (Germany / Global)',
    tierLabelBn: 'বিশ্বসেরা ইমেজ এআই (জার্মানি / বৈশ্বিক)',
    headquarters: 'Berlin, Germany',
    foundedYear: '2015',
    marketReach: '10M+ Global Downloads, Active in India, Brazil, Vietnam',
    primaryBusinessModelEn: 'B2C freemium mobile app, monetized through input retailer partnerships and agronomy data analytics.',
    primaryBusinessModelBn: 'ফ্রি মোবাইল অ্যাপ; ইনপুট বিক্রেতাদের রেফারেল ও কৃষি ডাটা অ্যানালিটিক্স থেকে আয়।',
    coreStrengthsEn: [
      'The undisputed global pioneer of single-photo crop disease classification with an enormous image dataset.',
      'Detects over 500+ plant diseases across dozens of crops globally.',
      'Clean image classification interface with millions of active users in India.'
    ],
    coreStrengthsBn: [
      'একক ছবি দিয়ে রোগ শনাক্তকরণের ক্ষেত্রে বিশ্বের সবচেয়ে সমৃদ্ধ ডাটাবেস।',
      'বিশ্বজুড়ে ৫০০টিরও বেশি ফসলের রোগ শনাক্ত করতে পারে।',
      'সহজ ও পরিষ্কার ইন্টারফেস।'
    ],
    criticalLimitationsEn: [
      '**Single-shot static photos only**: No real-time conversational live video or bidirectional voice streaming.',
      'Prone to single-frame visual hallucinations when lighting or blur obscures leaf margins.',
      'Lacks Bangladesh live mandi wholesale price integration, satellite moisture mapping, and local dialect conversational audio.'
    ],
    criticalLimitationsBn: [
      '**শুধুমাত্র স্থির একক ছবি নির্ভর**: কোনো লাইভ ভিডিও কল বা তাৎক্ষণিক মুখে কথা বলে বোঝানোর সুযোগ নেই।',
      'আলোর তারতম্য বা ঝাপসা ছবিতে অনেক সময় ভুল রোগ নিদান দেয় (সিঙ্গেল-ফ্রেম হ্যালুসিনেশন)।',
      'বাংলাদেশের লাইভ পাইকারি আড়তের দর, স্যাটেলাইট বিশ্লেষণ বা বাংলা আঞ্চলিক ভয়েসের কোনো সুবিধা নেই।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot leaps beyond static photo classification into real-time multimodal live video telehealth, validating diagnoses with forensic differential audits and local mandi rates.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট স্থির ছবির সীমাবদ্ধতা ছাড়িয়ে লাইভ ভিডিও স্ট্রিমিং ও দ্বিমুখী বাংলা ভয়েসের মাধ্যমে নিখুঁত মাঠ পর্যায়ের সমাধান দেয়।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'absent',
      bengaliVoiceDialect: 'partial',
      offlinePwaFieldUse: 'partial',
      satelliteNdviRemote: 'absent',
      digitalQualityGrading: 'absent',
      smallholderAffordability: 'full'
    }
  },
  {
    id: 'climate-fieldview',
    name: 'Climate FieldView (Bayer Crop Science)',
    nameBn: 'ক্লাইমেট ফিল্ডভিউ (বেয়ার)',
    tier: 'global',
    tierLabelEn: 'Enterprise Precision Ag (USA / Global)',
    tierLabelBn: 'আমেরিকান এন্টারপ্রাইজ প্রিসিশন এগ্রি',
    headquarters: 'San Francisco / St. Louis, USA',
    foundedYear: '2006 (Acquired by Bayer for $1B)',
    marketReach: '180M+ Paid Acres across North America, South America, and Europe',
    primaryBusinessModelEn: 'B2B subscription SaaS ($499 - $3,000+/year) paired with proprietary FieldView Drive tractor IoT telemetry hardware.',
    primaryBusinessModelBn: 'বার্ষিক প্রিমিয়াম সাবস্ক্রিপশন ও ট্র্যাক্টর-হার্ভেস্টারে আইওটি হার্ডওয়্যার সংযোগ।',
    coreStrengthsEn: [
      'The global gold standard in industrial multi-thousand-acre precision agriculture and yield mapping.',
      'Integrates directly with combine harvesters (John Deere, Case IH) for variable-rate seeding and fertilizer prescription.',
      'High-resolution thermal and multispectral satellite monitoring.'
    ],
    coreStrengthsBn: [
      'হাজার হাজার একর আয়তনের বড় খামারের জন্য বিশ্বের সবচেয়ে উন্নত প্রিসিশন প্ল্যাটফর্ম।',
      'কম্বাইন হার্ভেস্টার ও ট্র্যাক্টরের সাথে সরাসরি যুক্ত হয়ে বীজ ও সার ছিটানোর স্বয়ংক্রিয় নির্দেশনা।',
      'উচ্চ রেজোলিউশনের স্যাটেলাইট নজরদারি।'
    ],
    criticalLimitationsEn: [
      'Completely inaccessible to smallholders: expensive annual subscription and requires modern tractor machinery.',
      'Zero utility for 1-acre fragmented, manual-labor Asian rice/vegetable fields.',
      'No smallholder disease diagnostic camera or local mandi bargaining tools.'
    ],
    criticalLimitationsBn: [
      'ছোট কৃষকদের জন্য একেবারেই অসম্ভব: চড়া বার্ষিক ফি এবং আধুনিক ট্র্যাক্টরের প্রয়োজন।',
      'দক্ষিণ এশিয়ার ১-২ বিঘার ধান ও সবজি খেতের জন্য কোনো উপযোগিতা নেই।',
      'প্রান্তিক কৃষকের রোগ নিদান বা স্থানীয় আড়ত দরের কোনো সুবিধা নেই।'
    ],
    agriCopilotMoatEn: 'Agri-Copilot democratizes enterprise-grade satellite and AI capabilities into a zero-cost PWA designed specifically for 1-acre smallholders on budget Android phones.',
    agriCopilotMoatBn: 'এগ্রি-কোপাইলট স্যাটেলাইট ও কৃত্রিম বুদ্ধিমত্তার মতো দামি প্রযুক্তিকে সাধারণ কমদামি স্মার্টফোনে বিনামূল্যে প্রতিটি কৃষকের হাতে পৌঁছে দিয়েছে।',
    scores: {
      liveMultimodalVideo: 'absent',
      differentialPathology: 'partial',
      realtimeMandiPrices: 'absent',
      bengaliVoiceDialect: 'absent',
      offlinePwaFieldUse: 'absent',
      satelliteNdviRemote: 'full',
      digitalQualityGrading: 'absent',
      smallholderAffordability: 'absent'
    }
  }
];
