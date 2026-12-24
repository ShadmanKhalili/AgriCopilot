import React, { useImperativeHandle, useRef } from 'react';
import { Camera, Images } from 'lucide-react';
import type { Language } from '../../utils/translations';

export interface PhotoButtonsHandle {
  /** The camera on a phone, the file window on a computer. */
  open: () => void;
}

interface Props {
  lang: Language;
  onFiles: (files: File[]) => void;
  /** Allow several photos at once from the gallery. The camera gives one at a time. */
  multiple?: boolean;
  disabled?: boolean;
  /** For dark panels. */
  dark?: boolean;
  ref?: React.Ref<PhotoButtonsHandle>;
}

/** A phone or tablet. A computer has no camera app to open, so it gets one button. */
export const hasTouchCamera = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

const base =
  'flex-1 min-w-0 min-h-[56px] px-3 py-2 rounded-2xl text-base font-bold leading-tight flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50';
const TONES = {
  light: {
    main: 'bg-emerald-700 text-white',
    other: 'bg-white text-emerald-800 border-2 border-emerald-700 dark:bg-stone-900 dark:text-emerald-200 dark:border-emerald-600',
  },
  dark: { main: 'bg-emerald-600 text-white', other: 'bg-white/10 text-white border-2 border-white/40' },
};

/**
 * "Take a photo" and "From gallery", as two buttons.
 *
 * Newer Android phones open only the gallery for a plain photo input, with no
 * way to the camera. The camera opens only for an input with `capture`, and
 * that one has no way to the gallery, so both are needed.
 */
export default function PhotoButtons({ lang, onFiles, multiple = false, disabled = false, dark = false, ref }: Props) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const touch = hasTouchCamera();
  const tone = TONES[dark ? 'dark' : 'light'];
  const bn = lang === 'bn';

  useImperativeHandle(ref, () => ({ open: () => (touch ? cameraRef : galleryRef).current?.click() }), [touch]);

  const take = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    // Emptied, so the same photo can be picked again after it was removed.
    e.target.value = '';
    if (files.length > 0) onFiles(files);
  };

  return (
    <div className="flex gap-2 w-full">
      {touch && (
        <button type="button" disabled={disabled} onClick={() => cameraRef.current?.click()} className={`${base} ${tone.main}`}>
          <Camera className="w-6 h-6 shrink-0" aria-hidden="true" />
          <span>{bn ? 'ছবি তুলুন' : 'Take a photo'}</span>
        </button>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => galleryRef.current?.click()}
        className={`${base} ${touch ? tone.other : tone.main}`}
      >
        <Images className="w-6 h-6 shrink-0" aria-hidden="true" />
        <span>{touch ? (bn ? 'গ্যালারি থেকে নিন' : 'From gallery') : bn ? 'ছবি বেছে নিন' : 'Choose a photo'}</span>
      </button>
      {touch && (
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={take} className="hidden" />
      )}
      <input ref={galleryRef} type="file" accept="image/*" multiple={multiple} onChange={take} className="hidden" />
    </div>
  );
}
