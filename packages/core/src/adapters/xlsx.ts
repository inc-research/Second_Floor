// SPDX-License-Identifier: MIT

/**
 * Reading the spreadsheet an issuer actually publishes.
 *
 * Six of the ten issuer downloads in `examples/` are `.xlsx` — State Street,
 * First Trust and VanEck publish nothing else. Until now the page answered that
 * with a sentence: open it in Excel and use Save As to make a CSV. That sentence
 * is a step, and this app's whole premise is the person in AGENTS.md §1, who
 * does not have Excel open, may not have Excel, and gives up at exactly this
 * kind of instruction.
 *
 * So: an `.xlsx` is a zip of XML, and both the browser and Node have
 * `DecompressionStream` built in. This turns one into CSV text, and everything
 * downstream — `parseCsv`, the mappings, the recogniser — carries on unchanged
 * and unaware. That is the point of putting it here rather than teaching
 * `readHoldings` a second format.
 *
 * **This is the one asynchronous thing in the core**, because decompression is.
 * It reads nothing and fetches nothing; it is handed bytes and returns text. The
 * pure synchronous reader on the far side of it is untouched.
 *
 * What it deliberately does not do:
 *
 * - **It does not apply number formats.** First Trust stores `0.1097` in a cell
 *   formatted `0.00%`, so Excel shows `10.97%` and its Save As writes that
 *   string. This writes `0.1097`. Both are read correctly, because §5.4 decides
 *   percent-or-fraction from the values rather than being told — which is
 *   exactly the case that rule exists for. Applying formats here would mean
 *   reimplementing Excel's format language to get to the same answer.
 * - **It does not evaluate formulas.** A cached value is used when the file
 *   carries one, which issuer exports always do.
 * - **It does not handle ZIP64 or encryption.** Both fail loudly rather than
 *   returning a plausible-looking half of a file.
 */

/** The zip local-file-header signature, which is the first thing in any .xlsx. */
const ZIP_LOCAL_HEADER = 0x04034b50;
const ZIP_CENTRAL_HEADER = 0x02014b50;
const ZIP_EOCD = 0x06054b50;

/** Sizes and offsets a zip writes as all-ones when it means "see the ZIP64 field". */
const ZIP64_SENTINEL = 0xffffffff;

export class XlsxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxError';
  }
}

export interface XlsxSheet {
  /** The tab's name, as the workbook states it. */
  name: string;
  /** The sheet as CSV text, ready for `parseCsv`. */
  csv: string;
}

/**
 * Whether these bytes are a spreadsheet rather than a text file.
 *
 * Checked on content, not on the file name, because a `.csv` that is really an
 * `.xlsx` is a thing people produce by renaming, and because a `.xls` — the old
 * binary format, which this cannot read — has a different signature entirely and
 * should be told apart from a file this can read.
 */
export function looksLikeXlsx(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0x50 && // P
    bytes[1] === 0x4b && // K
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  );
}

// ---------------------------------------------------------------------------
// The zip
// ---------------------------------------------------------------------------

const u16 = (b: Uint8Array, at: number): number => (b[at] as number) | ((b[at + 1] as number) << 8);
const u32 = (b: Uint8Array, at: number): number =>
  ((b[at] as number) |
    ((b[at + 1] as number) << 8) |
    ((b[at + 2] as number) << 16) |
    ((b[at + 3] as number) << 24)) >>>
  0;

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

/**
 * Read the central directory.
 *
 * The central directory is read rather than walking local headers from the
 * front, because a local header is allowed to carry zeroes for the sizes and
 * defer them to a descriptor after the data. The central directory always has
 * the real numbers.
 */
function readDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  // The end-of-central-directory record is last, but may be followed by up to
  // 64KB of comment, so it is found by scanning back for its signature.
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (u32(bytes, i) === ZIP_EOCD) {
      eocd = i;
      break;
    }
  }
  // "Index" is the S&P 500 everywhere else in this app, so it is not the word
  // for a zip's table of contents here.
  if (eocd === -1) {
    throw new XlsxError('This file is not a readable spreadsheet — its contents list is missing or damaged.');
  }

  const count = u16(bytes, eocd + 10);
  const start = u32(bytes, eocd + 16);
  if (start === ZIP64_SENTINEL || count === 0xffff) {
    throw new XlsxError('This spreadsheet uses the ZIP64 format, which this page cannot read.');
  }

  const entries = new Map<string, ZipEntry>();
  let at = start;
  for (let i = 0; i < count; i++) {
    if (u32(bytes, at) !== ZIP_CENTRAL_HEADER) {
      throw new XlsxError('This file is not a readable spreadsheet — its contents list is damaged.');
    }
    const flags = u16(bytes, at + 8);
    // Bit 0 is the encryption flag. An encrypted sheet is not a format problem
    // and should not be reported as one.
    if ((flags & 0x1) !== 0) throw new XlsxError('This spreadsheet is password-protected, so it cannot be read.');

    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const entry: ZipEntry = {
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: u16(bytes, at + 10),
      compressedSize: u32(bytes, at + 20),
      localHeaderOffset: u32(bytes, at + 42),
    };
    if (entry.compressedSize === ZIP64_SENTINEL || entry.localHeaderOffset === ZIP64_SENTINEL) {
      throw new XlsxError('This spreadsheet uses the ZIP64 format, which this page cannot read.');
    }
    entries.set(entry.name, entry);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Inflate one entry. Returns undefined when the workbook does not contain it. */
async function readEntry(bytes: Uint8Array, entry: ZipEntry | undefined): Promise<string | undefined> {
  if (entry === undefined) return undefined;

  const at = entry.localHeaderOffset;
  if (u32(bytes, at) !== ZIP_LOCAL_HEADER) {
    throw new XlsxError('This file is not a readable spreadsheet — one of its parts is damaged.');
  }
  // The local header's own name and extra lengths are used, not the central
  // directory's: the two are allowed to differ, and the data begins after the
  // local one.
  const dataAt = at + 30 + u16(bytes, at + 26) + u16(bytes, at + 28);
  const raw = bytes.subarray(dataAt, dataAt + entry.compressedSize);

  if (entry.method === 0) return new TextDecoder().decode(raw);
  if (entry.method !== 8) {
    throw new XlsxError('This spreadsheet is compressed in a way this page cannot read.');
  }

  // A one-chunk stream rather than a Blob, so this depends on nothing but
  // ReadableStream and TextDecoder — both of which the browser and Node have,
  // and neither of which is a package.
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(raw);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // Streaming, because a multi-byte character can straddle two chunks.
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

// ---------------------------------------------------------------------------
// The XML
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function unescapeXml(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    }
    if (body.startsWith('#')) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    return ENTITIES[body] ?? whole;
  });
}

/**
 * An element, with or without a namespace prefix.
 *
 * Not decoration. Every worksheet in `examples/` is written by a library that
 * prefixes the lot — `<x:row>`, `<x:c>`, `<x:sheet>` — while Excel's own output
 * has no prefix at all. A pattern that assumes either one reads half the
 * spreadsheets in the world and returns an empty sheet for the rest.
 */
const tag = (name: string): string => `(?:[A-Za-z_][\\w.-]*:)?${name}`;

const element = (name: string, flags = 'g'): RegExp =>
  new RegExp(`<${tag(name)}\\b([^>]*?)(/>|>([\\s\\S]*?)</${tag(name)}>)`, flags);

/** Collect the text of every `<t>` in a fragment, in order. */
function textOf(fragment: string): string {
  // Phonetic guides are a second reading of the same characters, not more text.
  const withoutPhonetics = fragment.replace(new RegExp(`<${tag('rPh')}\\b[\\s\\S]*?</${tag('rPh')}>`, 'g'), '');
  let out = '';
  for (const m of withoutPhonetics.matchAll(element('t'))) {
    out += unescapeXml(m[3] ?? '');
  }
  return out;
}

function readSharedStrings(xml: string | undefined): string[] {
  if (xml === undefined) return [];
  const strings: string[] = [];
  for (const m of xml.matchAll(element('si'))) {
    strings.push(textOf(m[3] ?? ''));
  }
  return strings;
}

