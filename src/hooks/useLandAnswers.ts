import { useCallback, useEffect, useState } from 'react';
import {
  LAND_ANSWERS_EVENT,
  LAND_ANSWERS_KEY,
  loadLandAnswers,
  saveLandAnswers,
  type LandAnswers,
} from '../utils/landAnswers';

/**
 * The farmer's two quick land answers (kept on this device) and a setter that
 * saves them and updates other screens. useFarmProfileSync mirrors them into
 * the account profile for signed-in farmers who are not guests.
 */
export function useLandAnswers(): [LandAnswers, (next: LandAnswers) => void] {
  const [answers, setAnswers] = useState<LandAnswers>(() => loadLandAnswers());

  useEffect(() => {
    const refresh = () => setAnswers(loadLandAnswers());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === LAND_ANSWERS_KEY) refresh();
    };
    window.addEventListener(LAND_ANSWERS_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LAND_ANSWERS_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((next: LandAnswers) => {
    saveLandAnswers(next);
    setAnswers(loadLandAnswers());
  }, []);

  return [answers, update];
}
