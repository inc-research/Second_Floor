// SPDX-License-Identifier: CC-BY-4.0
//
// The plain-English deck. Prose is CC BY 4.0; the surrounding code is MIT.
//
// Every sentence here is hand-written, and the rule behind all of them is that
// jargon gets replaced by mechanism, never by a verdict. Not "this fund is
// overweight NVDA" but "this fund puts 8.59% of its money in NVDA, where the
// other funds average 7.62% — about 1 percentage point more."
//
// v2 made that rule harder to keep and more necessary. The method's own
// vocabulary is OVER, UNDER and TRUE, and the source documents talk about a
// fund being "quietly overweight" and running a "concentrated sleeve". Every
// one of those words is banned here, and the replacement is the same as it has
// always been: say the number, and say what it was measured against.
//
// Banned words, lint-enforced: First Floor's list plus Second Floor's additions
// for weighting verdicts. Some of the additions are legitimate technical terms,
// and that is the point: they are legitimate to a specialist and misleading to
// this reader, who will hear "concentrated" as a warning and "diversified" as
// an endorsement.
//
// Apostrophes and inner quotation marks are typographic (’ and ‘…’) throughout.
// The strings are single-quoted, so a straight apostrophe closes the string and
// breaks the build; this is a convention with teeth rather than a house style.

import type { Deck } from './types.ts';