const attr = (attrs: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

/** `BC` → 54. The letters are base-26 with no zero. */
function columnIndex(reference: string): number {
  const letters = /^([A-Z]+)/.exec(reference)?.[1];
  if (letters === undefined) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Read one worksheet into a grid.
 *
 * Both row numbers and column letters are honoured rather than counting the
 * elements present, because a spreadsheet omits what is empty. A blank row that
 * silently disappears moves every `header_row` in every mapping below it — and
 * the VanEck export puts a blank row between its title and its headings, so this
 * is the difference between reading those files and not.
 */
function readSheet(xml: string, shared: readonly string[]): string[][] {
  const grid: string[][] = [];

  for (const rowMatch of xml.matchAll(element('row'))) {
    const rowAttrs = rowMatch[1] ?? '';
    const body = rowMatch[3] ?? '';
    const stated = attr(rowAttrs, 'r');
    const rowIndex = stated === undefined ? grid.length : Number.parseInt(stated, 10) - 1;
    if (!Number.isFinite(rowIndex) || rowIndex < 0) continue;
    while (grid.length <= rowIndex) grid.push([]);
    const row = grid[rowIndex] as string[];

    for (const cellMatch of body.matchAll(element('c'))) {
      const cellAttrs = cellMatch[1] ?? '';
      const contents = cellMatch[3] ?? '';
      const reference = attr(cellAttrs, 'r');
      const column = reference === undefined ? row.length : columnIndex(reference);
      if (column < 0) continue;
      while (row.length <= column) row.push('');

      const type = attr(cellAttrs, 't') ?? 'n';
      const value = element('v', '').exec(contents)?.[3];

      let text: string;
      if (type === 's') {
        // A shared string, held once in the workbook and referenced by number.
        const at = Number.parseInt(value ?? '', 10);
        text = shared[at] ?? '';
      } else if (type === 'inlineStr') {
        text = textOf(contents);
      } else if (type === 'b') {
        text = value === '1' ? 'TRUE' : 'FALSE';
      } else {
        // 'n', 'str' (a formula's cached string) and 'e' (an error such as #N/A)
        // are all taken as written. A number is passed through unformatted; see
        // the note at the top of this file about why that is right here.
        text = unescapeXml(value ?? '');
      }
      row[column] = text;
    }
  }

  const width = grid.reduce((w, r) => Math.max(w, r.length), 0);
  for (const row of grid) while (row.length < width) row.push('');
  return grid;
}

// ---------------------------------------------------------------------------
// CSV out
// ---------------------------------------------------------------------------

/** To RFC 4180, which is what the vendored reader on the other side expects. */
function toCsv(grid: readonly (readonly string[])[]): string {
  return grid
    .map((row) =>
      row
        .map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join(','),
    )
    .join('\n');
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/**
 * Every sheet in the workbook, in the order its tabs appear, as CSV.
 *
 * The order comes from `workbook.xml` and its relationships rather than from the
 * `sheet1.xml`, `sheet2.xml` file names, which are an internal detail and are
 * not required to match the tab order a person sees.
 */
export async function readXlsx(bytes: Uint8Array): Promise<XlsxSheet[]> {
  if (!looksLikeXlsx(bytes)) {
    throw new XlsxError('This file is not a spreadsheet this page can read.');
  }

  const directory = readDirectory(bytes);
  const workbook = await readEntry(bytes, directory.get('xl/workbook.xml'));
  if (workbook === undefined) {
    throw new XlsxError(
      'This file is a zip archive but not a spreadsheet. If it came from a fund company, it may be a .xls file saved by much older software.',
    );
  }

  // r:id → the part it points at, from the workbook's own relationships.
  const relationships = new Map<string, string>();
  const relsXml = (await readEntry(bytes, directory.get('xl/_rels/workbook.xml.rels'))) ?? '';
  for (const m of relsXml.matchAll(new RegExp(`<${tag('Relationship')}\\b([^>]*?)/?>`, 'g'))) {
    const id = attr(m[1] ?? '', 'Id');
    const target = attr(m[1] ?? '', 'Target');
    if (id !== undefined && target !== undefined) {
      relationships.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
    }
  }

  const shared = readSharedStrings(await readEntry(bytes, directory.get('xl/sharedStrings.xml')));

  const sheets: XlsxSheet[] = [];
  const sheetList = element('sheets', '').exec(workbook)?.[3] ?? '';
  for (const m of sheetList.matchAll(new RegExp(`<${tag('sheet')}\\b([^>]*?)/?>`, 'g'))) {
    const attrs = m[1] ?? '';
    const name = unescapeXml(attr(attrs, 'name') ?? `Sheet ${sheets.length + 1}`);
    const id = attr(attrs, 'r:id') ?? attr(attrs, 'relationshipId');
    const part = id === undefined ? undefined : relationships.get(id);
    const xml = await readEntry(bytes, part === undefined ? undefined : directory.get(part));
    if (xml === undefined) continue;
    sheets.push({ name, csv: toCsv(readSheet(xml, shared)) });
  }

  if (sheets.length === 0) throw new XlsxError('This spreadsheet has no readable sheets in it.');
  return sheets;
}

/**
 * The workbook's first sheet, as CSV.
 *
 * Every issuer holdings file examined puts the holdings on the first tab, and
 * the ones that carry a second tab put a disclaimer on it. A caller with a
 * workbook where that is not true should use `readXlsx` and offer the choice.
 */
export async function xlsxToCsv(bytes: Uint8Array): Promise<string> {
  return (await readXlsx(bytes))[0]!.csv;
}
