// SPDX-License-Identifier: MIT
//
// Reading the spreadsheet an issuer actually publishes.
//
// Six of the ten issuer downloads in `examples/` are .xlsx (SF-25).
//
// The assertions run against workbooks built in memory by `xlsx-fixture.ts`, so
// a fresh clone runs them all (FF D-31, §9) — and so the awkward parts can be
// varied one at a time rather than hoped for in a binary. The real downloads
// are gitignored, so the second tier over them is a no-op unless this checkout
// happens to have them.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { looksLikeXlsx, readXlsx, xlsxToCsv, XlsxError } from '../src/adapters/xlsx.ts';
import { parseCsv } from '../src/adapters/csv.ts';
import { readHoldings, rowsBalance, rawWeightSum } from '../src/holdings.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { recogniseFormat } from '../src/recognise.ts';
import { buildWorkbook } from './xlsx-fixture.ts';

const EXAMPLES = join(import.meta.dirname, '../../../examples');

const bytesOf = (name: string): Uint8Array | null => {
  const path = join(EXAMPLES, name);
  return existsSync(path) ? new Uint8Array(readFileSync(path)) : null;
};

describe('telling a spreadsheet from a text file', () => {
  test('the decision is made on the bytes, not on the file name', () => {
    // People rename downloads. A .csv that is really a spreadsheet has to be
    // caught, or the reader is shown a page of zip header.
    assert.equal(looksLikeXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14])), true);
    assert.equal(looksLikeXlsx(new TextEncoder().encode('Ticker,Name,Weight\nAAPL,Apple,5\n')), false);
    // An empty file is not a spreadsheet, and asking must not read off the end.
    assert.equal(looksLikeXlsx(new Uint8Array([])), false);
    assert.equal(looksLikeXlsx(new Uint8Array([0x50])), false);
  });

  test('a file that is not a spreadsheet is refused in words, not in a stack trace', async () => {
    await assert.rejects(
      () => xlsxToCsv(new TextEncoder().encode('Ticker,Name,Weight\n')),
      (e: unknown) => e instanceof XlsxError && /not a spreadsheet/.test((e as Error).message),
    );
  });

  test('a zip that is not a workbook says so, and guesses at why', async () => {
    // A minimal, valid, empty zip: end-of-central-directory record alone.
    const emptyZip = new Uint8Array([
      0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    await assert.rejects(
      () => xlsxToCsv(emptyZip),
      (e: unknown) => e instanceof XlsxError && /not a spreadsheet/.test((e as Error).message),
    );
  });
});

