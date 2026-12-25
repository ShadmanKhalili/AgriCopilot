import type { SpeechLang } from './speech';

/**
 * What the Listen button beside a screen's title says: what the screen is for,
 * then what to tap, told by picture and place, never by the words on a button.
 * Keep each one short, and change it when the screen changes.
 */
const GUIDES = {
  assistantStart: {
    bn: 'এখানে কৃষি সাথীর সাথে কথা বলতে পারেন। শুরু করতে মাইকের ছবি দেওয়া সবুজ বড় বোতামে চাপ দিন। পাসওয়ার্ড লাগবে না। মানুষের সাথে কথা বলতে চাইলে নিচে টেলিফোনের ছবিতে চাপ দিন।',
    en: 'Here you can talk with Krishi Sathi. To start, tap the big green button with the microphone. No password is needed. To talk with a person, tap the telephone at the bottom.',
  },
  assistant: {
    bn: 'আমি কৃষি সাথী। আজকের কাজ, আবহাওয়া, বাজারদর বা আপনার খরচ নিয়ে জিজ্ঞাসা করুন। নিচের গোল সবুজ মাইকে একবার চাপ দিয়ে কথা বলুন। উত্তর আমি পড়ে শোনাব।',
    en: 'I am Krishi Sathi. Ask me about today’s work, the weather, market prices or your costs. Tap the round green microphone at the bottom once and speak. I will read the answer aloud.',
  },
  cropDoctor: {
    bn: 'ফসলের রোগ বা পোকা চিনতে এখানে ছবি দিন। ক্যামেরার ছবি দেওয়া সবুজ বোতামে চাপ দিয়ে আক্রান্ত পাতা বা ফলের পরিষ্কার ছবি তুলুন, কাছ থেকে, দিনের আলোয়। তারপর পাতার ছবি দেওয়া সবুজ বড় বোতামে চাপ দিন।',
    en: 'Give a photo here to find a crop disease or pest. Tap the green button with the camera and take a clear photo of the affected leaf or fruit, close up, in daylight. Then tap the big green button with the leaf.',
  },
  weather: {
    bn: 'এখানে আপনার এলাকার আবহাওয়া আর খেতের কাজের পরামর্শ পাবেন। আগে এলাকা ঠিক করতে হবে। সবুজ বড় বোতামে চাপ দিন।',
    en: 'Here you get the weather for your area and what to do in the field. Your area must be set first. Tap the big green button.',
  },
  areaNeeded: {
    bn: 'এই সেবার জন্য আগে আপনার এলাকা ঠিক করতে হবে। সবুজ বড় বোতামে চাপ দিন।',
    en: 'This service needs your area first. Tap the big green button.',
  },
  profitCrop: {
    bn: 'এখানে ফসলের লাভ না ক্ষতি হবে, তার হিসাব পাবেন। তিনটি প্রশ্ন আছে। প্রথম প্রশ্ন: কোন ফসল? ফসলের ছবিতে চাপ দিন, তারপর নিচের সবুজ বোতামে।',
    en: 'Here you can work out the profit or loss on a crop. There are three questions. The first: which crop? Tap the picture of the crop, then the green button below.',
  },
  profitLand: {
    bn: 'জমি কতটুকু? উপরের ঘরে সংখ্যা দিন। তার নিচে চারটি মাপ, বাম থেকে: বিঘা, শতাংশ, একর, কাঠা। আপনার মাপে চাপ দিন, তারপর নিচের সবুজ বোতামে।',
    en: 'How much land? Put the number in the box. Below it are four units, from the left: bigha, decimal, acre, katha. Tap yours, then the green button below.',
  },
  profitPrice: {
    bn: 'প্রতি মণ কত দামে বিক্রি করবেন বলে মনে করেন? একটি সাধারণ দাম বসানো আছে। বদলাতে চাইলে মাইকের ছবিতে চাপ দিয়ে দাম মুখে বলুন। তারপর নিচের সবুজ বোতামে চাপ দিন।',
    en: 'What price per mon do you expect? A typical price is filled in. To change it, tap the microphone and say the price. Then tap the green button below.',
  },
  expertStart: {
    bn: 'এখানে মানুষ বিশেষজ্ঞের কাছে সাহায্য চাইতে পারেন। আপনি অনুমতি দিলে তবেই তিনি আপনার খামারের তথ্য দেখবেন। শুরু করতে সবুজ বড় বোতামে চাপ দিন। তাড়া থাকলে টেলিফোনের ছবিতে চাপ দিয়ে কৃষি কল সেন্টারে ফোন করুন।',
    en: 'Here you can ask a human expert for help. They see your farm information only if you allow it. To start, tap the big green button. If it is urgent, tap the telephone to call the Krishi Call Centre.',
  },
  expert: {
    bn: 'এখানে মানুষ বিশেষজ্ঞের কাছে সাহায্য চাইতে পারেন। আপনি অনুমতি দিলে তবেই তিনি আপনার খামারের তথ্য দেখবেন। তাড়া থাকলে কৃষি কল সেন্টারে ফোন করুন: ১৬১২৩।',
    en: 'Here you can ask a human expert for help. They see your farm information only if you allow it. If it is urgent, call the Krishi Call Centre: 16123.',
  },
  profile: {
    bn: 'এখানে ভাষা, এলাকা আর আপনার ফসল বদলাতে পারেন। উপরে বাংলা আর ইংরেজি, তার নিচে এলাকা, তারপর ফসল।',
    en: 'Here you can change the language, your area and your crop. Bangla and English are at the top, then the area, then the crop.',
  },
} satisfies Record<string, Record<SpeechLang, string>>;

export type ScreenGuideId = keyof typeof GUIDES;

export const screenGuide = (id: ScreenGuideId, lang: SpeechLang): string => GUIDES[id][lang];
