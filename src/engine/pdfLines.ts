// Turns pdf.js text items into visual lines. Items at the same baseline are joined left→right;
// a horizontal gap wider than ~2 characters becomes a 3-space column separator.
import type { PdfText } from './types';

interface Item { str: string; transform: number[]; width: number }
interface PdfjsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean; verbosity?: number }): { promise: Promise<{ numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }> }> };
}

export async function extractPdfText(data: Uint8Array, pdfjs: PdfjsLike): Promise<PdfText> {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
  const pages: string[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = (tc.items as Item[]).filter((i) => typeof i.str === 'string' && i.str.trim() !== '');
    const rows: { y: number; items: Item[] }[] = [];
    for (const it of items) {
      const y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push(it);
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push(rows.map((r) => {
      r.items.sort((a, b) => a.transform[4] - b.transform[4]);
      let out = '';
      let lastEnd = -Infinity;
      for (const it of r.items) {
        const x = it.transform[4];
        if (out) out += x - lastEnd > 9 ? '   ' : (x - lastEnd > 1.5 && !out.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '');
        out += it.str;
        lastEnd = x + it.width;
      }
      return out.replace(/\s+$/, '');
    }));
  }
  return { pages };
}
