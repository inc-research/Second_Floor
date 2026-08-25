// SPDX-License-Identifier: CC-BY-4.0
//
// The glossary. Prose is CC BY 4.0; the surrounding code is MIT.
//
// Every term the report uses, explained before it is named. The rule is the
// same as everywhere else: mechanism first, the word second, and never a
// verdict — nothing here says whether any of this is good.

import { el, append } from '../dom.ts';

export interface GuideHandlers {
  onBack: () => void;
}

const ENTRIES: readonly (readonly [string, string])[] = [
  [
    'A fund',
    'A pot of money belonging to lots of people at once, spent on shares in many companies at the same time. Buying one share of the fund buys you a sliver of everything it holds.',
  ],
  [
    'A holdings file',
    'The list the fund publishes of everything it owns, and how much of the fund each thing makes up. Most funds publish one every day, free and without an account.',
  ],
  [
    'A weight, or a share of the fund',
    'How much of the fund’s money is in one company, written as a percentage. A company at 5% means five pence of every pound in the fund is in that one company.',
  ],
  [
    'A percentage point',
    'The gap between two percentages. If one fund puts 6% into a company and another puts 5%, the gap is one percentage point. Writing that as “1%” would mean something else and much smaller — a hundredth of the 5%, not a whole point of it — which is why this page always says points.',
  ],
  [
    'A basis point',
    'A hundredth of a percentage point. Funds following the same list of companies often differ by amounts too small to see in two decimal places of a percentage, so this page uses the finer unit for those. A gap of half a percentage point is 50 basis points.',
  ],
  [
    'The average this page compares against',
    'For each company, the average of what the funds holding it put into it. There is no outside list involved. It is made out of exactly the funds you added, so adding or removing one changes every figure.',
  ],
  [
    'Holding more, or less, than the others',
    'A fund whose share of a company is above that average, or below it. It is a statement about these funds only. It does not say whether any fund is doing what it set out to do, and it is not a view on whether holding more is a good idea.',
  ],
  [
    'Leaving a fund out of its own average',
    'When there are only a handful of funds, a fund pulls the average toward itself and its own gap then looks smaller than it is. So the main figure compares each fund against the average of the others, with that fund taken out. With three funds, one that really sits 3 basis points from the other two shows only 2 against an average that includes it.',
  ],
  [
    'What some funds hold and others do not',
    'Two funds meant to follow the same list of companies hold much the same companies. When one holds something another does not, that is either a real difference in how it was built — it may hold a sample rather than every name, or leave out the smallest — or something wrong with the file. Either matters more than a difference in amounts, so it is shown first.',
  ],
  [
    'Scaling the weights',
    'A holdings file is not only shares: it also has cash, money-market funds, futures, and book-keeping lines. Those come out, and what is left is scaled back up to 100% so the funds can be compared. Without it, a fund simply sitting on more cash would appear to hold less of every single company — true arithmetic, false answer.',
  ],
  [
    'Where the weights come from',
    'Some funds publish both a percentage and what each holding is worth. The percentage is rounded, usually to two decimal places, which cannot express a difference finer than half a basis point. What a holding is worth carries full precision, so it is preferred where a file gives it. Which was used is stated for every fund.',
  ],
  [
    'A difference too small to count',
    'If the least precise fund in your set publishes to two decimal places, no difference smaller than half a basis point can be told from its rounding. Anything inside that is shown as about the same, rather than dressed up as a finding.',
  ],
  [
    'The date a file is from',
    'Prices move, and a fund’s weights move with them even when it has bought and sold nothing. Two files from different days differ partly for that reason. This page finds each file’s date where it can, says where it found it, and says so when two files are far apart.',
  ],
  [
    'Share classes',
    'Some companies have two kinds of share, written as something like BRK.B. Different fund companies punctuate that differently — BRK.B, BRK-B, BRKB — and this page brings those together where it can be sure they are the same thing. Where it cannot be sure, it leaves them apart and says so, because wrongly merging two companies is worse than leaving one unmatched.',
  ],
];

export function guideView(h: GuideHandlers): HTMLElement {
  const root = el('section');
  append(root, [
    el('h1', {}, 'What the words mean'),
    el(
      'p',
      {},
      'Nothing here assumes you have seen any of it before, and nothing here is an opinion about any fund.',
    ),
  ]);

  const dl = el('dl');
  for (const [term, meaning] of ENTRIES) {
    dl.appendChild(el('dt', {}, term));
    dl.appendChild(el('dd', {}, meaning));
  }
  root.appendChild(dl);
  root.appendChild(el('button', { onclick: () => h.onBack() }, 'Back'));
  return root;
}
