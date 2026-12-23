/**
 * Market Personas & Ecosystem Stakeholder Profiles
 * Grounded in Bangladesh agricultural demographics (BBS, DAE, AIS benchmarks)
 */

export interface PainPoint {
  id: string;
  titleEn: string;
  titleBn: string;
  descriptionEn: string;
  descriptionBn: string;
  economicTollEn: string;
  economicTollBn: string;
  severity: 'critical' | 'high' | 'medium';
}

export interface FeatureSolution {
  featureId: string;
  featureNameEn: string;
  featureNameBn: string;
  howItSolvesEn: string;
  howItSolvesBn: string;
  quantifiedImpactEn: string;
  quantifiedImpactBn: string;
}

export interface MarketPersona {
  id: string;
  roleEn: string;
  roleBn: string;
  badgeEn: string;
  badgeBn: string;
  demographicSummaryEn: string;
  demographicSummaryBn: string;
  shareOfAgriBase: string;
  avgHoldingSizeEn: string;
  avgHoldingSizeBn: string;
  primaryLocationsEn: string;
  primaryLocationsBn: string;
  digitalReadiness: 'Basic (Voice/Video Only)' | 'Intermediate (App Savvy)' | 'Advanced (Digital Commercial)';
  digitalReadinessBn: string;
  currentWorkaroundEn: string;
  currentWorkaroundBn: string;
  corePainPoints: PainPoint[];
  solutions: FeatureSolution[];
  caseStudy: {
    personaName: string;
    locationEn: string;
    locationBn: string;
    quoteEn: string;
    quoteBn: string;
    storyEn: string;
    storyBn: string;
  };
}

export const BANGLADESH_AGRI_MACRO_METRICS = {
  totalFarmHouseholds: '16.5M+',
  totalFarmHouseholdsBn: '১ কোটি ৬৫ লাখ+',
  laborForceShare: '37.1%',
  laborForceShareBn: '৩৭.১%',
  gdpContribution: '11.6%',
  gdpContributionBn: '১১.৬%',
  districtsCovered: '64 Districts',
  districtsCoveredBn: '৬৪ জেলা',
  middlemenMarginTake: '40% - 60%',
  middlemenMarginTakeBn: '৪০% - ৬০%',
  pesticideExpenseWaste: '25% - 35%',
  pesticideExpenseWasteBn: '২৫% - ৩৫%'
};

