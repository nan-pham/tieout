// Browser loaders: the bundled October package, or a folder the accountant drops/chooses.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractPdfText } from '../engine/pdfLines';
import type { PackageInput, ReviewConfig } from '../engine/types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface RawFile { path: string; read: () => Promise<ArrayBuffer> }

export async function buildPackage(files: RawFile[], configOverride?: ReviewConfig, onProgress?: (s: string) => void): Promise<{ pkg: PackageInput | null; needsConfig: boolean; fileList: string[] }> {
  // strip a common top-level folder, e.g. "FE Cup II - Contestant Files/contracts/x.pdf" → "contracts/x.pdf"
  const parts = files.map((f) => f.path.replace(/^\/+/, '').split('/'));
  const top = parts.every((p) => p.length > 1 && p[0] === parts[0][0]) ? 1 : 0;
  const norm = files.map((f, i) => ({ ...f, path: parts[i].slice(top).join('/') })).filter((f) => !f.path.split('/').some((s) => s.startsWith('.')));
  const csv: Record<string, string> = {};
  const pdf: PackageInput['pdf'] = {};
  let config: ReviewConfig | undefined = configOverride;
  const dec = new TextDecoder('utf-8');
  let n = 0;
  const pdfFiles = norm.filter((f) => f.path.toLowerCase().endsWith('.pdf') && !f.path.toLowerCase().endsWith('start_here.pdf'));
  await Promise.all(norm.map(async (f) => {
    const lower = f.path.toLowerCase();
    if (lower.endsWith('.csv')) csv[f.path] = dec.decode(await f.read());
    else if (lower.endsWith('review_config.json') && !configOverride) config = JSON.parse(dec.decode(await f.read()));
  }));
  // PDFs: parse in small parallel batches (pdf.js worker), report progress
  for (let i = 0; i < pdfFiles.length; i += 8) {
    await Promise.all(pdfFiles.slice(i, i + 8).map(async (f) => {
      pdf[f.path] = await extractPdfText(new Uint8Array(await f.read()), pdfjs as never);
      onProgress?.(`Reading contract PDFs… ${++n}/${pdfFiles.length}`);
    }));
  }
  const fileList = norm.map((f) => f.path);
  if (!config) return { pkg: null, needsConfig: true, fileList };
  return { pkg: { csv, pdf, config, fileList }, needsConfig: false, fileList };
}

export async function sampleFiles(): Promise<RawFile[]> {
  const base = `${import.meta.env.BASE_URL}sample-package/`;
  const list: string[] = await (await fetch(`${base}manifest.json`)).json();
  return list.map((p) => ({ path: p, read: async () => (await fetch(base + p.split('/').map(encodeURIComponent).join('/'))).arrayBuffer() }));
}

export function fromFileList(list: FileList): RawFile[] {
  return [...list].map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, read: () => f.arrayBuffer() }));
}

/** Recursively read a dropped folder (Chrome/Edge/Safari/Firefox support webkitGetAsEntry). */
export async function fromDrop(items: DataTransferItemList): Promise<RawFile[]> {
  const out: RawFile[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ path: prefix + entry.name, read: () => file.arrayBuffer() });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      } while (batch.length);
    }
  };
  const entries = [...items].map((i) => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
  for (const e of entries) await walk(e, '');
  return out;
}
