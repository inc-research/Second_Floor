// SPDX-License-Identifier: MIT
//
// Phase H, the half a browser is not needed for.
//
// The page's job is to render every section without throwing on the awkward
// cases — a fund nothing could be read from, a set with no membership
// exceptions, a refused report pair — and that is worth checking on every
// commit rather than by opening a browser.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { installDom, type FakeElement } from './dom-shim.ts';
import { carriesDirectionInText, directional, directionTable, plain } from '../src/table.ts';

// The synthetic look-alikes, not the reference tree — so a fresh clone runs the
// whole suite rather than skipping the half that matters.
const FIXTURES = join(import.meta.dirname, '../../../fixtures');
const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

/**
 * The views import `../dom.ts`, which touches `document` at call time rather
 * than at import time, so the shim must be installed before a view runs but the
 * modules can be imported normally.
 */
async function withDom<T>(fn: () => Promise<T> | T): Promise<T> {
  const dom = installDom();
  try {
    return await fn();
  } finally {
    dom.uninstall();
  }
}

const text = (node: FakeElement): string => node.textContent;

async function stateFor(files: readonly [string, string][], focus = '') {
  const { initialState, addFund, computeReport } = await import('../src/state.ts');
  const state = initialState();
  for (const [id, file] of files) {
    const entry = addFund(state, fixture(file), file);
    entry.id = id;
    const { loadFund } = await import('@second-floor/core');
    entry.loaded = loadFund(entry.text, { id, source_filename: file });
  }
  state.focus = focus;
  computeReport(state);
  return state;
}

const NOOP = {
  onFile: () => {},
  onRename: () => {},
  onBasisChange: () => {},
  onRemove: () => {},
  onFocusChange: () => {},
  onCompare: () => {},
  onBack: () => {},
  onDownload: () => {},
  onLoadPrevious: () => {},
  onChanges: () => {},
  onTutorial: () => {},
  onGuide: () => {},
  onStart: () => {},
};

