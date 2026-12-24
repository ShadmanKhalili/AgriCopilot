import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Apple,
  Beef,
  Bug,
  Carrot,
  Check,
  ChevronLeft,
  ImageIcon,
  RotateCw,
  ChevronRight,
  CloudRain,
  Layers,
  Loader2,
  Mic,
  Package,
  PhoneCall,
  ShieldCheck,
  Sprout,
  TrendingUp,
  Wheat,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { toAsciiDigits } from '../utils/prescriptionData';
import { useAuth } from './AuthProvider';
import {
  buildConsentSnapshot,
  createConsultation,
  describeError,
} from '../services/expertService';
import { fetchFarmerProfile } from '../utils/farmerProfiler';
import {
  CONSENT_ITEMS,
  EXPERT_CATEGORIES,
  affiliationLabel,
  rankExperts,
  SLA_MINUTES,
  type ConsentKey,
  type ConsultationUrgency,
  type ExpertPublic,
  type ExpertRequestSeed,
} from '../utils/expertTypes';
import { geoData } from '../utils/geoData';
import toBn from '../utils/banglaNum';
import { audioFeedback } from '../utils/audioFeedback';
import ListenButton from './ui/ListenButton';
import { useAppSettings } from '../context/AppSettingsContext';
import { WIZARD_QUESTIONS, wizardSteps, type WizardStep } from './expert/wizardSteps';
import PhotoPicker, { type PickedPhoto } from './expert/PhotoPicker';
import { uploadConsultationPhotos } from '../services/expertPhotos';
import { photoSrc } from '../utils/imageCompress';

const CATEGORY_ICONS: Record<string, any> = {
  crop_disease: Bug,
  soil_fertilizer: Layers,
  weather_damage: CloudRain,
  rice: Wheat,
  vegetables: Carrot,
  horticulture: Apple,
  livestock: Beef,
  post_harvest: Package,
  market_credit: TrendingUp,
};

interface ExpertRequestWizardProps {
  lang: 'bn' | 'en';
  isOpen: boolean;
  onClose: () => void;
  seed?: ExpertRequestSeed | null;
  experts: ExpertPublic[];
  preselectedExpertUid?: string | null;
  previousConsultations?: string[];
  onCreated: (consultationId: string) => void;
}

