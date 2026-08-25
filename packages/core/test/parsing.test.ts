// SPDX-License-Identifier: MIT

/**
 * Phase B and C: getting a clean table out of whatever an issuer publishes.
 *
 * The consensus arithmetic is a handful of rules and is low-risk. This is the
 * part that is hard, and the part a mechanical translation flattens into "close
 * enough". Every rule in docs/parsing-heuristics.md has a fixture here.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { detectDelimiter, toGrid } from '../src/grid.ts';
import { recoverVerticalPaste } from '../src/verticalPaste.ts';
import { detectAsOf, detectFormat, findBlocks, locateHeader, parseDateText } from '../src/detect.ts';
import { modalDecimals, parseValue, resolutionFloorBp } from '../src/numbers.ts';
import { classifyNonEquity } from '../src/classify.ts';
import { isUsableTicker, normaliseTicker, squashTicker } from '../src/tickers.ts';
import { loadFund } from '../src/fundset.ts';
import { rowsBalance } from '../src/holdings.ts';
import { SCHEMA_VERSION } from '../src/schema/types.ts';

const FIXTURES = join(import.meta.dirname, '../../../fixtures');
const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

describe('§1 — raw ingestion assumes nothing about shape', () => {
  test('a ragged preamble does not truncate the table below it', () => {
    const grid = toGrid(fixture('stacked_tables_style.csv'));
    // The preamble lines are one and two cells wide; the table is three.
    assert.equal(grid.width, 3);
    for (const row of grid.rows) assert.equal(row.length, 3);
  });

  test('the delimiter is sniffed, not assumed', () => {
    assert.equal(detectDelimiter(fixture('alias_odd_style.csv')), ';');
    assert.equal(detectDelimiter(fixture('clean_style.csv')), ',');
  });

  test('a delimiter absent from the file never wins on consistency alone', () => {
    // Splitting on a pipe gives one cell on every row — perfectly consistent,
    // and worthless. The width weighting is what rules it out.
    assert.equal(detectDelimiter('a,b,c\n1,2,3\n4,5,6\n'), ',');
  });

  test('a blank row inside a preamble is kept, because it moves every row below it', () => {
    const grid = toGrid(fixture('stacked_tables_style.csv'));
    assert.ok(grid.rows.some((r) => r.every((c) => c === '')));
  });
});

describe('§2 — a table pasted one cell per line', () => {
  test('the row width is recovered and the table rebuilt', () => {
    const recovery = recoverVerticalPaste(toGrid(fixture('vertical_paste_style.csv')));
    assert.equal(recovery.recovered_width, 3);
    assert.equal(recovery.recovered_rows, 16);
    assert.deepEqual(recovery.grid.rows[0], ['Symbol', 'Company', 'Weighting']);
    assert.deepEqual(recovery.grid.rows[1], ['ALPHA', 'Alpha Industries Inc', '12.50']);
  });

  test('a genuinely narrow file is returned untouched, not mangled', () => {
    // One column, no ticker or weight heading anywhere: nothing to recover.
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
    const recovery = recoverVerticalPaste(toGrid(lines));
    assert.equal(recovery.recovered_width, null);
  });

  test('a short file is left alone however it looks', () => {
    const recovery = recoverVerticalPaste(toGrid('Ticker\nWeight\nAAA\n1.0\n'));
    assert.equal(recovery.recovered_width, null);
  });

  test('an ordinary two-column file is not treated as a paste', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `T${i},${i}.5`).join('\n');
    const recovery = recoverVerticalPaste(toGrid(`Ticker,Weight\n${rows}`));
    assert.equal(recovery.recovered_width, null);
  });
});

describe('§4 — finding the header row', () => {
  test('a row needs a ticker and a weight-or-value to qualify at all', () => {
    const grid = toGrid('Fund holdings\nName,Sector\nTicker,Weight\nAAA,1.0\n');
    const header = locateHeader(grid);
    assert.equal(header?.row, 2);
    assert.equal(header?.ticker_column, 'Ticker');
  });

  test('a file with no header row is refused rather than guessed at', () => {
    assert.equal(locateHeader(toGrid('some prose\nmore prose\n')), null);
    assert.equal(detectFormat(toGrid('some prose\nmore prose\n'), SCHEMA_VERSION), null);
  });

  test('a name column alone is not a header', () => {
    // "Holdings" is a name alias, and preamble lines are full of it.
    assert.equal(locateHeader(toGrid('Holdings,Description\nfoo,bar\n')), null);
  });

  test('an unusual alias is read like any other', () => {
    const detected = detectFormat(toGrid(fixture('alias_odd_style.csv')), SCHEMA_VERSION);
    assert.equal(detected?.mapping.columns.ticker, 'Local Symbol');
    assert.equal(detected?.mapping.columns.weight, 'Weighting');
    assert.equal(detected?.value_column, 'Base Market Value');
  });
});

describe('§5 — several tables stacked in one file', () => {
  test('every header row is found, not just the best one', () => {
    const blocks = findBlocks(toGrid(fixture('stacked_tables_style.csv')));
    assert.equal(blocks.length, 2);
    // Counted as rows each block would contribute: the feeder block's two, and
    // the second block's eight. `NET OTHER ASSETS` is in neither count — it is
    // not a symbol, and a block's size is what it could add to the comparison.
    assert.deepEqual(blocks.map((b) => b.rows), [2, 8]);
  });

  test('the largest block is used and the other is named, never lost', () => {
    const fund = loadFund(fixture('stacked_tables_style.csv'), { id: 'STK' });
    assert.equal(fund.summary.blocks_found, 2);
    const warning = fund.warnings.find((w) => w.code === 'extra_blocks');
    assert.ok(warning, 'the unused block must be named');
    assert.match(warning.message, /more than one table/);
    // The feeder block's single holding must not be in the result.
    assert.ok(!fund.holdings.some((h) => h.ticker === 'FEEDER'));
    assert.ok(fund.holdings.some((h) => h.ticker === 'ALPHA'));
  });

  test('reading past a block boundary would double the weights; it does not happen', () => {
    const fund = loadFund(fixture('stacked_tables_style.csv'), { id: 'STK' });
    // 8 equity rows in the second block; NET OTHER ASSETS is set aside.
    assert.equal(fund.holdings.length, 8);
    assert.ok(Math.abs(fund.summary.raw_weight_sum - 98.1) < 0.001);
  });
});

describe('§6 — parsing a number', () => {
  test('the shapes issuers actually write', () => {
    assert.equal(parseValue('7.24%'), 7.24);
    assert.equal(parseValue('1,234.00'), 1234);
    assert.equal(parseValue('$1,234'), 1234);
    assert.equal(parseValue('(0.55)'), -0.55);
    assert.equal(parseValue('($5,500,000.00)'), -5500000);
  });

  test('junk fails to null, never to zero', () => {
    // A zero weight and an unknown weight are opposite claims.
    for (const junk of ['', '-', '--', 'n/a', 'not a number', 'Cash&Other']) {
      assert.equal(parseValue(junk), null, `${junk} must not read as a number`);
    }
  });
});

describe('§11 — the resolution floor', () => {
  test('the modal decimal count, not the maximum', () => {
    // One stray six-place value must not credit the fund with that precision.
    assert.equal(modalDecimals(['1.23', '4.56', '7.89', '0.123456']), 2);
  });

  test('two decimal places floors resolution at half a basis point', () => {
    assert.equal(resolutionFloorBp(2), 0.5);
    assert.equal(resolutionFloorBp(4), 0.005);
    assert.equal(resolutionFloorBp(0), 50);
  });

  test('a fund is measured on its own precision', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN', weight_basis: 'disclosed' });
    assert.equal(fund.summary.disclosed_decimals, 2);
    assert.equal(fund.summary.resolution_floor_bp, 0.5);
  });
});

describe('§7 — rows that are not equity', () => {
  test('cash placeholders, by ticker', () => {
    assert.equal(classifyNonEquity('CASH_USD', ''), 'cash_placeholder_ticker');
    assert.equal(classifyNonEquity('XTSLA', ''), 'cash_placeholder_ticker');
  });

  test('an identifier starting with a digit is bookkeeping, not a symbol', () => {
    assert.equal(classifyNonEquity('2602335D', 'Contra Line'), 'non_symbol_identifier');
  });

  test('the name is matched with word boundaries, never as a substring', () => {
    assert.equal(classifyNonEquity('CSHX', 'CASH COLLATERAL'), 'cash_collateral');
    // "Cashmere" contains "cash" and is a real company.
    assert.equal(classifyNonEquity('CSHM', 'Cashmere Textiles Inc'), null);
  });

  test('a placeholder that is also a real symbol needs the name to corroborate', () => {
    // CASH is Pathward Financial; USD is a leveraged fund.
    assert.equal(classifyNonEquity('CASH', 'Pathward Financial Inc'), null);
    assert.equal(classifyNonEquity('CASH', 'Cash and Other Assets'), 'cash_placeholder_ticker');
    assert.equal(classifyNonEquity('USD', 'US DOLLAR'), 'cash_placeholder_ticker');
  });

  test('every set-aside row is disclosed with its reason and its weight', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN', weight_basis: 'disclosed' });
    const cash = fund.excluded.find((e) => e.identifier === 'CASH');
    assert.ok(cash, 'the cash line must be disclosed, not dropped');
    assert.equal(cash.reason, 'cash_placeholder_ticker');
    assert.equal(cash.weight_raw, 18);
  });
});

describe('§8 — the join key', () => {
  test('every separator settles on the dot', () => {
    for (const spelling of ['BRK.B', 'BRK-B', 'BRK/B', 'BRK B', ' brk.b ']) {
      assert.equal(normaliseTicker(spelling), 'BRK.B');
    }
  });

  test('share classes stay distinct', () => {
    assert.notEqual(normaliseTicker('GOOG'), normaliseTicker('GOOGL'));
  });

  test('the squashed form is only ever a fallback key', () => {
    assert.equal(squashTicker(normaliseTicker('BRK/B')), 'BRKB');
    assert.equal(squashTicker(normaliseTicker('BRKB')), 'BRKB');
  });

  test('an identifier that is not a symbol is refused as a key', () => {
    assert.ok(!isUsableTicker(''));
    assert.ok(!isUsableTicker(normaliseTicker('Holdings are subject to change.')));
    assert.ok(isUsableTicker(normaliseTicker('BRK.B')));
  });
});

describe('§10 — the as-of date', () => {
  test('the four shapes issuers write', () => {
    assert.equal(parseDateText('as of 2026-08-19'), '2026-08-19');
    assert.equal(parseDateText('Holdings as of 08/19/2026'), '2026-08-19');
    assert.equal(parseDateText('Fund Holdings as of, Aug 19, 2026'), '2026-08-19');
    assert.equal(parseDateText('19-Aug-2026'), '2026-08-19');
  });

  test('an impossible date is not invented', () => {
    assert.equal(parseDateText('2026-02-30'), null);
  });

  test('a labelled date wins over an unlabelled one', () => {
    const found = detectAsOf([['printed 2026-01-02'], ['holdings date 2026-08-19']]);
    assert.equal(found.as_of, '2026-08-19');
    assert.equal(found.source, 'labelled');
  });

  test('an unlabelled date is taken, and said to be a weaker reading', () => {
    const found = detectAsOf([['Example Fund'], ['2026-08-19']]);
    assert.deepEqual(found, { as_of: '2026-08-19', source: 'preamble' });
  });

  test('the file name is consulted only when the file itself says nothing', () => {
    const fund = loadFund(fixture('clean_style.csv'), {
      id: 'CLN',
      source_filename: 'CLN_asof_20260818.csv',
    });
    assert.equal(fund.summary.as_of, '2026-08-18');
    assert.equal(fund.summary.as_of_source, 'filename');
  });

  test('a fund whose date is nowhere to be found says so', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN' });
    assert.equal(fund.summary.as_of, null);
    assert.ok(fund.warnings.some((w) => w.code === 'date_unknown'));
  });

  test('a fund is called what it was called, trimmed and not shouted', () => {
    // The id used to be uppercased, from when it was a four-letter ticker. It
    // is a name now, and it reaches report headings and the text report as the
    // caller wrote it.
    const fund = loadFund(fixture('clean_style.csv'), { id: '  Benchmark Fund  ' });
    assert.equal(fund.summary.id, 'Benchmark Fund');
    assert.equal(fund.summary.label, 'Benchmark Fund');
  });
});

describe('the weight basis', () => {
  test('market value is preferred, because it carries full precision', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN' });
    assert.equal(fund.summary.basis, 'market_value');
    assert.equal(fund.summary.basis_column, 'Market Value');
    assert.equal(fund.summary.resolution_floor_bp, 0);
  });

  test('the disclosed percentage is used when asked for', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN', weight_basis: 'disclosed' });
    assert.equal(fund.summary.basis, 'disclosed');
    assert.equal(fund.summary.basis_column, 'Weight (%)');
  });

  test('both bases give the same answer when the file is consistent', () => {
    const byValue = loadFund(fixture('clean_style.csv'), { id: 'CLN' });
    const byPercent = loadFund(fixture('clean_style.csv'), {
      id: 'CLN',
      weight_basis: 'disclosed',
    });
    for (const h of byValue.holdings) {
      const other = byPercent.holdings.find((x) => x.ticker === h.ticker);
      assert.ok(other, `${h.ticker} must appear both ways`);
      assert.ok(
        Math.abs(h.weight_raw - other.weight_raw) < 1e-9,
        `${h.ticker}: ${h.weight_raw} against ${other.weight_raw}`,
      );
    }
  });

  test('a file with only percentages falls back without complaint', () => {
    const fund = loadFund(fixture('squash_dotted_style.csv'), { id: 'DOT' });
    assert.equal(fund.summary.basis, 'disclosed');
  });
});

describe('renormalisation', () => {
  test('weights are scaled to 100 over the equity rows only', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN', weight_basis: 'disclosed' });
    const total = fund.holdings.reduce((s, h) => s + h.weight_raw, 0);
    assert.ok(Math.abs(total - 100) < 1e-9, `summed to ${total}`);
  });

  test('the raw sum is reported, because it is the signal that scaling did something', () => {
    const fund = loadFund(fixture('clean_style.csv'), { id: 'CLN', weight_basis: 'disclosed' });
    // 82% of equity plus an 18% cash line that was set aside.
    assert.ok(Math.abs(fund.summary.raw_weight_sum - 82) < 1e-9);
  });

  test('a fraction column is detected rather than being told', () => {
    const fund = loadFund(fixture('alias_odd_style.csv'), {
      id: 'ODD',
      weight_basis: 'disclosed',
    });
    const alpha = fund.holdings.find((h) => h.ticker === 'ALPHA');
    // 0.1250 of a fund whose equity rows total 0.5420 once the short and the
    // dollar line come out.
    assert.ok(alpha && alpha.weight_raw > 20 && alpha.weight_raw < 25, `${alpha?.weight_raw}`);
  });
});

describe('INV-3 — every row is accounted for', () => {
  const all = [
    'clean_style.csv',
    'stacked_tables_style.csv',
    'alias_odd_style.csv',
    'squash_dotted_style.csv',
    'squash_joined_style.csv',
    'squash_collision_style.csv',
    'consensus_c_style.csv',
    'vertical_paste_style.csv',
    'ishares_style_q1.csv',
    'ishares_style_q2.csv',
    'jpmorgan_style.csv',
    'statestreet_style.csv',
    'firsttrust_style.csv',
    'vaneck_style.csv',
    'invesco_style.csv',
    'fidelity_style.csv',
    'fidelity_lowercase_style.csv',
    'dimensional_style.csv',
    'fund_of_fund_style.csv',
  ];

  for (const name of all) {
    test(`${name} reads, and its rows balance`, () => {
      const fund = loadFund(fixture(name), { id: 'X', source_filename: name });
      assert.ok(fund.file, `${name} must produce a table`);
      assert.ok(rowsBalance(fund.file), `${name}: rows read must equal rows accounted for`);
      assert.ok(
        fund.holdings.length > 0 || fund.blockers.length > 0,
        `${name}: either it read holdings or it said why not`,
      );
    });
  }
});
