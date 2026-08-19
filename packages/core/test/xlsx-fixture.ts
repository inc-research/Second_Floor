// SPDX-License-Identifier: MIT

/**
 * Build a .xlsx in memory, so the spreadsheet reader has something to read on a
 * fresh clone (FF D-31, §9).
 *
 * A binary fixture could have been committed instead. This is better on two
 * counts: the format under test is written out in full where a reader can see
 * what the parser is being asked to cope with, and the awkward parts can be
 * varied per test — the namespace prefixes that half the world's spreadsheet
 * libraries emit, a blank row that exists only as a gap in the row numbering, a
 * shared string beside an inline one.
 *
 * Entries are deflated with `CompressionStream`, the mirror of the
 * `DecompressionStream` the reader uses, so the compressed path is the one
 * exercised rather than a stored-entry shortcut.
 */

interface Part {
  name: string;
  text: string;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const EOCD = 0x06054b50;

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new CompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array);
    length += (value as Uint8Array).length;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Assemble a zip. CRCs are left at zero; the reader under test does not check them. */
export async function buildXlsx(parts: readonly Part[]): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const pieces: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const part of parts) {
    const name = encoder.encode(part.name);
    const raw = encoder.encode(part.text);
    const data = await deflate(raw);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, LOCAL_HEADER, true);
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(8, 8, true); // deflate
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, raw.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, CENTRAL_HEADER, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(10, 8, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, raw.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);

    pieces.push(local, data);
    directory.push(central);
    offset += local.length + data.length;
  }

  const directorySize = directory.reduce((n, d) => n + d.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, EOCD, true);
  endView.setUint16(8, parts.length, true);
  endView.setUint16(10, parts.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);

  const all = [...pieces, ...directory, end];
  const total = all.reduce((n, p) => n + p.length, 0);
  const zip = new Uint8Array(total);
  let at = 0;
  for (const piece of all) {
    zip.set(piece, at);
    at += piece.length;
  }
  return zip;
}

export interface WorkbookOptions {
  /** Prefix every element, the way most spreadsheet libraries do: `<x:row>`. */
  prefix?: boolean;
  /** Tab name. */
  sheetName?: string;
}

/**
 * A one-sheet workbook from a grid.
 *
 * A cell given as a string becomes a shared string; a number stays a number, as
 * a spreadsheet stores it. An empty row is written as a *gap in the numbering*
 * rather than an empty `<row>`, which is what a real spreadsheet does and is the
 * case that moves every `header_row` if the reader counts rows instead of
 * reading their numbers.
 */
export async function buildWorkbook(
  grid: readonly (readonly (string | number | null)[])[],
  options: WorkbookOptions = {},
): Promise<Uint8Array> {
  const p = options.prefix === true ? 'x:' : '';
  const shared: string[] = [];
  const indexOfString = (value: string): number => {
    const at = shared.indexOf(value);
    if (at !== -1) return at;
    shared.push(value);
    return shared.length - 1;
  };

  const columnName = (index: number): string => {
    let name = '';
    let n = index;
    do {
      name = String.fromCharCode(65 + (n % 26)) + name;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return name;
  };

  const escape = (s: string): string =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

  const rows: string[] = [];
  grid.forEach((row, rowIndex) => {
    const cells = row
      .map((value, columnIndex) => {
        if (value === null || value === '') return '';
        const reference = `${columnName(columnIndex)}${rowIndex + 1}`;
        if (typeof value === 'number') {
          return `<${p}c r="${reference}"><${p}v>${value}</${p}v></${p}c>`;
        }
        return `<${p}c r="${reference}" t="s"><${p}v>${indexOfString(value)}</${p}v></${p}c>`;
      })
      .join('');
    // The gap, not an empty element. This is the whole point of the fixture.
    if (cells === '') return;
    rows.push(`<${p}row r="${rowIndex + 1}">${cells}</${p}row>`);
  });

  const sheet =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<${p}worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<${p}sheetData>${rows.join('')}</${p}sheetData></${p}worksheet>`;

  const sharedStrings =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<${p}sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}">` +
    shared.map((s) => `<${p}si><${p}t>${escape(s)}</${p}t></${p}si>`).join('') +
    `</${p}sst>`;

  const workbook =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<${p}workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<${p}sheets><${p}sheet name="${escape(options.sheetName ?? 'Holdings')}" sheetId="1" ` +
    `r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" />` +
    `</${p}sheets></${p}workbook>`;

  const rels =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" ` +
    `Target="worksheets/sheet1.xml" Id="rId1" /></Relationships>`;

  return buildXlsx([
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: rels },
    { name: 'xl/sharedStrings.xml', text: sharedStrings },
    { name: 'xl/worksheets/sheet1.xml', text: sheet },
  ]);
}