export default function ExpertRequestWizard({
  lang,
  isOpen,
  onClose,
  seed,
  experts,
  preselectedExpertUid,
  previousConsultations = [],
  onCreated,
}: ExpertRequestWizardProps) {
  const bn = lang === 'bn';
  const { user, userProfile, userRole } = useAuth();

  const { place } = useAppSettings();
  const [step, setStep] = useState<WizardStep>('topic');
  const [category, setCategory] = useState(seed?.category || 'crop_disease');
  const [crop, setCrop] = useState(seed?.crop || '');
  const [symptoms, setSymptoms] = useState(seed?.diagnosisSummary || '');
  const [urgency, setUrgency] = useState<ConsultationUrgency>('urgent');
  const [consent, setConsent] = useState<Record<ConsentKey, boolean>>(() => {
    const base = {} as Record<ConsentKey, boolean>;
    CONSENT_ITEMS.forEach((item) => (base[item.id] = item.defaultOn));
    return base;
  });
  const [profile, setProfile] = useState<any | null>(null);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [upazilaName, setUpazilaName] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [selectedExpertUid, setSelectedExpertUid] = useState<string | null>(preselectedExpertUid || null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const lastNextRef = useRef(0);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  // Set once the request exists but some photos were not saved.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [failedSlots, setFailedSlots] = useState<number[]>([]);
  const [isRetrying, setIsRetrying] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep('topic');
    setCategory(seed?.category || 'crop_disease');
    setCrop(seed?.crop || '');
    setSymptoms(seed?.diagnosisSummary || '');
    setSelectedExpertUid(preselectedExpertUid || null);
    setGpsCoords(null);
    // The area the farmer already chose in the app; they see it and can change it.
    if (place?.district && !districtName) {
      setDistrictName(place.district);
      setUpazilaName(place.upazila || '');
    }
    setPhotos([]);
    setCreatedId(null);
    setFailedSlots([]);
    const base = {} as Record<ConsentKey, boolean>;
    CONSENT_ITEMS.forEach((item) => (base[item.id] = item.defaultOn));
    setConsent(base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, seed, preselectedExpertUid]);

  useEffect(() => {
    if (!isOpen || !user?.uid) return;
    fetchFarmerProfile(user.uid)
      .then((p) => {
        setProfile(p);
        if (p?.locationDistrict) {
          // Both together, so one district never carries another's upazila.
          setDistrictName(p.locationDistrict);
          setUpazilaName(p.locationUpazila || '');
        }
        if (!crop && p?.primaryCrop) setCrop(p.primaryCrop);
      })
      .catch((e) => console.warn('Farmer profile not available for consent snapshot:', e?.code || e));
    if (user.phoneNumber) setPhoneNumber((prev) => prev || user.phoneNumber || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.uid]);

  const consentScope = useMemo(
    () => (Object.keys(consent) as ConsentKey[]).filter((k) => consent[k]),
    [consent]
  );

  // Nobody answers a demo profile, so a farmer's request must never go to one.
  // Only the owner can pick them, to demonstrate the flow.
  const bookable = useMemo(
    () => (userRole === 'admin' ? experts : experts.filter((e) => !e.isDemo)),
    [experts, userRole]
  );

  const ranked = useMemo(() => {
    const top = rankExperts(bookable, { district: districtName, upazila: upazilaName, category, crop }, 3);
    // Keep a hand-picked expert visible even when they are outside the top 3.
    const picked = preselectedExpertUid
      ? bookable.find((e) => e.uid === preselectedExpertUid)
      : null;
    if (picked && !top.some((e) => e.uid === picked.uid)) return [picked, ...top].slice(0, 3);
    return top;
  }, [bookable, districtName, upazilaName, category, crop, preselectedExpertUid]);

  const selectedExpert = useMemo(() => {
    const picked = selectedExpertUid ? bookable.find((e) => e.uid === selectedExpertUid) : null;
    if (picked) return picked;
    // A stale hand-picked id must not silently fall back to a different person.
    if (selectedExpertUid) return null;
    return ranked[0] || null;
  }, [bookable, selectedExpertUid, ranked]);

  const selectedDistrict = geoData.find((d) => d.name === districtName);

  const voiceFailed = () => {
    setIsListening(false);
    toast.error(bn ? 'কথা শোনা যায়নি। আবার বলুন, অথবা লিখে দিন।' : 'Could not hear you. Try again, or type it.', { id: 'voice-failed' });
  };

  const startVoiceInput = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast.error(bn ? 'এই ব্রাউজারে ভয়েস লেখা সমর্থিত নয় — লিখুন।' : 'Voice input not supported here.');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'bn-BD';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) setSymptoms((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      rec.onend = () => setIsListening(false);
      // 'aborted' is the farmer's own tap on stop.
      rec.onerror = (event: any) => (event?.error === 'aborted' ? setIsListening(false) : voiceFailed());
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch (e) {
      voiceFailed();
    }
  };

  const stopVoiceInput = () => {
    try {
      recognitionRef.current?.stop();
    } catch (e) {
      // ignore
    }
    setIsListening(false);
  };

  const requestGpsConsent = () => {
    if (!navigator.geolocation) {
      toast.error(bn ? 'এই ব্রাউজারে অবস্থান পাওয়া যাচ্ছে না।' : 'Location is not available in this browser.');
      return;
    }
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGpsCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
        setConsent((prev) => ({ ...prev, gps: true }));
        setIsLocatingGps(false);
        toast.success(bn ? 'মাঠের অবস্থান যোগ হয়েছে।' : 'Field location added.');
      },
      () => {
        setIsLocatingGps(false);
        toast.error(
          bn
            ? 'অবস্থানের অনুমতি পাওয়া যায়নি — এটি ছাড়াই অনুরোধ পাঠাতে পারবেন।'
            : 'Location permission was not granted — you can still send the request.'
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    );
  };

  const toggleConsentItem = (id: ConsentKey) => {
    audioFeedback.playTactileClick();
    if (id === 'gps' && !consent.gps) {
      requestGpsConsent();
      return;
    }
    setConsent((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSubmit = async () => {
    if (!user?.uid || !selectedExpert) return;
    if (!symptoms.trim()) {
      toast.error(bn ? 'সমস্যাটি একটু লিখুন বা বলুন।' : 'Please describe the problem.');
      setStep('problem');
      return;
    }
    if (consent.phone && phoneNumber.replace(/\D/g, '').length < 10) {
      toast.error(
        bn
          ? 'কলব্যাকের জন্য সঠিক মোবাইল নম্বর দিন, অথবা নম্বর শেয়ার করা বন্ধ করুন।'
          : 'Enter a valid mobile number, or turn off phone sharing.'
      );
      setStep('consent');
      return;
    }
    setIsSubmitting(true);
    try {
      const snapshot = buildConsentSnapshot(consentScope, profile, seed || undefined, {
        crop,
        district: districtName,
        upazila: upazilaName,
        phone: consent.phone ? phoneNumber : '',
        previousConsultations,
      });
      const id = await createConsultation({
        farmerId: user.uid,
        farmerName: profile?.fullName || userProfile?.name || user.displayName || (bn ? 'কৃষক' : 'Farmer'),
        expert: selectedExpert,
        urgency,
        category,
        crop,
        symptoms,
        lang,
        district: districtName,
        upazila: upazilaName,
        gps: consent.gps ? gpsCoords || undefined : undefined,
        consentScope,
        consentSnapshot: snapshot,
        seed: seed || undefined,
      });
      audioFeedback.playTactileClick();

      // Photos go only with consent. A photo that fails must not undo the
      // request: it is already sent; the farmer is told which photos are
      // missing and can retry.
      if (consent.photos && photos.length > 0) {
        const result = await uploadConsultationPhotos(
          id,
          photos.map((photo, slot) => ({ slot, photo })),
          user.uid
        );
        if (result.failed.length > 0) {
          setCreatedId(id);
          setFailedSlots(result.failed.map((f) => f.index).sort((a, b) => a - b));
          toast.error(
            bn
              ? 'অনুরোধ পাঠানো হয়েছে, কিন্তু কিছু ছবি যায়নি।'
              : 'Request sent, but some photos were not sent.'
          );
          return;
        }
      }

      toast.success(
        bn ? 'অনুরোধ পাঠানো হয়েছে — বিশেষজ্ঞ শীঘ্রই দেখবেন।' : 'Request sent — the expert will review it soon.'
      );
      onCreated(id);
    } catch (error: any) {
      toast.error(describeError(error, lang));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryPhotos = async () => {
    if (!createdId || !user?.uid || failedSlots.length === 0) return;
    setIsRetrying(true);
    try {
      const result = await uploadConsultationPhotos(
        createdId,
        failedSlots.filter((slot) => photos[slot]).map((slot) => ({ slot, photo: photos[slot] })),
        user.uid
      );
      const stillFailed = result.failed.map((f) => f.index).sort((a, b) => a - b);
      setFailedSlots(stillFailed);
      if (stillFailed.length === 0) {
        toast.success(bn ? 'সব ছবি পাঠানো হয়েছে।' : 'All photos sent.');
        onCreated(createdId);
      } else {
        toast.error(
          bn
            ? 'এখনও কিছু ছবি যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।'
            : 'Some photos still did not send. Check your connection and retry.'
        );
      }
    } finally {
      setIsRetrying(false);
    }
  };

  if (!isOpen) return null;

  const steps = wizardSteps(!profile?.locationDistrict, step);
  const stepIndex = steps.indexOf(step);
  const isLast = stepIndex === steps.length - 1;

  /** The one question on this screen, with a button that reads it aloud. */
  const question = (extra = '') => (
    <div className="flex items-center justify-between gap-3">
      <p className="text-lg font-black leading-snug text-slate-900 dark:text-emerald-100">{WIZARD_QUESTIONS[step][lang]}</p>
      <ListenButton key={step} text={`${WIZARD_QUESTIONS[step][lang]} ${extra}`} lang={lang} variant="icon" className="shrink-0" />
    </div>
  );
  const slide = { initial: { opacity: 0, x: 12 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -12 }, transition: { duration: 0.12 } };

  return (
    <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-[#0c1c13] rounded-t-3xl sm:rounded-3xl border border-emerald-200 dark:border-emerald-800/60 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={bn ? 'বিশেষজ্ঞের কাছে সাহায্য চাই' : 'Request human expert help'}
      >
        <div className="sticky top-0 z-10 bg-gradient-to-r from-emerald-700 to-green-600 dark:from-emerald-800 dark:to-emerald-700 text-white p-4 sm:p-5 rounded-t-3xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-6 h-6 shrink-0" />
              <h3 className="font-black text-base leading-tight truncate">
                {bn ? 'মানুষ বিশেষজ্ঞের কাছে সাহায্য চান' : 'Ask a human expert'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => (createdId ? onCreated(createdId) : onClose())}
              aria-label={bn ? 'বন্ধ করুন' : 'Close'}
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-2xl bg-white/15 hover:bg-white/25 active:scale-90 transition-all shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {!createdId && (
            <div className="mt-3">
              <p className="text-sm font-bold">
                {bn ? `ধাপ ${toBn(stepIndex + 1)}/${toBn(steps.length)}` : `Step ${stepIndex + 1} of ${steps.length}`}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5" aria-hidden="true">
                {steps.map((id, idx) => (
                  <div key={id} className={`h-1.5 flex-1 rounded-full transition-all ${idx <= stepIndex ? 'bg-white' : 'bg-white/25'}`} />
                ))}
              </div>
            </div>
          )}
        </div>

        {createdId ? (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
              <p className="text-sm font-black text-emerald-900 dark:text-emerald-100 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                {bn ? 'আপনার অনুরোধ পাঠানো হয়েছে।' : 'Your request was sent.'}
              </p>
            </div>
            {failedSlots.length > 0 && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-800 space-y-3">
                <p className="text-sm font-black text-amber-900 dark:text-amber-100">
                  {bn
                    ? `এই ${toBn(failedSlots.length)}টি ছবি বিশেষজ্ঞের কাছে যায়নি:`
                    : `${failedSlots.length === 1 ? 'This photo was' : `These ${failedSlots.length} photos were`} not sent to the expert:`}
                </p>
                <ul className="flex flex-wrap gap-3">
                  {failedSlots.map((slot) => {
                    const photo = photos[slot];
                    const src = photo ? photoSrc(photo.mimeType, photo.base64) : null;
                    const label = bn ? `ছবি ${toBn(slot + 1)}` : `Photo ${slot + 1}`;
                    return (
                      <li key={slot} className="flex flex-col items-center gap-1">
                        <span className="w-20 h-20 rounded-xl overflow-hidden border-2 border-amber-300 dark:border-amber-700 bg-stone-100 dark:bg-stone-800 block">
                          {src && <img src={src} alt={bn ? `পাঠানো যায়নি: ${label}` : `Not sent: ${label}`} className="w-full h-full object-cover" />}
                        </span>
                        <span className="text-sm font-bold text-amber-900 dark:text-amber-100">{label}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                  {bn
                    ? 'ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন। ছবি ছাড়াও বিশেষজ্ঞ আপনার অনুরোধ দেখতে পাবেন।'
                    : 'Check your internet and try again. The expert can still see your request without them.'}
                </p>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-3">
              {failedSlots.length > 0 && (
                <button
                  type="button"
                  disabled={isRetrying}
                  onClick={handleRetryPhotos}
                  className="flex-1 min-h-[52px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60"
                >
                  {isRetrying ? <Loader2 className="w-5 h-5 animate-spin" /> : <RotateCw className="w-5 h-5" />}
                  {bn ? 'ছবিগুলো আবার পাঠান' : 'Send photos again'}
                </button>
              )}
              <button
                type="button"
                disabled={isRetrying}
                onClick={() => onCreated(createdId)}
                className="flex-1 min-h-[52px] rounded-2xl border-2 border-stone-200 dark:border-stone-700 text-slate-700 dark:text-slate-200 font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {failedSlots.length > 0
                  ? bn
                    ? 'ছবি ছাড়াই এগিয়ে যান'
                    : 'Continue without them'
                  : bn
                  ? 'অনুরোধ খুলুন'
                  : 'Open my request'}
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
        <div className="p-4 sm:p-5 space-y-5">
          <AnimatePresence mode="wait">
            {step === 'topic' && (
              <motion.div key="topic" {...slide} className="space-y-4">
                {question(EXPERT_CATEGORIES.map((cat) => (bn ? cat.bn : cat.en)).join(', '))}
                <div className="grid grid-cols-2 gap-2.5">
                  {EXPERT_CATEGORIES.map((cat) => {
                    const Icon = CATEGORY_ICONS[cat.id] || Sprout;
                    const active = category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          audioFeedback.playTactileClick();
                          setCategory(cat.id);
                        }}
                        className={`min-h-[52px] px-3 rounded-2xl border-2 text-left transition-all active:scale-[0.98] flex items-center gap-2.5 ${
                          active
                            ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-300 dark:text-emerald-950 dark:border-emerald-300'
                            : 'bg-white dark:bg-stone-900 text-slate-700 dark:text-slate-200 border-stone-200 dark:border-stone-700'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-bold leading-tight">{bn ? cat.bn : cat.en}</span>
                      </button>
                    );
                  })}
                </div>

              </motion.div>
            )}

            {step === 'crop' && (
              <motion.div key="crop" {...slide} className="space-y-4">
                {question()}
                <input
                  value={crop}
                  onChange={(e) => setCrop(e.target.value)}
                  aria-label={WIZARD_QUESTIONS.crop[lang]}
                  className="w-full min-h-[56px] px-4 rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-base font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  placeholder={bn ? 'যেমন: ধান, টমেটো' : 'e.g. rice, tomato'}
                />
              </motion.div>
            )}

            {step === 'place' && (
              <motion.div key="place" {...slide} className="space-y-4">
                {question()}
                    <label className="block">
                      <span className="text-sm font-black text-slate-700 dark:text-slate-200">
                        {bn ? 'জেলা' : 'District'}
                      </span>
                      <select
                        value={districtName}
                        onChange={(e) => {
                          setDistrictName(e.target.value);
                          setUpazilaName('');
                        }}
                        className="mt-1.5 w-full min-h-[48px] px-3 rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      >
                        <option value="">{bn ? 'জেলা নির্বাচন' : 'Select district'}</option>
                        {geoData.map((d) => (
                          <option key={d.id} value={d.name}>
                            {bn ? d.bn_name : d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                {selectedDistrict && (
                  <label className="block">
                    <span className="text-sm font-black text-slate-700 dark:text-slate-200">
                      {bn ? 'উপজেলা' : 'Upazila'}
                    </span>
                    <select
                      value={upazilaName}
                      onChange={(e) => setUpazilaName(e.target.value)}
                      className="mt-1.5 w-full min-h-[48px] px-3 rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="">{bn ? 'উপজেলা নির্বাচন' : 'Select upazila'}</option>
                      {selectedDistrict.upazilas?.map((u) => (
                        <option key={u.id} value={u.name}>
                          {bn ? u.bn_name : u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

              </motion.div>
            )}

            {step === 'problem' && (
              <motion.div key="problem" {...slide} className="space-y-4">
                {question()}
                <div>
                    <button
                      type="button"
                      onClick={isListening ? stopVoiceInput : startVoiceInput}
                      className={`w-full min-h-[56px] px-3 rounded-2xl text-base font-black flex items-center justify-center gap-2 transition-all active:scale-95 ${
                        isListening
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200'
                      }`}
                    >
                      <Mic className="w-4 h-4" />
                      {isListening ? (bn ? 'থামান' : 'Stop') : bn ? 'বলে বলুন' : 'Speak'}
                    </button>
                  <textarea
                    aria-label={WIZARD_QUESTIONS.problem[lang]}
                    value={symptoms}
                    onChange={(e) => setSymptoms(e.target.value)}
                    rows={4}
                    className="mt-3 w-full px-4 py-3 rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-base font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    placeholder={bn ? 'যেমন: ধানের পাতায় বাদামি দাগ, ১০ দিন ধরে...' : 'e.g. brown spots on rice leaves for 10 days...'}
                  />
                </div>
              </motion.div>
            )}

            {step === 'photos' && (
              <motion.div key="photos" {...slide} className="space-y-4">
                {question()}
                <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} disabled={isSubmitting} />
                {photos.length === 0 && (seed?.photosCount || 0) > 0 && (
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    {bn
                      ? 'এআই পরীক্ষার ছবিগুলো নিজে থেকে বিশেষজ্ঞের কাছে যায় না। দেখাতে চাইলে এখানে আবার যোগ করুন।'
                      : 'Photos from the AI check are not sent to the expert on their own. Add them here if you want the expert to see them.'}
                  </p>
                )}
              </motion.div>
            )}

            {step === 'urgency' && (
              <motion.div key="urgency" {...slide} className="space-y-3">
                {question(bn ? 'এখনই জরুরি, আজকের মধ্যে, না সাধারণ প্রশ্ন?' : 'Emergency now, today, or a general question?')}
                {(
                  [
                    { id: 'emergency', icon: AlertTriangle, bn: 'এখনই জরুরি', en: 'Emergency now' },
                    { id: 'urgent', icon: PhoneCall, bn: 'আজকের মধ্যে', en: 'Today' },
                    { id: 'general', icon: Sprout, bn: 'সাধারণ প্রশ্ন', en: 'General question' },
                  ] as { id: ConsultationUrgency; icon: any; bn: string; en: string }[]
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = urgency === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        audioFeedback.playTactileClick();
                        setUrgency(opt.id);
                      }}
                      className={`w-full min-h-[64px] px-4 rounded-2xl border-2 text-left flex items-center justify-between gap-3 transition-all active:scale-[0.98] ${
                        active
                          ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-300 dark:text-emerald-950 dark:border-emerald-300'
                          : 'bg-white dark:bg-stone-900 text-slate-700 dark:text-slate-200 border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-5 h-5 shrink-0" />
                        <span className="text-sm font-black">{bn ? opt.bn : opt.en}</span>
                      </span>
                      <span className={`text-sm font-bold ${active ? 'text-white/90 dark:text-emerald-900' : 'text-slate-500 dark:text-slate-400'}`}>
                        {bn
                          ? `উত্তর লক্ষ্য ${toBn(SLA_MINUTES[opt.id] < 60 ? SLA_MINUTES[opt.id] + ' মিনিট' : SLA_MINUTES[opt.id] / 60 + ' ঘণ্টা')}`
                          : `Target ${SLA_MINUTES[opt.id] < 60 ? SLA_MINUTES[opt.id] + ' min' : SLA_MINUTES[opt.id] / 60 + ' h'}`}
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            )}

            {step === 'consent' && (
              <motion.div key="consent" {...slide} className="space-y-3">
                {question(
                  bn
                    ? 'শুধু আপনি যা অনুমতি দেবেন তা-ই দেখবেন, ৭ দিনের জন্য। যেকোনো সময় বাতিল করতে পারবেন।'
                    : 'Only what you allow, for 7 days. You can revoke any time.'
                )}
                <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
                  <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                    {bn
                      ? `শুধু আপনি যা অনুমতি দেবেন তা-ই দেখবেন, ${toBn(7)} দিনের জন্য। যেকোনো সময় বাতিল করতে পারবেন।`
                      : 'Only what you allow, for 7 days. You can revoke any time.'}
                  </p>
                </div>
                {CONSENT_ITEMS.map((item) => {
                  const active = consent[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleConsentItem(item.id)}
                      disabled={isLocatingGps && item.id === 'gps'}
                      className={`w-full min-h-[60px] px-4 rounded-2xl border-2 text-left flex items-center justify-between gap-3 transition-all active:scale-[0.98] disabled:opacity-70 ${
                        active
                          ? 'bg-emerald-50 border-emerald-500 dark:bg-emerald-950/60 dark:border-emerald-500'
                          : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700'
                      }`}
                      aria-pressed={active}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-black text-slate-900 dark:text-white">
                          {bn ? item.bn : item.en}
                        </span>
                        <span className="block text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                          {isLocatingGps && item.id === 'gps'
                            ? bn
                              ? 'অবস্থান খোঁজা হচ্ছে...'
                              : 'Finding your location...'
                            : item.id === 'photos'
                            ? photos.length > 0
                              ? bn
                                ? `আপনার বেছে নেওয়া ${toBn(photos.length)}টি ছবি`
                                : `The ${photos.length} photo${photos.length === 1 ? '' : 's'} you chose`
                              : bn
                              ? 'আগের ধাপে ছবি যোগ করুন'
                              : 'Add photos in the photo step'
                            : bn
                            ? item.detailBn
                            : item.detailEn}
                        </span>
                      </span>
                      <span
                        className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                          active ? 'bg-emerald-600' : 'bg-stone-300 dark:bg-stone-600'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                            active ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  );
                })}

                {photos.length > 0 && (
                  <div
                    className={`p-3 rounded-2xl border text-sm font-medium flex items-start gap-2 ${
                      consent.photos
                        ? 'bg-sky-50 border-sky-200 text-sky-900 dark:bg-sky-950/40 dark:border-sky-900 dark:text-sky-100'
                        : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-100'
                    }`}
                  >
                    <ImageIcon className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>
                      {consent.photos
                        ? bn
                          ? `আপনার ${toBn(photos.length)}টি ছবি সেই বিশেষজ্ঞকে দেখানো হবে, যিনি আপনার অনুরোধটি নেবেন। অন্য কেউ দেখবেন না। সম্মতি প্রত্যাহার করলে বিশেষজ্ঞ আর ছবিগুলো দেখতে পারবেন না।`
                          : `Your ${photos.length} photo${photos.length === 1 ? '' : 's'} will be shown to the expert who takes your case, and to no one else. If you revoke consent, the expert can no longer see them.`
                        : bn
                        ? 'ছবি শেয়ার বন্ধ — আপনার ছবিগুলো পাঠানো হবে না।'
                        : 'Photo sharing is off — your photos will not be sent.'}
                    </span>
                  </div>
                )}

                {consent.phone && (
                  <label className="block">
                    <span className="text-sm font-black text-slate-700 dark:text-slate-200">
                      {bn ? 'কলব্যাকের জন্য আপনার মোবাইল নম্বর' : 'Your mobile number for callback'}
                    </span>
                    <input
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(toAsciiDigits(e.target.value).replace(/[^0-9+\- ]/g, '').slice(0, 20))}
                      inputMode="tel"
                      className="mt-1.5 w-full min-h-[48px] px-4 rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      placeholder="01XXXXXXXXX"
                    />
                    <span className="mt-1 block text-sm font-medium text-slate-500 dark:text-slate-400">
                      {bn
                        ? 'শুধু এই বিশেষজ্ঞ এই নম্বরটি দেখতে পাবেন, সম্মতি বাতিল করলে আর দেখতে পারবেন না।'
                        : 'Only this expert can see it, and only while your consent is valid.'}
                    </span>
                  </label>
                )}
              </motion.div>
            )}

            {step === 'expert' && (
              <motion.div key="expert" {...slide} className="space-y-3">
                {question(ranked.map((e) => e.displayName).join(', '))}
                {ranked.length === 0 ? (
                  <div className="p-5 rounded-3xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-800 text-center space-y-2">
                    <p className="text-sm font-black text-amber-900 dark:text-amber-200">
                      {bn ? 'এখন কোনো বিশেষজ্ঞ অনলাইনে নেই' : 'No expert is online right now'}
                    </p>
                    <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                      {bn
                        ? 'বিনামূল্যে সরকারি কৃষি কল সেন্টারে ফোন করুন: ১৬১২৩ (সকাল ৮টা – রাত ৮টা)'
                        : 'Call the free government Krishi Call Centre: 16123 (8 AM – 8 PM)'}
                    </p>
                    <a
                      href="tel:16123"
                      className="inline-flex min-h-[48px] items-center gap-2 px-5 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-black text-sm"
                    >
                      <PhoneCall className="w-4 h-4" />
                      {bn ? '১৬১২৩ কল করুন' : 'Call 16123'}
                    </a>
                  </div>
                ) : (
                  ranked.map((expert, idx) => {
                    const active = selectedExpert?.uid === expert.uid;
                    return (
                      <button
                        key={expert.uid}
                        type="button"
                        onClick={() => {
                          audioFeedback.playTactileClick();
                          setSelectedExpertUid(expert.uid);
                        }}
                        className={`w-full p-4 rounded-2xl border-2 text-left transition-all active:scale-[0.99] ${
                          active
                            ? 'bg-emerald-50 border-emerald-500 dark:bg-emerald-950/60 dark:border-emerald-500'
                            : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 text-white font-black flex items-center justify-center text-base shrink-0">
                            {expert.displayName?.charAt(0) || 'ক'}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-sm text-slate-900 dark:text-white truncate">
                                {expert.displayName}
                              </span>
                              {idx === 0 && !active && (
                                <span className="text-sm font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                                  {bn ? 'সেরা মিল' : 'Best match'}
                                </span>
                              )}
                              {expert.isDemo && (
                                <span className="text-sm font-black px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200">
                                  ডেমো
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 truncate">
                              {expert.roleTitle} • {affiliationLabel(expert.affiliationType, lang)}
                            </p>
                            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {expert.ratingCount > 0
                                ? `★ ${toBn((expert.ratingAverage || 0).toFixed(1))} (${toBn(expert.ratingCount)})`
                                : bn
                                ? 'নতুন বিশেষজ্ঞ'
                                : 'New expert'}
                              {/* Only a real figure: 0 or missing means no history yet. */}
                              {expert.responseTimeMins
                                ? bn
                                  ? ` • সাধারণত ${toBn(expert.responseTimeMins)} মিনিটে উত্তর`
                                  : ` • usually ~${expert.responseTimeMins} min`
                                : ''}
                            </p>
                          </div>
                          {active && <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                        </div>
                      </button>
                    );
                  })
                )}

                {ranked.length > 0 && (
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200 dark:border-stone-800 text-sm font-medium text-slate-600 dark:text-slate-300">
                    <p className="font-black text-slate-800 dark:text-slate-100 mb-1">
                      {bn ? 'আপনার সম্মতির সারসংক্ষেপ' : 'Your consent summary'}
                    </p>
                    {consentScope.length === 0
                      ? bn
                        ? 'কিছুই শেয়ার করা হবে না — বিশেষজ্ঞের পক্ষে সাহায্য করা কঠিন হবে।'
                        : 'Nothing shared — it will be hard for the expert to help.'
                      : CONSENT_ITEMS.filter((i) => consent[i.id])
                          .map((i) =>
                            i.id === 'photos'
                              ? `${bn ? i.bn : i.en} (${bn ? toBn(photos.length) : photos.length})`
                              : bn
                              ? i.bn
                              : i.en
                          )
                          .join(' • ')}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Navigation */}
          <div className="flex items-center gap-3 pt-1">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopVoiceInput();
                  setStep(steps[Math.max(0, stepIndex - 1)]);
                }}
                className="min-h-[52px] px-5 rounded-2xl border-2 border-stone-200 dark:border-stone-700 text-slate-700 dark:text-slate-200 font-black text-sm flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
                {bn ? 'পিছনে' : 'Back'}
              </button>
            )}
            {!isLast ? (
              <button
                type="button"
                onClick={() => {
                  // A second tap while the last screen is still sliding away must not skip a question.
                  const now = Date.now();
                  if (now - lastNextRef.current < 350) return;
                  lastNextRef.current = now;
                  if (step === 'problem' && !symptoms.trim()) {
                    toast.error(bn ? 'সমস্যাটি একটু লিখুন বা বলুন।' : 'Please describe the problem.');
                    return;
                  }
                  audioFeedback.playTactileClick();
                  stopVoiceInput();
                  setStep(steps[Math.min(steps.length - 1, stepIndex + 1)]);
                }}
                className="flex-1 min-h-[52px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                {step === 'photos' && photos.length === 0
                  ? bn ? 'ছবি ছাড়া এগিয়ে যান' : 'Go on without photos'
                  : bn ? 'পরবর্তী' : 'Next'}
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting || ranked.length === 0 || !selectedExpert}
                onClick={handleSubmit}
                className="flex-1 min-h-[52px] rounded-2xl bg-gradient-to-r from-emerald-700 to-green-600 hover:from-emerald-800 hover:to-green-700 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <ShieldCheck className="w-5 h-5" />}
                {bn ? 'সম্মতি দিয়ে অনুরোধ পাঠান' : 'Consent & send request'}
              </button>
            )}
          </div>
        </div>
        )}
      </motion.div>
    </div>
  );
}
