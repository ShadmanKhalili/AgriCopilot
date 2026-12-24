/**
 * Curated Bangladesh crop-disease reference.
 *
 * WHY THIS EXISTS
 * ---------------
 * The strongest measured result in plant-disease prompting is that the gap
 * is knowledge and structure, not model size: GPT-4o zero-shot scored 45.9%
 * on leaf-disease identification and 88.9% once it was given a disease
 * description database plus scoring rules — and removing just the scoring
 * rules dropped it back to 51.8%. A second study found that adding symptom
 * knowledge alone lifted accuracy by 16.2 percentage points.
 *
 * So this file is the "disease description database" for the crops the app
 * supports in Bangladesh. It is deliberately short and specific per crop:
 * a trimmed reference is more useful to the model than the full catalogue,
 * and it keeps the prompt small enough that context caching is not worth the
 * extra API surface (a per-crop entry is roughly 2,000 tokens, which is
 * about $0.0006 at Gemini 3.5 Flash-Lite input pricing).
 *
 * SAFETY RULES BAKED IN
 * ---------------------
 * - The banned and restricted list (Paraquat, Endosulfan, Monocrotophos,
 *   Dichlorvos, Phosphamidon, Carbofuran) appears nowhere in this file. The
 *   compounds that are named have NOT been checked against the DAE register,
 *   and no agronomist has signed this file off yet: never call it verified.
 * - An insect killer is never given for a fungus or a bacterium
 *   (diseaseKb.test.ts checks this).
 * - Every entry ends with "the waiting days are on the label" and "consult the local SAAO" instruction,
 *   because a photo diagnosis cannot establish a safe spray interval.
 * - "Look-alike" is on every entry. Telling the model what a disease
 *   resembles is what makes the differential diagnosis real rather than
 *   decorative.
 */

export interface KbDisease {
  /** English disease name. */
  disease: string;
  /** Bangla disease name. */
  diseaseBn: string;
  /** Other Bangla spellings and names, for matching only. */
  alsoBn?: string[];
  /** Causal organism. */
  pathogen: string;
  /** English symptoms as seen on the plant. */
  symptomsEn: string;
  /** Bangla symptoms. */
  symptomsBn: string;
  /** What this is commonly mistaken for, and the thing that separates them. */
  lookAlike: string;
  /** Short management note. */
  managementEn: string;
  /** Bangla management note. */
  managementBn: string;
  /** Low | Medium | High */
  severity: 'Low' | 'Medium' | 'High';
}

export interface CropKnowledge {
  diseases: KbDisease[];
}

const SAAO_EN =
  'Never state a dose or a number of waiting days: say both are on the product label, and to confirm with the local DAE Sub-Assistant Agriculture Officer (SAAO) before spraying.';
const SAAO_BN =
  'মাত্রা বা ফসল তোলার আগে অপেক্ষার দিনের সংখ্যা বলবেন না: দুটোই ওষুধের লেবেলে লেখা থাকে, সেটাই বলুন। স্প্রে করার আগে স্থানীয় উপ-সহকারী কৃষি কর্মকর্তা (SAAO) এর পরামর্শ নিন।';

/**
 * Keyed by the English crop names used in `translations.en.crops`, because
 * that is what the diagnosis prompt sends to the model.
 */
