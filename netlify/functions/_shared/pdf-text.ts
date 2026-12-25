import { getDocumentProxy } from 'unpdf';
import type { PlacedText } from './price-sheet.ts';

/** The text on the first pages of a PDF, page by page, with its place on the page. */
export const readPages = async (pdf: Uint8Array, most: number): Promise<PlacedText[][]> => {
  const document = await getDocumentProxy(pdf);
  try {
    const pages: PlacedText[][] = [];
    for (let number = 1; number <= Math.min(document.numPages, most); number += 1) {
      const { items } = await (await document.getPage(number)).getTextContent();
      pages.push(
        items.flatMap((item) =>
          'str' in item ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width }] : []
        )
      );
    }
    return pages;
  } finally {
    await document.loadingTask.destroy();
  }
};

/** The text on the first page. */
export const readFirstPage = async (pdf: Uint8Array): Promise<PlacedText[]> => (await readPages(pdf, 1))[0] ?? [];
