import { checkIpRateLimit, extractClientIp } from './_shared/ip-limit.ts';
import { jsonResponse, methodNotAllowed } from './_shared/proxy-guard.ts';
import { getMarketBulletin } from './_shared/market-bulletin.ts';
import { CURRENT_PRICE_PAGE, isPriceSourcePausedError } from './_shared/price-source.ts';

/**
 * Live market prices from the Department of Agricultural Marketing (DAM).
 *
 * ── Why this endpoint exists ───────────────────────────────────────────────
 * The market feature used to ask Gemini to run a Google Search for the
 * daily bulletin. The `googleSearch` tool is refused by this project's key —
 * measured: the upstream rejects the tool and the request is retried without
 * it — so the search returned nothing, the ticker kept its prices frozen at
 * 30 September 2026, and the model, asked for prices it could not look up,
 * was free to invent them.
 *
 * The bulletin is public and free, so the server fetches and parses it:
 *   https://market.dam.gov.bd/market_daily_price_report
 *
 * The source is slow (3 to 14 seconds) and changes about once a day, so
 * farmers are not made to wait on it: `price-refresh.ts` reads it every hour
 * and saves it, and this endpoint serves that saved copy with the time it was
 * read. Only when no copy exists does a request go to the source itself.
 *
 * SWITCHED OFF since 25 December 2026: that page is a frozen 2023 list (see
 * `_shared/price-source.ts`). Until a dated source replaces it, this answers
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
