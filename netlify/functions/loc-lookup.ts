import type { Config } from '@netlify/functions';
import {
  enforceIpLimit,
  jsonResponse,
  methodNotAllowed,
  parseLatLon,
} from './_shared/proxy-guard.ts';

/**
 * GET /api/loc-lookup: reverse geocoding through OpenStreetMap Nominatim,
 * proxied and normalized to the { locality, city, principalSubdivision,
 * countryCode, countryName, displayName } shape consumed by useLocationName.
 *
 * BigDataCloud's `/data/reverse-geocode-client` blocks server-side calls with
 * HTTP 400. Nominatim supports server-side reverse geocoding with a valid
 * User-Agent header and accepts `accept-language` for Bangla / English names.
 */

const CALLS_PER_IP_PER_MINUTE = 60;
const TIMEOUT_MS = 8_000;
const USER_AGENT = 'KrishiSathiAI/1.0 (reverse-geocode-proxy)';

/** A two-letter language code, or 'en'. */
const parseLanguage = (raw: string | null): string =>
  raw && /^[a-z]{2}$/.test(raw.toLowerCase()) ? raw.toLowerCase() : 'en';

interface NominatimAddress {
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  village?: string;
  hamlet?: string;
  town?: string;
  municipality?: string;
  city?: string;
  state_district?: string;
  county?: string;
  state?: string;
  country?: string;
  country_code?: string;
}

interface NominatimResponse {
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
}

const normalizeLocation = (data: NominatimResponse | null) => {
  const addr = data?.address && typeof data.address === 'object' ? data.address : {};
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.village ||
    addr.hamlet ||
    addr.town ||
    addr.municipality ||
    '';
  const city =
    addr.city ||
    addr.state_district ||
    addr.county ||
    addr.town ||
    addr.state ||
    '';
  const principalSubdivision = addr.state || addr.state_district || '';
  const countryCode =
    typeof addr.country_code === 'string' ? addr.country_code.toUpperCase() : '';
  const countryName = typeof addr.country === 'string' ? addr.country : '';
  const displayName =
    locality && city && locality !== city
      ? `${locality}, ${city}`
      : locality || city || (typeof data?.name === 'string' ? data.name : '') || (typeof data?.display_name === 'string' ? data.display_name : '');

  return {
    locality,
    city,
    principalSubdivision,
    countryCode,
    countryName,
    displayName,
  };
};

export default async (request: Request, _context?: unknown): Promise<Response> => {
  if (request.method !== 'GET') return methodNotAllowed('GET');

  const limited = enforceIpLimit(request, 'loc-lookup', CALLS_PER_IP_PER_MINUTE);
  if (limited) return limited;

  const query = new URL(request.url).searchParams;
  const coords = parseLatLon(query.get('latitude'), query.get('longitude'));
  if (!coords) {
    return jsonResponse(400, { error: 'Valid latitude and longitude are required' });
  }

  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(coords.lat),
    lon: String(coords.lon),
    'accept-language': parseLanguage(query.get('localityLanguage')),
    zoom: '14',
  });

  try {
    const upstream = await fetch(
      `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );

    if (!upstream.ok) {
      console.warn('[loc-lookup] upstream returned', upstream.status);
      return jsonResponse(502, { error: 'The data service did not respond. Please try again.' });
    }

    const data = (await upstream.json()) as NominatimResponse;
    return jsonResponse(200, normalizeLocation(data), { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[loc-lookup] upstream request failed:', error instanceof Error ? error.name : 'error');
    return jsonResponse(502, { error: 'The data service did not respond. Please try again.' });
  }
};

export const config: Config = {
  path: '/api/loc-lookup',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