describe('the intake', () => {
  test('it says the reader brings every fund, before anything else', async () => {
    await withDom(async () => {
      const { startView } = await import('../src/views/start.ts');
      const rendered = text(startView(NOOP) as unknown as FakeElement);
      // The single thing most likely to lose someone in v2.
      assert.match(rendered, /no index built in/);
      assert.match(rendered, /You bring every fund yourself/);
    });
  });

  test('it says nothing is uploaded', async () => {
    await withDom(async () => {
      const { startView } = await import('../src/views/start.ts');
      const rendered = text(startView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /Nothing is uploaded anywhere|read here, on your own machine/);
    });
  });

  test('it describes the route to a holdings file rather than linking it', async () => {
    await withDom(async () => {
      const { startView } = await import('../src/views/start.ts');
      const rendered = text(startView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /Holdings/);
      assert.match(rendered, /Download or an Export link/);
      assert.ok(!/https?:\/\//.test(rendered), 'the intake prints no URLs');
    });
  });
});

describe('the fund list', () => {
  test('it shows what was read from each file, so it can be checked', async () => {
    await withDom(async () => {
      const { fundsView } = await import('../src/views/funds.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      const rendered = text(fundsView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /Headings found on row/);
      assert.match(rendered, /Weights from/);
      assert.match(rendered, /File dated/);
      assert.match(rendered, /Weights added to, before scaling/);
    });
  });

  test('one fund is told it has nothing to be compared with, and what to do', async () => {
    await withDom(async () => {
      const { fundsView } = await import('../src/views/funds.ts');
      const { initialState, addFund } = await import('../src/state.ts');
      const state = initialState();
      addFund(state, fixture('squash_dotted_style.csv'), 'a.csv');
      const rendered = text(fundsView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /nothing to be compared with/);
      assert.match(rendered, /Add at least one more/);
    });
  });

  test('two funds are told what two funds can and cannot show', async () => {
    await withDom(async () => {
      const { fundsView } = await import('../src/views/funds.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      const rendered = text(fundsView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /every difference is simply the gap between the pair/);
    });
  });

  test('a file nothing could be read from says why, with a remedy', async () => {
    await withDom(async () => {
      const { fundsView } = await import('../src/views/funds.ts');
      const { initialState, addFund } = await import('../src/state.ts');
      const state = initialState();
      addFund(state, 'this is not a holdings file at all\nnor is this\n', 'prose.csv');
      const rendered = text(fundsView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /No row in prose.csv looks like the top of a holdings table/);
      assert.match(rendered, /Download or Export button/);
    });
  });
});

describe('the report', () => {
  test('every section renders, and membership comes before the departures', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
        ['CCC', 'consensus_c_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      const membershipAt = rendered.indexOf('What do some of these funds hold');
      const deviationsAt = rendered.indexOf('Where does one fund stand furthest');
      assert.ok(membershipAt > 0 && deviationsAt > 0);
      assert.ok(membershipAt < deviationsAt, 'membership leads the report');
      for (const heading of [
        'What you are looking at',
        'How each fund compares, in total',
        'The whole thing, fund by fund',
        'What was set aside, and why',
        'How each file was read',
      ]) {
        assert.ok(rendered.includes(heading), `${heading} is missing`);
      }
    });
  });

  test('every figure is accompanied by what would change it (INV-1)', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      const occurrences = rendered.split('What would change this:').length - 1;
      assert.ok(occurrences >= 7, `only ${occurrences} sections carried their caveat`);
    });
  });

  test('the assumptions the figures rest on are on the page', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /What these figures rest on/);
      assert.match(rendered, /measured against the other funds in this set, not against any index/);
    });
  });

  test('the diagnostics are visible on the page, not only in the data', async () => {
    // The migration plan calls this out specifically: it is what lets someone
    // trust an unfamiliar method the first time they meet it.
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['CLN', 'clean_style.csv'],
        ['STK', 'stacked_tables_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /Weights from/);
      assert.match(rendered, /what each holding is worth/);
      assert.match(rendered, /counts as no difference/);
      assert.match(rendered, /Rows set aside/);
    });
  });

  test('the warnings reach the reader', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['CLN', 'clean_style.csv'],
        ['STK', 'stacked_tables_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /Worth knowing/);
      // These two funds are read on different bases, which must be said.
      assert.match(rendered, /not on the same ruler|rounded|full precision/);
    });
  });

  test('a set with nothing missing says so rather than rendering an empty table', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /Every company is held by every fund here/);
    });
  });

  test('the watchlist gets its own section when one was given', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor(
        [
          ['DOT', 'squash_dotted_style.csv'],
          ['JND', 'squash_joined_style.csv'],
        ],
        'ALPHA, BETA',
      );
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /The companies you asked to watch/);
    });
  });

  test('a blocker renders with its remedy, never just its cause', async () => {
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const state = await stateFor([
        ['DOT', 'squash_dotted_style.csv'],
        ['JND', 'squash_joined_style.csv'],
      ]);
      state.blockers = [
        {
          code: 'no_equity_rows',
          message: 'Nothing could be read.',
          remedy: 'Check that this is the full holdings file rather than a summary.',
        },
      ];
      const rendered = text(reportView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /Nothing could be read\./);
      assert.match(rendered, /Check that this is the full holdings file/);
    });
  });
});

describe('colour is never the only channel (SF-21)', () => {
  test('a coloured cell always carries a sign or a word', async () => {
    await withDom(() => {
      const cells = [
        directional('+1.20', 1.2),
        directional('−0.35', -0.35),
        directional('more', 1),
        directional('less', -1),
        plain('4.00%'),
      ];
      for (const cell of cells) {
        assert.ok(carriesDirectionInText(cell), `${cell.text} relies on colour alone`);
      }
    });
  });

  test('an unsigned coloured number is caught', () => {
    // The failure this guards: a cell given a direction class whose text says
    // nothing about direction, which vanishes in grey.
    assert.ok(!carriesDirectionInText({ text: '1.20', direction: 'above' }));
  });

  test('a zero difference carries no direction at all', () => {
    assert.equal(directional('+0.00', 0).direction, undefined);
  });

  test('the table puts the direction on the cell, not on the row', async () => {
    await withDom(() => {
      const node = directionTable(
        ['A', 'B'],
        [[plain('AAPL'), directional('+1.20', 1.2)]],
      ) as unknown as FakeElement;
      assert.match(text(node), /\+1\.20/);
    });
  });

  test('every table scrolls inside its own container', async () => {
    await withDom(() => {
      const node = directionTable(['A'], [[plain('x')]]) as unknown as FakeElement;
      assert.equal(node.attributes.get('class'), 'scroll-x');
    });
  });
});

