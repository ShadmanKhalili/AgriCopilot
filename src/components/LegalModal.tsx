import React, { useEffect } from 'react';
import { Shield, X, FileText } from 'lucide-react';
import { translations, Language } from '../utils/translations';
import { motion, AnimatePresence } from 'motion/react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
}

export default function LegalModal({ isOpen, onClose, lang }: Props) {
  const t = translations[lang];

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        />
        
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          role="dialog"
          aria-modal="true"
          className="bg-white rounded-[32px] shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="p-6 md:p-8 bg-green-900 text-white flex justify-between items-start shrink-0">
            <div className="flex items-center space-x-4">
              <div className="p-3 bg-white/10 rounded-2xl">
                <Shield className="w-8 h-8 text-green-300" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                {lang === 'bn' ? 'গোপনীয়তা নীতি ও শর্তাবলী' : 'Privacy Policy & Terms'}
              </h2>
            </div>
            <button 
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              className="p-3 min-w-[48px] min-h-[48px] flex items-center justify-center hover:bg-white/10 rounded-full transition-colors shrink-0"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* Content */}
          <div className="p-6 md:p-8 overflow-y-auto w-full custom-scrollbar text-gray-700 space-y-6 text-sm">
            
            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '১. ডেটা সংগ্রহ' : '1. Data Collection'}
              </h3>
              <p>
                {lang === 'bn'
                  ? 'সেবা দিতে AgriCopilot আপনার অবস্থান (GPS, বা ইন্টারনেট ঠিকানা থেকে আন্দাজ), আপনার দেওয়া ফসলের ছবি, লিখে বা মুখে করা প্রশ্ন, লাইভ ভিডিও ও কথা, আপনার লেখা খামারের তথ্য এবং অ্যাকাউন্টের তথ্য সংগ্রহ ও ব্যবহার করে। এগুলো রোগ নির্ণয়, কৃষি পরামর্শ, আবহাওয়া ও স্থানীয় বাজারের তথ্য দিতে লাগে।'
                  : 'To give its services, AgriCopilot collects and uses your location (from GPS, or guessed from your internet address), the crop photos you give, your typed or spoken questions, live video and voice, the farm records you enter, and basic account details. These are used for disease diagnosis, farming advice, weather and local market information.'}
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '২. ডেটা ব্যবহার ও এআই' : '2. Data Usage & AI'}
              </h3>
              {/* The app uses Google's free Gemini service, whose terms let Google use and review what is sent.
                  If billing is turned on for that project, these words must be changed. */}
              <p>
                {lang === 'bn'
                  ? 'আপনাকে উত্তর দিতে আপনি অ্যাপে যা দেন তা Google-এর AI (Gemini)-তে পাঠানো হয়: ছবি, প্রশ্ন, লাইভ ভিডিও ও কথা, আর দরকার হলে আপনার এলাকা ও খামারের তথ্য।'
                  : 'What you give the app is sent to Google\'s AI (Gemini) to answer you: your photos, questions, live video and voice, and your area and farm details where needed.'}
              </p>
              <p className="font-bold text-gray-900">
                {lang === 'bn'
                  ? 'আমরা এখন Google-এর বিনামূল্যের AI সেবা ব্যবহার করি। এর শর্ত অনুযায়ী, পাঠানো জিনিস ও তার উত্তর Google তাদের পণ্য ও AI উন্নত করতে ব্যবহার করতে পারে, এবং Google-এর লোকজন তা পড়ে বা দেখে যাচাই করতে পারেন।'
                  : 'We currently use Google\'s free AI service. Under its terms, Google may use what is sent, and the answers, to improve its products and AI, and people at Google may read or review them.'}
              </p>
              <p className="font-bold text-gray-900">
                {lang === 'bn'
                  ? 'তাই কারো মুখ, নাম, ফোন নম্বর, জাতীয় পরিচয়পত্র বা অন্য ব্যক্তিগত কিছু পাঠাবেন না।'
                  : 'So do not send anyone\'s face, name, phone number, ID card or anything else private.'}
              </p>
              <p>
                {lang === 'bn'
                  ? 'আপনার রোগ পরীক্ষার ইতিহাস আপনার অ্যাকাউন্টে রাখা হয়।'
                  : 'Your crop check history is kept in your account.'}
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '৩. সুরক্ষাবিধি এবং শর্ত' : '3. Security & Terms of Service'}
              </h3>
              <p>
                {lang === 'bn' 
                ? 'AgriCopilot একটি পরামর্শমূলক টুল। এর দেওয়া সব পরামর্শ বা বাজারের দাম ১০০% নির্ভুল না-ও হতে পারে। দয়া করে চূড়ান্ত সিদ্ধান্ত নেওয়ার আগে স্থানীয় কৃষি কর্মকর্তার সাথে যাচাই করে নেবেন। সিস্টেম অপব্যবহারের ক্ষেত্রে অ্যাকাউন্টে নিষেধাজ্ঞা দেওয়া হতে পারে।'
                : 'AgriCopilot provides advisory insights. We do not guarantee 100% accuracy of agricultural/botanical diagnoses or market prices. Always verify critical decisions with local agricultural extension officers (DAE). Abusive usage of the API through malicious uploads will result in account bans.'}
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '৪. কুকিজ ও বিজ্ঞাপন' : '4. Cookies & Advertising'}
              </h3>
              <p>
                {lang === 'bn'
                ? 'এই অ্যাপে Google AdSense-এর বিজ্ঞাপন প্রদর্শিত হতে পারে। Google ও তার পার্টনাররা কুকিজ (যেমন DoubleClick কুকি) ব্যবহার করে আপনার আগের ভিজিটের ভিত্তিতে বিজ্ঞাপন দেখাতে পারে। আপনি adssettings.google.com থেকে ব্যক্তিগতকৃত বিজ্ঞাপন বন্ধ করতে পারেন। অ্যাপের মূল কৃষি-কার্যকারিতা কুকি ছাড়াও সম্পূর্ণ ব্যবহারযোগ্য।'
                : 'This app may display ads served by Google AdSense. Google and its partners may use cookies (including the DoubleClick cookie) to serve ads based on your prior visits to this and other websites. You can opt out of personalized advertising at adssettings.google.com. Core agricultural features work fully without ad cookies.'}
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '৫. ডেটা সংরক্ষণ, মুছে ফেলা ও তৃতীয় পক্ষ' : '5. Data Retention, Deletion & Third Parties'}
              </h3>
              <p>
                {lang === 'bn'
                  ? 'আপনার রোগ নির্ণয়ের ইতিহাস আপনার অ্যাকাউন্টে থাকে, যতক্ষণ না আপনি তা মুছে ফেলেন। আপনি যেকোনো সময় আপনার তথ্য মুছে ফেলার অনুরোধ করতে পারেন। আমরা যে বাইরের সেবা ব্যবহার করি: Google (AI, মানচিত্র ও আবহাওয়া), Firebase (অ্যাকাউন্ট ও তথ্য রাখা), Netlify (অ্যাপ চালানো), Open-Meteo (আবহাওয়া), Copernicus (স্যাটেলাইট ছবি), ISRIC (মাটির তথ্য), BigDataCloud ও GeoJS (জায়গার নাম ও আন্দাজ অবস্থান), এবং Google AdSense (বিজ্ঞাপন)। যাদের দরকার হয়, তাদের কাছে আপনার অবস্থান যায়।'
                  : 'Your diagnosis history is stored in your account until you delete it. You may request deletion of your data at any time. Outside services we use: Google (AI, maps and weather), Firebase (account and data storage), Netlify (runs the app), Open-Meteo (weather), Copernicus (satellite pictures), ISRIC (soil data), BigDataCloud and GeoJS (place names and rough location), and Google AdSense (advertising). Those that need it receive your location.'}
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-600"/>
                {lang === 'bn' ? '৬. যোগাযোগ ও হালনাগাদ' : '6. Contact & Updates'}
              </h3>
              <p>
                {lang === 'bn'
                ? 'প্রশ্ন বা ডেটা-সংক্রান্ত অনুরোধের জন্য যোগাযোগ করুন: sadmankhalili@gmail.com। সর্বশেষ হালনাগাদ: ২৪ ডিসেম্বর ২০২৬।'
                : 'For questions or data requests, contact: sadmankhalili@gmail.com. Last updated: 24 December 2026.'}
              </p>
            </section>

          </div>

          {/* Footer */}
          <div className="p-6 md:p-8 bg-gray-50 border-t border-gray-100 flex justify-end shrink-0">
            <button
              onClick={onClose}
              className="min-h-[48px] bg-green-700 hover:bg-green-800 text-white font-bold py-3 px-8 rounded-xl transition-all shadow-lg shadow-green-900/20"
            >
              {lang === 'bn' ? 'আমি সম্মত' : 'I Understand & Agree'}
            </button>
          </div>

        </motion.div>
      </div>
    </AnimatePresence>
  );
}
