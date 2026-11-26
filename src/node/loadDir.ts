// Node-only loader (tests / CLI). The browser uses src/ui/loadFiles.ts.
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPdfText } from '../engine/pdfLines';
import type { PackageInput, ReviewConfig } from '../engine/types';

export async function loadDir(dir: string): Promise<PackageInput> {
  const csv: Record<string, string> = {};
  const pdf: PackageInput['pdf'] = {};
  const fileList: string[] = [];
  const walk = async (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(p);
      else {
        fileList.push(p);
        if (p.endsWith('.csv')) csv[p] = fs.readFileSync(path.join(dir, p), 'utf8');
        else if (p.endsWith('.pdf') && p !== 'START_HERE.pdf') pdf[p] = await extractPdfText(new Uint8Array(fs.readFileSync(path.join(dir, p))), pdfjs as never);
      }
    }
  };
  await walk('');
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'review_inputs/review_config.json'), 'utf8')) as ReviewConfig;
  return { csv, pdf, config, fileList };
}
