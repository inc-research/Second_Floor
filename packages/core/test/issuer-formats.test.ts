// SPDX-License-Identifier: MIT
//
// Recognition and reading of the six issuer formats added in the third pass
// (§5.3, §5.4, FF D-41, DECISIONS SF-24).
//
// The assertions run against the synthetic look-alikes in `fixtures/`, per
// FF D-31 and §9: a fresh clone runs the whole suite with nothing skipped, so
// the committed tests cannot depend on issuer files that are not committed. Each
// fixture reproduces its format's *shape* — the same preamble depth, the same
// asset-class vocabulary, the same identifier oddities — with invented
// companies and round weights.
//
// A second tier at the bottom runs over the real exports in `examples/` when
// they are present. Those are gitignored, so that tier is empty on a fresh
// clone — which is why nothing only it can prove is asserted anywhere else.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { readHoldings, rowsBalance, rawWeightSum, type HoldingsFile } from '../src/holdings.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { recogniseFormat, RECOGNITION_THRESHOLD } from '../src/recognise.ts';

const FIXTURES = join(import.meta.dirname, '../../../fixtures');
const EXAMPLES = join(import.meta.dirname, '../../../examples');

interface Read {
  file: HoldingsFile;
  mappingName: string;
  tickerHint?: string;
}

/**
 * Recognise text the way the app does, and read it with whatever won.
 *
 * Asserts there is exactly one candidate. Two formats that both claim a file is
 * a collision, and the reader would then be picking between them on a tie-break
 * rather than on evidence.
 */
function recogniseAndRead(text: string, filename: string, label: string): Read {
  const hits = recogniseFormat(text, SHIPPED_MAPPINGS, filename);
  assert.ok(hits.length > 0, `${label} is recognised by a shipped mapping`);
  assert.equal(
    hits.length,
    1,
    `${label} is claimed by exactly one mapping, not ${hits.map((h) => h.mapping.name).join(' and ')}`,
  );

  const best = hits[0]!;
  assert.ok(best.confidence >= RECOGNITION_THRESHOLD, `${label} clears the recognition threshold`);

  const file = readHoldings(text, best.mapping);
  // INV-3: every row is compared, or counted and disclosed.
  assert.ok(rowsBalance(file), `${label}: rows_read equals compared + excluded + unreadable + ignored`);
  assert.equal(file.blockers.length, 0, `${label} reads without a blocker`);

  return {
    file,
    mappingName: best.mapping.name,
    ...(best.ticker_hint !== undefined ? { tickerHint: best.ticker_hint } : {}),
  };
}

const fixture = (name: string, filename = name): Read =>
  recogniseAndRead(readFileSync(join(FIXTURES, name), 'utf8'), filename, name);

const held = (file: HoldingsFile, ticker: string): boolean =>
  file.holdings.some((h) => h.ticker === ticker);

const excludedFor = (file: HoldingsFile, reason: string): number =>
  file.excluded.filter((e) => e.reason === reason).length;

/** A file that read most of a fund. Below this, something upstream went wrong. */
function assertWeightsAreWholeFund(file: HoldingsFile, label: string): void {
  const sum = rawWeightSum(file.holdings);
  assert.ok(sum > 90 && sum < 105, `${label}: compared weights sum to ${sum.toFixed(2)}%, which should be near 100`);
}

// ---------------------------------------------------------------------------

describe('State Street SPDR', () => {
  test('the format is recognised, and its name adds the fund’s ticker', () => {
    const r = fixture('statestreet_style.csv', 'holdings-daily-us-en-zzss.xlsx');
    assert.equal(r.mappingName, 'State Street SPDR daily holdings export');
    // Both the download's own .xlsx name and a saved-as-CSV name must be
    // recognised, because either can arrive (SF-25).
    assert.equal(r.tickerHint, 'ZZSS');
    assert.equal(fixture('statestreet_style.csv', 'holdings-daily-us-en-zzss.csv').tickerHint, 'ZZSS');
    assertWeightsAreWholeFund(r.file, 'SPDR');
  });

  test('the headings sit below three preamble lines and a blank one', () => {
    // header_row 4, not 3. A blank row inside the preamble is easy to lose in
    // conversion and moves every heading up by one; see SF-25.
    const r = fixture('statestreet_style.csv');
    assert.equal(r.file.holdings.length, 7);
    assert.ok(held(r.file, 'ALPHA') && held(r.file, 'EPSILON.B'));
  });

  test('options written as bare OCC symbols are excluded, not read as their underlying', () => {
    const r = fixture('statestreet_style.csv');
    // `ALPHA260821P00090000` is a position in the fund and is not a holding of
    // ALPHA. This format has no asset-class column, so only the identifier's
    // shape tells them apart.
    assert.equal(excludedFor(r.file, 'option'), 2);
    assert.ok(!held(r.file, 'ALPHA260821P00090000'));
    // Including the short call, whose weight is negative and must not be
    // absolutised on the way in (§5.4).
    const short = r.file.excluded.find((e) => e.identifier === 'BETA260918C00200000');
    assert.equal(short?.weight_raw, -1.25);
  });

  test('the dollar and money-market lines are excluded; the footers are not holdings at all', () => {
    const r = fixture('statestreet_style.csv');
    assert.equal(excludedFor(r.file, 'cash'), 1);
    assert.equal(excludedFor(r.file, 'money_market'), 1);
    // A legal paragraph is not a position the fund took, so it must not land in
    // the excluded-holdings ledger and inflate what the fund holds outside the
    // comparison.
    assert.equal(r.file.ignored.length, 2);
  });
});

