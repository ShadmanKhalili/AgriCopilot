import React from 'react';
import {
  Award, BookOpen, Calculator, CloudSun, FileText, HeartHandshake, Home, Landmark, MessageCircle, PhoneCall, Satellite, Sprout, TrendingUp,
} from 'lucide-react';
import type { Language } from '../utils/translations';
import { ASSISTANT_NAME, NAMES } from '../constants/names';
import { toBn } from '../utils/banglaNum';

interface Props {
  lang: Language;
}

type Text = { bn: string; en: string };

/** One card per screen: its name and what to do there, in the order a farmer meets them. */
const GUIDE: { icon: React.ComponentType<{ className?: string }>; name: Text; steps: Text[] }[] = [
  {
    icon: Home,
    name: NAMES.home,
    steps: [
      { bn: 'আগে আপনার জেলা, উপজেলা ও ফসল বেছে নিন।', en: 'First choose your district, upazila and crop.' },
      { bn: 'প্রতিদিন দেখুন আজ স্প্রে, সেচ বা সার দেওয়া যাবে কি না।', en: 'Check each day whether to spray, irrigate or fertilise.' },
    ],
  },
  {
    icon: MessageCircle,
    name: ASSISTANT_NAME,
    steps: [
      { bn: 'বাংলায় লিখে বা কথা বলে যেকোনো প্রশ্ন করুন।', en: 'Ask anything, by typing or by voice.' },
      { bn: 'খরচ বা বিক্রির কথা বললে একটি কার্ড আসবে। “হ্যাঁ” চাপলে তবেই লেখা হবে।', en: 'Mention a cost or a sale and a card appears. It is saved only when you tap yes.' },
    ],
  },
  {
    icon: Sprout,
    name: NAMES.cropDoctor,
    steps: [
      { bn: 'অসুস্থ পাতা বা ফলের পরিষ্কার ছবি তুলুন, দিনের আলোয়।', en: 'Take a clear photo of the sick leaf or fruit, in daylight.' },
      { bn: 'ওষুধ কেনার আগে কৃষি কর্মকর্তার সাথে মিলিয়ে নিন। এআই ভুল করতে পারে।', en: 'Check with an agriculture officer before buying pesticide. The AI can be wrong.' },
    ],
  },
  {
    icon: CloudSun,
    name: NAMES.weather,
    steps: [{ bn: 'আগামী কয়েক দিনের বৃষ্টি, বাতাস ও গরম দেখে কাজ ঠিক করুন।', en: 'Plan your work from the rain, wind and heat of the coming days.' }],
  },
  {
    icon: TrendingUp,
    name: NAMES.market,
    steps: [
      { bn: 'সরকারি তালিকার দাম এখানে দেখুন: পেঁয়াজ ও আলুর ঢাকার পাইকারি দাম, আর মরিচ, টমেটো ও বেগুনের আপনার বিভাগের দোকানের দাম। বেচার আগে কাছের দুই-তিনটি বাজারেও দাম জেনে নিন।', en: 'See government list prices here: Dhaka wholesale for onion and potato, and shop prices in your division for chilli, tomato and brinjal. Ask at two or three nearby markets too before you sell.' },
      { bn: 'আপনি কত দামে বেচলেন, জানালে এলাকার অন্য কৃষকের কাজে লাগে।', en: 'Report the price you got; it helps other farmers near you.' },
    ],
  },
  {
    icon: FileText,
    name: NAMES.farmRecord,
    steps: [
      { bn: 'জমি, ফসল, খরচ ও বিক্রি লিখে রাখুন। লাভ-ক্ষতি নিজে থেকে হিসাব হবে।', en: 'Note your plots, crops, costs and sales. Profit or loss is worked out for you.' },
      { bn: 'ধান, টমেটো, পেঁয়াজ, বেগুন ও মরিচে চারা লাগানোর তারিখ দিন, বীজতলার নয়।', en: 'For rice, tomato, onion, brinjal and chilli give the transplanting day, not the seedbed day.' },
    ],
  },
  {
    icon: Calculator,
    name: NAMES.profit,
    steps: [{ bn: 'চাষের আগে জমি ও খরচ বসিয়ে দেখুন কত দামে বেচলে টাকা উঠবে।', en: 'Before planting, enter land and costs to see the price at which you get your money back.' }],
  },
  {
    icon: Landmark,
    name: NAMES.schemes,
    steps: [{ bn: 'আপনার ফসল ও জেলার সাথে মেলে এমন সরকারি সহায়তা দেখুন।', en: 'See government support that fits your crop and district.' }],
  },
  {
    icon: HeartHandshake,
    name: NAMES.experts,
    steps: [{ bn: 'মানুষের পরামর্শ চাইলে অনুরোধ পাঠান। কী দেখাবেন, আপনি ঠিক করবেন।', en: 'Send a request when you want advice from a person. You choose what they see.' }],
  },
  {
    icon: Satellite,
    name: { bn: 'স্যাটেলাইট ছবি', en: 'Satellite picture' },
    steps: [{ bn: 'জমির মাঝখানে দাঁড়িয়ে নিন। ছবিতে আশপাশের জমিও থাকে।', en: 'Take it standing in the middle of your field. It covers nearby plots too.' }],
  },
  {
    icon: Award,
    name: NAMES.grading,
    steps: [{ bn: 'তোলা ফসলের ছবি দিয়ে মান কেমন, একটা ধারণা নিন।', en: 'Get an idea of quality from a photo of the harvest.' }],
  },
];