describe('reading a workbook', () => {
  // A VanEck-shaped sheet: a title, a blank row that exists only as a gap in the
  // row numbering, then the headings.
  const grid: (string | number | null)[][] = [
    ['Daily Holdings (%)  08/18/2026', null, null],
    [],
    ['Ticker', 'Holding Name', '% of Net Assets'],
    ['ALPHA', 'Alpha Holdings Inc', '60.00%'],
    ['BETA', 'Beta & Sons, Inc. <Class A>', '40.00%'],
  ];

  test('a workbook whose elements are namespace-prefixed reads the same as one whose are not', async () => {
    // Most spreadsheet libraries write `<x:row>`; Excel itself writes `<row>`.
    // A parser that assumes either reads half the spreadsheets in the world.
    const prefixed = await xlsxToCsv(await buildWorkbook(grid, { prefix: true }));
    const plain = await xlsxToCsv(await buildWorkbook(grid, { prefix: false }));
    assert.equal(prefixed, plain);
    assert.ok(prefixed.includes('ALPHA,Alpha Holdings Inc,60.00%'));
  });

  test('a row that exists only as a gap in the numbering is kept', async () => {
    // A spreadsheet omits what is empty, so the blank second row is simply
    // absent from the XML. Counting the rows present instead of reading their
    // stated numbers closes the gap up and moves the headings from row 2 to row
    // 1 — and every mapping's header_row with them.
    const table = parseCsv(await xlsxToCsv(await buildWorkbook(grid, { prefix: true })), { headerRow: 2 });
    assert.equal(table.rows.length, 5);
    assert.deepEqual(table.rows[1], ['', '', '']);
    assert.deepEqual(table.headers, ['Ticker', 'Holding Name', '% of Net Assets']);
    assert.equal(table.body.length, 2);
  });

  test('a cell carrying a comma, a quote or an escaped angle bracket survives the round trip', async () => {
    const csv = await xlsxToCsv(await buildWorkbook(grid, { prefix: true }));
    const table = parseCsv(csv, { headerRow: 2 });
    // `&amp;` and `&lt;` come back as the characters, and the comma inside the
    // name is quoted on the way out rather than splitting the row.
    assert.equal(table.body[1]?.[1], 'Beta & Sons, Inc. <Class A>');
  });

  test('the tab is named, so a workbook with more than one could be chosen between', async () => {
    const sheets = await readXlsx(await buildWorkbook(grid, { sheetName: 'Fund Holdings' }));
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0]?.name, 'Fund Holdings');
  });

  test('a workbook of numbers arrives unformatted, and §5.4 settles the unit', async () => {
    // A spreadsheet stores 0.0414 in a cell formatted `0.00%`; Excel shows
    // 4.14% and its Save As writes that string. This writes 0.0414. Both are
    // read correctly, which is why the reader does not have to reimplement
    // Excel's format language (SF-25).
    const asStored = await buildWorkbook([
      ['Ticker', 'Name', 'Weight'],
      ['ALPHA', 'Alpha Holdings Inc', 0.6],
      ['BETA', 'Beta Corporation', 0.4],
    ]);
    const csv = await xlsxToCsv(asStored);
    assert.ok(csv.includes('ALPHA,Alpha Holdings Inc,0.6'));

    const mapping = {
      schema_version: '0.1.0',
      name: 'test',
      header_row: 0,
      columns: { ticker: 'Ticker', name: 'Name', weight: 'Weight' },
    } as const;
    const stored = readHoldings(csv, mapping);
    assert.equal(stored.weight_unit, 'fraction');
    assert.equal(rawWeightSum(stored.holdings), 100);

    const displayed = readHoldings('Ticker,Name,Weight\nALPHA,Alpha Holdings Inc,60.00%\nBETA,Beta Corporation,40.00%', mapping);
    assert.equal(displayed.weight_unit, 'percent');
    assert.equal(rawWeightSum(displayed.holdings), 100);
  });
});

describe('the issuer workbooks', () => {
  const cases = [
    { file: 'SMH_asof_20260818.xlsx', mapping: 'VanEck daily holdings export', ticker: 'SMH', holdings: 25 },
    { file: 'TRUN_asof_20260818.xlsx', mapping: 'VanEck daily holdings export', ticker: 'TRUN', holdings: 22 },
    { file: 'AFGR-Holdings.xlsx', mapping: 'First Trust fund holdings export', ticker: 'AFGR', holdings: 73 },
    { file: 'SKYY-Holdings.xlsx', mapping: 'First Trust fund holdings export', ticker: 'SKYY', holdings: 63 },
    { file: 'holdings-daily-us-en-xlf.xlsx', mapping: 'State Street SPDR daily holdings export', ticker: 'XLF', holdings: 77 },
    { file: 'holdings-daily-us-en-heco.xlsx', mapping: 'State Street SPDR daily holdings export', ticker: 'HECO', holdings: 30 },
  ];

  for (const c of cases) {
    test(`${c.file} is read, recognised and balanced without being converted first`, async () => {
      const bytes = bytesOf(c.file);
      if (!bytes) return;

      const csv = await xlsxToCsv(bytes);
      const hits = recogniseFormat(csv, SHIPPED_MAPPINGS, c.file);
      assert.equal(hits.length, 1, `${c.file} is claimed by exactly one mapping`);
      assert.equal(hits[0]?.mapping.name, c.mapping);
      // The issuer's own download name still names the fund, so the .xlsx form
      // has to be in the filename patterns as well as the saved-as-CSV form.
      assert.equal(hits[0]?.ticker_hint, c.ticker);

      const file = readHoldings(csv, hits[0]!.mapping);
      assert.equal(file.holdings.length, c.holdings);
      assert.ok(rowsBalance(file));
      const sum = rawWeightSum(file.holdings);
      assert.ok(sum > 90 && sum < 105, `${c.file}: weights sum to ${sum.toFixed(2)}%`);
    });
  }

  test('reading the workbook and reading its saved-as-CSV twin give the same fund', async () => {
    for (const c of cases) {
      const bytes = bytesOf(c.file);
      const twin = join(EXAMPLES, c.file.replace(/\.xlsx$/, '.csv'));
      if (!bytes || !existsSync(twin)) continue;
      const fromWorkbook = await xlsxToCsv(bytes);
      assert.equal(fromWorkbook, readFileSync(twin, 'utf8'), `${c.file} and its CSV twin agree`);
    }
  });
});
