import { checkIpRateLimit, extractClientIp } from './_shared/ip-limit.ts';
import { jsonResponse, methodNotAllowed } from './_shared/proxy-guard.ts';
import { REQUEST_BUDGET_MS } from './_shared/market-bulletin.ts';
import { CURRENT_PRICE_PAGE, isPriceSourcePausedError } from './_shared/price-source.ts';
import { getShopPrices } from './_shared/shop-prices.ts';

/**
 * City shop prices of chilli, tomato and brinjal, for all eight divisions at
 * once: the phone picks the farmer's own, so their place is never sent.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

export default async (
  request: Request,
  context?: { waitUntil?: (promise: Promise<unknown>) => void }
): Promise<Response> => {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  const ipLimit = checkIpRateLimit(extractClientIp(request), 20, 'shop-prices');
  if (!ipLimit.allowed) {
    return jsonResponse(429, { error: 'Too many price refreshes. Please wait a minute.', retryAfterSeconds: ipLimit.retryAfterSeconds }, NO_STORE);
  }
  try {
    return jsonResponse(200, await getShopPrices(REQUEST_BUDGET_MS, (work) => context?.waitUntil?.(work)), NO_STORE);
  } catch (error: any) {
    if (isPriceSourcePausedError(error)) return jsonResponse(200, { paused: true, page: CURRENT_PRICE_PAGE, divisions: {} }, NO_STORE);
    console.warn('[Shop Prices] could not be read:', error?.message || error);
    return jsonResponse(503, { error: 'The government shop prices could not be reached right now. Please try again shortly.' }, NO_STORE);
  }
};
