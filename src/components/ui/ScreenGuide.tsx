import React from 'react';
import type { Language } from '../../utils/translations';
import { screenGuide, type ScreenGuideId } from '../../utils/screenGuides';
import ListenButton from './ListenButton';

interface Props {
  id: ScreenGuideId;
  lang: Language;
  /** On a dark coloured panel. */
  onDark?: boolean;
}

/**
 * The speaker at the top right of a screen: says what the screen is for and what
 * to tap. Always the same picture in the same corner, so it is learnt once.
 */
export default function ScreenGuide({ id, lang, onDark = false }: Props) {
  return (
    <ListenButton
      text={screenGuide(id, lang)}
      lang={lang}
      variant="icon"
      className={`shrink-0 w-14 h-14 border-2! [&_svg]:size-7! ${onDark ? 'border-white! text-white!' : ''}`}
    />
  );
}
