import { db } from '../firestore';
import { collection, doc, writeBatch, serverTimestamp, getDocs } from 'firebase/firestore';
import type { EligibilityTags } from '../utils/schemeMatch';

/**
 * Eligibility tags for the "For you" list. A tag is set only where the scheme's
 * own text below says so; every scheme here names a government body as its
 * provider. No scheme states a district or a land size limit.
 * - farmers-card: "own even a little land" -> land owners.
 * - gov-paddy-procurement: "has paddy to sell" -> paddy growers.
 */
const tags = (t: EligibilityTags): EligibilityTags => t;

export const CURRENT_PDF_SCHEMES = [
  {
    id: "farmers-card",
    eligibilityTags: tags({ tenure: ['owner'], provider: 'government' }),
    title: { en: "Farmers' Card", bn: "কৃষক কার্ড" },
    description: {
      en: "A multi-service digital identity and payments card providing fair-price inputs, easy-term credit, lower machinery costs, and direct subsidies.",
      bn: "একটি বহুমুখী ডিজিটাল পরিচয় এবং পেমেন্ট কার্ড যা নায্যমূল্যে উপকরণ, সহজ শর্তে ঋণ, কম খরচে যন্ত্রপাতি এবং সরাসরি ভর্তুকি প্রদান করে।"
    },
    provider: "Ministry of Agriculture + Sonali Bank",
    status: "Pre-pilot live; scaling planned",
    benefits: {
      en: "Direct cash subsidies into bank account, inputs at a fair price, and low-interest crop loans.",
      bn: "সরাসরি ব্যাংক অ্যাকাউন্টে নগদ ভর্তুকি, নায্যমূল্যে সার ও উপকরণ এবং স্বল্প সুদে ফসল ঋণ।"
    },
    deadline: {
      en: "Ongoing Registration",
      bn: "চলমান নিবন্ধন"
    },
    contactInfo: {
      en: "Visit nearest Sonali Bank or Upazila Agriculture Office.",
      bn: "নিকটস্থ সোনালী ব্যাংক বা উপজেলা কৃষি অফিসে যোগাযোগ করুন।"
    },
    tags: ["Finance", "Digital Identity"],
    eligibility: {
      en: "If you have a farmers card and own even a little land, you can get this.",
      bn: "আপনার যদি কৃষক কার্ড থাকে এবং সামান্য জমিও থাকে, তবে আপনি এটি পাবেন।"
    },
    howToApply: {
      en: "Talk to your local Krishi Officer (Sub-Assistant Agriculture Officer) or go to the nearest Government Bank with your NID card.",
      bn: "আপনার এলাকার উপ-সহকারী কৃষি কর্মকর্তার সাথে কথা বলুন অথবা এনআইডি কার্ড নিয়ে নিকটস্থ সরকারি ব্যাংকে যান।"
    },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://farmerscard.gov.bd/"]
  },
  {
    id: "agri-machinery-subsidy",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Agricultural Machinery Subsidy", bn: "কৃষি যন্ত্রপাতি ভর্তুকি" },
    description: {
      en: "A government project paid 50%–70% of the price of machines such as combine harvesters and transplanters. Newspapers reported that the harvester subsidy was stopped, and in July 2026 it was still undecided whether the project would be extended.",
      bn: "সরকারি একটি প্রকল্প কম্বাইন হারভেস্টার ও ট্রান্সপ্লান্টারের মতো যন্ত্রের দামের ৫০%–৭০% দিত। খবরের কাগজ লিখেছে, হারভেস্টারের ভর্তুকি বন্ধ করা হয়েছে; প্রকল্পের মেয়াদ বাড়বে কি না, জুলাই ২০২৬ পর্যন্ত ঠিক হয়নি।"
    },
    provider: "DAE / Ministry of Agriculture",
    status: "Ask first: may be closed",
    benefits: {
      en: "If it is open again: part of the price of a machine. Ask first, before you plan or pay anything.",
      bn: "আবার চালু থাকলে যন্ত্রের দামের একটি অংশ। কোনো পরিকল্পনা বা টাকা দেওয়ার আগে জেনে নিন।"
    },
    deadline: {
      en: "Not known. Ask your upazila agriculture office whether it is open.",
      bn: "জানা নেই। চালু আছে কি না উপজেলা কৃষি অফিসে জিজ্ঞেস করুন।"
    },
    contactInfo: {
      en: "Upazila Agriculture Officer (UAO) or DAE Office.",
      bn: "উপজেলা কৃষি কর্মকর্তা (UAO) বা ডিএই অফিস।"
    },
    tags: ["Machinery", "Finance", "Tools"],
    eligibility: {
      en: "Ask your upazila agriculture office who can apply, if it is open.",
      bn: "চালু থাকলে কারা আবেদন করতে পারবেন, উপজেলা কৃষি অফিসে জেনে নিন।"
    },
    howToApply: {
      en: "Go and talk to your Upazila Agriculture Officer (UAO). They will help you fill the form for the machines.",
      bn: "আপনার উপজেলা কৃষি কর্মকর্তার (UAO) সাথে গিয়ে কথা বলুন। তারা আপনাকে যন্ত্রপাতির ফরম পূরণ করতে সাহায্য করবে।"
    },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://moa.gov.bd/"]
  },
  {
    id: "irrigation-scheme",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Irrigation Scheme Service", bn: "সেচ স্কিম পরিষেবা" },
    description: {
      en: "Group access to irrigation equipment under designated government projects.",
      bn: "নির্ধারিত সরকারি প্রকল্পের অধীনে সেচ যন্ত্রপাতির গ্রুপ অ্যাক্সেস।"
    },
    provider: "Ministry of Agriculture",
    status: "Live",
    benefits: {
      en: "Reduced electricity rates for irrigation and shared machinery costs.",
      bn: "সেচের জন্য সুলভ বিদ্যুৎ দর এবং যন্ত্রপাতির খরচ ভাগাভাগি।"
    },
    deadline: {
      en: "Seasonal Registration",
      bn: "মৌসুমি নিবন্ধন"
    },
    contactInfo: {
      en: "BADC or Local Agriculture Office.",
      bn: "বিএডিসি বা স্থানীয় কৃষি অফিস।"
    },
    tags: ["Irrigation", "Resources", "Support"],
    eligibility: {
      en: "Groups of farmers (5 or more) who need water for their crops can get this support.",
      bn: "৫ জন বা তার বেশি কৃষকের দল যাদের ফসলের জন্য পানির প্রয়োজন, তারা এই সহায়তা পেতে পারেন।"
    },
    howToApply: {
      en: "Contact your local BADC office or talk to the local Krishi Officer about forming a group for irrigation.",
      bn: "আপনার স্থানীয় বিএডিসি অফিসে যোগাযোগ করুন অথবা সেচের জন্য দল গঠন সম্পর্কে স্থানীয় কৃষি কর্মকর্তার সাথে কথা বলুন।"
    },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://badc.gov.bd/"]
  },
  {
    id: "gov-paddy-procurement",
    eligibilityTags: tags({ crops: ['paddy'], provider: 'government' }),
    title: { en: "Government Paddy/Rice Procurement", bn: "সরকারি ধান/চাল সংগ্রহ" },
    description: {
      en: "Sell seasonal produce directly to the government at official procurement rates.",
      bn: "অফিসিয়াল সংগ্রহের হার অনুযায়ী মৌসুমি পণ্য সরাসরি সরকারের কাছে বিক্রি করুন।"
    },
    provider: "Directorate General of Food",
    status: "Live seasonal channel",
    benefits: {
      en: "Sell at the official procurement rate. Check the current rate and payment method with your local food office.",
      bn: "সরকারি সংগ্রহ মূল্যে বিক্রি করুন। বর্তমান দর ও পেমেন্টের নিয়ম স্থানীয় খাদ্য অফিসে জেনে নিন।"
    },
    deadline: {
      en: "Seasonal (Aman/Boro cycles)",
      bn: "মৌসুমি (আমন/বোরো চক্র)"
    },
    contactInfo: {
      en: "Download 'Krishoker App' or visit Local Supply Depot (LSD).",
      bn: "'কৃষকের অ্যাপ' ডাউনলোড করুন বা স্থানীয় গুদামে (LSD) যোগাযোগ করুন।"
    },
    tags: ["Selling", "Market", "Paddy Support"],
    eligibility: {
      en: "Any farmer who has paddy to sell and is registered in the government list can sell here.",
      bn: "যে কোনো কৃষকের কাছে ধান বিক্রির জন্য থাকলে এবং সরকারি তালিকায় নাম থাকলে এখানে বিক্রি করতে পারেন।"
    },
    howToApply: {
      en: "Use the 'Krishoker App' on your phone to register your name or visit the local government food godown (LSD).",
      bn: "আপনার ফোনের 'কৃষকের অ্যাপ' ব্যবহার করে নাম নিবন্ধন করুন অথবা স্থানীয় সরকারি খাদ্য গুদামে (LSD) যোগাযোগ করুন।"
    },
    crops: ["paddy"],
    districts: ["all"],
    sourceLinks: ["https://dgfood.gov.bd/"]
  },
  {
    id: "krishi-call-centre",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Krishi Call Centre (16123)", bn: "কৃষি কল সেন্টার (১৬১২৩)" },
    description: { en: "Advice by phone on crops, pests and farming.", bn: "ফসল, পোকা ও চাষাবাদ নিয়ে ফোনে পরামর্শ।" },
    provider: "Agricultural Information Service (AIS)",
    status: "Live",
    benefits: {
      en: "Advice from government agriculture officers.",
      bn: "সরকারি কৃষি কর্মকর্তাদের পরামর্শ।"
    },
    deadline: { en: "No last date", bn: "কোনো শেষ তারিখ নেই" },
    contactInfo: { en: "Dial 16123", bn: "১৬১২৩ নম্বরে ডায়াল করুন" },
    tags: ["Assistance", "Support", "Helpline"],
    eligibility: { en: "Any farmer or citizen.", bn: "যেকোনো কৃষক বা নাগরিক।" },
    howToApply: { en: "Call 16123 from any mobile phone. Your phone company may charge for the call.", bn: "যেকোনো মোবাইল ফোন থেকে ১৬১২৩ নম্বরে কল করুন। কলের খরচ লাগতে পারে।" },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://ais.gov.bd/"]
  },
  {
    id: "loan-waiver-10k",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Small Agri-Loan Waiver", bn: "স্বল্প কৃষি ঋণ মওকুফ" },
    description: { en: "Waiver of principal and interest on overdue agricultural loans up to Tk 10,000.", bn: "১০,০০০ টাকা পর্যন্ত বকেয়া কৃষি ঋণের আসল ও সুদ মওকুফ।" },
    provider: "Government / Banking System",
    status: "Approved",
    benefits: { en: "Debt relief for marginal farmers.", bn: "প্রান্তিক কৃষকদের জন্য ঋণ মুক্তি।" },
    tags: ["Finance", "Relief"],
    eligibility: { en: "Borrowers with overdue loans at or below Tk 10,000.", bn: "যাদের ১০,০০০ টাকা বা তার কম বকেয়া ঋণ রয়েছে এমন ঋণগ্রহীতা।" },
    howToApply: { en: "Processed through respective banks; check with your local bank branch.", bn: "সংশ্লিষ্ট ব্যাংকের মাধ্যমে প্রক্রিয়াজাত করা হয়; আপনার স্থানীয় ব্যাংক শাখায় যোগাযোগ করুন।" },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://bangla.bdnews24.com/bangladesh/88374bcbb0d2"]
  },
  {
    id: "fertilizer-subsidy",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Fertilizer Price Subsidy", bn: "সার মূল্য ভর্তুকি" },
    description: { en: "Government provides Urea, TSP, DAP, and MOP fertilizers at highly subsidized prices through licensed dealers.", bn: "সরকার লাইসেন্সপ্রাপ্ত ডিলারদের মাধ্যমে ইউরিয়া, টিএসপি, ডিএপি এবং এমওপি সার অত্যন্ত ভর্তুকি মূল্যে প্রদান করে।" },
    provider: "Ministry of Agriculture / BADC",
    status: "Live",
    benefits: {
      en: "Fertiliser at the price set by the government.",
      bn: "সরকার ঠিক করা দামে সার।"
    },
    tags: ["Inputs", "Finance", "Resources"],
    eligibility: { en: "Farmers buying from a licensed dealer. Ask the dealer or upazila agriculture office whether a card is needed.", bn: "লাইসেন্স করা ডিলারের কাছ থেকে যে কৃষক সার কেনেন। কার্ড লাগবে কি না, ডিলার বা উপজেলা কৃষি অফিসে জেনে নিন।" },
    howToApply: { en: "Buy from your local licensed fertiliser dealer and ask for a receipt.", bn: "এলাকার লাইসেন্স করা সার ডিলারের কাছ থেকে কিনুন ও রসিদ নিন।" },
    crops: ["all"],
    districts: ["all"],
    sourceLinks: ["https://badc.gov.bd/"]
  },
  {
    id: "disaster-relief-seeds",
    eligibilityTags: tags({ provider: 'government' }),
    title: { en: "Disaster Recovery Seed Support", bn: "দুর্যোগ পরবর্তী বীজ সহায়তা" },
    description: { en: "Free distribution of seeds and fertilizers to victims of floods, cyclones, or prolonged droughts.", bn: "বন্যা, ঘূর্ণিঝড় বা দীর্ঘস্থায়ী খরায় ক্ষতিগ্রস্তদের মাঝে বিনামূল্যে বীজ ও সার বিতরণ।" },
    provider: "Department of Agricultural Extension (DAE)",
    status: "Active during disasters",
    benefits: {
      en: "Free high-quality seeds (Paddy, Wheat, Mustard) to restart farming after losses.",
      bn: "ক্ষয়ক্ষতির পর চাষাবাদ পুনরায় শুরু করতে বিনামূল্যে উচ্চমানের বীজ (ধান, গম, সরিষা) প্রদান।"
    },
    tags: ["Relief", "Seeds"],
    eligibility: { en: "Marginal farmers in disaster-affected districts verified by UAO.", bn: "ইউএও দ্বারা যাচাইকৃত দুর্যোগ-কবলিত জেলার প্রান্তিক কৃষকরা।" },
    howToApply: { en: "Register your name at the local Union Parishad or Upazila Agriculture Office immediately after a disaster.", bn: "দুর্যোগের পরপরই স্থানীয় ইউনিয়ন পরিষদ বা উপজেলা কৃষি অফিসে আপনার নাম নিবন্ধন করুন।" },
    crops: ["paddy", "wheat", "mustard"],
    districts: ["all"],
    sourceLinks: ["https://dae.gov.bd/"]
  }
];

/** The seeded tags by scheme id, for Firestore records saved before tags existed. */
export const SEED_ELIGIBILITY_TAGS: Record<string, EligibilityTags> = Object.fromEntries(
  CURRENT_PDF_SCHEMES.map((s) => [s.id, s.eligibilityTags])
);

export async function seedGovSchemes() {
  const colRef = collection(db, 'gov_schemes');
  
  // 1. Clear existing documents to remove any duplicates with random IDs
  const snapshot = await getDocs(colRef);
  if (!snapshot.empty) {
    const deleteBatch = writeBatch(db);
    snapshot.forEach((d) => deleteBatch.delete(d.ref));
    await deleteBatch.commit();
  }

  // 2. Seed with deterministic IDs from CURRENT_PDF_SCHEMES
  const batch = writeBatch(db);
  CURRENT_PDF_SCHEMES.forEach((scheme) => {
    const docRef = doc(colRef, scheme.id);
    const { id, ...data } = scheme;
    batch.set(docRef, {
      ...data,
      lastUpdated: new Date().toISOString()
    });
  });
  
  await batch.commit();
}