describe('First Trust', () => {
  test('weights are fractions, and the unit is detected rather than stated', () => {
    const r = fixture('firsttrust_style.csv', 'ZZFT-Holdings.xlsx');
    assert.equal(r.mappingName, 'First Trust fund holdings export');
    assert.equal(r.tickerHint, 'ZZFT');
    // Deliberately not stated in the mapping. The workbook holds 0.255 while
    // Excel's Save As writes "25.50%" for the same cell, so the mapping has to
    // work either way and §5.4 is what makes that true (SF-25).
    assert.equal(r.file.weight_unit, 'fraction');
    assert.equal(r.file.weight_unit_detected, true);
    assertWeightsAreWholeFund(r.file, 'First Trust');
  });

  test('Classification is a sector, and must not be read as an asset class', () => {
    const r = fixture('firsttrust_style.csv');
    // The column holds `Software` and `Information Technology`, never a row
    // kind. Mapping it to asset_class would send every holding to
    // other_non_equity, because none of those words is an equity marker.
    assert.equal(r.file.holdings.length, 7);
    assert.equal(excludedFor(r.file, 'other_non_equity'), 0);
    // §5.1's dot rule still applies to the identifier column.
    assert.ok(held(r.file, 'EPSILON.B'));
  });

  test('the dollar line is excluded even though `$USD` is a usable ticker', () => {
    const r = fixture('firsttrust_style.csv');
    // `$USD` has letters and is short, so isUsableTicker accepts it. Nothing but
    // a cash marker keeps a currency line out of the comparison here.
    assert.ok(!held(r.file, '$USD'));
    assert.equal(excludedFor(r.file, 'cash'), 1);
    assert.equal(r.file.ignored.length, 1);
  });
});

describe('VanEck', () => {
  test('the asset-class column carries the cash lines out', () => {
    const r = fixture('vaneck_style.csv', 'ZZVE_asof_20260818.xlsx');
    assert.equal(r.mappingName, 'VanEck daily holdings export');
    assert.equal(r.tickerHint, 'ZZVE');
    assert.equal(r.file.holdings.length, 7);
    // `-USD CASH-` canonicalises to `.USD CASH.`, which passes isUsableTicker.
    // `Cash Bal` in the Asset Class column is what keeps it out.
    assert.equal(excludedFor(r.file, 'cash'), 2);
    assert.ok(!held(r.file, '.USD CASH.'));
    assertWeightsAreWholeFund(r.file, 'VanEck');
  });

  test('weights carrying a percent sign and values carrying a dollar sign both parse', () => {
    const r = fixture('vaneck_style.csv');
    const largest = [...r.file.holdings].sort((a, b) => b.weight_raw - a.weight_raw)[0];
    assert.equal(largest?.ticker, 'ALPHA');
    assert.equal(largest?.weight_raw, 25.5);
  });
});

describe('Dimensional', () => {
  test('the market code is dropped from the join key, and the count is disclosed', () => {
    const r = fixture('dimensional_style.csv');
    assert.equal(r.mappingName, 'Dimensional daily holdings export');
    // SF-24. The file mixes conventions: `ALPHA US`, the truncated `EPSLN U`,
    // and a bare `GAMMA`. Only the first two kinds are shortened.
    assert.equal(r.file.tickers_shortened, 5);
    assert.ok(held(r.file, 'ALPHA') && held(r.file, 'GAMMA') && held(r.file, 'EPSLN'));
    assert.ok(r.file.holdings.every((h) => !/ (US|U)$/.test(h.ticker)));
    // `DELTA/B U` proves the code is dropped *before* §5.1 rather than instead
    // of it: the slash still becomes a dot.
    assert.ok(held(r.file, 'DELTA.B'));
  });

  test('shape heuristics stay off, because the codes would trip them', () => {
    const r = fixture('dimensional_style.csv');
    // With them on, `DG US` + `DOLLAR GENERAL CORP` contains "us dollar" and
    // `TRS US` trips the total-return-swap test, so real holdings leave the
    // comparison as cash and swaps. Nothing is excluded from this format.
    assert.equal(r.file.excluded.length, 0);
    // The rows that would have been caught carry no ticker in this format, so
    // they are disclosed rather than dropped either way (INV-3, INV-4).
    assert.equal(r.file.unreadable.length, 2);
    assert.ok(r.file.unreadable.every((u) => u.reason === 'no_ticker'));
    assertWeightsAreWholeFund(r.file, 'Dimensional');
  });

  test('the fund column is read as an account, so a combined file would split', () => {
    const r = fixture('dimensional_style.csv');
    assert.deepEqual(r.file.accounts, ['ZZDM']);
  });
});

