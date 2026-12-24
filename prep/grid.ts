// Streaming readers for the GRID hackathon data (.jsonl.zst), using Node's built-in zstd.
import { createReadStream } from 'node:fs';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.STL_DATA_DIR ?? '../stl-grid-data');

export async function* readJsonlZst<T = any>(file: string): AsyncGenerator<T> {
  const rl = createInterface({
    input: createReadStream(file).pipe(createZstdDecompress()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) if (line) yield JSON.parse(line) as T;
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1 || r[0]);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
