import { getDocumentProxy } from 'unpdf';
import type { PlacedText } from './price-sheet.ts';

/** The text on the first page of a PDF with its place on the page. */
export const readFirstPage = async (pdf: Uint8Array): Promise<PlacedText[]> => {
  const document = await getDocumentProxy(pdf);
  try {
    const page = await document.getPage(1);
    const { items } = await page.getTextContent();
    return items.flatMap((item) =>
      'str' in item ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width }] : []
    );
  } finally {
    await document.loadingTask.destroy();
  }
};