describe('Invesco', () => {
  test('a REIT spelled out in full is equity', () => {
    const r = fixture('invesco_style.csv', 'invesco_invented_momentum_etf-Complete_Holdings.csv');
    assert.equal(r.mappingName, 'Invesco complete holdings export');
    // `Real Estate Investment Trust` does not contain the default `reit`
    // marker, so without the mapping saying so it would fall to
    // other_non_equity along with the fund's whole property sleeve.
    assert.ok(held(r.file, 'GAMMA'));
    assert.equal(excludedFor(r.file, 'other_non_equity'), 0);
    assert.equal(r.file.holdings.length, 7);
    assertWeightsAreWholeFund(r.file, 'Invesco');
  });

  test('currency and cash lines are told apart, and checked before the equity markers', () => {
    const r = fixture('invesco_style.csv');
    assert.equal(excludedFor(r.file, 'currency'), 2);
    assert.equal(excludedFor(r.file, 'money_market'), 1);
    assert.equal(excludedFor(r.file, 'cash'), 1);
  });

  test('a weight written as a dash is disclosed, not counted as zero', () => {
    const r = fixture('invesco_style.csv');
    const pending = r.file.excluded.find((e) => e.identifier === 'USDPDV');
    assert.ok(pending, 'the pending-dividends row is disclosed');
    assert.equal(pending.weight_raw, null);
    // And the `# as of` line below the table is not a holding.
    assert.equal(r.file.ignored.length, 1);
  });
});

describe('Fidelity', () => {
  test('the headings are recognised whatever case they were copied in', () => {
    // The fund page is copied by hand, so the headings arrive as `Symbol` or as
    // `symbol `. The recogniser ignores case and spacing; the reader looks the
    // column up by its exact name and does not. Hence two mappings, and hence
    // this test — each file must still be claimed by exactly one of them.
    assert.equal(
      fixture('fidelity_style.csv').mappingName,
      'Fidelity fund page holdings, copied and saved as a CSV',
    );
    assert.equal(
      fixture('fidelity_lowercase_style.csv').mappingName,
      'Fidelity fund page holdings, copied and saved as a CSV (lower-case headings)',
    );
  });

  test('the cash and other-assets lines carry no symbol, and are excluded by name', () => {
    const r = fixture('fidelity_style.csv');
    const cash = r.file.excluded.filter((e) => e.reason === 'cash').map((e) => e.identifier);
    assert.ok(cash.includes('Net Other Assets'));
    assert.ok(cash.some((c) => c.includes('Cash Central Fund')));
    assert.ok(cash.includes('Cash†'));
    assert.ok(cash.includes('Us Dollar'));
    assert.equal(r.file.holdings.length, 7);
    assertWeightsAreWholeFund(r.file, 'Fidelity');
  });

  test('a foreign listing given a numeric local code is disclosed, not compared', () => {
    const r = fixture('fidelity_style.csv');
    // `2317` has no letter in it, so it is not a symbol this can join on
    // (INV-4). It is counted rather than dropped.
    const unreadable = r.file.unreadable.map((u) => u.identifier);
    assert.ok(unreadable.includes('2317'));
    assert.ok(r.file.unreadable.every((u) => u.reason === 'no_ticker'));
  });

  test('a Fidelity file’s name says nothing, so the headings carry recognition alone', () => {
    // FF D-41: the file name may only ever add confidence, never be required.
    // These files are copied by hand and named by whoever saved them.
    const r = fixture('fidelity_style.csv', 'untitled spreadsheet.csv');
    assert.equal(r.tickerHint, undefined);
    assert.equal(r.file.holdings.length, 7);
  });
});

// ---------------------------------------------------------------------------
// The second tier: the real exports, when this checkout has them.
// ---------------------------------------------------------------------------

describe('the real issuer exports', () => {
  test('each one is recognised by exactly one mapping, and every row is accounted for', () => {
    if (!existsSync(EXAMPLES)) return;
    const files = readdirSync(EXAMPLES).filter((f) => f.endsWith('.csv') && !f.startsWith('mapping_'));
    if (files.length === 0) return;

    for (const name of files) {
      const r = recogniseAndRead(readFileSync(join(EXAMPLES, name), 'utf8'), name, name);
      assert.ok(r.file.holdings.length > 0, `${name} yields holdings`);
      const sum = rawWeightSum(r.file.holdings);
      assert.ok(sum > 90 && sum < 105, `${name}: weights sum to ${sum.toFixed(2)}%`);
    }
  });
});
