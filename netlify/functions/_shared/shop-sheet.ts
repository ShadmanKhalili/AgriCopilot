/**
 * Reading the Department of Agricultural Marketing's daily shop-price sheets:
 * one PDF per division, city retail prices for about sixty goods.
 *
 * Plain code, no AI. Pure: `shop-prices.ts` fetches the list and the PDFs.
 *
 * Every row prints today's low and high, the same for a month ago (Dhaka also a
 * week ago) and a year ago, and percentages between them. Only today's price is
 * used: some offices fill in the older columns carelessly (checked against the
 * sheets printed on those days), and some percentages are wrong, so one row
 * cannot be proven by its own. Instead:
 *   1. the sheet must prove the reading: most of its rows whose printed
 *      percentage is not zero must work out from the numbers as read;
 *   2. the row must have its numbers in the same columns as the other rows;
 *   3. `shop-prices.ts` leaves out a price far from the other divisions'.
 * Anything else is left out, never guessed.
 */

import { DIVISION_IDS, DIVISIONS, type DivisionId } from './divisions.ts';
import type { PlacedText } from './price-sheet.ts';
import { SHOP_CROPS, type ShopCrop, type ShopPrice } from './shop-crops.ts';

export interface ShopSheet {
  /** The newest day printed on the sheet, 'YYYY-MM-DD'. */
  date: string | null;
  prices: Partial<Record<ShopCrop, ShopPrice>>;
  /** Rows whose printed percentage works out, and rows that print one. */
  proof: { agree: number; of: number };
  /** Why a price was left out, for the server log. */
  refused: string[];
}

/**
 * How the crops are written. The fonts scramble some letters on the way out of
 * the PDF, and not the same way every day: কাঁচা মরিচ arrives as "োঁচো মনরচ",
 * "োঁিো েনরি", "োঁিা মররি". These patterns cover every spelling seen in 80 sheets
 * (10 Nov to 24 Dec 2026). Spaces are removed first. Dried chilli and green
 * papaya must not match. A spelling not known yet means no price, not a wrong one.
 */
const CROP_NAMES: Record<ShopCrop, RegExp> = {
  chili: /ঁ[চি][োা][^ঁ(]{1,2}র[^ঁ(]?[চি]/,
  tomato: /^\d*ট[মরে]{2,4}ট[োা]/,
  brinjal: /^\d*(?:ক?র্|ক?বে?|মি)গু[িন]/,
};

/** At least this many rows must print a percentage, and this share must work out. */
const MIN_PROOF_ROWS = 6;
const MIN_PROOF_SHARE = 0.6;
/** How far a number may stand from its column, in points. */
const COLUMN_SLACK = 16;
/** A low and high further apart than this are not one price. */
const MAX_SPREAD = 3;

const BANGLA_ZERO = '০'.charCodeAt(0);
const tidy = (text: string): string =>
  text.normalize('NFC').replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO));

interface Row {
  y: number;
  /** The words, without spaces. */
  name: string;
  /** Every number on the line, with the middle of each on the page. */
  numbers: Array<{ value: number; x: number }>;
}

/** Prices stand right of this point; left of it are row numbers and pack sizes. */
const PRICES_FROM_X = 190;

/** Pieces of text on one line of the table. */
const toRows = (texts: PlacedText[]): Row[] => {
  const lines: Array<{ y: number; pieces: PlacedText[] }> = [];
  for (const piece of texts.filter((t) => t.text.trim()).sort((a, b) => b.y - a.y)) {
    const line = lines.at(-1);
    if (line && line.y - piece.y <= 4.5) line.pieces.push(piece);
    else lines.push({ y: piece.y, pieces: [piece] });
  }
  return lines.map(({ y, pieces }) => {
    let name = '';
    const numbers: Row['numbers'] = [];
    let last: { text: string; end: number; start: number } | null = null;
    const close = () => {
      if (last && /^-?\d+(?:[.,]\d+)?$/.test(last.text)) {
        numbers.push({ value: Number(last.text.replace(',', '.')), x: (last.start + last.end) / 2 });
      }
      last = null;
    };
    for (const p of pieces.sort((a, b) => a.x - b.x)) {
      const text = tidy(p.text).trim();
      if (/^[-\d.,]+$/.test(text) && text !== '-') {
        // One number can come in pieces ("8" "0.00"): touching ones are joined.
        if (last && p.x - last.end < 1.5) last = { text: last.text + text, start: last.start, end: p.x + p.width };
        else {
          close();
          last = { text, start: p.x, end: p.x + p.width };
        }
      } else {
        close();
        if (text !== '-') name += text.replace(/\s+/g, '');
      }
    }
    close();
    return { y, name, numbers };
  });
};

