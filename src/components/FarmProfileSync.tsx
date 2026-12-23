import { useFarmProfileSync } from '../hooks/useFarmProfileSync';
import { useUpazilaPoint } from '../hooks/useUpazilaPoint';

/**
 * Keeps the farmer's onboarding answers in step with their account, and moves
 * an area saved with the old district point to its upazila. Renders nothing. Must sit inside both AppSettingsProvider and AuthProvider.
 */
export default function FarmProfileSync(): null {
  useFarmProfileSync();
  useUpazilaPoint();
  return null;
}