export const MARKET_PERSONAS: MarketPersona[] = [
  {
    id: 'smallholder-farmer',
    roleEn: 'Grassroots Smallholder Farmer',
    roleBn: 'ক্ষুদ্র ও প্রান্তিক কৃষক',
    badgeEn: 'Primary Beneficiary (78% of Farmers)',
    badgeBn: 'প্রধান সুবিধাভোগী (৭৮% খামারি)',
    demographicSummaryEn: 'Acreage <0.5–2.0 acres. Heavy reliance on manual labor and monsoon cycles. Oral and visual communication preference; struggles with complex written text or English interfaces.',
    demographicSummaryBn: 'জমির পরিমাণ ০.৫ থেকে ২.০ একর। মূলত দিনমজুর বা বর্গা চাষি। মৌখিক ও চাক্ষুষ যোগাযোগে অভ্যস্ত; জটিল টেক্সট বা ইংরেজি অ্যাপ ব্যবহারে দ্বিধাগ্রস্ত।',
    shareOfAgriBase: '78%',
    avgHoldingSizeEn: '0.5 – 1.8 Acres (2–5 Bigha)',
    avgHoldingSizeBn: '০.৫ – ১.৮ একর (২–৫ বিঘা)',
    primaryLocationsEn: 'Bogra, Dinajpur, Rangpur, Jashore, Mymensingh, Cumilla, Haor Basin (Sunamganj)',
    primaryLocationsBn: 'বগুড়া, দিনাজপুর, রংপুর, যশোর, ময়মনসিংহ, কুমিল্লা, সুনামগঞ্জ হাওর',
    digitalReadiness: 'Basic (Voice/Video Only)',
    digitalReadinessBn: 'প্রাথমিক (ভয়েস ও লাইভ ভিডিও)',
    currentWorkaroundEn: 'Brings damaged leaves to local pesticide dealers who sell high-margin broad-spectrum sprays without definitive diagnosis.',
    currentWorkaroundBn: 'স্থানীয় কীটনাশক ডিলারের দোকানে আক্রান্ত পাতা নিয়ে যান। ডিলার না বুঝে চড়া দামের একাধিক বিষ স্প্রে করতে বলেন।',
    corePainPoints: [
      {
        id: 'pesticide-trap',
        titleEn: 'The Chemical Pesticide Trap & Misdiagnosis',
        titleBn: 'ভুল রোগ নিদান ও অতিরিক্ত কীটনাশকের ফাঁদ',
        descriptionEn: 'Dealers prioritize chemical sales margin over scientific accuracy, leading to wrong chemical purchases, crop burn, and pest resistance.',
        descriptionBn: 'দোকানদার কমিশন বেশি পেতে অপ্রয়োজনীয় কীটনাশক গছিয়ে দেন। এতে গাছ পুড়ে যায়, পোকা প্রতিরোধী হয় এবং টাকা নষ্ট হয়।',
        economicTollEn: 'BDT 3,500 – 6,000 wasted per bigha annually on ineffective sprays.',
        economicTollBn: 'অপ্রয়োজনীয় বিষের পেছনে প্রতি বিঘায় বছরে ৩,৫০০ থেকে ৬,০০০ টাকা গচ্চা।',
        severity: 'critical'
      },
      {
        id: 'distress-sales',
        titleEn: 'Distress Sales & Mandi Price Blindness',
        titleBn: 'বাজার দরের অসচ্ছতা ও পানির দরে বিক্রি',
        descriptionEn: 'No reliable real-time knowledge of wholesale terminal prices in Dhaka or regional mandis, leaving farmers at the mercy of traveling Farias (middlemen).',
        descriptionBn: 'ঢাকা বা পাইকারি বাজারের আসল দর জানতে না পারায় গ্রামের ফড়িয়াদের চাপিয়ে দেওয়া কম দামে বাধ্য হয়ে ফসল বিক্রি করতে হয়।',
        economicTollEn: '40% to 55% loss of potential farmgate margin.',
        economicTollBn: 'ন্যায্য মূল্যের তুলনায় ৪০% থেকে ৫৫% মুনাফা মধ্যস্বত্বভোগীর পকেটে চলে যায়।',
        severity: 'critical'
      },
      {
        id: 'flash-weather',
        titleEn: 'Sudden Unseasonal Rain & Crop Damage',
        titleBn: 'অকাল বৃষ্টি ও বন্যাজনিত ফসল বিনাশ',
        descriptionEn: 'Broad television weather forecasts lack hyper-local upazila-level microclimate alerts, catching ripe harvests off-guard during cyclonic rains.',
        descriptionBn: 'জাতীয় আবহাওয়া বার্তা থেকে উপজেলা পর্যায়ের ঝড়ের পূর্বাভাস সময়মতো না পাওয়ায় পাকা ফসল তলিয়ে যায়।',
        economicTollEn: 'Up to 100% seasonal crop loss during unexpected flash storms.',
        economicTollBn: 'হঠাৎ কালবৈশাখী বা পাহাড়ি ঢলে এক মৌসুমের পুরো বিনিয়োগ তলিয়ে যায়।',
        severity: 'high'
      }
    ],
    solutions: [
      {
        featureId: 'live-video-copilot',
        featureNameEn: 'Live Multimodal Video Doctor (Bengali Voice)',
        featureNameBn: 'লাইভ ভিডিও ডাক্তার (বাংলা ভয়েস সহ)',
        howItSolvesEn: 'Farmer simply points phone camera at infected leaf and speaks naturally. Gemini 4 Live analyzes lesions in real time and speaks back precise doses.',
        howItSolvesBn: 'ফোনের ক্যামেরা আক্রান্ত পাতায় ধরলেই বাংলায় কথা বলে রোগ শনাক্ত করে ও অনুমোদিত ওষুধ ও অনুপাত জানিয়ে দেয়।',
        quantifiedImpactEn: 'Eliminates 70% of unnecessary pesticide spending.',
        quantifiedImpactBn: '৭০% অপ্রয়োজনীয় বিষ কেনার খরচ বাঁচায়।'
      },
      {
        featureId: 'live-mandi-prices',
        featureNameEn: 'Real-Time Web-Grounded Mandi Ticker',
        featureNameBn: 'লাইভ পাইকারি বাজার দর ও ওয়েব সার্চ',
        howItSolvesEn: 'Real-time DAE/DAM wholesale mandi rates across 64 districts empower farmers to negotiate firmly with local buyers.',
        howItSolvesBn: '৬৪ জেলার সরকারি পাইকারি আড়ত দর তাৎক্ষণিক জানা যায়, ফলে ফড়িয়ার সাথে দাম নিয়ে দরকষাকষিতে খামারি জেতেন।',
        quantifiedImpactEn: '+20% to +35% higher realized farmgate revenue.',
        quantifiedImpactBn: 'ফসল বিক্রিতে ২০% থেকে ৩৫% বেশি লাভ।'
      }
    ],
    caseStudy: {
      personaName: 'Md. Rafiqul Islam (রফিকুল ইসলাম)',
      locationEn: 'Sherpur, Bogura',
      locationBn: 'শেরপুর, বগুড়া',
      quoteEn: '“The shopkeeper sold me three bottles of spray for my chilies that did nothing. With the Live Doctor, I just showed my camera and found out it was simple thrips—one cheap spray cured it in 3 days.”',
      quoteBn: '“দোকানদার মরিচের পাতা কোঁকড়ানো দেখে তিনটা বিষ দিয়েছিল, কোনো কাজ হয়নি। এআই ডাক্তারের কাছে ক্যামেরা ধরতেই বলল এটা থ্রিপস পোকা। সঠিক ওষুধ দিতেই ৩ দিনে খেত ভালো হয়ে গেছে।”',
      storyEn: 'Rafiqul farms 2 bighas of hybrid winter chilies. After losing BDT 8,000 to misdiagnosed leaf curl, he used Agri-Copilot’s live camera tool to identify thrips and saved BDT 45,000 worth of chili harvest.',
      storyBn: 'রফিকুল ২ বিঘা জমিতে হাইব্রিড মরিচ চাষ করেন। ভুল ওষুধে ৮ হাজার টাকা নষ্টের পর এগ্রি-কোপাইলটের লাইভ ক্যামেরা দিয়ে রোগ ধরে পুরো খেতের মরিচ বাঁচিয়েছেন।'
    }
  },
  {
    id: 'village-agri-preneur',
    roleEn: 'Village Agri-Preneur & Digital Agent',
    roleBn: 'গ্রামীণ ডিজিটাল উদ্যোক্তা / তথ্য আপা',
    badgeEn: 'Grassroots Force Multiplier (12% of Ecosystem)',
    badgeBn: 'গ্রামীণ ডিজিটাল প্রতিনিধি (১২% স্টেকহোল্ডার)',
    demographicSummaryEn: 'Educated rural youth (aged 18–32), input shopkeepers, or Union Digital Center entrepreneurs who operate 4G smartphones and act as the digital voice for their village.',
    demographicSummaryBn: 'শিক্ষিত গ্রামীণ তরুণ (বয়স ১৮–৩২), ইউনিয়ন ডিজিটাল সেন্টারের উদ্যোক্তা বা বীজ ব্যবসায়ী। নিজের স্মার্টফোন দিয়ে প্রতিবেশীদের সেবা দেন।',
    shareOfAgriBase: '12%',
    avgHoldingSizeEn: 'Acts across 50–200 neighboring village farms',
    avgHoldingSizeBn: '৫০ থেকে ২০০ জন প্রতিবেশী কৃষকের সাথে কাজ করেন',
    primaryLocationsEn: 'Union Parishad Centers, Rural Bazaars across all 8 Divisions',
    primaryLocationsBn: '৮ বিভাগের গ্রামীণ হাট ও ইউনিয়ন পরিষদ চত্বর',
    digitalReadiness: 'Intermediate (App Savvy)',
    digitalReadinessBn: 'মধ্যবর্তী (অ্যাপ চালনায় দক্ষ)',
    currentWorkaroundEn: 'Manually calls government agricultural hotlines (3331) or browses scattered Facebook groups to diagnose diseases for village elders.',
    currentWorkaroundBn: 'ফেসবুক কৃষি গ্রুপ বা কৃষি কল সেন্টারে ফোন করে উত্তর খুঁজতে গিয়ে দীর্ঘ সময় নষ্ট করেন।',
    corePainPoints: [
      {
        id: 'credibility-gap',
        titleEn: 'Lack of Official Diagnostic Backing & Speed',
        titleBn: 'দ্রুত ও বিজ্ঞানসম্মত নিদান তথ্যের অভাব',
        descriptionEn: 'Village elders doubt young entrepreneurs without verifiable scientific certificates or research institute backing (BARI/BRRI).',
        descriptionBn: 'বৈজ্ঞানিক প্রমাণপত্র বা রেফারেন্স ছাড়া তরুণ উদ্যোক্তার পরামর্শ সাধারণ প্রবীণ কৃষকরা বিশ্বাস করতে চান না।',
        economicTollEn: 'Limits service revenue to casual goodwill rather than a sustainable rural business.',
        economicTollBn: 'ডিজিটাল সেবাকে স্থায়ী জীবিকায় রূপান্তর করতে বাধা সৃষ্টি করে।',
        severity: 'high'
      },
      {
        id: 'no-batch-grading',
        titleEn: 'Unable to Prove Produce Quality to Corporate Buyers',
        titleBn: 'করপোরেট বায়ারের কাছে মান সনদ প্রমাণের অভাব',
        descriptionEn: 'Cannot aggregate high-quality local mangoes, tomatoes, or potatoes because buyers demand standardized quality certificates.',
        descriptionBn: 'আম, টমেটো বা আলু সংগ্রহ করলেও মানসম্মত গ্রেডিং সনদ না থাকায় বড় প্রক্রিয়াজাতকরণ কোম্পানির কাছে ন্যায্য দরে বিক্রি করতে পারেন না।',
        economicTollEn: 'BDT 2,000 – 4,000 lost per metric ton due to arbitrary buyer down-grading.',
        economicTollBn: 'গ্রেডিং সনদ না থাকায় প্রতি টনে ২,০০০ থেকে ৪,০০০ টাকা কম দাম নির্ধারণ।',
        severity: 'medium'
      }
    ],
    solutions: [
      {
        featureId: 'smart-grade-cert',
        featureNameEn: 'Smart Grade AI Camera & Digital Certificate',
        featureNameBn: 'স্মার্ট গ্রেড এআই ও ডিজিটাল মান সনদ',
        howItSolvesEn: 'Snap photos of produce crates; computer vision scores size uniformity, blemish ratio, and maturity, generating an instant verifiable Digital Certificate.',
        howItSolvesBn: 'ফসলের ছবি তুলতেই কম্পিউটার ভিশন আকার ও দাগহীনতার শতকরা মান হিসাব করে তাৎক্ষণিক ডিজিটাল গ্রেডিং সার্টিফিকেট তৈরি করে।',
        quantifiedImpactEn: 'Unlocks B2B contract selling at 15–25% premium.',
        quantifiedImpactBn: 'সুপারশপ ও খাদ্য কোম্পানিতে ১৫-২৫% বেশি দরে বিক্রির সুযোগ।'
      },
      {
        featureId: 'expert-hub',
        featureNameEn: 'Human Expert Network Escalation',
        featureNameBn: 'যাচাইকৃত কৃষিবিদ ও বিশেষজ্ঞ নেটওয়ার্ক',
        howItSolvesEn: 'Seamlessly escalates complex regional anomalies to certified SAAOs and university pathologists with one-click farmer data dossiers.',
        howItSolvesBn: 'জটিল সমস্যা দেখা দিলে এক ক্লিকে জেলার সরকারি কৃষি কর্মকর্তা ও গবেষকের সাথে ডাটা শেয়ার করে পরামর্শ নেওয়া যায়।',
        quantifiedImpactEn: '100% confidence on rare crop epidemics.',
        quantifiedImpactBn: 'অপ্রচলিত ও ভয়াবহ রোগের ক্ষেত্রে শতভাগ নির্ভুল সমাধান।'
      }
    ],
    caseStudy: {
      personaName: 'Tania Akter (তানিয়া আক্তার)',
      locationEn: 'Shibpur, Narsingdi',
      locationBn: 'শিবপুর, নরসিংদী',
      quoteEn: '“I run a digital shop. Now, farmers line up every morning with sick banana and papaya leaves. I use the Live Copilot to print them exact digital prescriptions—it has made me the trusted agri-doctor of our union.”',
      quoteBn: '“ইউনিয়ন ডিজিটাল সেন্টারে এখন প্রতিদিন সকালে কৃষকরা অসুস্থ কলা ও পেঁপে পাতা নিয়ে আসেন। এগ্রি-কোপাইলট দিয়ে তাদের সঠিক পরামর্শ দিই, আমাদের ইউনিয়নের কৃষকরা আমাকে ভরসা করেন।”',
      storyEn: 'Tania supports 140 smallholders in her upazila, earning a modest service fee while reducing local pesticide misuse by an estimated 65% across 220 acres.',
      storyBn: 'তানিয়া তার উপজিলার ১৪০ জন কৃষককে নিয়মিত সেবা দেন এবং এলাকার প্রায় ২২০ একর জমিতে অপব্যয় রোধে সাহায্য করেছেন।'
    }
  },
  {
    id: 'mandi-trader',
    roleEn: 'Mandi Aggregator, Wholesaler & Aratdar',
    roleBn: 'পাইকারি আড়তদার, পাইকার ও ফড়িয়া',
    badgeEn: 'Market Liquidity Channel (6% of Ecosystem)',
    badgeBn: 'পাইকারি বাণিজ্য ও সরবরাহ শৃঙ্খল (৬% স্টেকহোল্ডার)',
    demographicSummaryEn: 'Commercial traders operating out of wholesale trading hubs (Karwan Bazar, Khatunganj, Shibganj, Badarganj). Moves 5 to 50 tons daily. Operates on thin margins with high perishability risks.',
    demographicSummaryBn: 'কারওয়ান বাজার, খাতুনগঞ্জ বা আঞ্চলিক মোকামের আড়তদার। প্রতিদিন ৫ থেকে ৫০ টন শাকসবজি ও ফল লেনদেন করেন। পচনশীল পণ্যের ঝুঁকি খুব বেশি।',
    shareOfAgriBase: '6%',
    avgHoldingSizeEn: '5 – 50 Metric Tons / Day throughput',
    avgHoldingSizeBn: 'দৈনিক ৫ থেকে ৫০ টন ফসল সরবরাহ',
    primaryLocationsEn: 'Karwan Bazar (Dhaka), Khatunganj (Chattogram), Bogura, Rajshahi, Rangpur Wholesale Mandis',
    primaryLocationsBn: 'ঢাকা কারওয়ান বাজার, চট্টগ্রাম খাতুনগঞ্জ, বগুড়া ও রাজশাহীর প্রধান আড়ত',
    digitalReadiness: 'Intermediate (App Savvy)',
    digitalReadinessBn: 'মধ্যবর্তী (টেলিফোন ও হিসাব অ্যাপে অভ্যস্ত)',
    currentWorkaroundEn: 'Makes 30+ frantic phone calls every midnight to truck drivers and local procurement brokers to gauge market supply gluts and price shifts.',
    currentWorkaroundBn: 'প্রতি রাতে ৩০টির বেশি ফোন করে দূরপাল্লার ট্রাক ও স্থানীয় মোকামের দর ও মালের জোগান জানার চেষ্টা করেন।',
    corePainPoints: [
      {
        id: 'post-harvest-rot',
        titleEn: 'Post-Harvest Spoilage & Gluts During Transit',
        titleBn: 'পরিবহনকালে পচন ও অতিরিক্ত সরবরাহে দরপতন',
        descriptionEn: 'Buying produce with hidden latent fungal infections or high moisture causes 15–20% rot inside transport trucks before reaching Dhaka.',
        descriptionBn: 'লুকানো ছত্রাক আক্রান্ত বা ভেজা ফসল ট্রাকে তুললে ঢাকায় পৌঁছানোর আগেই ১৫-২০% পচে নষ্ট হয়ে যায়।',
        economicTollEn: 'BDT 15,000 – 40,000 lost per truckload due to post-harvest rot.',
        economicTollBn: 'প্রতি ট্রাকে ১৫,০০০ থেকে ৪০,০০০ টাকা পচনজনিত লোকসান।',
        severity: 'critical'
      },
      {
        id: 'counterparty-default',
        titleEn: 'Counterparty Trust & Quality Disputes',
        titleBn: 'ক্রেতা-বিক্রেতার মধ্যে মান নিয়ে বিতর্ক',
        descriptionEn: 'Destination buyers reject consignments claiming the tomatoes or eggplants are "Grade C", resulting in arbitrary deductions (*Karat*).',
        descriptionBn: 'মাল গন্তব্যে পৌঁছালে বায়ার দাবি করে মান খারাপ এবং টাকা আটকে দেয় বা অযৌক্তিক কর্তন করে।',
        economicTollEn: '10–18% deduction on gross invoice value.',
        economicTollBn: 'চালানের মূল্যের ১০% থেকে ১৮% পর্যন্ত লোকসান।',
        severity: 'high'
      }
    ],
    solutions: [
      {
        featureId: 'smart-grade-pre-dispatch',
        featureNameEn: 'Pre-Dispatch Smart Grade Audit',
        featureNameBn: 'ট্রাকে তোলার আগে স্মার্ট গ্রেড অডিট',
        howItSolvesEn: 'Standardizes crate grading at the rural packing station, time-stamping photographic evidence of quality before departure.',
        howItSolvesBn: 'মোকামে ট্রাকে তোলার সময় প্রতি চালানের এআই গ্রেড ও ছবি রেকর্ড করে রাখায় বায়ার অযথা দাম কাটতে পারে না।',
        quantifiedImpactEn: 'Reduces transit billing disputes by 85%.',
        quantifiedImpactBn: 'বিল নিয়ে বিরোধ ও লোকসান ৮৫% হ্রাস করে।'
      },
      {
        featureId: 'market-connect-portal',
        featureNameEn: 'Market Connect Buyer-Seller Exchange',
        featureNameBn: 'মার্কেট কানেক্ট সরাসরি পাইকারি বেচাকেনা',
        howItSolvesEn: 'Directly broadcasts surplus truckloads to verified institutional institutional procurers and retail chains across districts.',
        howItSolvesBn: 'বাড়তি ফসল সরাসরি দেশের বিভিন্ন জেলার যাচাইকৃত প্রাতিষ্ঠানিক ক্রেতাদের কাছে পৌঁছে দেয়।',
        quantifiedImpactEn: 'Cuts unsold stock spoilage by 40%.',
        quantifiedImpactBn: 'অবিক্রীত মাল পচে যাওয়ার হার ৪০% কমায়।'
      }
    ],
    caseStudy: {
      personaName: 'Haji Shamsul Haque (হাজী সামসুল হক)',
      locationEn: 'Mahasthangarh, Bogura',
      locationBn: 'মহাস্থানগড়, বগুড়া',
      quoteEn: '“Before Agri-Copilot, I had to trust whatever the destination trader told me over phone. Now every crate of cauliflower has a Smart Grade score before the truck leaves Bogura.”',
      quoteBn: '“আগে ট্রাক পাঠিয়ে ঢাকায় ফোন করে বায়ারের কথার ওপর ভরসা করতে হতো। এখন মহাস্থানের মোকাম থেকে ফুলকপির ট্রাকে স্মার্ট গ্রেড রিপোর্ট সাথে যায়—কেটে রাখার কোনো সুযোগ নেই।”',
      storyEn: 'Haji Shamsul ships 12 tons of vegetables every night to Dhaka. Using digital grading, his consignment rejection rate fell from 14% to under 1.5%.',
      storyBn: 'হাজী সামসুল প্রতিদিন রাতে ঢাকায় ১২ টন সবজি পাঠান। ডিজিটাল গ্রেডিং চালুর পর তার চালান বাতিলের হার ১৪% থেকে কমে দেড় শতাংশে নেমেছে।'
    }
  },
  {
    id: 'institutional-buyer',
    roleEn: 'Institutional Buyer, Exporter & Food Processor',
    roleBn: 'প্রাতিষ্ঠানিক বায়ার, রফতানিকারক ও খাদ্য প্রক্রিয়াজাতকারী',
    badgeEn: 'Value Addition & Traceability (3% of Ecosystem)',
    badgeBn: 'বাণিজ্যিক রূপান্তর ও রফতানি মান (৩% স্টেকহোল্ডার)',
    demographicSummaryEn: 'Corporate procurement managers at PRAN, ACI Agribusiness, Square Food, Shwapno Supermarket, and fresh vegetable exporters to the UK and Middle East.',
    demographicSummaryBn: 'প্রাণ, এসিআই, স্কয়ার, স্বপ্ন সুপারশপ বা মধ্যপ্রাচ্য ও ইউরোপে শাকসবজি ও ফল রফতানিকারক প্রতিষ্ঠানের প্রকিউরমেন্ট টিম।',
    shareOfAgriBase: '3%',
    avgHoldingSizeEn: 'Contract farming networks of 500–5,000 Acres',
    avgHoldingSizeBn: '৫০০ থেকে ৫,০০০ একর চুক্তিভিত্তিক চাষাবাদ এলাকা',
    primaryLocationsEn: 'Dhaka HQ, Processing Hubs in Gazipur, Narsingdi, Natore, Ishwardi',
    primaryLocationsBn: 'ঢাকা হেডকোয়ার্টার, গাজীপুর, নাটোর ও ঈশ্বরদীর ফুড পার্ক',
    digitalReadiness: 'Advanced (Digital Commercial)',
    digitalReadinessBn: 'উন্নত (ইআরপি ও ডিজিটাল ড্যাশবোর্ড)',
    currentWorkaroundEn: 'Deploys dozens of human field agronomists on motorbikes to manually inspect contract farms, leaving large blind spots.',
    currentWorkaroundBn: 'মোটরসাইকেলে করে ফিল্ড অফিসার পাঠিয়ে পরিদর্শন করান, যা অত্যন্ত ব্যয়বহুল এবং শতভাগ নজরদারি সম্ভব হয় না।',
    corePainPoints: [
      {
        id: 'pesticide-residue',
        titleEn: 'Pesticide Residue & MRL Export Rejections',
        titleBn: 'অতিরিক্ত কীটনাশক অবশিষ্টাংশ ও রফতানি বাতিল',
        descriptionEn: 'Farmers spray chemicals right before harvest, violating Pre-Harvest Intervals (PHI) and causing expensive export shipment rejections at EU ports.',
        descriptionBn: 'ফসল তোলার ঠিক আগে বিষ স্প্রে করায় আন্তর্জাতিক বন্দরে কীটনাশক অবশিষ্টাংশের (MRL) টেস্টে চালান বাতিল ও জরিমানা হয়।',
        economicTollEn: 'Losses exceed BDT 2,000,000+ per rejected international container.',
        economicTollBn: 'একটি বাতিল কন্টেইনারে ২০ লাখ টাকার বেশি ক্ষতি ও দেশের ভাবমূর্তি ক্ষুণ্ন।',
        severity: 'critical'
      },
      {
        id: 'traceability-blindness',
        titleEn: 'Lack of Farm-to-Fork Digital Traceability',
        titleBn: 'খামার থেকে ভোক্তা পর্যন্ত ডিজিটাল ট্র্যাকিংয়ের অভাব',
        descriptionEn: 'Consumers and global certification bodies demand proof of origin, harvest date, and sustainable chemical treatment history.',
        descriptionBn: 'উন্নত বাজারের ক্রেতারা ফসলের উৎস, কাটার তারিখ ও জৈব সার ব্যবহারের সুনির্দিষ্ট প্রমাণ চান।',
        economicTollEn: 'Limits premium market access, forcing high-grade produce into cheap commodity dumping.',
        economicTollBn: 'প্রিমিয়াম বা রফতানি মূল্যের সুযোগ হাতছাড়া হয়।',
        severity: 'high'
      }
    ],
    solutions: [
      {
        featureId: 'phi-prescription',
        featureNameEn: 'Digital Prescription with Automated PHI Countdown',
        featureNameBn: 'ডিজিটাল প্রেসক্রিপশন ও কাটার নিরাপদ সময় গণনা',
        howItSolvesEn: 'Every diagnosis prescribes exact safe chemicals with a mandatory Pre-Harvest Interval (PHI) lockout preventing premature harvesting.',
        howItSolvesBn: 'প্রেসক্রিপশনে সুনির্দিষ্ট অপেক্ষার সময়কাল (PHI) উল্লেখ থাকে, যাতে ফসল তোলার আগে বিষ সম্পূর্ণ নষ্ট হয়ে যায়।',
        quantifiedImpactEn: '99% compliance with export Maximum Residue Limits (MRL).',
        quantifiedImpactBn: 'রফতানি মানের নিরাপদ খাদ্য উৎপাদনে ৯৯% নিশ্চয়তা।'
      },
      {
        featureId: 'satellite-ndvi',
        featureNameEn: 'Copernicus Satellite Farm Health Monitoring',
        featureNameBn: 'কোপারনিকাস স্যাটেলাইট দিয়ে দূরবর্তী খামার নজরদারি',
        howItSolvesEn: 'Monitors contract clusters via 10m-resolution European Sentinel-2 NDVI vegetative health and NDMI soil moisture from a single console.',
        howItSolvesBn: '১০ মিটার রেজোলিউশনের ইউরোপিয়ান স্যাটেলাইট দিয়ে শত শত একর চুক্তিভিত্তিক জমির ফসলের স্বাস্থ্য ঢাকা থেকেই মনিটর করা যায়।',
        quantifiedImpactEn: 'Reduces field inspection operational costs by 60%.',
        quantifiedImpactBn: 'ফিল্ড অফিসারের যাতায়াত ও পরিদর্শন খরচ ৬০% কমায়।'
      }
    ],
    caseStudy: {
      personaName: 'Engr. Masud Karim (মাসুদ করিম)',
      locationEn: 'Gazipur Processing Hub',
      locationBn: 'গাজীপুর প্রক্রিয়াজাতকরণ কেন্দ্র',
      quoteEn: '“Exporting cabbage and pointed gourd to London used to give me sleepless nights over pesticide residues. With Agri-Copilot’s digital prescription and PHI records, our export compliance is 100%.”',
      quoteBn: '“ইউরোপে সবজি রফতানিতে সবচেয়ে বড় ভয় ছিল কীটনাশকের অবশিষ্টাংশ। এগ্রি-কোপাইলটের ডিজিটাল প্রেসক্রিপশন ও পিএইচআই ট্র্যাকারের কারণে এখন লন্ডন পোর্টে আমাদের একটি চালানও বাতিল হয় না।”',
      storyEn: 'Masud’s export agency procures from 350 farmers in Dinajpur. By mandating Agri-Copilot digital prescriptions, chemical residue rejections dropped to zero in 2025–2026.',
      storyBn: 'মাসুদের রফতানি প্রতিষ্ঠান দিনাজপুর ও যশোরের ৩৫০ জন চুক্তিবদ্ধ চাষির কাছ থেকে সবজি কেনে। এগ্রি-কোপাইলট ব্যবহারের পর তাদের রফতানি সফলতার হার শতভাগে পৌঁছেছে।'
    }
  },
  {
    id: 'extension-officer',
    roleEn: 'Sub-Assistant Agricultural Officer (SAAO / DAE)',
    roleBn: 'উপসহকারী কৃষি কর্মকর্তা (ডিএই)',
    badgeEn: 'Public Extension Backbone (1% of Ecosystem)',
    badgeBn: 'সরকারি কৃষি সম্প্রসারণের মেরুদণ্ড (১% স্টেকহোল্ডার)',
    demographicSummaryEn: 'Field-level agricultural officers under the Department of Agricultural Extension (DAE). 1 officer serves an entire block of 1,500 to 2,500 farm families across 3–6 villages.',
    demographicSummaryBn: 'কৃষি সম্প্রসারণ অধিদপ্তরের (ডিএই) মাঠ পর্যায়ের কর্মকর্তা। একজন কর্মকর্তা ৩ থেকে ৬টি গ্রামের প্রায় ১,৫০০ থেকে ২,৫০০ কৃষক পরিবারকে সেবা দেন।',
    shareOfAgriBase: '1%',
    avgHoldingSizeEn: 'Supervises 800 – 2,500 Acres per Block',
    avgHoldingSizeBn: 'প্রতি ব্লকে ৮০০ থেকে ২,৫০০ একর জমি তদারকি',
    primaryLocationsEn: 'Union Agricultural Extension Centers, All 495 Upazilas of Bangladesh',
    primaryLocationsBn: 'সকল উপজেলার ব্লক ও ইউনিয়ন কৃষি পরামর্শ কেন্দ্র',
    digitalReadiness: 'Intermediate (App Savvy)',
    digitalReadinessBn: 'মধ্যবর্তী (স্মার্টফোন ও সরকারি ট্যাবলেটে অভ্যস্ত)',
    currentWorkaroundEn: 'Rides a bicycle or motorcycle to visit individual farms, overwhelmed by repetitive routine queries about common blight and stem borers.',
    currentWorkaroundBn: 'মোটরসাইকেলে গ্রামে গ্রামে ঘুরতে হয়। সাধারণ মাজরা পোকা বা ব্লাইটের মতো সাধারণ প্রশ্ন সামলাতেই তাদের দিনের সিংহভাগ সময় চলে যায়।',
    corePainPoints: [
      {
        id: 'impossible-ratio',
        titleEn: 'Impossible Officer-to-Farmer Ratio (1:2,000)',
        titleBn: 'অসম্ভব কর্মকর্তা-কৃষক অনুপাত (১:২,০০০)',
        descriptionEn: 'Physical constraints make it impossible to visit every afflicted field before a fungal outbreak or viral wilt spreads uncontrollably.',
        descriptionBn: 'জনবলের অভাবে প্রতিটি আক্রান্ত খেতে সময়মতো পৌঁছানো অসম্ভব, ফলে রোগ দ্রুত পুরো গ্রামে ছড়িয়ে পড়ে।',
        economicTollEn: 'Outbreaks spread unchecked across entire union blocks.',
        economicTollBn: 'মহামারির মতো রোগ ছড়িয়ে ইউনিয়নের লাখ লাখ টাকার ফসল ক্ষতি।',
        severity: 'critical'
      },
      {
        id: 'outbreak-delay',
        titleEn: 'Lagging Paper-Based Disease Surveillance',
        titleBn: 'কাগুজে রিপোর্ট তৈরিতে তথ্যের বিলম্ব',
        descriptionEn: 'Outbreak notices take 7–14 days to pass from village blocks to Upazila and District headquarters, missing the containment window.',
        descriptionBn: 'মাঠ থেকে উপজেলায় কাগুজে রিপোর্ট পৌঁছাতে এক থেকে দুই সপ্তাহ লেগে যায়, ফলে আগাম সতর্কবার্তা জারি করা যায় না।',
        economicTollEn: 'Delayed state subsidy response and crisis intervention.',
        economicTollBn: 'দেরিতে সরকারি প্রণোদনা পৌঁছায় কৃষকের ভোগান্তি বাড়ে।',
        severity: 'high'
      }
    ],
    solutions: [
      {
        featureId: 'community-radar',
        featureNameEn: 'Real-Time Community Pest & Disease Radar',
        featureNameBn: 'কমিউনিটি বালাই ও রোগ প্রাদুর্ভাব রাডার',
        howItSolvesEn: 'Crowdsources live diagnostic scans from farmers and plots them on a geographical map, alerting the officer to emerging hotspots within hours.',
        howItSolvesBn: 'কৃষকদের করা রোগ নিদান স্বয়ংক্রিয়ভাবে মানচিত্রে যুক্ত হয়, ফলে কর্মকর্তা ঘরে বসেই দেখতে পান কোন গ্রামে নতুন পোকা আক্রমণ করছে।',
        quantifiedImpactEn: 'Shortens epidemic response time from 10 days to 4 hours.',
        quantifiedImpactBn: 'মহামারির সতর্কবার্তা ১০ দিনের বদলে মাত্র ৪ ঘণ্টায় জারি করা যায়।'
      },
      {
        featureId: 'gov-schemes-portal',
        featureNameEn: 'Direct Government Incentive & Scheme Navigator',
        featureNameBn: 'সরকারি সার, প্রণোদনা ও বীজ তালিকা',
        howItSolvesEn: 'Empowers farmers to self-discover legitimate government seed subsidies and fertilizer assistance, reducing paperwork bottlenecks.',
        howItSolvesBn: 'কৃষকরা অ্যাপেই তাদের যোগ্য সরকারি সুবিধা দেখতে পান, ফলে অফিসে অযথা ভিড় হয় না।',
        quantifiedImpactEn: 'Saves 15+ hours weekly on administrative inquiries.',
        quantifiedImpactBn: 'কর্মকর্তাদের সপ্তাহে ১৫ ঘণ্টার বেশি দাপ্তরিক কাজের সময় বাঁচায়।'
      }
    ],
    caseStudy: {
      personaName: 'Nazmul Hossain (নাজমুল হোসেন)',
      locationEn: 'Dumuria, Khulna',
      locationBn: 'ডুমুরিয়া, খুলনা',
      quoteEn: '“In my block I have 1,800 farmers. Before, I was overwhelmed answering the same basic late-blight questions. Agri-Copilot triages the routine cases, allowing me to focus on high-risk salinity and pest outbreaks.”',
      quoteBn: '“আমার ব্লকে ১৮০০ কৃষক। আগে সাধারণ ব্লাইট রোগের উত্তর দিতেই দিন শেষ হয়ে যেত। এগ্রি-কোপাইলট সাধারণ রোগ সমাধান করে দেওয়ায় আমি এখন জটিল লবণাক্ততা ও বড় সংকটে নজর দিতে পারছি।”',
      storyEn: 'Nazmul uses the Community Radar to detect Fall Armyworm clusters in maize 48 hours before it reaches neighboring villages, safeguarding over 400 bighas.',
      storyBn: 'নাজমুল কমিউনিটি রাডার দেখে ভুট্টার ফল আর্মিওয়ার্ম পোকার আক্রমণ ৪৮ ঘণ্টা আগেই শনাক্ত করে পুরো ইউনিয়নের ৪০০ বিঘা জমি রক্ষা করেছেন।'
    }
  }
];
