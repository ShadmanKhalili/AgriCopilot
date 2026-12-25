/**
 * Reading the Department of Agricultural Marketing's daily onion and potato
 * sheet: Dhaka wholesale and retail prices, one PDF a day, posted between about
 * 2 pm and 5 pm.
 *
 * Pure: `market-bulletin.ts` fetches the page and the PDF. The department
 * types each sheet by hand, mixing Bangla and Latin digits, so nothing here is
 * trusted because of where it stands on the page. Every row prints today's
 * price, an older price and the percentage between them; a price is accepted
 * only when that sum works out (`agrees`). A row that cannot be proven is left
 * out, never guessed.
 */

import type { BulletinItem } from './market-prices.ts';
import { LINE_NAMES_BN } from './price-trend.ts';

export type SheetCrop = 'onion' | 'potato';
/** Old stock, the new harvest, or a sheet that prints one price for both. */
export type SheetKind = 'old' | 'new' | 'any';

export interface PriceRange {
  low: number;
  high: number;
}

export interface SheetPrice {
  crop: SheetCrop;
  kind: SheetKind;
  wholesale: PriceRange | null;
  retail: PriceRange | null;
  /** Wholesale change in percent against the same day last week, when the sheet compares with it. */
  weekChangePct: number | null;
}

export interface PriceSheet {
  /** The day printed on the sheet, 'YYYY-MM-DD'. */
  date: string | null;
  prices: SheetPrice[];
  /** Rows with a price that has no known crop or did not pass the sum, for the log. */
  refused: string[];
}

/** A piece of text and where it stands on the page, in PDF points (y grows upwards). */
export interface PlacedText {
  text: string;
  x: number;
  y: number;
  width: number;
}

/** Latin digits, and one spelling for letters Unicode can store two ways (য়). */
const plain = (text: string): string =>
  text.normalize('NFC').replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));

