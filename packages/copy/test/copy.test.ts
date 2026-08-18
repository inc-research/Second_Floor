// SPDX-License-Identifier: MIT
//
// Phase 5 gate (AGENTS.md §6). INV-7: the prose passes the lint.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { plainDeck } from '../src/plain.ts';
import { BANNED_WORDS, TYPOGRAPHY_PATTERNS } from '../src/banned.ts';
import { lintText, formatFindings } from '../src/lint.ts';
import { pct, points, readableReason, renderReport, renderLongitudinal } from '../src/render.ts';
import type { SectionKey } from '../src/types.ts';
import type { AssumptionLine, FundReport, LongitudinalComparison } from '@second-floor/core';

/**
 * The vendored `lintText` carries First Floor's word list. Second Floor's list
 * is longer (§7), so the deck is checked against the full list here rather than
 * by editing the vendored file (SF-17).
 */
function lintAgainst(location: string, text: string, words: readonly string[]) {
  const findings: { location: string; word: string; excerpt: string }[] = [];
  for (const word of words) {
    const m = new RegExp(`\\b${word}\\b`, 'i').exec(text);
    if (m) {
      const start = Math.max(0, m.index - 40);
      findings.push({
        location,
        word,
        excerpt: (start > 0 ? '…' : '') + text.slice(start, m.index + word.length + 40).trim(),
      });
    }
  }
  return findings;
}

function everyString(): [string, string][] {
  const out: [string, string][] = [];
  for (const [key, section] of Object.entries(plainDeck)) {
    for (const [field, text] of Object.entries(section)) {
      out.push([`${key}.${field}`, text as string]);
    }
  }
  return out;
}

test('every section of the deck passes the banned-word lint', () => {
  const findings = everyString().flatMap(([location, text]) =>
    lintAgainst(location, text, BANNED_WORDS),
  );
  assert.deepEqual(findings, [], formatFindings(findings));
});