export const plainDeck: Deck = {
  overview: {
    title: 'What you are looking at',
    mechanism:
      'A fund is a basket of shares in companies. You have given this page two or more funds, and ' +
      'it has put every company any of them holds into one list. For each company it works out ' +
      'the average share of the money that the funds holding it put into it, and then shows how ' +
      'far each fund sits from that average. There is no index in here and nothing is treated as ' +
      'the right answer — the funds are measured against each other, and that is all. If one of ' +
      'the funds you added is a well-known one that follows an index, then the comparison tells ' +
      'you how the others differ from it. Nothing here is an opinion about any of these funds.',
    whatWouldChangeIt:
      'Adding a fund, or removing one. The average is made out of exactly the funds you chose, so ' +
      'changing the set changes every figure below it.',
    whenAbsent: 'No funds have been added yet.',
  },

  membership: {
    title: 'What do some of these funds hold that the others do not?',
    mechanism:
      'This is the first thing to read, and often the most telling. Two funds meant to follow the ' +
      'same list of companies hold much the same companies as each other. So when one fund holds ' +
      'a company and another does not, that is either a real difference in how it was built — it ' +
      'may hold a sample rather than the whole list, or leave out the smallest names — or ' +
      'something wrong with the file. Either way it matters more than any difference in how much ' +
      'of it they hold. The companies are ordered by how much of their money the funds that do ' +
      'hold them put in, so the ones near the top are the ones where it makes the most difference.',
    whatWouldChangeIt:
      'A fund that holds a longer or shorter list. Some funds deliberately hold only a few hundred ' +
      'of the companies in a list of two thousand, which shows up here as a long set of names.',
    whenAbsent: 'Every company is held by every fund here, so there is nothing to show.',
  },

  deviations: {
    title: 'Where does one fund stand furthest from the rest?',
    mechanism:
      'For each company, the reference is the average share of the money that the funds holding it ' +
      'put into it. A fund holding more than that average is shown as above; less, as below. The ' +
      'gap is given in percentage points and in basis points, which is just a finer unit — one ' +
      'hundredth of a percentage point, so a gap of half a percentage point is 50 basis points. ' +
      'The column to read is the one comparing each fund with the average of the others, leaving ' +
      'that fund out of it. Left in, a fund pulls the average toward itself and its own gap looks ' +
      'smaller than it is: with three funds, a fund that really sits 3 basis points from the ' +
      'other two shows only 2 against an average that includes it.',
    whatWouldChangeIt:
      'The funds in the set, and the day each file is from. Two files from different days ' +
      'differ partly because prices moved in between, which is not a difference in what the funds ' +
      'chose to hold.',
    whenAbsent: 'There are no shared companies to compare, so no gaps can be worked out.',
  },

  matrix: {
    title: 'The whole thing, fund by fund',
    mechanism:
      'Every company down the side, every fund across the top, and what each fund puts into each ' +
      'company where they cross. An empty cell means that fund does not hold that company at all. ' +
      'This is the same information as the sections above, laid out so you can run your eye along ' +
      'a row and see the shape of a disagreement rather than reading it one line at a time.',
    whatWouldChangeIt:
      'Nothing that is not already true of the figures above — this is the same numbers in a ' +
      'different arrangement.',
    whenAbsent: 'Nothing has been read yet.',
  },

  fund_summary: {
    title: 'How each fund compares, in total',
    mechanism:
      'For each fund: how many companies it holds, how many of them it holds more of than the ' +
      'group and how many less, and how many it holds about the same amount of. About the same ' +
      'means the gap is smaller than the finest gap the least precise fund in the set could ' +
      'express, so calling it a difference would be reading the rounding rather than the fund.',
    whatWouldChangeIt:
      'A fund publishing its weights to more decimal places, or giving what each holding is worth ' +
      'as well as its percentage. Either lets a finer gap be told apart from rounding.',
    whenAbsent: 'No funds have been read.',
  },

  focus: {
    title: 'The companies you asked to watch',
    mechanism:
      'The same figures as above, cut down to the companies on your list. Useful when you have a ' +
      'question about a particular corner of the market — a handful of chipmakers, say — and want ' +
      'to see how the funds line up on those names without reading past everything else.',
    whatWouldChangeIt:
      'Changing the list. Companies none of the funds hold are left out, and named where they were ' +
      'left out.',
    whenAbsent: 'You have not given a list of companies to watch.',
  },

  excluded: {
    title: 'What was set aside, and why',
    mechanism:
      'A holdings file is not only shares. It also carries cash, money-market funds, futures, ' +
      'collateral, and lines that are book-keeping rather than holdings at all. Those come out ' +
      'before anything is compared, because the share of a fund each company makes up is worked ' +
      'out against the shares alone. If they were left in, a fund simply sitting on more cash ' +
      'would appear to hold less of every single company than the others — which would be true ' +
      'arithmetic and a false answer. Every row that came out is here with the reason it did and ' +
      'what the file said it was worth, so you can see the size of what is not being compared.',
    whatWouldChangeIt:
      'A file with more or less cash in it. A fund holding 10% cash has 90% left to spread across ' +
      'its shares, and this is where you can see that.',
    whenAbsent: 'Every row in every file was a holding in a company.',
  },

  diagnostics: {
    title: 'How each file was read',
    mechanism:
      'What this page worked out about each file before it compared anything: which row held the ' +
      'column headings, which column held the symbols, whether the weights came from the ' +
      'percentages the fund published or were worked out from what each holding is worth, how ' +
      'finely those percentages were published, what day the file says it is from and where in ' +
      'the file that date was found. It is here so you can check it against the file itself. A ' +
      'page that reads a file and does not say how it read it is asking to be trusted about ' +
      'something you can no longer see.',
    whatWouldChangeIt:
      'Nothing you can change after the fact — this is a record of what happened. If something ' +
      'here looks wrong, the file was read wrong, and the figures above rest on it.',
    whenAbsent: 'No files have been read.',
  },

  removed: {
    title: 'What has each fund sold since the last report?',
    mechanism:
      'Companies that were in the report you saved and are not in this one, with the share of the ' +
      'money each one made up back then — which is the only figure there is for it, because the ' +
      'fund no longer holds it. Comparing the two reports needs them to cover the same funds; if ' +
      'they do not, the page says so rather than lining up whatever happens to match.',
    whatWouldChangeIt:
      'How long ago the saved report was made. Both dates are printed together, because a change ' +
      'over three months and the same change over three years are different things and only you ' +
      'know which this is.',
    whenAbsent: 'No earlier report has been opened, so there is nothing to compare against.',
  },

  added: {
    title: 'What has each fund bought since the last report?',
    mechanism:
      'Companies in this report that were not in the one you saved, with the share of the money ' +
      'each makes up now.',
    whatWouldChangeIt:
      'The same as above — the gap between the two files, which the dates at the top of this ' +
      'section give you.',
    whenAbsent: 'No earlier report has been opened, so there is nothing to compare against.',
  },

  moved: {
    title: 'For what each fund still holds, how much has it moved?',
    mechanism:
      'Companies in both reports, with what they were, what they are now, and the difference in ' +
      'percentage points. Two things move these figures and they are worth telling apart: the ' +
      'fund buying or selling, and the fund shrinking or growing around a holding it never ' +
      'touched. A company can take up a larger share of a fund without a single share being ' +
      'bought, because everything else got smaller.',
    whatWouldChangeIt:
      'Either of those two things. This page cannot tell them apart from the files alone, and does ' +
      'not guess.',
    whenAbsent: 'No earlier report has been opened, so there is nothing to compare against.',
  },
};
