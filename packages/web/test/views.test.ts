// SPDX-License-Identifier: MIT
//
// Phase 6 gate (AGENTS.md §6), the half a browser is not needed for.
//
// The page's job is to render seven sections without throwing on the awkward
// cases — a fund holding one other fund, every row excluded, a blocked figure,
// a refused report pair — and that is worth checking on every commit rather
// than by opening a browser.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { installDom, type FakeElement } from './dom-shim.ts';

// The synthetic look-alikes (FF D-31, §9), not the reference tree — so a fresh
// clone runs the whole suite rather than skipping the half that matters.
const FIXTURES = join(import.meta.dirname, '../../../fixtures');

/**
 * The views import `../dom.ts`, which touches `document` at call time rather
 * than import time, so the shim must be installed before the view runs but the
 * modules can be imported normally.
 */
async function withDom<T>(fn: (root: FakeElement) => Promise<T> | T): Promise<T> {
  const dom = installDom();
  try {
    return await fn(dom.root);
  } finally {
    dom.uninstall();
  }
}

const text = (node: FakeElement): string => node.textContent;

async function buildState(file: string, mappingName: string, benchmark = 'sp500') {
  const { readHoldings, buildReport, benchmarkById, SHIPPED_MAPPINGS } = await import('@second-floor/core');
  const mapping = SHIPPED_MAPPINGS.find((m) => m.name === mappingName)!;
  const read = readHoldings(readFileSync(join(FIXTURES, file), 'utf8'), mapping, { account: null });
  const built = buildReport({
    file: read,
    benchmark: benchmarkById(benchmark)!,
    as_of: '2026-08-14',
    generated_at: '2026-08-18T00:00:00.000Z',
  });
  const { initialState } = await import('../src/state.ts');
  const state = initialState();
  state.file = read;
  state.mapping = mapping;
  state.benchmarkId = benchmark;
  state.report = built.document;
  state.assumptions = built.assumptions;
  return state;
}

test('the start view renders, and tells the reader nothing is uploaded', async () => {
  await withDom(async () => {
    const { startView } = await import('../src/views/start.ts');
    const { initialState } = await import('../src/state.ts');
    const node = startView(initialState(), { onCsv: () => {}, onGuide: () => {} }) as unknown as FakeElement;
    const body = text(node);
    assert.ok(body.includes('Nothing is uploaded'));
    // SF-22: the instructions for getting a file are in the interface.
    assert.ok(body.includes('How to find that file'));
    assert.ok(body.includes('Holdings, Portfolio, or Full Holdings'));
    // SF-25: the Save As instruction is gone, because the page reads the
    // spreadsheet itself. Three of the six issuers publish nothing else, and
    // that step is where the reader in §1 gives up.
    assert.ok(!/Save As/.test(body));
    assert.ok(body.includes('CSV or an Excel file'));
    // The refusals are stated, not implied.
    assert.ok(body.includes('does not tell you what to buy'));
  });
});

test('the guide explains percentage points before any table uses them', async () => {
  await withDom(async () => {
    const { guideView } = await import('../src/views/guide.ts');
    const body = text(guideView({ onBack: () => {} }) as unknown as FakeElement);
    assert.ok(body.includes('percentage point'));
    assert.ok(body.includes('What a weight is'));
    // The bundled index dates are shown, per SF-06.
    assert.ok(body.includes('2026-08-18'));
  });
});