const CARD = 'bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 sm:p-5';

export default function UserGuide({ lang }: Props) {
  const bn = lang === 'bn';
  return (
    <div className="space-y-4 w-full max-w-5xl mx-auto">
      <div className="flex items-center gap-3">
        <BookOpen className="w-8 h-8 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <div>
          <h2 className="text-2xl font-black text-stone-900 dark:text-stone-50 leading-tight">{bn ? 'কীভাবে ব্যবহার করবেন' : 'How to use the app'}</h2>
          <p className="text-base text-stone-700 dark:text-stone-300">{bn ? 'কোন পাতায় কী হয়, সহজ কথায়।' : 'What each screen does, in plain words.'}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {GUIDE.map(({ icon: Icon, name, steps }) => (
          <section key={name.en} className={CARD}>
            <h3 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-stone-50">
              <Icon className="w-6 h-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
              {name[lang]}
            </h3>
            <ul className="mt-2 list-disc pl-5 space-y-1.5 text-base leading-relaxed text-stone-800 dark:text-stone-200">
              {steps.map((step) => <li key={step.en}>{step[lang]}</li>)}
            </ul>
          </section>
        ))}
      </div>

      <section className={CARD}>
        <h3 className="text-lg font-bold text-stone-900 dark:text-stone-50">{bn ? 'দিনে কতবার এআই ব্যবহার করা যায়' : 'How often you can use the AI each day'}</h3>
        <ul className="mt-2 list-disc pl-5 space-y-1.5 text-base text-stone-800 dark:text-stone-200">
          <li>{bn ? `অতিথি: ${toBn(10)} বার` : 'Guest: 10 times'}</li>
          <li>{bn ? `নিজের অ্যাকাউন্ট: ${toBn(100)} বার` : 'With your own account: 100 times'}</li>
        </ul>
        <p className="mt-2 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'আবহাওয়া, বাজার দর ও খাতা যতবার খুশি দেখা যায়। টাকা লাগে না।' : 'Weather, market prices and your record can be opened as often as you like. There is no charge.'}
        </p>
      </section>

      <section className="bg-emerald-900 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold">{bn ? 'কৃষি কল সেন্টার (সরকারি)' : 'Krishi Call Centre (government)'}</h3>
          <p className="text-base text-emerald-100">
            {bn ? 'মানুষের সাথে কথা বলতে ফোন করুন। কলের খরচ লাগতে পারে।' : 'Call to talk to a person. Your phone company may charge for the call.'}
          </p>
        </div>
        <a href="tel:16123" className="inline-flex min-h-[48px] items-center justify-center gap-2 px-5 rounded-xl bg-white text-emerald-950 text-lg font-bold shrink-0">
          <PhoneCall className="w-5 h-5" aria-hidden="true" />
          {bn ? '১৬১২৩ কল করুন' : 'Call 16123'}
        </a>
      </section>
    </div>
  );
}
