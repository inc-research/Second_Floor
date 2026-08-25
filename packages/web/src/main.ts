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
import {
  addFund,
  computeReport,
  initialState,
  loadPrevious,
  removeFund,
  rereadFund,
  reportFilename,
  type AppState,
} from './state.ts';
import { startView } from './views/start.ts';
import { fundsView } from './views/funds.ts';
import { reportView, downloadReport } from './views/report.ts';
import { changesView } from './views/changes.ts';
import { guideView } from './views/guide.ts';
import { tutorialView } from './views/tutorial.ts';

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
        startView({
          onFile: (text, filename) => {
            addFund(state, text, filename);
            go('funds');
          },
          onTutorial: () => go('tutorial'),
          onGuide: () => go('guide'),
        }),
      ]);
      break;

    case 'funds':
      append(main, [
        fundsView(state, {
          onFile: (text, filename) => {
            addFund(state, text, filename);
            render();
          },
          onRename: (key, id) => {
            const entry = state.funds.find((f) => f.key === key);
            if (!entry) return;
            entry.id = id.trim().toUpperCase() || entry.id;
            rereadFund(state, key);
            render();
          },
          onBasisChange: (key, basis) => {
            const entry = state.funds.find((f) => f.key === key);
            if (!entry) return;
            entry.basis = basis;
            rereadFund(state, key);
            render();
          },
          onRemove: (key) => {
            removeFund(state, key);
            if (state.funds.length === 0) go('start');
            else render();
          },
          onFocusChange: (value) => {
            state.focus = value;
          },
          onCompare: () => {
            computeReport(state);
            go('report');
          },
          onBack: () => {
            Object.assign(state, initialState());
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
            toast('Saved. Keep it — you can open it here again next quarter.');
          },
          onLoadPrevious: (text) => {
            const problem = loadPrevious(state, text);
            if (problem) {
              toast('That file could not be read as a saved report.');
              render();
              return;
            }
            if (state.changes) {
              go('changes');
            } else {
              // compareReports refused, and said why. The blockers are on state
              // and render at the top of the report (INV-2).
              render();
              toast('Those two reports cannot be lined up. The reason is at the top of the page.');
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

    case 'tutorial':
      append(main, [
        tutorialView({
          onBack: () => go(state.funds.length > 0 ? 'funds' : 'start'),
          onStart: () => go(state.funds.length > 0 ? 'funds' : 'start'),
        }),
      ]);
      break;

    case 'guide':
      append(main, [
        guideView({
          onBack: () => go(state.report ? 'report' : state.funds.length > 0 ? 'funds' : 'start'),
        }),
      ]);
      break;
  }

  renderNav();
}

/** The masthead's links, which change with where you are. */
function renderNav(): void {
  const nav = document.getElementById('nav');
  if (!nav) return;
  clear(nav);
  const links: HTMLElement[] = [];
  if (state.view !== 'guide') {
    links.push(el('button', { onclick: () => go('guide') }, 'What the words mean'));
  }
  if (state.view !== 'tutorial') {
    links.push(el('button', { onclick: () => go('tutorial') }, 'How to get a holdings file'));
  }
  append(nav, links);
}

render();