const isoDay = (day: string, month: string, year: string): string | null => {
  const iso = `${year}-${month}-${day}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
};

/** The dated sheets the department's page links to, newest first. */
export const parseSheetList = (html: string): Array<{ date: string; url: string }> => {
  const sheets = new Map<string, string>();
  for (const [row] of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)) {
    const url = row.match(/href="(https:\/\/[^"]+\.pdf)"/)?.[1];
    const printed = plain(row.replace(/<[^>]+>/g, ' ')).match(/(\d{2})-(\d{2})-(\d{4})/);
    const date = printed && isoDay(printed[1], printed[2], printed[3]);
    // The first row for a day is the latest one posted.
    if (url && date && !sheets.has(date)) sheets.set(date, url);
  }
  return [...sheets].map(([date, url]) => ({ date, url })).sort((a, b) => b.date.localeCompare(a.date));
};

/** Text on one line may sit a point or two apart; table rows are 20 apart. */
const LINE_TOLERANCE = 4;
/** Digits of one number touch; columns are at least 20 points apart. */
const COLUMN_GAP = 9;

interface Line {
  y: number;
  parts: PlacedText[];
}

const toLines = (texts: PlacedText[]): Line[] => {
  const lines: Line[] = [];
  for (const part of texts.filter((t) => t.text.trim()).sort((a, b) => b.y - a.y)) {
    const line = lines[lines.length - 1];
    if (line && line.y - part.y <= LINE_TOLERANCE) line.parts.push(part);
    else lines.push({ y: part.y, parts: [part] });
  }
  for (const line of lines) line.parts.sort((a, b) => a.x - b.x);
  return lines;
};

/** The columns of a line, each as text without spaces. */
const toCells = (line: Line): string[] => {
  const cells: string[] = [];
  let end = -Infinity;
  for (const part of line.parts) {
    const text = plain(part.text).replace(/\s+/g, '');
    if (part.x - end > COLUMN_GAP) cells.push(text);
    else cells[cells.length - 1] += text;
    end = part.x + part.width;
  }
  return cells;
};

const priceIn = (cell: string): PriceRange | null => {
  const match = cell.match(/^(\d{1,3})-(\d{1,3})\/-$/);
  if (!match) return null;
  const [low, high] = [Number(match[1]), Number(match[2])];
  return low > 0 && low <= high ? { low, high } : null;
};

const ONION = plain('পেঁয়াজ');
const POTATO = plain('আলু');

const middle = (price: PriceRange): number => (price.low + price.high) / 2;

/**
 * Does the printed percentage belong to these two prices? The department
 * compares the middles. One taka more or less in one price moves the answer by
 * 50 / the older middle; anything closer than half of that points to this price
 * and to no other. That forgives a slip in the percentage, not in the price.
 */
const agrees = (today: PriceRange, before: PriceRange, printedPercent: number): boolean =>
  Math.abs(((middle(today) - middle(before)) / middle(before)) * 100 - printedPercent) < 25 / middle(before);

/**
 * Today's price from a table row, when at least one older price proves it, and
 * the price in the first older column when that one agrees.
 */
const provenPrice = (cells: string[]): { price: PriceRange; firstOlder: PriceRange | null } | null => {
  const today = priceIn(cells[0] ?? '');
  // After today's price the row is pairs: an older price, then the percentage.
  if (!today || cells.length < 3 || cells.length % 2 === 0) return null;
  const older: Array<PriceRange | null> = [];
  for (let i = 1; i < cells.length; i += 2) {
    const before = priceIn(cells[i]);
    const percent = cells[i + 1];
    older.push(before && /^-?\d+\.\d+$/.test(percent) && agrees(today, before, Number(percent)) ? before : null);
  }
  return older.some(Boolean) ? { price: today, firstOlder: older[0] } : null;
};

interface SheetRow {
  crop: SheetCrop;
  kind: SheetKind;
  market: 'wholesale' | 'retail';
  price: PriceRange | null;
  weekChangePct: number | null;
  text: string;
}

const WEEK_MS = 7 * 86_400_000;

export const parsePriceSheet = (texts: PlacedText[]): PriceSheet => {
  const sheet: PriceSheet = { date: null, prices: [], refused: [] };
  const rows: SheetRow[] = [];
  let market: SheetRow['market'] | null = null;
  /** The newest day before the sheet's own in this table's heading: the first older column. */
  let olderDay = '';

  for (const line of toLines(texts)) {
    const cells = toCells(line);
    const whole = cells.join('');

    if (!sheet.date && whole.startsWith('ঢাকা')) {
      const printed = whole.match(/(\d{2})\.(\d{2})\.(\d{4})/);
      if (printed) sheet.date = isoDay(printed[1], printed[2], printed[3]);
      continue;
    }
    if (/^0?[12]।/.test(whole) && whole.includes('আলুর')) {
      if (whole.includes('পাইকারী') !== whole.includes('খুচরা')) market = whole.includes('খুচরা') ? 'retail' : 'wholesale';
      olderDay = '';
      continue;
    }
    if (whole.startsWith('মন্তব্য')) break;
    if (!market) continue;
    if (!/^0?\d।/.test(whole)) {
      for (const [, d, m, y] of whole.matchAll(/(\d{2})\.(\d{2})\.(\d{4})/g)) {
        const day = isoDay(d, m, y);
        if (day && sheet.date && day < sheet.date && day > olderDay) olderDay = day;
      }
      continue;
    }

    const from = cells.findIndex((cell) => /^\d+-\d+/.test(cell));
    if (from < 0) continue;
    const name = cells.slice(0, from).join('');
    const text = `${market} ${name} ${cells.slice(from).join(' ')}`;
    const crop: SheetCrop | null = name.includes(ONION) ? 'onion' : name.includes(POTATO) ? 'potato' : null;
    if (!crop) {
      sheet.refused.push(text);
      continue;
    }
    const proven = provenPrice(cells.slice(from));
    const isWeek = !!sheet.date && !!olderDay && Date.parse(sheet.date) - Date.parse(olderDay) === WEEK_MS;
    rows.push({
      crop,
      kind: name.includes('পুরাতন') ? 'old' : /নতুন|কাটা/.test(name) ? 'new' : 'any',
      market,
      price: proven?.price ?? null,
      weekChangePct:
        proven?.firstOlder && isWeek ? Math.round((middle(proven.price) / middle(proven.firstOlder) - 1) * 100) : null,
      text,
    });
  }

  for (const row of rows) {
    // Two rows that read the same, or a plain row beside "old" and "new" (imported
    // onion, say): which goods they price is not known, so they are not used.
    const others = rows.filter((r) => r !== row && r.crop === row.crop && r.market === row.market);
    const unclear = others.some((r) => r.kind === row.kind) || (row.kind === 'any' && others.length > 0);
    if (!row.price || unclear) {
      sheet.refused.push(row.text);
      continue;
    }
    let entry = sheet.prices.find((p) => p.crop === row.crop && p.kind === row.kind);
    if (!entry) {
      entry = { crop: row.crop, kind: row.kind, wholesale: null, retail: null, weekChangePct: null };
      sheet.prices.push(entry);
    }
    entry[row.market] = row.price;
    if (row.market === 'wholesale') entry.weekChangePct = row.weekChangePct;
  }
  return sheet;
};

/** What each line is called in the app. The new harvest first: it is what most farmers are selling. */
const LINE_NAMES: Array<{ crop: SheetCrop; kind: SheetKind; nameEn: string }> = [
  { crop: 'onion', kind: 'new', nameEn: 'New onion' },
  { crop: 'onion', kind: 'any', nameEn: 'Onion' },
  { crop: 'onion', kind: 'old', nameEn: 'Old onion' },
  { crop: 'potato', kind: 'new', nameEn: 'New potato' },
  { crop: 'potato', kind: 'any', nameEn: 'Potato' },
  { crop: 'potato', kind: 'old', nameEn: 'Old potato' },
];

/**
 * The sheet as price lines for the app. The price is the WHOLESALE one, which is
 * nearer to what a farmer is paid; a line without a proven one is left out.
 */
export const sheetItems = (sheet: PriceSheet): BulletinItem[] =>
  LINE_NAMES.flatMap(({ crop, kind, nameEn }) => {
    const line = sheet.prices.find((p) => p.crop === crop && p.kind === kind);
    if (!line?.wholesale) return [];
    const change = line.weekChangePct;
    const item: BulletinItem = {
      name: LINE_NAMES_BN[nameEn],
      nameEn,
      ...line.wholesale,
      retail: line.retail,
      changePct: change === null ? null : Math.abs(change),
      direction: change ? (change > 0 ? 'up' : 'down') : 'flat',
    };
    return [item];
  });