describe('rendering reports', () => {
  test('a full report renders all seven headings and every table', async () => {
    const state = await buildState(
      'jpmorgan_style.csv',
      'JPMorgan ETF holdings export',
    );
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const node = reportView(state, {
        onDownload: () => {}, onLoadPrevious: () => {}, onChanges: () => {}, onBack: () => {},
      }) as unknown as FakeElement;
      const body = text(node);

      for (const heading of [
        'What does this fund own that the index does not?',
        'What is in the index that this fund skipped?',
        'What do the fund and the index both hold?',
        'For what they both hold, how much more or less does the fund own?',
        'What else is in this fund?',
      ]) {
        assert.ok(body.includes(heading), `missing heading: ${heading}`);
      }

      // Four tables: fund-only, benchmark-only, differences, excluded.
      assert.equal(node.findAll('table').length, 4);
      // Every table scrolls inside its own container rather than pushing the
      // page sideways (§8).
      assert.equal(node.findByClass('scroll-x').length, 4);
    });
  });

  test('every figure is accompanied by what would change it (INV-1)', async () => {
    const state = await buildState(
      'jpmorgan_style.csv',
      'JPMorgan ETF holdings export',
    );
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const node = reportView(state, {
        onDownload: () => {}, onLoadPrevious: () => {}, onChanges: () => {}, onBack: () => {},
      }) as unknown as FakeElement;

      // One per rendered section, plus the assumption lines from the core.
      const assumptions = node.findByClass('assumption');
      assert.ok(assumptions.length >= 6, `only ${assumptions.length} caveats rendered`);
      assert.ok(assumptions.some((a) => text(a).includes('What would change this')));
      // The benchmark's own source note is on the page, not just in the JSON.
      assert.ok(text(node).includes('transcribed by hand from Slickcharts'));
    });
  });

  test('a colour-coded cell always carries a sign as well (SF-21)', async () => {
    const state = await buildState(
      'jpmorgan_style.csv',
      'JPMorgan ETF holdings export',
    );
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const node = reportView(state, {
        onDownload: () => {}, onLoadPrevious: () => {}, onChanges: () => {}, onBack: () => {},
      }) as unknown as FakeElement;

      const coloured = [...node.findByClass('above'), ...node.findByClass('below')];
      assert.ok(coloured.length > 0, 'some differences are coloured');
      for (const cell of coloured) {
        const t = text(cell);
        assert.ok(
          t.startsWith('+') || t.startsWith('−'),
          `a coloured cell must carry its sign too, got "${t}"`,
        );
      }
    });
  });

  test('the one-holding fund renders, and says the page does not look through', async () => {
    // SF-10, the case that makes the rule concrete: this fund's whole equity
    // sleeve is one index ETF, so the honest comparison is also a useless one
    // unless the page says why.
    const state = await buildState('fund_of_fund_style.csv', 'iShares fund holdings export');
    await withDom(async () => {
      const { reportView } = await import('../src/views/report.ts');
      const node = reportView(state, {
        onDownload: () => {}, onLoadPrevious: () => {}, onChanges: () => {}, onBack: () => {},
      }) as unknown as FakeElement;
      const body = text(node);
      assert.ok(body.includes('does not open the second fund'));
      assert.ok(body.includes('IVV'));
    });
  });

  test('the mapper shows what was read and states its evidence', async () => {
    const state = await buildState('ishares_style_q1.csv', 'iShares fund holdings export');
    const { recogniseFormat, SHIPPED_MAPPINGS } = await import('@second-floor/core');
    state.recognitions = recogniseFormat(
      readFileSync(join(FIXTURES, 'ishares_style_q1.csv'), 'utf8'),
      SHIPPED_MAPPINGS,
      'ishares_style_q1.csv',
    );
    await withDom(async () => {
      const { mapperView } = await import('../src/views/mapper.ts');
      const node = mapperView(state, {
        onMappingChange: () => {}, onAccountChange: () => {}, onBenchmarkChange: () => {},
        onAsOfChange: () => {}, onLabelChange: () => {}, onCompare: () => {}, onBack: () => {},
      }) as unknown as FakeElement;
      const body = text(node);
      // FF D-41: recognition explains itself rather than silently filling a form.
      assert.ok(body.includes('Here is why'));
      assert.ok(body.includes('expected column headings are present'));
      // INV-3: the row ledger is on screen before the report is built.
      assert.ok(body.includes('Rows in the file'));
      assert.ok(body.includes('Other holdings'));
    });
  });

  test('a multi-fund file offers the fund picker', async () => {
    const state = await buildState('multi_fund_style.csv', 'Multi-fund daily holdings export', 'sp500');
    await withDom(async () => {
      const { mapperView } = await import('../src/views/mapper.ts');
      const node = mapperView(state, {
        onMappingChange: () => {}, onAccountChange: () => {}, onBenchmarkChange: () => {},
        onAsOfChange: () => {}, onLabelChange: () => {}, onCompare: () => {}, onBack: () => {},
      }) as unknown as FakeElement;
      assert.ok(text(node).includes('This file holds 2 of them'));
      // Mapping, fund, benchmark, date, label.
      assert.ok(node.findAll('select').length >= 3);
    });
  });
});