test('the deck uses typographic apostrophes and quotes', () => {
  const problems: string[] = [];
  for (const [location, text] of everyString()) {
    for (const [name, pattern] of TYPOGRAPHY_PATTERNS) {
      if (pattern.test(text)) problems.push(`${location}: ${name}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('every question has all four pieces of copy, none of them empty', () => {
  // The Deck type makes a missing section a compile error; this catches the
  // other half, a section present but hollow.
  const keys: SectionKey[] = [
    'overview',
    'fund_only',
    'benchmark_only',
    'shared',
    'weight_differences',
    'removed',
    'added',
    'moved',
    'excluded',
  ];
  for (const key of keys) {
    const s = plainDeck[key];
    assert.ok(s.title.trim().length > 0, `${key}.title`);
    assert.ok(s.mechanism.trim().length > 40, `${key}.mechanism is substantive`);
    assert.ok(s.whatWouldChangeIt.trim().length > 20, `${key}.whatWouldChangeIt`);
    // INV-2: this is what prints instead of the figure when a blocker fires.
    assert.ok(s.whenAbsent.trim().length > 0, `${key}.whenAbsent`);
  }
});

test('the seven questions are headed as questions, in the reader’s words', () => {
  // §8: each section's heading is the question being asked, not a technical
  // label. "Active share" and "Weight delta" are labels; these are questions.
  const questionKeys: SectionKey[] = [
    'fund_only',
    'benchmark_only',
    'shared',
    'weight_differences',
    'removed',
    'added',
    'moved',
  ];
  for (const key of questionKeys) {
    assert.ok(plainDeck[key].title.endsWith('?'), `${key} is headed as a question: "${plainDeck[key].title}"`);
  }
});

test('the lint catches a verdict, so it is doing something', () => {
  // A guard on the guard. If the word list were empty every test above would
  // pass vacuously.
  const findings = lintAgainst('test', 'This fund is overweight NVDA and looks risky.', BANNED_WORDS);
  assert.equal(findings.length, 2);
  assert.ok(findings.some((f) => f.word === 'overweight'));
  assert.ok(findings.some((f) => f.word === 'risky'));
});

test('the lint matches on word boundaries', () => {
  // "willing" survives, "will" does not. First Floor's rule, inherited.
  assert.equal(lintText('t', 'a willing reader').length, 0);
  assert.equal(lintText('t', 'it will fall').length, 1);
});

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

test('a difference is signed, so it survives greyscale', () => {
  // SF-21: colour never carries meaning alone.
  assert.equal(points(0.97), '+0.97');
  assert.equal(points(-0.97), '−0.97');
  assert.equal(points(0), '+0.00');
  assert.equal(pct(8.5912), '8.59%');
});

test('exclusion reasons render as words, not codes', () => {
  assert.equal(readableReason('money_market'), 'A money-market fund');
  assert.equal(readableReason('option'), 'An options contract');
  assert.ok(!readableReason('option').includes('_'));
});

function sampleReport(): FundReport {
  return {
    schema_version: '0.1.0',
    generated_at: '2026-08-18T00:00:00.000Z',
    fund: { as_of: '2026-08-14', label: 'My workplace fund' },
    benchmark: { id: 'sp500', name: 'S&P 500', as_of: '2026-08-18', source_note: 'A snapshot taken by hand.' },
    holdings: [],
    comparison: {
      fund_only: [{ ticker: 'TT', name: 'Trane Technologies', weight_normalised: 0.93 }],
      benchmark_only: [{ ticker: 'XOM', name: 'Exxon Mobil Corp', weight_normalised: 0.97 }],
      shared: [
        { ticker: 'NVDA', name: 'NVIDIA Corp', weight_fund: 8.7049, weight_benchmark: 7.6162, difference: 1.0887 },
        { ticker: 'TSLA', name: 'Tesla Inc', weight_fund: 1.1552, weight_benchmark: 1.919, difference: -0.7638 },
      ],
      totals: {
        fund_rows_read: 165,
        fund_rows_compared: 152,
        fund_rows_excluded: 11,
        fund_rows_unreadable: 0,
        fund_weight_sum_raw: 98.68,
        benchmark_weight_sum_raw: 100.05,
        fund_names: 152,
        benchmark_names: 503,
        shared_names: 144,
      },
    },
    excluded: [{ identifier: 'SPX OPT', reason: 'option', weight_raw: 0.23 }],
    blockers: [],
  };
}

const assumptions: AssumptionLine[] = [{ key: 'dates', text: 'The two dates are three days apart.' }];

test('the rendered report passes the lint too', () => {
  // The deck is only half the prose; the renderer writes sentences of its own.
  const markdown = renderReport(sampleReport(), assumptions);
  const findings = lintAgainst('render', markdown, BANNED_WORDS);
  assert.deepEqual(findings, [], formatFindings(findings));
});

test('the rendered report names the unit as percentage points', () => {
  // §7: written as "1.0%" a difference reads as a relative change, which is a
  // different and much smaller quantity.
  const markdown = renderReport(sampleReport(), assumptions);
  assert.ok(markdown.includes('percentage points'));
  assert.ok(markdown.includes('+1.09'), 'the difference is signed and rounded at the boundary');
});

test('the rendered report carries both dates and the user’s label disclaimer', () => {
  const markdown = renderReport(sampleReport(), assumptions);
  assert.ok(markdown.includes('2026-08-14'));
  assert.ok(markdown.includes('2026-08-18'));
  assert.ok(markdown.includes('came from you'), 'FF D-02: a label is a fact about the input');
});

test('an empty section prints its whenAbsent line rather than an empty table', () => {
  const report = sampleReport();
  report.comparison.fund_only = [];
  const markdown = renderReport(report, assumptions);
  assert.ok(markdown.includes(plainDeck.fund_only.whenAbsent));
});

test('blockers are rendered with their remedies', () => {
  const report = sampleReport();
  report.blockers = [
    { code: 'no_weight_column', message: 'No column was read as the percentage.', remedy: 'Point at the right column.' },
  ];
  const markdown = renderReport(report, assumptions);
  assert.ok(markdown.includes('No column was read as the percentage.'));
  assert.ok(markdown.includes('Point at the right column.'), 'SF-15: the remedy is printed, not just the cause');
});

test('the across-time report renders and passes the lint', () => {
  const comparison: LongitudinalComparison = {
    previous_as_of: '2026-05-01',
    current_as_of: '2026-08-14',
    benchmark_name: 'S&P 500',
    removed: [{ ticker: 'TSLA', name: 'Tesla Inc', weight: 1.92 }],
    added: [{ ticker: 'PLTR', name: 'Palantir Technologies', weight: 0.59 }],
    moved: [
      { ticker: 'NVDA', name: 'NVIDIA Corp', weight_previous: 6.1, weight_current: 8.7, change: 2.6 },
    ],
    unchanged_names: 12,
    totals: { previous_names: 150, current_names: 150, removed_weight: 1.92, added_weight: 0.59 },
  };
  const markdown = renderLongitudinal(comparison);
  const findings = lintAgainst('render', markdown, BANNED_WORDS);
  assert.deepEqual(findings, [], formatFindings(findings));

  assert.ok(markdown.includes('2026-05-01') && markdown.includes('2026-08-14'), 'both dates');
  assert.ok(markdown.includes('+2.60'));
  assert.ok(markdown.includes('12 companies held at exactly the same share'));
});
