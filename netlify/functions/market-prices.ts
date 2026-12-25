import { checkIpRateLimit, extractClientIp } from './_shared/ip-limit.ts';
import { jsonResponse, methodNotAllowed } from './_shared/proxy-guard.ts';
import { getMarketBulletin } from './_shared/market-bulletin.ts';
import { CURRENT_PRICE_PAGE, isPriceSourcePausedError } from './_shared/price-source.ts';

/**
 * Onion and potato prices from the Department of Agricultural Marketing (DAM).
 *
 * The numbers come from the department's own dated daily sheet, never from an
 * AI or a search engine: `_shared/market-bulletin.ts` finds the newest sheet and
 * `_shared/price-sheet.ts` reads it, leaving out any price it cannot prove.
 *
 * The source is slow and changes about once a day, so farmers are not made to
 * wait on it: `price-refresh.ts` reads it every hour and saves it, and this
 * endpoint serves that saved copy with the time it was read. Only when no copy
 * exists does a request go to the source itself.
 *
 * With `priceSource.paused` set (`_shared/price-source.ts`) this answers
 * `paused: true` with no prices and the page where farmers can look themselves.
 *
 * There is no user-supplied URL here, so this endpoint cannot be used as a
 * proxy for arbitrary destinations; the shared SSRF validator is still used
 * for defence in depth.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

export default async (
  request: Request,
  context?: { waitUntil?: (promise: Promise<unknown>) => void }
): Promise<Response> => {
  if (request.method !== 'GET') return methodNotAllowed('GET');

  // One address may ask for the bulletin a few times a minute.
  const ipLimit = checkIpRateLimit(extractClientIp(request), 20, 'market-prices');
  if (!ipLimit.allowed) {
    return jsonResponse(
      429,
      {
        error: 'Too many price refreshes from this connection. Please wait a minute.',
        retryAfterSeconds: ipLimit.retryAfterSeconds,
      },
      NO_STORE
    );
  }

  try {
    const { payload, cached } = await getMarketBulletin((refresh) => context?.waitUntil?.(refresh));
    return jsonResponse(200, { ...payload, cached }, NO_STORE);
  } catch (error: any) {
    if (isPriceSourcePausedError(error)) {
      return jsonResponse(
        200,
        { paused: true, currentPricePage: CURRENT_PRICE_PAGE, items: [], matched: [], missing: [], itemCount: 0 },
        NO_STORE
      );
    }
    console.warn('[Market Prices] Could not reach the bulletin:', error?.message || error);
    return jsonResponse(
      503,
      { error: 'The official price bulletin could not be reached right now. Please try again shortly.' },
      NO_STORE
    );
  }
};