test('the changes view renders all three across-time answers', async () => {
  const { initialState } = await import('../src/state.ts');
  const state = initialState();
  state.changes = {
    previous_as_of: '2026-05-01',
    current_as_of: '2026-08-14',
    benchmark_name: 'S&P 500',
    removed: [{ ticker: 'TSLA', name: 'Tesla Inc', weight: 1.92 }],
    added: [{ ticker: 'PLTR', name: 'Palantir', weight: 0.59 }],
    moved: [{ ticker: 'NVDA', name: 'NVIDIA Corp', weight_previous: 6.1, weight_current: 8.7, change: 2.6 }],
    unchanged_names: 12,
    totals: { previous_names: 150, current_names: 150, removed_weight: 1.92, added_weight: 0.59 },
  };

  await withDom(async () => {
    const { changesView } = await import('../src/views/changes.ts');
    const node = changesView(state, { onBack: () => {} }) as unknown as FakeElement;
    const body = text(node);
    assert.ok(body.includes('What has the fund dropped since your last report?'));
    assert.ok(body.includes('What has the fund picked up since your last report?'));
    assert.ok(body.includes('For what the fund still holds, how have the amounts changed?'));
    // Both dates and the interval, because an unstated interval is not
    // interpretable.
    assert.ok(body.includes('2026-05-01') && body.includes('2026-08-14'));
    assert.ok(body.includes('105 days apart'));
    assert.ok(body.includes('+2.60'));
  });
});

test('a blocker renders with its remedy, never just its cause', async () => {
  const { initialState } = await import('../src/state.ts');
  const state = initialState();
  state.report = {
    schema_version: '0.1.0',
    generated_at: '2026-08-18T00:00:00.000Z',
    fund: { as_of: '2026-08-14' },
    benchmark: { id: 'sp500', name: 'S&P 500', as_of: '2026-08-18', source_note: 'A hand-made snapshot.' },
    holdings: [],
    comparison: {
      fund_only: [], benchmark_only: [], shared: [],
      totals: {
        fund_rows_read: 4, fund_rows_compared: 0, fund_rows_excluded: 4, fund_rows_unreadable: 0,
        fund_weight_sum_raw: 0, benchmark_weight_sum_raw: 100,
        fund_names: 0, benchmark_names: 503, shared_names: 0,
      },
    },
    excluded: [],
    blockers: [{
      code: 'no_equity_rows',
      message: 'None of the 4 rows in this file is a share in a company.',
      remedy: 'Some funds hold their shares indirectly, through another fund.',
    }],
  };
  state.assumptions = [];

  await withDom(async () => {
    const { reportView } = await import('../src/views/report.ts');
    const node = reportView(state, {
      onDownload: () => {}, onLoadPrevious: () => {}, onChanges: () => {}, onBack: () => {},
    }) as unknown as FakeElement;

    const blockers = node.findByClass('blocker');
    assert.equal(blockers.length, 1);
    const body = text(blockers[0]!);
    assert.ok(body.includes('None of the 4 rows'));
    assert.ok(body.includes('through another fund'), 'SF-15: the remedy is on screen too');

    // Every section falls back to its whenAbsent line rather than an empty table.
    assert.equal(node.findAll('table').length, 0);
    assert.ok(text(node).includes('The fund and the index have no companies in common at all.'));
  });
});
