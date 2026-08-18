// SPDX-License-Identifier: MIT

import { el, append } from '../dom.ts';
import { BENCHMARK_CHOICES } from '../shim.ts';

export interface GuideHandlers {
  onBack: () => void;
}

/**
 * The longer explanation, for a reader who wants one.
 *
 * Kept out of the main path because the main path should be: choose a file,
 * read the answer. This is here for the person who wants to know what a
 * percentage point is before they trust a table full of them (SF-22).
 */
export function guideView(h: GuideHandlers): HTMLElement {
  const root = el('div', {});

  append(root, [
    el('h1', {}, 'How to use this, and what the words mean'),

    el('h2', {}, 'What a fund is, and what an index is'),
    el('p', {},
      'A fund is a pot of money that owns a lot of different investments at once, so that you own ' +
      'a slice of all of them rather than picking companies yourself. An index is not a pot of ' +
      'money at all — it is a published list of companies, kept by a company that publishes ' +
      'lists. The S&P 500 is a list of about five hundred large American companies. Nobody owns ' +
      'an index. Funds copy them.'),
    el('p', {},
      'A fund that says it tracks an index is saying it tries to own the same companies in the ' +
      'same proportions. A fund that says it is measured against an index is saying something ' +
      'weaker: that the index is the yardstick, not the plan. Those are different promises, and ' +
      'the difference shows up in what the fund actually holds.'),

    el('h2', {}, 'What a weight is'),
    el('p', {},
      'Every holding in a fund is some percentage of the fund’s money. That percentage is its ' +
      'weight. If a fund has a hundred dollars and eight of them are in one company, that ' +
      'company’s weight is 8%. Index lists work the same way: bigger companies count for more.'),
    el('p', {},
      'Weights are not chosen once and left alone. When one company’s shares rise faster than ' +
      'everything else in the fund, its weight rises too, without anyone buying a single share. ' +
      'This is worth remembering when you compare two reports a year apart.'),

    el('h2', {}, 'What a percentage point is'),
    el('p', {},
      'This page reports differences in percentage points, and the distinction matters. If a fund ' +
      'holds a company at 8.59% and the index holds it at 7.62%, the difference is 0.97 ' +
      'percentage points — the plain gap between the two numbers. Written as “0.97%” it would ' +
      'read as a much smaller thing: about one per cent of 7.62, which is 0.08. So: points for ' +
      'the gap, per cent for the share.'),

    el('h2', {}, 'Why the numbers get scaled'),
    el('p', {},
      'The percentages in a holdings file rarely add up to exactly 100. A fund holding cash and ' +
      'options alongside its shares may add up to 87% in shares. A fund whose file lists only its ' +
      'largest positions adds up to less still. Meanwhile the index list adds up to about 100 by ' +
      'construction.'),
    el('p', {},
      'Subtracting one from the other as they come would measure the gap between the two totals ' +
      'rather than the gap between the holdings. So both sides are scaled to add up to 100 first, ' +
      'and the report tells you what the fund’s shares originally added up to, so you can see ' +
      'that the scaling happened and by how much.'),

    el('h2', {}, 'Why some things are set aside'),
    el('p', {},
      'A fund can hold things that are not shares in companies: cash, government bonds, contracts ' +
      'called options, or even other funds. None of those can be matched against a list of ' +
      'companies. They are set aside before the comparison and then listed for you, with what ' +
      'each one is and how much of the fund it makes up — because if the shares add up to 87%, ' +
      'you should be able to see the other 13% rather than wonder about it.'),

    el('h2', {}, 'When a fund holds one big fund'),
    el('p', {},
      'Some funds own a single other fund and nothing else. If yours does, this page tells you ' +
      'so and stops: it reads one file at a time and does not open the fund inside. To see ' +
      'through, download the holdings file for that inner fund — its ticker is right there in ' +
      'the report — and read that one here instead.'),

    el('h2', {}, 'Which indexes are included'),
    el('p', {},
      'These lists are copied by hand from a public source on the date shown, and refreshed by ' +
      'hand as the indexes change. That date is printed on every report. Nothing is fetched ' +
      'while you use this page.'),
    el('ul', {}, ...BENCHMARK_CHOICES.map((b) =>
      el('li', {}, `${b.name} — list as of ${b.as_of}`))),

    el('h2', {}, 'Keeping reports and comparing them later'),
    el('p', {},
      'After the comparison, the Download button saves a file ending in .json. That file is the ' +
      'report — everything on the screen and the full lists that were too long to show. Keep it ' +
      'somewhere you can find it: a folder per fund works well.'),
    el('p', {},
      'The next time you download fresh holdings, run them through this page and then open your ' +
      'saved file. You get three more answers: what the fund has sold, what it has bought, and ' +
      'how the amounts of everything else have shifted.'),
    el('p', { class: 'quiet' },
      'The saved file is on your computer only. This page has no account, stores nothing, and ' +
      'sends nothing anywhere, so your copy is the only copy. If you lose it, the comparison ' +
      'across time is simply not available until you have two reports again.'),

    el('h2', {}, 'What this page will not tell you'),
    el('p', {},
      'Whether a fund is a good one. Whether holding more of a company than the index does is ' +
      'wise or unwise. What you should do about any of it. Those are questions about your money ' +
      'and your circumstances, and this page knows nothing about either. What it can do is show ' +
      'you, exactly and without spin, what is actually in the thing you own.'),

    el('hr', {}),
    el('p', {}, el('button', { onclick: h.onBack }, 'Back')),
  ]);

  return root;
}
