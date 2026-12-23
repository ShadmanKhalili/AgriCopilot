export interface RegionalRiskZone {
  id: string;
  nameBn: string;
  nameEn: string;
  districtBn: string;
  districtEn: string;
  lat: number;
  lng: number;
  zoom: number;
  primaryCropBn: string;
  primaryCropEn: string;
  riskType: 'salinity' | 'waterlogging' | 'drought' | 'pest_susceptibility' | 'cold_injury';
  riskLabelBn: string;
  riskLabelEn: string;
  severityLevel: 'low' | 'medium' | 'high';
  ndviAverage: number;
  ndmiAverage: number;
  advisorySummaryBn: string;
  advisorySummaryEn: string;
  recommendedActionBn: string;
  recommendedActionEn: string;
}

export const BANGLADESH_AGRI_HOTSPOTS: RegionalRiskZone[] = [
  {
    id: 'teknaf_coastal',
    nameBn: 'টেকনাফ উপকূলীয় পোল্ডার',
    nameEn: 'Teknaf Coastal Polder',
    districtBn: 'কক্সবাজার',
    districtEn: "Cox's Bazar",
    lat: 20.8647,
    lng: 92.2985,
    zoom: 14,
    primaryCropBn: 'পান ও শীতকালীন মরিচ',
    primaryCropEn: 'Betel Leaf & Winter Chili',
    riskType: 'salinity',
    riskLabelBn: 'লবণাক্ততা ও সমুদ্র জোয়ারের ঝুঁকি',
    riskLabelEn: 'Soil Salinity & Tidal Surge',
    severityLevel: 'high',
    ndviAverage: 0.62,
    ndmiAverage: 0.18,
    advisorySummaryBn: 'উপকূলীয় জোয়ারের কারণে নাফ নদী সংলগ্ন জমিতে ইসি (EC) মাত্রা বেড়েছে। মিষ্টি পানির সেচ ও পানের বরজে ড্রেনেজ বজায় রাখুন।',
    advisorySummaryEn: 'Tidal backflow elevated soil EC near Naf riverfront. Maintain freshwater drainage channels and furrow mulching for betel vineyards.',
    recommendedActionBn: 'জিপসাম প্রয়োগ ও পলি বেড মালচিং ব্যবহার করুন।',
    recommendedActionEn: 'Apply agricultural gypsum and organic mulch barriers.'
  },
  {
    id: 'chakaria_delta',
    nameBn: 'চকরিয়া মাতামুহুরী সমভূমি',
    nameEn: 'Chakaria Matamuhuri Plain',
    districtBn: 'কক্সবাজার',
    districtEn: "Cox's Bazar",
    lat: 21.7866,
    lng: 92.0782,
    zoom: 14,
    primaryCropBn: 'বোরো ও আমন ধান',
    primaryCropEn: 'Boro & Aman Paddy',
    riskType: 'waterlogging',
    riskLabelBn: 'পাহাড়ি ঢল ও জলাবদ্ধতা ঝুঁকি',
    riskLabelEn: 'Flash Drainage & Waterlogging',
    severityLevel: 'medium',
    ndviAverage: 0.74,
    ndmiAverage: 0.35,
    advisorySummaryBn: 'মাতামুহুরীর অববাহিকায় প্লাবনভূমিতে মাটির আর্দ্রতা সন্তোষজনক। রোপণকৃত ধানের শিকড় পচা রোধে অতিরিক্ত পানি নিষ্কাশন নিশ্চিত করুন।',
    advisorySummaryEn: 'High root-zone saturation across Matamuhuri basin. Ensure perimeter drainage to prevent root hypoxia in newly transplanted rice.',
    recommendedActionBn: '৫ সেমি গভীরতার অতিরিক্ত পানি বের করে দিন।',
    recommendedActionEn: 'Regulate standing water level below 5 cm threshold.'
  },
  {
    id: 'ramu_valley',
    nameBn: 'রামু বাঁকখালী ভ্যালি',
    nameEn: 'Ramu Bakkhali Valley',
    districtBn: 'কক্সবাজার',
    districtEn: "Cox's Bazar",
    lat: 21.4422,
    lng: 92.1009,
    zoom: 14,
    primaryCropBn: 'টমেটো ও বেগুন',
    primaryCropEn: 'Hybrid Tomato & Brinjal',
    riskType: 'drought',
    riskLabelBn: 'শীতকালীন শুষ্কতা ও সেচ ঘাটতি',
    riskLabelEn: 'Early Dry Season Moisture Deficit',
    severityLevel: 'medium',
    ndviAverage: 0.58,
    ndmiAverage: 0.08,
    advisorySummaryBn: 'বালুময় দোআঁশ মাটিতে আর্দ্রতা দ্রুত কমছে। ফোঁটা ফোঁটা সেচ বা সন্ধ্যায় হালকা সেচ প্রয়োগ করে ক্যানোপি রক্ষা করুন।',
    advisorySummaryEn: 'Sandy-loam soils exhibiting rapid drying. Schedule drip or evening micro-irrigation to maintain vegetative vigor.',
    recommendedActionBn: 'সন্ধ্যায় হালকা সেচ ও আগাছা পরিষ্কার করুন।',
    recommendedActionEn: 'Schedule evening irrigation to prevent heat-stress wilting.'
  },
  {
    id: 'moheshkhali_hills',
    nameBn: 'মহেশখালী উপকূল ও দ্বীপ',
    nameEn: 'Moheshkhali Island & Basin',
    districtBn: 'কক্সবাজার',
    districtEn: "Cox's Bazar",
    lat: 21.5218,
    lng: 91.9542,
    zoom: 13,
    primaryCropBn: 'তরমুজ ও মিষ্টি আলু',
    primaryCropEn: 'Watermelon & Sweet Potato',
    riskType: 'salinity',
    riskLabelBn: 'উপকূলীয় বাতাসের লবণাক্ত কুয়াশা',
    riskLabelEn: 'Aerosol Marine Salinity',
    severityLevel: 'low',
    ndviAverage: 0.68,
    ndmiAverage: 0.22,
    advisorySummaryBn: 'সমুদ্রের বাতাসে লবণের ছিটা পাতায় দাগ ফেলতে পারে। ক্যানোপিতে মিষ্টি পানি স্প্রে করুন।',
    advisorySummaryEn: 'Coastal sea-spray deposits saline crust on leaves. Rinse foliage with freshwater sprays early morning.',
    recommendedActionBn: 'পাতার ওপর মিষ্টি পানির হালকা কুয়াশা স্প্রে করুন।',
    recommendedActionEn: 'Apply foliar freshwater misting to wash salt crust.'
  },
  {
    id: 'munshiganj_potato',
    nameBn: 'মুন্সীগঞ্জ আলু বলয়',
    nameEn: 'Munshiganj Potato Belt',
    districtBn: 'মুন্সীগঞ্জ',
    districtEn: 'Munshiganj',
    lat: 23.5422,
    lng: 90.5305,
    zoom: 13,
    primaryCropBn: 'ডায়মন্ড ও কার্ডিনাল আলু',
    primaryCropEn: 'Diamond & Cardinal Potato',
    riskType: 'pest_susceptibility',
    riskLabelBn: 'নাবী ধসা (Late Blight) ছত্রাক সতর্কতা',
    riskLabelEn: 'Late Blight Fungal Vulnerability',
    severityLevel: 'high',
    ndviAverage: 0.78,
    ndmiAverage: 0.28,
    advisorySummaryBn: 'ঘন কুয়াশা ও রাতের তাপমাত্রা ১৮°সে এর নিচে থাকলে নাবী ধসার আক্রমণ দ্রুত ছড়ায়। আগাম ছত্রাকনাশক প্রয়োগ জরুরি।',
    advisorySummaryEn: 'Dense persistent fog and sub-18°C night temperatures favor rapid Phytophthora infestans sporulation.',
    recommendedActionBn: 'ম্যানকোজেব ২ গ্রাম/লিটার হারে স্প্রে করুন।',
    recommendedActionEn: 'Apply preventive Mancozeb 75 WP at 2 g/L before fog.'
  },
  {
    id: 'dinajpur_granary',
    nameBn: 'দিনাজপুর শস্য ভাণ্ডার',
    nameEn: 'Dinajpur Rice Granary',
    districtBn: 'দিনাজপুর',
    districtEn: 'Dinajpur',
    lat: 25.6279,
    lng: 88.6332,
    zoom: 13,
    primaryCropBn: 'কাটারিভোগ ও ব্রি-২৯ ধান',
    primaryCropEn: 'Kataribhog & BRRI-29 Rice',
    riskType: 'cold_injury',
    riskLabelBn: 'শৈত্যপ্রবাহ ও ধানের চারা হলুদ হওয়া',
    riskLabelEn: 'Cold Shock & Seedling Chlorosis',
    severityLevel: 'medium',
    ndviAverage: 0.65,
    ndmiAverage: 0.20,
    advisorySummaryBn: 'উত্তরাঞ্চলের শৈত্যপ্রবাহে বীজতলায় ঠান্ডা পানির ক্ষতি এড়াতে রাতে পানি ধরে রাখুন এবং সকালে বের করে দিন।',
    advisorySummaryEn: 'Northern cold waves cause seedling stunting. Maintain 2-3 cm warm standing water overnight, flush at dawn.',
    recommendedActionBn: 'বীজতলা পলিথিন দিয়ে ঢেকে রাখুন ও ছাই দিন।',
    recommendedActionEn: 'Cover seedbeds with transparent polythene during cold snaps.'
  },
  {
    id: 'bogura_vegetables',
    nameBn: 'বগুড়া মহাস্থান বাণিজ্যিক মোকাম',
    nameEn: 'Bogura Mahasthan Agri Mokam',
    districtBn: 'বগুড়া',
    districtEn: 'Bogura',
    lat: 24.9536,
    lng: 89.3456,
    zoom: 14,
    primaryCropBn: 'কাঁচা মরিচ, ফুলকপি ও বাঁধাকপি',
    primaryCropEn: 'Green Chili & Cole Crops',
    riskType: 'pest_susceptibility',
    riskLabelBn: 'সাদা মাছি ও পাতার মোজাইক ভাইরাস',
    riskLabelEn: 'Whitefly Vector & Mosaic Risk',
    severityLevel: 'medium',
    ndviAverage: 0.72,
    ndmiAverage: 0.24,
    advisorySummaryBn: 'মরিচের জমিতে সাদা মাছির প্রাদুর্ভাব নজরদারি করুন। হলুদ আঠালো ফাঁদ প্রতি বিঘায় ৭-৮টি স্থাপন করুন।',
    advisorySummaryEn: 'Whitefly vectors transmission of chili leaf curl virus. Install 7-8 yellow sticky cards per bigha.',
    recommendedActionBn: 'হলুদ আঠালো ফাঁদ ও সাবান পানি স্প্রে করুন।',
    recommendedActionEn: 'Install yellow sticky traps and spray potassium soap.'
  }
];