const middle = (low: number, high: number) => (low + high) / 2;
const median = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** The newest real day printed anywhere on the page. */
const newestDay = (texts: PlacedText[], rows: Row[]): string | null => {
  const all = [...texts.map((t) => tidy(t.text)), ...rows.map((r) => r.name)].join(' ');
  const days = [...all.matchAll(/(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(20\d\d)/g)].flatMap(([, d, m, y]) => {
    const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const time = Date.parse(`${day}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().startsWith(day) ? [day] : [];
  });
  return days.sort().at(-1) ?? null;
};

/** The days on the department's list, newest first, with each division's sheet. */
export const parseShopSheetList = (html: string): Array<{ date: string; urls: Partial<Record<DivisionId, string>> }> => {
  const rows = [...html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map(([row]) =>
    [...row.matchAll(/<t[dh][\s>][\s\S]*?<\/t[dh]>/g)].map(([cell]) => ({
      text: tidy(cell.replace(/<[^>]+>/g, ' ')).replace(/&nbsp;/g, ' ').trim(),
      url: cell.match(/href="(https:\/\/[^"]+\.pdf)"/)?.[1],
    }))
  );
  // Which column is which division comes from the table's own heading.
  let columns: Array<DivisionId | null> = [];
  const days = new Map<string, Partial<Record<DivisionId, string>>>();
  for (const cells of rows) {
    const named = cells.map(({ text }) => DIVISION_IDS.find((id) => DIVISIONS[id].bn.normalize('NFC') === text) ?? null);
    if (named.filter(Boolean).length >= 4) {
      columns = named;
      continue;
    }
    const printed = cells[0]?.text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!printed) continue;
    const date = `${printed[3]}-${printed[2]}-${printed[1]}`;
    if (!Number.isFinite(Date.parse(date)) || days.has(date)) continue;
    days.set(date, Object.fromEntries(cells.flatMap(({ url }, i) => (columns[i] && url ? [[columns[i], url]] : []))));
  }
  return [...days].map(([date, urls]) => ({ date, urls })).sort((a, b) => b.date.localeCompare(a.date));
};

/** Reads one sheet, given the text of each of its pages. */
export const parseShopSheet = (pages: PlacedText[][]): ShopSheet => {
  const all = pages.map((texts) => {
    const rows = toRows(texts).map((r) => ({ ...r, prices: r.numbers.filter((n) => n.x > PRICES_FROM_X) }));
    const table = rows.filter((r) => r.prices.length >= 7);
    return { texts, rows, table };
  });
  const table = all.flatMap((page) => page.table);
  const sheet: ShopSheet = {
    date: newestDay(pages.flat(), all.flatMap((page) => page.rows)),
    prices: {},
    proof: { agree: 0, of: 0 },
    refused: [],
  };
  if (!table.length) return sheet;

  // Today, [a week ago,] a month ago, %, a year ago, %: ten numbers with the week, eight without.
  const month = median(table.map((r) => r.prices.length)) >= 9 ? 4 : 2;
  for (const { prices } of table) {
    const [low, high] = prices.map((n) => n.value);
    const [oldLow, oldHigh, printed] = prices.slice(month).map((n) => n.value);
    if (!printed || !oldLow || !oldHigh) continue;
    const change = (middle(low, high) / middle(oldLow, oldHigh) - 1) * 100;
    sheet.proof.of += 1;
    // Some sheets leave the minus sign off.
    if (Math.abs(Math.abs(change) - Math.abs(printed)) <= 0.06) sheet.proof.agree += 1;
  }
  if (sheet.proof.of < MIN_PROOF_ROWS || sheet.proof.agree < sheet.proof.of * MIN_PROOF_SHARE) {
    sheet.refused.push(`the sheet does not prove the reading (${sheet.proof.agree} of ${sheet.proof.of} rows)`);
    return sheet;
  }

  const columns = [0, 1].map((i) => median(table.map((r) => r.prices[i].x)));
  const rows = all.flatMap((page) => page.rows).filter((r) => r.prices.length);
  for (const crop of SHOP_CROPS) {
    const found = rows.filter((r) => CROP_NAMES[crop].test(r.name));
    if (!found.length) continue;
    const values = found.map((r) => r.prices.map((n) => n.value));
    const [low, high] = values[0];
    const inPlace = columns.every((x, i) => Math.abs((found[0].prices[i]?.x ?? 0) - x) <= COLUMN_SLACK);
    if (found.length > 1 || !inPlace || !low || !high || high < low || high > low * MAX_SPREAD) {
      sheet.refused.push(`${crop}: ${values.map((v) => v.join(' ')).join(' / ')}`);
      continue;
    }
    sheet.prices[crop] = { low, high };
  }
  return sheet;
};