export const CROP_KNOWLEDGE: Record<string, CropKnowledge> = {
  Paddy: {
    diseases: [
      {
        disease: 'Bacterial leaf blight',
        diseaseBn: 'ব্যাকটেরিয়াজনিত পাতা পোড়া',
        alsoBn: ['ব্যাকটেরিয়া পাতা পোড়া', 'ব্যাকটেরিয়াজনিত পোড়া'],
        pathogen: 'Xanthomonas oryzae pv. oryzae',
        symptomsEn:
          'Wavy yellow-white lesions starting at the leaf tip and running down the margin; lesions have a grey-green centre and the blade may later dry and roll.',
        symptomsBn:
          'পাতার ডগা থেকে শুরু হয়ে কিনারা ধরে ঢেউখেলানো হলুদ-সাদা দাগ নিচের দিকে নামে; মাঝখানে ধূসর-সবুজ হয়, পরে পাতা শুকিয়ে গুটিয়ে যায়।',
        lookAlike:
          'Rice blast has spindle-shaped brown spots with grey centres and NO yellow halo; bacterial blight is always wavy with a yellow-white margin. Herbicide damage is uniformly distributed, not tip-first.',
        managementEn:
          'Use certified seed, stop top-dressing nitrogen (urea) while it is spreading, and drain the field for a few days. Insect killers and fungus killers do not cure this bacterial disease; ask the agriculture officer before spraying anything.',
        managementBn:
          'প্রত্যয়িত বীজ ব্যবহার করুন, রোগ ছড়ানোর সময় ইউরিয়া উপরি প্রয়োগ বন্ধ রাখুন এবং কয়েক দিনের জন্য জমির পানি বের করে দিন। এটি ব্যাকটেরিয়ার রোগ, পোকা বা ছত্রাক মারার ওষুধে সারে না; কিছু স্প্রে করার আগে কৃষি কর্মকর্তাকে জিজ্ঞেস করুন।',
        severity: 'High',
      },
      {
        disease: 'Rice blast',
        diseaseBn: 'ধানের ব্লাস্ট',
        pathogen: 'Magnaporthe oryzae',
        symptomsEn:
          'Spindle-shaped lesions with grey-brown centres and darker margins; at the neck of the panicle it causes neck blast, giving empty or partly filled grains.',
        symptomsBn:
          'মাকু বা চোখের মতো দাগ, মাঝখানে ধূসর-বাদামি এবং কিনারা গাঢ়; শীষের গোড়ায় আক্রমণ হলে শীষ ভেঙে পড়ে এবং ধান চিটা বা আধা-ভরা হয়।',
        lookAlike:
          'Brown spot (Bipolaris) has round, sesame-seed sized brown spots evenly scattered over the whole leaf, not spindle-shaped ones from the tip.',
        managementEn:
          'Split nitrogen into three doses, do not let the field dry out, avoid dense planting, and spray a registered tricyclazole or azoxystrobin product.',
        managementBn:
          'ইউরিয়া তিন ভাগে দিন, জমি শুকাতে দেবেন না, ঘন করে রোপণ করবেন না এবং রেজিস্টার্ড ট্রাইসাইক্লোজল বা অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'High',
      },
      {
        disease: 'Sheath blight',
        diseaseBn: 'খোলপোড়া',
        alsoBn: ['খোল পোড়া', 'শিথ ব্লাইট'],
        pathogen: 'Rhizoctonia solani',
        symptomsEn:
          'Oval, water-soaked greenish-grey lesions on the sheath near the water line that turn straw-brown with a white mycelial mat and brown "sheath blight" lesions on the leaf.',
        symptomsBn:
          'পানির কাছাকাছি পাতার খোলে সবুজাভ-ধূসর ভেজা ডিম্বাকার দাগ, পরে খড়ের মতো বাদামি হয়; সাদা ছত্রাকের আঁশ ও পাতায় বাদামি দাগ দেখা যায়।',
        lookAlike:
          'Sheath blight lesions are oval with irregular brown borders on the SHEATH; bacterial blight is always wavy and yellow-white on the leaf blade.',
        managementEn:
          'Reduce seeding density, avoid continuous flooding, and apply a registered validamycin or hexaconazole foliar spray at the booting stage.',
        managementBn:
          'ঘন করে রোপণ করবেন না, জমিতে সব সময় পানি জমিয়ে রাখবেন না এবং থোড় আসার সময় রেজিস্টার্ড ভ্যালিডামাইসিন বা হেক্সাকোনাজল স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Brown spot',
        diseaseBn: 'বাদামি দাগ রোগ',
        pathogen: 'Bipolaris oryzae',
        symptomsEn:
          'Round to oval dark brown spots, sesame-seed sized, scattered over the leaf; grains can also carry dark spots and stay light.',
        symptomsBn:
          'পাতায় তিলের দানার মতো ছোট গোল বাদামি দাগ ছড়িয়ে থাকে; ধানের গায়েও কালচে দাগ হয় এবং দানা হালকা হয়।',
        lookAlike:
          'Brown spot is round and evenly scattered; blast is spindle-shaped and starts from the tip. Brown spot on a potassium-deficient plant is easily confused with deficiency — check the whole field.',
        managementEn:
          'Apply a balanced potash fertiliser, drain standing water, and spray a registered propiconazole or Mancozeb product.',
        managementBn:
          'সুষম পটাশ সার দিন, জমে থাকা পানি বের করে দিন এবং রেজিস্টার্ড প্রপিকোনাজল বা ম্যাঙ্কোজেব স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Tomato: {
    diseases: [
      {
        disease: 'Early blight',
        diseaseBn: 'আগাম ধসা',
        alsoBn: ['আগাম ধ্বসা', 'আর্লি ব্লাইট'],
        pathogen: 'Alternaria solani',
        symptomsEn:
          'Dark brown circular spots with concentric rings (target board pattern) on the older lower leaves first, surrounded by a yellow halo; stems and fruit near the soil can darken.',
        symptomsBn:
          'নিচের পুরোনো পাতায় প্রথমে গাঢ় বাদামি গোলাকার দাগ, ভেতরে বৃত্তাকার রেখা (টার্গেট বোর্ডের মতো) এবং চারপাশে হলুদ আভা; ডগা ও ফলে কালচে দাগ হতে পারে।',
        lookAlike:
          'Septoria leaf spot has many SMALL spots with dark borders and black dots in the centre, and no target rings. Late blight has large, greasy, water-soaked patches that spread fast in wet weather.',
        managementEn:
          'Remove and bury infected lower leaves, mulch to stop soil splash, stake plants, and spray a registered Mancozeb or azoxystrobin product at the first lesion.',
        managementBn:
          'আক্রান্ত নিচের পাতা ছিঁড়ে মাটিতে পুঁতে ফেলুন, গোড়ায় মালচ দিন, গাছে খুঁটি দিন এবং প্রথম দাগ দেখামাত্র রেজিস্টার্ড ম্যাঙ্কোজেব বা অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Late blight',
        diseaseBn: 'নাবি ধসা (মড়ক)',
        alsoBn: ['নাবি ধসা', 'নাবি ধ্বসা', 'লেট ব্লাইট'],
        pathogen: 'Phytophthora infestans',
        symptomsEn:
          'Large, irregular, water-soaked greasy patches on leaves that turn brown-black, often with a pale green border and white downy growth underneath in humid mornings; fruit gets firm brown greasy lesions.',
        symptomsBn:
          'পাতায় বড় এলোমেলো ভেজা তেলতেলে দাগ, বাদামি-কালো হয়ে যায় এবং স্যাঁতসেঁতে সকালে নিচে সাদা তুলার মতো ছত্রাক দেখা যায়; ফলে শক্ত বাদামি দাগ হয়।',
        lookAlike:
          'Late blight spreads from the leaf edge and top down within days and is greasy; early blight is dry, round and target-ringed, and starts on the OLD leaves. Speed of spread decides it.',
        managementEn:
          'This is an emergency: remove infected plants and fruit, stop overhead irrigation, improve airflow, and spray a registered metalaxyl + Mancozeb mix immediately.',
        managementBn:
          'এটি জরুরি: আক্রান্ত গাছ ও ফল সরিয়ে ফেলুন, উপর থেকে পানি দেওয়া বন্ধ করুন, বাতাস চলাচল বাড়ান এবং সঙ্গে সঙ্গে রেজিস্টার্ড মেটালাক্সিল + ম্যাঙ্কোজেব মিশ্রণ স্প্রে করুন।',
        severity: 'High',
      },
      {
        disease: 'Tomato leaf curl',
        diseaseBn: 'পাতা কোঁকড়ানো',
        alsoBn: ['পাতা কুঁকড়ানো', 'লিফ কার্ল'],
        pathogen: 'Begomovirus (whitefly transmitted)',
        symptomsEn:
          'Leaves curl upwards, become small, leathery and yellow between the veins; the plant is stunted and yields very little.',
        symptomsBn:
          'পাতা উপরের দিকে কুঁকড়ে যায়, ছোট ও শক্ত হয়, শিরার মাঝে হলুদ হয়; গাছ বাড়ে না ও ফলন খুব কম হয়।',
        lookAlike:
          'Physiological leaf roll (a variety problem) rolls the leaves but keeps them green and normal size and does not stunt the plant. Herbicide drift causes cupping with twisted stems.',
        managementEn:
          'Keep whitefly down with yellow sticky traps and neem-based spray, pull out infected plants early, and use a resistant variety.',
        managementBn:
          'সাদা মাছি নিয়ন্ত্রণে হলুদ ফাঁদ ও নিম-ভিত্তিক স্প্রে ব্যবহার করুন, আক্রান্ত গাছ দ্রুত সরান এবং রোগ প্রতিরোধী জাত ব্যবহার করুন।',
        severity: 'High',
      },
      {
        disease: 'Bacterial wilt',
        diseaseBn: 'ব্যাকটেরিয়াজনিত ঢলে পড়া',
        alsoBn: ['ব্যাকটেরিয়াল উইল্ট', 'ব্যাকটেরিয়া জনিত ঢলে পড়া'],
        pathogen: 'Ralstonia solanacearum',
        symptomsEn:
          'Sudden wilting of the whole plant while the leaves are still green, with darkened greasy stems; cutting the stem and floating it in clear water shows milky bacterial ooze.',
        symptomsBn:
          'পাতা সবুজ থাকতেই গাছ হঠাৎ ঢলে পড়ে; কাণ্ড কেটে পরিষ্কার পানিতে ধরলে দুধের মতো রস বের হয়।',
        lookAlike:
          'Fungal wilt (Fusarium/Verticillium) also wilts the plant, but the stem does NOT ooze and the cut stem does not produce the bacterial stream.',
        managementEn:
          'There is no cure: remove and destroy the plant, do not compost it, rotate away from solanaceous crops, and solarise the seed bed.',
        managementBn:
          'এর কোনো চিকিৎসা নেই: গাছটি তুলে ধ্বংস করুন, কম্পোস্ট করবেন না, একই জমিতে পরপর বেগুন, টমেটো, মরিচ বা আলু করবেন না এবং পলিথিন ঢেকে রোদের তাপে বীজতলা শোধন করুন।',
        severity: 'High',
      },
    ],
  },

  Brinjal: {
    diseases: [
      {
        disease: 'Phomopsis blight and fruit rot',
        diseaseBn: 'ফল পচা রোগ',
        pathogen: 'Phomopsis vexans',
        symptomsEn:
          'Circular grey-brown sunken spots on fruit that later turn black and shrivel; leaves carry pale spots with dark centres.',
        symptomsBn:
          'ফলে গোল ধূসর-বাদামি বসে যাওয়া দাগ, পরে কালো হয়ে ফল শুকিয়ে যায়; পাতায় হালকা দাগের মাঝে গাঢ় দাগ থাকে।',
        lookAlike:
          'Little leaf symptoms appear on new growth, not on the fruit. Bacterial soft rot makes the fruit collapse into a wet, foul-smelling mass.',
        managementEn:
          'Remove infected fruit, seed treatment with a registered fungicide, avoid wetting the foliage, and spray a registered carbendazim or azoxystrobin.',
        managementBn:
          'আক্রান্ত ফল সরান, রেজিস্টার্ড ছত্রাকনাশক দিয়ে বীজ শোধন করুন, পাতায় পানি দেওয়া এড়িয়ে চলুন এবং কার্বেন্ডাজিম বা অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Little leaf',
        diseaseBn: 'ক্ষুদে পাতা রোগ',
        pathogen: 'Phytoplasma (leafhopper transmitted)',
        symptomsEn:
          'Very small, narrow, yellowish leaves on a bushy plant; internodes stay short so the plant looks like a small rosette.',
        symptomsBn:
          'গাছের পাতা খুব ছোট, সরু ও হলদে হয়ে যায়; ডালের গিঁট কাছাকাছি হয়ে গাছ ঝোপালো দেখায়।',
        lookAlike:
          'Herbicide damage and zinc deficiency also shrink leaves, but they do not produce the narrow, uniformly yellow, rosette-like plant this does.',
        managementEn:
          'No cure once infected. Pull out infected plants early, keep leafhoppers down, and plant healthy seedlings.',
        managementBn:
          'আক্রান্ত হলে নিরাময় নেই। আক্রান্ত গাছ দ্রুত তুলে ফেলুন, পাতাফড়িং দমন করুন এবং সুস্থ চারা লাগান।',
        severity: 'High',
      },
      {
        disease: 'Shoot and fruit borer',
        diseaseBn: 'ডগা ও ফল ছিদ্রকারী পোকা',
        pathogen: 'Leucinodes orbonalis',
        symptomsEn:
          'Larvae bore into shoots, making the tips wilt, and into fruit, leaving round holes with frass.',
        symptomsBn:
          'কীড়া কচি ডগায় ঢোকে, ডগা ঢলে পড়ে; ফলে ঢুকে গোল ছিদ্র করে এবং ছিদ্রে পোকার মল দেখা যায়।',
        lookAlike:
          'Fruit fly damage gives small puncture wounds with rotting around them, not a clean bore hole with frass.',
        managementEn:
          'Remove and destroy bored fruit, use pheromone traps, and spray a registered Cartap or Chlorantraniliprole product when the threshold is crossed.',
        managementBn:
          'আক্রান্ত ডগা ও ছিদ্রযুক্ত ফল সরিয়ে ধ্বংস করুন, ফেরোমন ফাঁদ ব্যবহার করুন এবং আক্রমণ বেশি হলে রেজিস্টার্ড কার্টাপ বা ক্লোরান্ট্রানিলিপ্রল স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Chili: {
    diseases: [
      {
        disease: 'Anthracnose / die-back',
        diseaseBn: 'অ্যানথ্রাকনোজ',
        pathogen: 'Colletotrichum spp.',
        symptomsEn:
          'Sunken, circular, dark brown to black spots on ripening fruit, often with concentric rings of pink spores; twig die-back from the tip.',
        symptomsBn:
          'পাকা ফলে গোলাকার গর্তে বসানো গাঢ় বাদামি থেকে কালো দাগ, ডগা মরে যাওয়া (ডাই-ব্যাক) দেখা যায়।',
        lookAlike:
          'Bacterial spot gives small raised corky spots on the fruit, not sunken ones. Sunscald makes a pale patch on the sun-facing side.',
        managementEn:
          'Pick healthy seed, remove infected twigs and fruit, avoid overhead watering, and spray a registered carbendazim (a fungus killer). Insect killers do not work on it.',
        managementBn:
          'সুস্থ বীজ ব্যবহার করুন, আক্রান্ত ডগা ও ফল সরান, উপর থেকে পানি দেওয়া এড়িয়ে চলুন এবং রেজিস্টার্ড কার্বেন্ডাজিম (ছত্রাকনাশক) স্প্রে করুন। পোকা মারার ওষুধে এই রোগ সারে না।',
        severity: 'Medium',
      },
      {
        disease: 'Bacterial wilt',
        diseaseBn: 'ব্যাকটেরিয়াজনিত ঢলে পড়া',
        alsoBn: ['ব্যাকটেরিয়াল উইল্ট', 'ব্যাকটেরিয়া জনিত ঢলে পড়া'],
        pathogen: 'Ralstonia solanacearum',
        symptomsEn:
          'Sudden wilt of the whole plant with leaves still green; the cut stem shows milky ooze in clear water.',
        symptomsBn:
          'পাতা সবুজ থাকতেই গাছ হঠাৎ ঢলে পড়ে; কাণ্ড কেটে পরিষ্কার পানিতে ধরলে দুধের মতো রস বের হয়।',
        lookAlike:
          'Phytoplasma wilt also wilts the plant but the stem does not ooze, and the leaves usually yellow before they droop.',
        managementEn:
          'No chemical cure. Remove the plant with its roots, do not plant susceptible crops there again, and rotate for at least three seasons.',
        managementBn:
          'কোনো রাসায়নিক চিকিৎসা নেই। গাছটি শিকড়সহ তুলে ফেলুন, এখানে আবার ঝুঁকিপূর্ণ ফসল লাগাবেন না এবং অন্তত তিন বছর সেখানে অন্য ফসল চাষ করুন।',
        severity: 'High',
      },
      {
        disease: 'Leaf curl (whitefly)',
        diseaseBn: 'পাতা কোঁকড়ানো',
        alsoBn: ['পাতা কুঁকড়ানো', 'লিফ কার্ল'],
        pathogen: 'Begomovirus',
        symptomsEn:
          'Upward curling, smaller leaves, yellowing between the veins and a stunted bushy plant; sometimes a severe yield loss without any visible spots.',
        symptomsBn:
          'পাতা উপরের দিকে কুঁকড়ে যায়, ছোট হয়, শিরার মাঝে হলুদ হয় এবং গাছ খাটো ও ঝোপালো হয়ে থাকে।',
        lookAlike:
          'Broad mite damage also curls new leaves but the leaves stay small and hard rather than yellow, and mites are visible with a hand lens.',
        managementEn:
          'Use a resistant variety, control whitefly with sticky traps and neem spray, and rogue out infected plants early.',
        managementBn:
          'রোগ প্রতিরোধী জাত ব্যবহার করুন, সাদা মাছি নিয়ন্ত্রণে ফাঁদ ও নিম স্প্রে দিন এবং আক্রান্ত গাছ দ্রুত সরান।',
        severity: 'High',
      },
    ],
  },

  Potato: {
    diseases: [
      {
        disease: 'Early blight',
        diseaseBn: 'আগাম ধসা',
        alsoBn: ['আগাম ধ্বসা', 'আর্লি ব্লাইট'],
        pathogen: 'Alternaria solani',
        symptomsEn:
          'Dark brown spots with concentric rings on the older leaves, starting from the lowest leaves and moving up; the crop defoliates early.',
        symptomsBn:
          'নিচের পুরোনো পাতায় বৃত্তাকার রেখাযুক্ত গাঢ় বাদামি দাগ, ধীরে ধীরে উপরে ওঠে; গাছ আগেই পাতা হারায়।',
        lookAlike:
          'Late blight lesions are large, greasy, water-soaked and spread in a few days; early blight is dry with clear target rings.',
        managementEn:
          'Remove volunteer plants, rotate for three years, avoid excess nitrogen, and spray a registered Mancozeb or chlorothalonil.',
        managementBn:
          'অবশিষ্ট গাছ সরান, তিন বছর অন্য ফসল চাষ করুন, অতিরিক্ত নাইট্রোজেন এড়িয়ে চলুন এবং রেজিস্টার্ড ম্যাঙ্কোজেব বা ক্লোরোথালোনিল স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Late blight',
        diseaseBn: 'নাবি ধসা (মড়ক)',
        alsoBn: ['নাবি ধসা', 'নাবি ধ্বসা', 'লেট ব্লাইট'],
        pathogen: 'Phytophthora infestans',
        symptomsEn:
          'Water-soaked dark patches on leaves and stems that expand rapidly in cool wet weather, with a white mouldy edge on the underside.',
        symptomsBn:
          'শীতল ও ভেজা আবহাওয়ায় পাতা ও ডগায় ভেজা গাঢ় দাগ দ্রুত ছড়ায় এবং নিচের দিকে সাদা ছত্রাক দেখা যায়।',
        lookAlike:
          'This is the fastest-moving potato disease — if it doubles in area within two days, treat it as late blight regardless of the lesion shape.',
        managementEn:
          'Act immediately: destroy infected plants, stop overhead irrigation, and spray a registered cymoxanil + Mancozeb mix.',
        managementBn:
          'সঙ্গে সঙ্গে ব্যবস্থা নিন: আক্রান্ত গাছ ধ্বংস করুন, উপর থেকে পানি দেওয়া বন্ধ করুন এবং রেজিস্টার্ড সাইমোক্সানিল + ম্যাঙ্কোজেব মিশ্রণ স্প্রে করুন।',
        severity: 'High',
      },
      {
        disease: 'Bacterial wilt',
        diseaseBn: 'ব্যাকটেরিয়াজনিত ঢলে পড়া',
        alsoBn: ['ব্যাকটেরিয়াল উইল্ট', 'ব্যাকটেরিয়া জনিত ঢলে পড়া'],
        pathogen: 'Ralstonia solanacearum',
        symptomsEn:
          'Sudden wilting of one or all stems with the leaves still green; cutting the stem and floating it shows a milky stream from the vascular ring.',
        symptomsBn:
          'পাতা সবুজ থাকতেই এক বা সব ডগা হঠাৎ ঢলে পড়ে; কাণ্ড কেটে পানিতে ধরলে দুধের মতো রস বের হয়।',
        lookAlike:
          'Black scurf affects the tuber skin and stems but does not cause sudden green wilting.',
        managementEn:
          'No cure. Remove the plants, do not save the seed tubers, plant certified disease-free seed, and rotate out of solanaceous crops.',
        managementBn:
          'নিরাময় নেই। গাছ সরান, এই জমির আলু বীজ হিসেবে রাখবেন না, প্রত্যয়িত রোগমুক্ত বীজ ব্যবহার করুন এবং একই জমিতে পরপর আলু, টমেটো, বেগুন বা মরিচ করবেন না।',
        severity: 'High',
      },
    ],
  },

  Onion: {
    diseases: [
      {
        disease: 'Purple blotch',
        diseaseBn: 'বেগুনি দাগ রোগ',
        pathogen: 'Alternaria porri',
        symptomsEn:
          'Small white sunken spots that enlarge into brown-purple zonate lesions on the leaves, which then die back from the tip.',
        symptomsBn:
          'পাতায় ছোট সাদা গর্তযুক্ত দাগ ধীরে ধীরে বেগুনি-বাদামি বলয়াকার দাগে পরিণত হয় এবং পাতা ডগা থেকে শুকিয়ে মরে যায়।',
        lookAlike:
          'Downy mildew gives a fuzzy violet-grey growth on the leaf underside with yellow streaks above; purple blotch lesions are dry with concentric rings.',
        managementEn:
          'Rotate out of onion, use clean seed, avoid heavy nitrogen, and spray a registered Mancozeb or chlorothalonil.',
        managementBn:
          'একই জমিতে পরপর পেঁয়াজ করবেন না, পরিষ্কার বীজ ব্যবহার করুন, ভারী নাইট্রোজেন এড়িয়ে চলুন এবং রেজিস্টার্ড ম্যাঙ্কোজেব বা ক্লোরোথালোনিল স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Downy mildew',
        diseaseBn: 'ডাউনি মিলডিউ',
        pathogen: 'Peronospora destructor',
        symptomsEn:
          'Pale yellow streaks on the leaf that later turn violet-grey and fuzzy on the underside; the leaf flattens and dies.',
        symptomsBn:
          'পাতায় হলদে লম্বা দাগ, পরে তার উপর বেগুনি-ধূসর লোমের মতো ছত্রাক হয়; পাতা নেতিয়ে মরে যায়।',
        lookAlike:
          'Purple blotch lesions are dry and zonate; downy mildew always has the fuzzy violet growth on the underside in humid weather.',
        managementEn:
          'Use a resistant or treated seed, keep the field dry, and spray a registered metalaxyl + Mancozeb mix early.',
        managementBn:
          'প্রতিরোধী বা প্রক্রিয়াকৃত বীজ ব্যবহার করুন, জমি শুকনো রাখুন এবং আগেই রেজিস্টার্ড মেটালাক্সিল + ম্যাঙ্কোজেব স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Watermelon: {
    diseases: [
      {
        disease: 'Fusarium wilt',
        diseaseBn: 'ফিউজারিয়াম ঢলে পড়া',
        pathogen: 'Fusarium oxysporum f. sp. niveum',
        symptomsEn:
          'Vine growth slows, leaves wilt during the heat of the day and recover at night, then the whole vine dies; brown streaks run up the stem.',
        symptomsBn:
          'লতা ধীরে বাড়ে, দুপুরের গরমে পাতা ঢলে পড়ে এবং রাতে আবার সতেজ হয়, পরে লতা মরে যায়; কাণ্ডে বাদামি রেখা দেখা যায়।',
        lookAlike:
          'Bacterial wilt shows a milky ooze from the cut stem; fusarium wilt does not.',
        managementEn:
          'Plant on well-drained soil, use a resistant variety, rotate for three years, and treat seed with a registered fungicide.',
        managementBn:
          'ভালো নিষ্কাশনযোগ্য মাটিতে লাগান, রোগ প্রতিরোধী জাত ব্যবহার করুন, তিন বছর অন্য ফসল চাষ করুন এবং রেজিস্টার্ড ছত্রাকনাশক দিয়ে বীজ শোধন করুন।',
        severity: 'High',
      },
      {
        disease: 'Anthracnose',
        diseaseBn: 'অ্যানথ্রাকনোজ',
        pathogen: 'Colletotrichum orbiculare',
        symptomsEn:
          'Round brown-black spots on leaves and water-soaked dark lesions on the fruit rind that turn pinkish in the field.',
        symptomsBn:
          'পাতায় গোলাকার বাদামি-কালো দাগ এবং ফলের খোসায় ভেজা গাঢ় দাগ যা পাকার সময় গোলাপি হয়।',
        lookAlike:
          'Bacterial fruit blotch causes a narrow dark line on the rind and a whitish bacterial ooze on the fruit surface.',
        managementEn:
          'Rotate, remove crop residues, use a resistant variety, and spray a registered carbendazim or azoxystrobin.',
        managementBn:
          'পালা করে অন্য ফসল চাষ করুন, আগের ফসলের অবশিষ্ট সরান, রোগ প্রতিরোধী জাত ব্যবহার করুন এবং রেজিস্টার্ড কার্বেন্ডাজিম বা অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Cucumber: {
    diseases: [
      {
        disease: 'Downy mildew',
        diseaseBn: 'ডাউনি মিলডিউ',
        pathogen: 'Pseudoperonospora cubensis',
        symptomsEn:
          'Angular yellow patches bounded by the leaf veins, with grey-purple fuzz on the underside; the leaf dries and dies.',
        symptomsBn:
          'পাতার শিরা দিয়ে সীমান্তবদ্ধ হলুদ দাগ এবং নিচে ধূসর-বেগুনি লোম; পাতা শুকিয়ে মরে যায়।',
        lookAlike:
          'Powdery mildew is a white powdery coat on the UPPER surface and is not angular or vein-bounded.',
        managementEn:
          'Use a resistant variety, keep leaves dry, remove infected leaves, and spray a registered metalaxyl + Mancozeb mix early.',
        managementBn:
          'রোগ প্রতিরোধী জাত ব্যবহার করুন, পাতা শুকনো রাখুন, আক্রান্ত পাতা সরান এবং আগেই রেজিস্টার্ড মেটালাক্সিল + ম্যাঙ্কোজেব স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Bacterial wilt',
        diseaseBn: 'ব্যাকটেরিয়াজনিত ঢলে পড়া',
        alsoBn: ['ব্যাকটেরিয়াল উইল্ট', 'ব্যাকটেরিয়া জনিত ঢলে পড়া'],
        pathogen: 'Ralstonia solanacearum',
        symptomsEn:
          'The vine wilts suddenly and dies while the leaves are still green; a milky stream runs from the cut stem.',
        symptomsBn:
          'পাতা সবুজ থাকতেই লতা হঠাৎ ঢলে পড়ে মরে যায়; কাটা ডগা থেকে দুধের মতো রস বের হয়।',
        lookAlike:
          'Fusarium wilt wilts more gradually and shows vascular browning instead of milky ooze.',
        managementEn:
          'No cure. Remove the vine, avoid saving seed, disinfect stakes and tools, and rotate for at least three years.',
        managementBn:
          'নিরাময় নেই। লতা সরান, বীজ সংরক্ষণ করবেন না, খুঁটি ও যন্ত্র জীবাণুমুক্ত করুন এবং অন্তত তিন বছর সেখানে অন্য ফসল চাষ করুন।',
        severity: 'High',
      },
    ],
  },

  Maize: {
    diseases: [
      {
        disease: 'Turcicum leaf blight',
        diseaseBn: 'পাতা ঝলসানো (টারসিকাম)',
        pathogen: 'Exserohilum turcicum',
        symptomsEn:
          'Long cigar-shaped grey-green lesions running along the leaf, which dry and tear, giving a ragged appearance.',
        symptomsBn:
          'পাতার লম্বালম্বি চুরুট আকৃতির ধূসর-সবুজ বড় দাগ, পরে শুকিয়ে ছিঁড়ে যায়।',
        lookAlike:
          'Maydis leaf blight has much smaller, tan lesions held between the leaf veins; turcicum lesions are long, grey-green and cigar-shaped.',
        managementEn:
          'Rotate, use a resistant hybrid, and spray a registered azoxystrobin if it appears early.',
        managementBn:
          'পালা করে অন্য ফসল চাষ করুন, রোগ প্রতিরোধী হাইব্রিড ব্যবহার করুন এবং শুরুতে দেখা দিলে রেজিস্টার্ড অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Maydis leaf blight',
        diseaseBn: 'পাতা ঝলসানো (মেডিস)',
        pathogen: 'Bipolaris maydis',
        symptomsEn:
          'Small tan lesions with darker borders, held between the leaf veins so the sides look straight; many join and the leaf dries.',
        symptomsBn:
          'পাতার শিরার মাঝে ছোট ছোট তামাটে দাগ, কিনারা গাঢ়; অনেক দাগ মিলে গেলে পাতা শুকিয়ে যায়।',
        lookAlike:
          'Rust shows small raised cinnamon-brown pustules that rub off, rather than flat lesions.',
        managementEn:
          'Use a resistant hybrid, avoid dense planting, and spray a registered Mancozeb or azoxystrobin.',
        managementBn:
          'রোগ প্রতিরোধী হাইব্রিড ব্যবহার করুন, ঘন বপন এড়িয়ে চলুন এবং রেজিস্টার্ড ম্যাঙ্কোজেব বা অ্যাজক্সিস্ট্রোবিন স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Wheat: {
    diseases: [
      {
        disease: 'Wheat blast',
        diseaseBn: 'গমের ব্লাস্ট',
        pathogen: 'Magnaporthe oryzae (Triticum type)',
        symptomsEn:
          'The spike turns white from a dark point upwards while the leaves are still green, with empty or shrivelled grain; leaves can carry eye-shaped spots with grey centres.',
        symptomsBn:
          'পাতা সবুজ থাকতেই শীষের একটি কালচে জায়গা থেকে উপরের অংশ সাদা হয়ে যায়, দানা চিটা বা কুঁচকানো হয়; পাতায় চোখের মতো দাগ হতে পারে, মাঝখানে ধূসর।',
        lookAlike:
          'Loose smut turns the grain into black powder, blast does not. Leaf rust gives orange-brown powdery pustules that rub off. Fusarium head blight shows pink or orange mould on the spike.',
        managementEn:
          'Use a blast-resistant variety and healthy seed, and ask the agriculture officer about a preventive registered fungicide around heading, before any rain. Spraying after the spike has turned white does not bring the grain back.',
        managementBn:
          'ব্লাস্ট প্রতিরোধী জাত ও সুস্থ বীজ ব্যবহার করুন। শীষ বের হওয়ার সময়, বৃষ্টির আগে, আগাম ছত্রাকনাশক লাগবে কি না কৃষি কর্মকর্তাকে জিজ্ঞেস করুন। শীষ সাদা হয়ে গেলে স্প্রে করে দানা ফেরানো যায় না।',
        severity: 'High',
      },
      {
        disease: 'Rust',
        diseaseBn: 'মরিচা রোগ',
        alsoBn: ['রাস্ট', 'পাতার মরিচা'],
        pathogen: 'Puccinia spp.',
        symptomsEn:
          'Orange, yellow or brown pustules in stripes or scattered over the leaf, which rub off leaving brown marks.',
        symptomsBn:
          'পাতায় কমলা, হলুদ বা বাদামি গুঁড়ো ভরা ফোসকা; হাতে ঘষলে গুঁড়ো উঠে আসে এবং বাদামি দাগ থেকে যায়।',
        lookAlike:
          'Blast and leaf scab do not produce raised pustules; rust pustules rub off onto the palm.',
        managementEn:
          'Sow early, use resistant varieties, and spray a registered propiconazole or tebuconazole when pustules appear.',
        managementBn:
          'সময়মতো আগাম বপন করুন, রোগ প্রতিরোধী জাত ব্যবহার করুন এবং ফোসকা দেখামাত্র রেজিস্টার্ড প্রপিকোনাজল বা টেবুকোনাজল স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Mustard: {
    diseases: [
      {
        disease: 'White rust',
        diseaseBn: 'সাদা মরিচা',
        alsoBn: ['সাদা রাস্ট'],
        pathogen: 'Albugo candida',
        symptomsEn:
          'Chalky white raised pustules on the underside of leaves, which bulge on the upper side; the leaves distort and the plant stays stunted.',
        symptomsBn:
          'পাতার নিচে চকের মতো সাদা ফোসকা, উপরের দিকে ফোলা; পাতা বিকৃত হয় এবং গাছ খাটো থাকে।',
        lookAlike:
          'White wax left by insects sits on the surface and wipes off, while white rust pustules are embedded in the leaf.',
        managementEn:
          'Rotate, use resistant seed, and spray a registered Mancozeb or metalaxyl mix.',
        managementBn:
          'পালা করে অন্য ফসল চাষ করুন, প্রতিরোধী বীজ ব্যবহার করুন এবং রেজিস্টার্ড ম্যাঙ্কোজেব বা মেটালাক্সিল মিশ্রণ স্প্রে করুন।',
        severity: 'Medium',
      },
      {
        disease: 'Alternaria blight',
        diseaseBn: 'অল্টারনারিয়া পাতা ঝলসানো',
        alsoBn: ['অল্টারনারিয়া লিফ ব্লাইট', 'অল্টারনারিয়া ব্লাইট'],
        pathogen: 'Alternaria brassicae',
        symptomsEn:
          'Round brown spots with concentric rings on the older leaves, which tear and drop out, giving a shot-hole look.',
        symptomsBn:
          'পুরোনো পাতায় বৃত্তাকার রেখাযুক্ত বাদামি দাগ, পরে ছিঁড়ে গর্তের মতো হয়ে যায়।',
        lookAlike:
          'White rust gives white pustules on the underside; alternaria gives brown target-ringed spots on the upper surface.',
        managementEn:
          'Rotate, remove residues, and spray a registered Mancozeb or chlorothalonil.',
        managementBn:
          'পালা করে অন্য ফসল চাষ করুন, আগের ফসলের অবশিষ্ট সরান এবং রেজিস্টার্ড ম্যাঙ্কোজেব বা ক্লোরোথালোনিল স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  Pulse: {
    diseases: [
      {
        disease: 'Fusarium wilt',
        diseaseBn: 'ফিউজারিয়াম ঢলে পড়া',
        pathogen: 'Fusarium oxysporum',
        symptomsEn:
          'Individual plants wilt and die in patches while the rest of the field stays healthy; the stem shows dark vascular streaking near the base.',
        symptomsBn:
          'জমির এখানে-সেখানে কিছু গাছ ঢলে পড়ে মরে যায়, বাকি জমি ভালো থাকে; কাণ্ডের গোড়া চিরলে ভেতরে গাঢ় রেখা দেখা যায়।',
        lookAlike:
          'Foot rot (collar rot) rots the stem base from outside, often with white mould; fusarium wilt leaves the outside sound with dark streaks inside.',
        managementEn:
          'Use resistant varieties, treat seed with a registered fungicide, and rotate with a non-host crop.',
        managementBn:
          'রোগ প্রতিরোধী জাত ব্যবহার করুন, রেজিস্টার্ড ছত্রাকনাশক দিয়ে বীজ শোধন করুন এবং অন্য জাতের ফসলের সঙ্গে পালা করে চাষ করুন।',
        severity: 'High',
      },
    ],
  },

  Jute: {
    diseases: [
      {
        disease: 'Stem rot',
        diseaseBn: 'কাণ্ড পচা রোগ',
        pathogen: 'Macrophomina phaseolina',
        symptomsEn:
          'The base of the stem darkens and rots, the bark peels in shreds, and the plant topples over from the ground up.',
        symptomsBn:
          'কাণ্ডের গোড়া কালচে হয়ে পচে যায়, ছাল আঁশ আঁশ হয়ে খসে পড়ে এবং গাছ গোড়া থেকে ভেঙে পড়ে।',
        lookAlike:
          'Stem borer damage shows a bore hole higher up the stem; stem rot starts at the soil line and the tissue inside is shredded and grey.',
        managementEn:
          'Sow late, avoid dense planting, treat seed with a registered fungicide, and rotate for three years.',
        managementBn:
          'দেরিতে বপন করুন, ঘন বপন এড়িয়ে চলুন, রেজিস্টার্ড ছত্রাকনাশক দিয়ে বীজ শোধন করুন এবং তিন বছর অন্য ফসল চাষ করুন।',
        severity: 'High',
      },
    ],
  },

  Sugarcane: {
    diseases: [
      {
        disease: 'Red rot',
        diseaseBn: 'লাল পচা রোগ',
        pathogen: 'Colletotrichum falcatum',
        symptomsEn:
          'Red internal tissue in the cane with white patches, and the tops dry out ("top rot"); a sour alcoholic smell when the cane is cut.',
        symptomsBn:
          'আখের ভেতরটা লাল, মাঝে মাঝে সাদা ছোপ, আগা শুকিয়ে যায়; আখ কাটলে টক, মদের মতো গন্ধ আসে।',
        lookAlike:
          'Pokkah boeng causes the top to twist and malform; red rot shows the red internal discolouration with white patches.',
        managementEn:
          'Use disease-free setts, treat setts with a registered carbendazim before planting, and remove and destroy infected clumps.',
        managementBn:
          'রোগমুক্ত আখবীজ (সেট) ব্যবহার করুন, লাগানোর আগে রেজিস্টার্ড কার্বেন্ডাজিম দিয়ে সেট শোধন করুন এবং আক্রান্ত ঝাড় তুলে ধ্বংস করুন।',
        severity: 'High',
      },
      {
        disease: 'Smut',
        diseaseBn: 'স্মাট (কালো শীষ)',
        pathogen: 'Sporisorium scitamineum',
        symptomsEn:
          'A black powdery whip-like growth from the top of the cane, which is destroyed as the smut matures.',
        symptomsBn:
          'আখের আগা থেকে চাবুকের মতো লম্বা কালো শীষ বের হয়, তাতে কালো গুঁড়ো থাকে; ঝাড় দুর্বল হয়ে যায়।',
        lookAlike:
          'Red rot discolours the inside of the cane; smut is a black external growth from the tip.',
        managementEn:
          'Treat setts with a registered fungicide, remove infected clumps before the whip emerges, and rotate.',
        managementBn:
          'রেজিস্টার্ড ছত্রাকনাশক দিয়ে সেট শোধন করুন, কালো শীষ ফাটার আগেই আক্রান্ত ঝাড় তুলে ফেলুন এবং পালা করে অন্য ফসল চাষ করুন।',
        severity: 'Medium',
      },
    ],
  },

  Tea: {
    diseases: [
      {
        disease: 'Blister blight',
        diseaseBn: 'ফোলা রোগ',
        pathogen: 'Exobasidium vexans',
        symptomsEn:
          'Translucent pale blisters on young leaves that turn white with a white powdery underside; young shoots and tea are distorted.',
        symptomsBn:
          'কচি পাতায় স্বচ্ছ ফোলা, পরে সাদা হয়ে নিচে সাদা গুঁড়ো; কচি ও চা পাতা বিকৃত হয়।',
        lookAlike:
          'Red rust (algal leaf spot) is a flat orange-brown patch on the upper leaf surface, not a raised blister.',
        managementEn:
          'Shade management, plucking infected shoots, and a registered copper or hexaconazole spray in the rainy season.',
        managementBn:
          'ছায়া ব্যবস্থাপনা করুন, আক্রান্ত চা ডগা তুলে ফেলুন এবং বর্ষাকালে রেজিস্টার্ড কপার বা হেক্সাকোনাজল স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },

  'Betel Leaf': {
    diseases: [
      {
        disease: 'Phytophthora foot rot',
        diseaseBn: 'গোড়া পচা রোগ',
        pathogen: 'Phytophthora palmivora',
        symptomsEn:
          'The vine base darkens and rots at the soil line, the leaves yellow and fall, and the vine wilts away from the ground up.',
        symptomsBn:
          'মাটির কাছে লতার গোড়া কালচে হয়ে পচে, পাতা হলুদ হয়ে পড়ে এবং লতা গোড়া থেকে শুকিয়ে মরে যায়।',
        lookAlike:
          'Quick wilt (Pythium) kills the vine suddenly in hot weather without the dark wet rot at the collar.',
        managementEn:
          'Improve drainage, mound soil around the base, remove infected vines, and apply a registered metalaxyl + Mancozeb drench.',
        managementBn:
          'পানি নিষ্কাশন ভালো করুন, গোড়ায় মাটি উঁচু করে দিন, আক্রান্ত লতা সরান এবং গোড়ার মাটিতে রেজিস্টার্ড মেটালাক্সিল + ম্যাঙ্কোজেব মেশানো পানি দিন।',
        severity: 'High',
      },
      {
        disease: 'Bacterial leaf spot',
        diseaseBn: 'ব্যাকটেরিয়াজনিত পাতার দাগ',
        pathogen: 'Xanthomonas campestris pv. betlicola',
        symptomsEn:
          'Small dark brown angular spots on the leaf that enlarge and turn black; badly affected leaves crack and drop.',
        symptomsBn:
          'পাতায় ছোট গাঢ় বাদামি চৌকো দাগ, পরে কালো হয়ে বড় হয়; আক্রান্ত পাতা ফেটে পড়ে।',
        lookAlike:
          'Anthracnose gives sunken circular spots; bacterial leaf spot is angular and bounded by the veins.',
        managementEn:
          'Remove infected leaves, avoid overhead irrigation, and spray a registered copper oxychloride.',
        managementBn:
          'আক্রান্ত পাতা সরান, উপর থেকে পানি দেওয়া এড়িয়ে চলুন এবং রেজিস্টার্ড কপার অক্সিক্লোরাইড স্প্রে করুন।',
        severity: 'Medium',
      },
    ],
  },
};

const CHECK_RULE =
  'Use this reference to CHECK your candidate list — not to pick a name off it. Only report a disease the IMAGE actually shows. If the image does not match any of the conditions above, say so plainly, list the symptoms you can actually see, and set your confidence low so the farmer is sent to an agronomist.';

/** Names and symptoms only, one line each, in English to keep the prompt small. */
const allCropsReference = (lang: 'bn' | 'en'): string => {
  const lines = [
    'FIELD REFERENCE — the farmer did not choose a crop. First work out the crop from the photo, then compare with that crop\'s lines. The list is SHORT: many insects, deficiencies and other diseases are not on it. If you cannot tell the crop, say so.',
    '',
  ];
  for (const [crop, { diseases }] of Object.entries(CROP_KNOWLEDGE)) {
    lines.push(`${crop}:`);
    for (const d of diseases) lines.push(`• ${d.disease} (${d.diseaseBn}): ${d.symptomsEn}`);
  }
  lines.push('', CHECK_RULE, lang === 'bn' ? SAAO_BN : SAAO_EN);
  return lines.join('\n');
};

/**
 * Build the prompt block for one crop, or, when the farmer has not chosen a
 * crop, a short list of every crop's diseases: most photos arrive without a crop,
 * and the AI must not be left without any reference.
 *
 * Kept deliberately compact: a trimmed reference works better than the full
 * catalogue, and the closing instruction is what stops the model from simply
 * picking a name off the list.
 */
export const buildCropKnowledge = (cropName: string, lang: 'bn' | 'en'): string => {
  const key = (cropName || '').trim();
  if (!key) return allCropsReference(lang);
  const entry = CROP_KNOWLEDGE[key];
  if (!entry || !entry.diseases.length) return '';

  const lines: string[] = [];
  lines.push(`FIELD REFERENCE — some common diseases of ${key} in Bangladesh. The list is SHORT: many insects, deficiencies and other diseases are not on it.`);
  lines.push('');

  for (const d of entry.diseases) {
    lines.push(`• ${d.disease} (${d.diseaseBn})`);
    lines.push(`  Pathogen: ${d.pathogen}`);
    lines.push(`  Symptoms: ${lang === 'bn' ? d.symptomsBn : d.symptomsEn}`);
    lines.push(`  Often confused with: ${d.lookAlike}`);
    lines.push(`  Management: ${lang === 'bn' ? d.managementBn : d.managementEn}`);
    lines.push(`  Typical severity: ${d.severity}`);
    lines.push('');
  }

  lines.push(
    CHECK_RULE
  );
  lines.push(
    lang === 'bn'
      ? SAAO_BN
      : SAAO_EN
  );

  return lines.join('\n');
};
