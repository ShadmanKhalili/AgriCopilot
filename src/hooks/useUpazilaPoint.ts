import { useEffect } from 'react';
import { useAppSettings } from '../context/AppSettingsContext';

/**
 * Upazilas used to share their district's point, so a farmer who picked one
 * by name still has the district town saved and gets its weather. This moves
 * such a saved area to the upazila's own point. A GPS position is left alone.
 */
export function useUpazilaPoint(): void {
  const { location, place, setLocation, setPlace } = useAppSettings();

  useEffect(() => {
    if (!location || !place?.upazila) return;
    let cancelled = false;
    // The list is large, so it is loaded only when there is an upazila to check.
    import('../utils/geoData')
      .then(({ upazilaPointFor }) => {
        const point = cancelled ? null : upazilaPointFor(location, place);
        if (!point) return;
        setLocation(point); // clears the place, so the place goes back after it
        setPlace(place);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [location, place, setLocation, setPlace]);
}
