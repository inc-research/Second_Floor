// SPDX-License-Identifier: MIT

/**
 * Phase G: the copy is a deliverable, and the lint is how that is enforced.
 *
 * v2 makes this harder and more necessary than v1 did. The method's own
 * vocabulary is OVER, UNDER and TRUE; the source documents describe a fund as
 * "quietly overweight" and as running a "concentrated sleeve". Every one of
 * those words is banned, so the deck has to say the same things without them —
 * and the only way to know it did is to run the lint over the whole thing.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { plainDeck } from '../src/plain.ts';
import { BANNED_WORDS, TYPOGRAPHY_PATTERNS } from '../src/banned.ts';
import { lintDeep, lintText, formatFindings } from '../src/lint.ts';
import { lintDeckDeep, lintDeckText, lintTypography } from '../src/lintDeck.ts';
import {
  bp,
  pct,
  points,
  pointsToBp,
  readableReason,
  readableVerdict,
  shortVerdict,
} from '../src/render.ts';
import type { Deck, SectionKey } from '../src/types.ts';

const KEYS: SectionKey[] = [
  'overview',
  'membership',
  'deviations',
  'matrix',
  'fund_summary',
  'focus',
  'excluded',
  'diagnostics',
  'removed',
  'added',
  'moved',
];

describe('the deck is complete', () => {
  test('every section has copy, and the type says so', () => {
    // `Deck` is a total record, so a missing section is a compile error rather
    // than a blank heading at run time. This checks the values too.
    const deck: Deck = plainDeck;
    for (const key of KEYS) {
      assert.ok(deck[key], `${key} has no copy`);
    }
    assert.deepEqual(Object.keys(deck).sort(), [...KEYS].sort());
  });

  test('every section carries all four fields, none of them empty', () => {
    for (const key of KEYS) {
      const s = plainDeck[key];
      for (const field of ['title', 'mechanism', 'whatWouldChangeIt', 'whenAbsent'] as const) {
        assert.ok(s[field].length > 0, `${key}.${field} is empty`);
      }
    }
  });

  test('whenAbsent is a sentence, not a shrug (INV-2)', () => {
    // It is printed instead of the figures when a blocker fires, and it is why
    // INV-2 can be honoured in the interface rather than only in the data.
    for (const key of KEYS) {
      assert.ok(
        plainDeck[key].whenAbsent.length > 20,
        `${key}.whenAbsent must say why the figures are missing`,
      );
    }
  });

  test('every heading is a question or a plain phrase, never a technical label', () => {
    for (const key of KEYS) {
      const title = plainDeck[key].title;
      assert.ok(!/[_]/.test(title), `${key}: ${title} reads like a field name`);
      assert.equal(title, title.trim());
    }
  });
});

describe('the lint passes over the whole deck (INV-7)', () => {
  test('no banned word anywhere in the deck', () => {
    const findings = lintDeckDeep(plainDeck);
    assert.deepEqual(findings, [], formatFindings(findings));
  });

  test('the vendored lint agrees, over the half of the list it knows', () => {
    const findings = lintDeep(plainDeck);
    assert.deepEqual(findings, [], formatFindings(findings));
  });

  test('every banned word is actually caught', () => {
    // Against lintDeckText, not the vendored lintText. The vendored one matches
    // First Floor's eight words only; Second Floor's seventeen additions are
    // the ones v2's vocabulary invites, and running the wrong lint over the
    // deck would let `overweight` ship with the check green.
    for (const word of BANNED_WORDS) {
      const findings = lintDeckText('probe', `This fund is ${word} against the others.`);
      assert.ok(
        findings.some((f) => f.word === word),
        `${word} is on the list but is not caught`,
      );
    }
  });

  test('the vendored lint on its own is not enough, which is why lintDeck exists', () => {
    // Stated as a test so the gap cannot quietly reopen: if someone points the
    // deck check back at the vendored lint, this is the sentence that fails.
    const probe = 'This fund is overweight and concentrated.';
    assert.deepEqual(lintText('probe', probe), [], 'the vendored lint does not know these words');
    assert.equal(lintDeckText('probe', probe).length, 2);
  });

  test('the words v2 most wants to reach for are on the list', () => {
    // The method's own vocabulary, and the source documents' phrasing.
    for (const word of ['overweight', 'underweight', 'concentrated', 'diversified']) {
      assert.ok(BANNED_WORDS.includes(word), `${word} must stay banned`);
    }
  });

  test('a legitimate word containing a banned one survives', () => {
    // Word-boundary matched: "willing" is not "will", "safety" is not "safe".
    assert.deepEqual(lintText('probe', 'A willing reader checks the safety rail.'), []);
  });

  test('apostrophes and quotation marks are typographic throughout', () => {
    // The strings are single-quoted, so a straight apostrophe would close one
    // and break the build. This catches the half that would not: a straight
    // double quote.
    const findings = lintTypography(plainDeck);
    assert.deepEqual(findings, [], formatFindings(findings));
    assert.ok(TYPOGRAPHY_PATTERNS.length >= 2);
  });

  test('OVER and UNDER never reach the reader', () => {
    const rendered = JSON.stringify(plainDeck);
    assert.ok(!/\bOVER\b/.test(rendered));
    assert.ok(!/\bUNDER\b/.test(rendered));
  });
});

describe('the deck explains before it names', () => {
  test('a basis point is explained where it is first used', () => {
    // The unit is the method's own and it is useful, but it is not a word this
    // reader has been given. The mechanism comes first, the term second.
    const text = plainDeck.deviations.mechanism;
    assert.match(text, /basis points/);
    assert.match(text, /hundredth of a percentage point/);
    const explained = text.indexOf('hundredth of a percentage point');
    const named = text.indexOf('basis points');
    assert.ok(named < explained, 'the term may appear first only if the sentence then explains it');
  });

  test('the difference between a percentage and a percentage point is kept', () => {
    // A weight difference written as "1.0%" reads as a 1% relative change,
    // which is a different and much smaller quantity.
    assert.match(plainDeck.deviations.mechanism, /percentage points/);
    assert.match(plainDeck.moved.mechanism, /percentage points/);
  });

  test('the leave-one-out reasoning is given, not just asserted', () => {
    assert.match(plainDeck.deviations.mechanism, /leaving that fund out/);
    assert.match(plainDeck.deviations.mechanism, /pulls the average toward itself/);
  });

  test('why cash is set aside is explained as arithmetic, not as housekeeping', () => {
    assert.match(plainDeck.excluded.mechanism, /would appear to hold less of every single company/);
  });

  test('membership is said to come first, and why', () => {
    assert.match(plainDeck.membership.mechanism, /first thing to read/);
    assert.match(plainDeck.membership.mechanism, /matters more/);
  });

  test('the report says the funds are measured against each other, not an index', () => {
    assert.match(plainDeck.overview.mechanism, /no index in here/);
    assert.match(plainDeck.overview.mechanism, /nothing is treated as the right answer/);
  });
});

describe('rounding lives here and nowhere else (INV-5)', () => {
  test('percentages round at the render boundary', () => {
    assert.equal(pct(8.5934), '8.59%');
    assert.equal(pct(8.5934, 4), '8.5934%');
  });

  test('a negative uses a real minus sign, not a hyphen', () => {
    assert.equal(pct(-1.5), '−1.50%');
    assert.equal(points(-1.5), '−1.50');
    assert.equal(bp(-12.34), '−12.3');
  });

  test('a difference is always signed, so direction survives greyscale (SF-21)', () => {
    assert.equal(points(1.5), '+1.50');
    assert.equal(points(0), '+0.00');
    assert.equal(bp(50), '+50.0');
  });

  test('one percentage point is a hundred basis points', () => {
    assert.equal(pointsToBp(1), 100);
    assert.equal(pointsToBp(0.5), 50);
  });
});

describe('the verdict never becomes a diagnosis', () => {
  test('each verdict says the direction and what it is measured against', () => {
    assert.equal(readableVerdict('above'), 'more than the others');
    assert.equal(readableVerdict('below'), 'less than the others');
    assert.equal(readableVerdict('in_line'), 'about the same');
    assert.equal(readableVerdict('absent'), 'does not hold it');
  });

  test('no verdict wording trips the lint', () => {
    for (const verdict of ['above', 'below', 'in_line', 'absent'] as const) {
      assert.deepEqual(lintText('verdict', readableVerdict(verdict)), []);
      assert.deepEqual(lintText('verdict', shortVerdict(verdict)), []);
    }
  });

  test('every reason a row can be set aside has words for it', () => {
    const reasons = [
      'option', 'cash', 'money_market', 'future', 'currency', 'swap', 'bond',
      'no_ticker', 'no_weight', 'other_non_equity', 'not_a_holding',
      'cash_placeholder_ticker', 'non_symbol_identifier', 'cash_collateral',
      'net_other_assets', 'cash_fund', 'cash_equivalent', 'derivative',
      'accrual', 'margin', 'contra_line', 'unusable_ticker',
    ] as const;
    for (const reason of reasons) {
      const words = readableReason(reason);
      assert.ok(words.length > 0, `${reason} has no words`);
      assert.ok(!words.includes('_'), `${reason} rendered as a code: ${words}`);
      assert.deepEqual(lintText(reason, words), []);
    }
  });
});
