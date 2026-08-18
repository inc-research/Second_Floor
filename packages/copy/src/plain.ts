// SPDX-License-Identifier: CC-BY-4.0
//
// The plain-English deck. Prose is CC BY 4.0; the surrounding code is MIT.
//
// Every sentence here is hand-written, and the rule behind all of them is that
// jargon gets replaced by mechanism, never by a verdict (§7). Not "this fund is
// overweight NVDA" but "this fund puts 8.59% of its money in NVDA, where the
// index puts 7.62% — about 1 percentage point more."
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
      'A fund is a basket of investments. An index — like the S&P 500 — is a published list of ' +
      'companies, each one counted by how big it is. Plenty of funds are sold as tracking an ' +
      'index, or as being measured against one. This page puts the two lists side by side and ' +
      'shows exactly where they part company: what the fund owns that the list does not have, ' +
      'what the list has that the fund skipped, and for everything on both, how much more or ' +
      'less of it the fund holds. Nothing here is an opinion about the fund. It is the two ' +
      'lists, compared.',
    whatWouldChangeIt:
      'A different holdings file, or a different index to measure against. The comparison is only ' +
      'ever about the two files you picked.',
    whenAbsent: 'No holdings file has been read yet.',
  },

  fund_only: {
    title: 'What does this fund own that the index does not?',
    mechanism:
      'Every company in the fund’s holdings file was looked for in the index list. These are the ' +
      'ones that were not there. A fund can own something outside its index for ordinary reasons ' +
      '— it may be aiming to beat the list rather than copy it, it may hold a company that was ' +
      'dropped from the index recently, or it may not be trying to track that index closely in ' +
      'the first place. The percentage beside each one is how much of the fund’s money sits ' +
      'there.',
    whatWouldChangeIt:
      'Comparing against a different index. A company missing from one published list is often ' +
      'sitting in another, so a name here says where it is not, rather than what it is.',
    whenAbsent: 'None of the fund’s holdings sit outside the index list.',
  },

  benchmark_only: {
    title: 'What is in the index that this fund skipped?',
    mechanism:
      'Every company on the index list was looked for in the fund’s holdings. These are the ones ' +
      'that were not there. If the fund is meant to track the index closely, a long list here is ' +
      'worth understanding. Some funds hold a sample rather than every name, because owning five ' +
      'hundred companies costs more to run than owning a hundred and fifty that move much the ' +
      'same way. The percentage beside each is how much of the index that company makes up.',
    whatWouldChangeIt:
      'How much of the index the fund set out to copy. A fund holding a deliberate sample shows a ' +
      'long list here and still moves closely with the index; a fund picking its own names shows ' +
      'a long list for a completely different reason. This page cannot tell you which of those is ' +
      'happening, only that it is.',
    whenAbsent: 'The fund holds every company on the index list.',
  },

  shared: {
    title: 'What do the fund and the index both hold?',
    mechanism:
      'The companies found on both lists. This is the overlap — the part of the fund that is ' +
      'doing the same thing the index is doing. How much of the fund this accounts for matters ' +
      'more than how many names it is: twenty companies can be most of a fund’s money, and two ' +
      'hundred can be a little of it.',
    whatWouldChangeIt:
      'The two dates. A holdings file from March compared against an index list from August ' +
      'misses companies that joined or left in between, and those show up here as gaps that are ' +
      'really just the calendar.',
    whenAbsent: 'The fund and the index have no companies in common at all.',
  },

  weight_differences: {
    title: 'For what they both hold, how much more or less does the fund own?',
    mechanism:
      'For each company on both lists, the fund’s percentage minus the index’s percentage. A plus ' +
      'sign means the fund puts more of its money there than the index does; a minus sign means ' +
      'less. The figures are in percentage points, which is the plain difference between two ' +
      'percentages — a fund at 8.59% against an index at 7.62% is 0.97 percentage points higher, ' +
      'not 0.97% higher. Before the subtraction, both sides are scaled so their companies add up ' +
      'to 100, because a holdings file and an index list rarely start on the same total and ' +
      'subtracting them as they come would measure the difference in the totals instead of the ' +
      'difference in the holdings. Largest gaps are shown first.',
    whatWouldChangeIt:
      'Anything the fund bought or sold since the file was made, and any move in share prices ' +
      'since then. These percentages are a photograph of one day. They drift on their own even ' +
      'when a fund does nothing at all, because when one company’s shares rise faster than the ' +
      'rest, its share of the fund rises with them.',
    whenAbsent: 'There are no companies on both lists, so there is nothing to line up.',
  },

  removed: {
    title: 'What has the fund dropped since your last report?',
    mechanism:
      'Companies listed in the report you saved earlier that are not in this one. The percentage ' +
      'shown is how much of the fund each one was at the time of the older report, because that ' +
      'is the size of what went. A company can leave a fund because the fund sold it, or because ' +
      'it left the index the fund follows, or because it stopped being a separate company.',
    whatWouldChangeIt:
      'How far apart the two reports are. Two files a week apart show almost nothing here; two ' +
      'years apart show a great deal, and most of it is ordinary.',
    whenAbsent: 'Nothing has been dropped since the earlier report.',
  },

  added: {
    title: 'What has the fund picked up since your last report?',
    mechanism:
      'Companies in this report that were not in the one you saved earlier. The percentage shown ' +
      'is how much of the fund each one is now.',
    whatWouldChangeIt:
      'The same thing as above — the gap between the two dates. Both lists are also only as ' +
      'complete as the two files: if the earlier file listed part of the fund and this one lists ' +
      'all of it, names appear here that were held all along.',
    whenAbsent: 'Nothing has been added since the earlier report.',
  },

  moved: {
    title: 'For what the fund still holds, how have the amounts changed?',
    mechanism:
      'For each company in both reports, its percentage now minus its percentage then, in ' +
      'percentage points. A plus sign means it takes up more of the fund than it did; a minus ' +
      'sign means less. Two quite different things produce this number and the file cannot tell ' +
      'them apart: the fund may have bought or sold, or the share price may simply have moved ' +
      'faster or slower than everything else in the basket.',
    whatWouldChangeIt:
      'Both of the above, and the gap between the dates. A company whose share price doubled ' +
      'while the rest of the fund stood still shows a large increase here without anyone ' +
      'having bought a single share.',
    whenAbsent: 'No company is in both reports, so there is nothing to line up across time.',
  },

  excluded: {
    title: 'What else is in this fund?',
    mechanism:
      'Not everything a fund holds is a share in a company. Many hold cash, some hold contracts ' +
      'called options, and some hold other funds. None of those can be matched against an index ' +
      'list, because an index list is companies — so they are set aside before the comparison and ' +
      'listed here instead. They are shown rather than dropped, because if the shares in a fund ' +
      'add up to 87%, you are owed the other 13%.',
    whatWouldChangeIt:
      'What the fund is built to do. A fund holding a lot of options is usually doing something ' +
      'specific with them, and what that is cannot be read off a holdings file — this page counts ' +
      'them and tells you they are there.',
    whenAbsent: 'Everything in this fund is a share in a company.',
  },
};
