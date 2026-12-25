import { useCallback, useEffect, useState } from 'react';
import { fetchShopPrices } from '../services/shopPrices';
import type { ShopDivisions } from '../../netlify/functions/_shared/shop-crops';

/** The city shop prices, loaded only when a screen needs them. */
export const useShopPrices = (needed: boolean) => {
  const [divisions, setDivisions] = useState<ShopDivisions | null>(null);
  const [loading, setLoading] = useState(needed);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    setLoading(true);
    void fetchShopPrices(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setDivisions((previous) => result ?? previous);
      setLoading(false);
    });
    return () => controller.abort();
  }, [needed, attempt]);

  return { divisions, loading, retry };
};
