// SPDX-License-Identifier: MIT

/**
 * The page.
 *
 * No framework: a handful of views with direct updates, and nothing recomputes
 * at interactive speed. Every view is rebuilt from state on each render, which
 * is fast enough for a page whose largest table is a few hundred rows and which
 * removes a whole class of stale-DOM bug.
 *
 * No network call happens after load (INV-6). There is nothing here that could
 * make one.
 */

import { el, clear, append, toast } from './dom.ts';
import { SHIPPED_MAPPINGS } from './shim.ts';
import {
  computeReport,
  ingestCsv,
  initialState,
  loadPrevious,
  reportFilename,
  reread,
  type AppState,
} from './state.ts';
import { startView } from './views/start.ts';
import { mapperView } from './views/mapper.ts';
import { reportView, downloadReport } from './views/report.ts';
import { changesView } from './views/changes.ts';
import { guideView } from './views/guide.ts';

const state: AppState = initialState();

function go(view: AppState['view']): void {
  state.view = view;
  render();
  window.scrollTo({ top: 0 });
}

function render(): void {
  const main = document.getElementById('app');
  if (!main) return;
  clear(main);

  switch (state.view) {
    case 'start':
      append(main, [
        startView(state, {
          onCsv: (text, filename) => {
            ingestCsv(state, text, filename);
            go('mapper');
          },
          onGuide: () => go('guide'),
        }),
      ]);
      break;

    case 'mapper':
      append(main, [
        mapperView(state, {
          onMappingChange: (name) => {
            state.mapping = SHIPPED_MAPPINGS.find((m) => m.name === name) ?? null;
            state.account = null;
            reread(state);
            render();
          },
          onAccountChange: (account) => {
            state.account = account;
            reread(state);
            render();
          },
          onBenchmarkChange: (id) => {
            state.benchmarkId = id;
          },
          onAsOfChange: (date) => {
            state.asOf = date;
          },
          onLabelChange: (label) => {
            state.label = label;
          },
          onCompare: () => {
            computeReport(state);
            go('report');
          },
          onBack: () => {
            const fresh = initialState();
            Object.assign(state, fresh);
            go('start');
          },
        }),
      ]);
      break;

    case 'report':
      if (!state.report) {
        go('start');
        return;
      }
      append(main, [
        reportView(state, {
          onDownload: () => {
            downloadReport(state.report!, reportFilename(state));
            toast('Report saved. Keep it — you can compare against it next time.');
          },
          onLoadPrevious: (text) => {
            const problem = loadPrevious(state, text);
            if (problem) {
              toast(problem);
              render();
              return;
            }
            if (state.changes) {
              go('changes');
            } else {
              // compareReports refused, and said why. The blockers are on state
              // and render on the report view (INV-2).
              render();
              toast('Those two reports cannot be compared. The reason is at the top of the page.');
            }
          },
          onChanges: () => go('changes'),
          onBack: () => {
            Object.assign(state, initialState());
            go('start');
          },
        }),
      ]);
      break;

    case 'changes':
      if (!state.changes) {
        go('report');
        return;
      }
      append(main, [changesView(state, { onBack: () => go('report') })]);
      break;

    case 'guide':
      append(main, [
        guideView({ onBack: () => go(state.report ? 'report' : 'start') }),
      ]);
      break;
  }

  renderNav();
}

/** The masthead's one link, which changes with where you are. */
function renderNav(): void {
  const nav = document.getElementById('nav');
  if (!nav) return;
  clear(nav);
  if (state.view !== 'guide') {
    append(nav, [el('button', { onclick: () => go('guide') }, 'What the words mean')]);
  }
}

render();