describe('the tutorial', () => {
  test('it is honest about when its links were checked', async () => {
    await withDom(async () => {
      const { tutorialView, LINKS_CHECKED } = await import('../src/views/tutorial.ts');
      const rendered = text(tutorialView(NOOP) as unknown as FakeElement);
      assert.match(rendered, new RegExp(`checked by hand on ${LINKS_CHECKED}`));
      assert.match(rendered, /search for the fund’s symbol and the word holdings/);
    });
  });

  test('it explains that the reader supplies the reference fund', async () => {
    await withDom(async () => {
      const { tutorialView } = await import('../src/views/tutorial.ts');
      const rendered = text(tutorialView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /no built-in list of companies/);
    });
  });

  test('it says why three funds beat two', async () => {
    await withDom(async () => {
      const { tutorialView } = await import('../src/views/tutorial.ts');
      const rendered = text(tutorialView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /there is a group to stand out from/);
    });
  });
});

describe('the glossary', () => {
  test('it explains a percentage point before any table uses one', async () => {
    await withDom(async () => {
      const { guideView } = await import('../src/views/guide.ts');
      const rendered = text(guideView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /A percentage point/);
      assert.match(rendered, /A basis point/);
      assert.match(rendered, /hundredth of a percentage point/);
    });
  });

  test('it explains the leave-one-out average', async () => {
    await withDom(async () => {
      const { guideView } = await import('../src/views/guide.ts');
      const rendered = text(guideView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /Leaving a fund out of its own average/);
    });
  });

  test('it says the comparison is not a verdict', async () => {
    await withDom(async () => {
      const { guideView } = await import('../src/views/guide.ts');
      const rendered = text(guideView(NOOP) as unknown as FakeElement);
      assert.match(rendered, /not a view on whether holding more is a good idea/);
    });
  });
});

describe('the across-time view', () => {
  test('it renders all three answers per fund, with both dates', async () => {
    await withDom(async () => {
      const { changesView } = await import('../src/views/changes.ts');
      const { initialState } = await import('../src/state.ts');
      const state = initialState();
      state.changes = {
        previous_generated_at: '2026-05-21T00:00:00.000Z',
        current_generated_at: '2026-08-21T00:00:00.000Z',
        funds: [
          {
            fund_id: 'AAA',
            label: 'AAA',
            previous_as_of: '2026-05-20',
            current_as_of: '2026-08-20',
            removed: [{ ticker: 'DELTA', weight: 10 }],
            added: [{ ticker: 'EPSILN', weight: 5 }],
            moved: [
              { ticker: 'ALPHA', weight_previous: 40, weight_current: 45, change: 5 },
            ],
            unchanged: 2,
            totals: {
              previous_names: 4,
              current_names: 4,
              removed_weight: 10,
              added_weight: 5,
            },
          },
        ],
      };
      const rendered = text(changesView(state, NOOP) as unknown as FakeElement);
      assert.match(rendered, /What has each fund sold since the last report\?/);
      assert.match(rendered, /What has each fund bought since the last report\?/);
      assert.match(rendered, /how much has it moved\?/);
      assert.match(rendered, /2026-05-20/);
      assert.match(rendered, /2026-08-20/);
      assert.match(rendered, /92 days apart/);
      assert.match(rendered, /\+5\.00/);
      assert.match(rendered, /2 companies are held at exactly the same share/);
    });
  });
});
