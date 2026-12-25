/**
 * The price lines the app knows, matched by name against what the Department of
 * Agricultural Marketing's daily sheet carries (`price-sheet.ts`).
 */

/** One commodity as published. */
export interface BulletinItem {
  /** The Bangla name to show. */
  name: string;
  /** The English name to show; the matcher's label when absent. */
  nameEn?: string;
  /** Lowest published wholesale price, taka per kg. */
  low: number;
  /** Highest published wholesale price, taka per kg. */
  high: number;
  /** The shop price range for the same goods, when published. */
  retail?: { low: number; high: number } | null;
  /** Size of the change against the same day last week in percent, when known. */
  changePct: number | null;
  /** Which way the price moved. */
  direction: 'up' | 'down' | 'flat';
}

/**
 * The commodities the app asks about, and how to find each one in the list.
 *
 * Only onion and potato have a wholesale source (25 December 2026). The other
 * names are simply not found, and never guessed. Chilli, tomato and brinjal have
 * a city shop price instead, kept apart on purpose (`shop-prices.ts`).
 *
 * Onion and potato take the FIRST line that carries the name, and
 * `price-sheet.ts` puts the new harvest first. The old stock has its own id.
 */
export const COMMODITY_MATCHERS: Array<{
  id: string;
  /** Names in the bulletin that satisfy this commodity. */
  match: string[];
  label: string;
}> = [
  { id: 'pabna_chili', match: ['কাঁচা মরিচ'], label: 'Green Chilli' },
  { id: 'faridpur_onion', match: ['পেঁয়াজ'], label: 'Onion' },
  { id: 'onion_old', match: ['পুরোনো পেঁয়াজ'], label: 'Old onion' },
  { id: 'munshiganj_potato', match: ['আলু'], label: 'Potato' },
  { id: 'potato_old', match: ['পুরোনো আলু'], label: 'Old potato' },
  { id: 'dinajpur_rice', match: ['বোরো চাল - মোটা', 'মোটা চাল'], label: 'Coarse Rice' },
  { id: 'kushtia_miniket', match: ['বোরো চাল - সরু'], label: 'Fine Rice (Miniket)' },
  { id: 'dhaka_egg', match: ['ডিম'], label: 'Farm Egg' },
  { id: 'natore_garlic', match: ['রসুন - দেশী'], label: 'Deshi Garlic' },
  { id: 'ctg_ginger', match: ['আদা - আমদানিকৃত', 'আদা'], label: 'Ginger' },
  { id: 'dhaka_chicken', match: ['খামারের মুরগী'], label: 'Farm Chicken' },
  { id: 'dhaka_beef', match: ['মাংস'], label: 'Beef' },
  { id: 'sugar', match: ['চিনি'], label: 'Sugar' },
  { id: 'soybean_oil', match: ['সয়াবিন তেল'], label: 'Soybean Oil' },
  { id: 'mug_dal', match: ['মুগ ডাল'], label: 'Mug Dal' },
];

/** Commodities the app wants but the daily bulletin does not carry. */
export const NOT_IN_BULLETIN = [
  { id: 'cb_tomato', label: 'Tomato' },
  { id: 'jessore_brinjal', label: 'Brinjal' },
];

/**
 * Match the parsed bulletin against the commodities the app asks about.
 *
 * `matched` is false when the bulletin does not carry that commodity, so the
 * caller can show the last known value *labelled as such* instead of
 * pretending it is live.
 */
export const matchCommodities = (items: BulletinItem[]) => {
  const matched: Array<{
    id: string;
    label: string;
    found: boolean;
    item: BulletinItem | null;
  }> = [];

  // Bangla letters such as য় can be written as one code point or as a base
  // letter plus a dot. The bulletin and this file do not always agree, so
  // both sides are put in the same form before comparing. Without this,
  // onion (পেঁয়াজ) and soybean oil (সয়াবিন) were reported as missing.
  const sameForm = (text: string) => text.normalize('NFC');
  const named = items.map((candidate) => ({ candidate, name: sameForm(candidate.name) }));

  for (const commodity of COMMODITY_MATCHERS) {
    // Earlier names in `match` are preferred over later, looser ones.
    let item: BulletinItem | null = null;
    for (const needle of commodity.match.map(sameForm)) {
      item = named.find((entry) => entry.name.includes(needle))?.candidate ?? null;
      if (item) break;
    }
    matched.push({
      id: commodity.id,
      label: commodity.label,
      found: !!item,
      item,
    });
  }

  return { matched, missing: NOT_IN_BULLETIN };
};
