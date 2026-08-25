// SPDX-License-Identifier: CC-BY-4.0
//
// The tutorial. Prose is CC BY 4.0; the surrounding code is MIT.
//
// This is load-bearing now in a way it was not in v1. v1 gave the reader a
// dropdown with the S&P 500 in it, so someone who had never downloaded a
// holdings file could still get an answer. v2 has no such dropdown: if the
// reader cannot get a file, they get nothing. So this is not documentation, it
// is the first step of the product.
//
// The links below are the one place this page prints a URL. Instructions
// elsewhere describe the route instead, because fund companies redesign their
// sites and a table of dead links is worse than none. These four are given
// anyway, under a date, because a first-time reader with nothing to click is
// the person v2 loses — and a link that is honestly dated fails honestly.

import { el, append } from '../dom.ts';

export interface TutorialHandlers {
  onBack: () => void;
  onStart: () => void;
}

/**
 * When the four links below were last checked by hand.
 *
 * Asserted by a person, never derived. If it is a long way in the past, the
 * page says so rather than implying a freshness nobody verified.
 */
export const LINKS_CHECKED = '2026-08-25';

interface Suggestion {
  ticker: string;
  fund: string;
  follows: string;
  issuer: string;
  url: string;
}

const SUGGESTIONS: readonly Suggestion[] = [
  {
    ticker: 'SPY',
    fund: 'SPDR S&P 500 ETF Trust',
    follows: 'the 500 largest US companies',
    issuer: 'State Street',
    url: 'https://www.ssga.com/us/en/intermediary/etfs/spdr-sp-500-etf-trust-spy',
  },
  {
    ticker: 'IVV',
    fund: 'iShares Core S&P 500 ETF',
    follows: 'the same 500 companies, run by a different company',
    issuer: 'iShares',
    url: 'https://www.ishares.com/us/products/239726/ishares-core-sp-500-etf',
  },
  {
    ticker: 'QQQ',
    fund: 'Invesco QQQ Trust',
    follows: 'the 100 largest companies on the Nasdaq',
    issuer: 'Invesco',
    url: 'https://www.invesco.com/qqq-etf/en/about.html',
  },
  {
    ticker: 'IWM',
    fund: 'iShares Russell 2000 ETF',
    follows: 'two thousand smaller US companies',
    issuer: 'iShares',
    url: 'https://www.ishares.com/us/products/239710/ishares-russell-2000-etf',
  },
];

/**
 * An outward link, with the attributes the vendored `el` does not carry.
 *
 * `rel` is not in dom.ts's attribute list and that file is not edited in place
 * (SF-17). These are the only outward links on the page and they are set here
 * so the referrer is not passed on — a page whose whole claim is that nobody is
 * told anything should not tell a fund company where its visitor came from.
 */
function link(url: string): HTMLElement {
  const a = el('a', { href: url }, url);
  a.setAttribute('rel', 'noreferrer noopener');
  a.setAttribute('target', '_blank');
  return a;
}

export function tutorialView(h: TutorialHandlers): HTMLElement {
  const root = el('section');

  append(root, [
    el('h1', {}, 'Getting your first report'),
    el(
      'p',
      { class: 'lede' },
      'Written for someone who has never downloaded a fund’s holdings file. It takes about ten minutes, and you do not need an account anywhere.',
    ),
  ]);

  const what = el('section');
  append(what, [
    el('h2', {}, 'What this page actually does'),
    el(
      'p',
      {},
      'You give it two or more funds. It does not need to be told which one is the important one — it looks at every company across every fund you gave it, and shows you where any one of them holds noticeably more or less of a company than the rest do.',
    ),
    el(
      'p',
      {},
      'If you put a fund you already own next to a well-known one that follows a published list of companies, that comparison is what tells you whether the fund you own quietly holds more of something, or has skipped something, that the well-known one does not.',
    ),
    el(
      'p',
      {},
      'There is no built-in list of companies here. You bring every fund yourself, including the one you are using as a reference point. That is what this page is for.',
    ),
  ]);
  root.appendChild(what);

  const step1 = el('section');
  append(step1, [
    el('h2', {}, 'Step one: get a holdings file'),
    el(
      'p',
      {},
      'Every company that runs an ETF publishes a list of everything the fund holds, usually updated every day. It is free, it needs no account, and it is normally a spreadsheet or a CSV listing each company and how much of the fund it makes up.',
    ),
    el('p', {}, 'Four you can use straight away, as familiar reference points:'),
  ]);

  const list = el('ul', { class: 'suggestions' });
  for (const s of SUGGESTIONS) {
    const item = el('li');
    append(item, [
      el('strong', {}, `${s.ticker} — ${s.fund}`),
      el('span', {}, ` follows ${s.follows}. On ${s.issuer}’s site, open the fund’s page, find the Holdings tab, and use the Download or Export link.`),
      el('br'),
      link(s.url),
    ]);
    list.appendChild(item);
  }
  step1.appendChild(list);
  append(step1, [
    el(
      'p',
      { class: 'faint' },
      `Those four addresses were checked by hand on ${LINKS_CHECKED}. Fund companies move their pages without warning, so if one of them no longer works, search for the fund’s symbol and the word holdings — that route has outlasted every redesign so far, which is why it is the one described everywhere else on this page.`,
    ),
    el(
      'p',
      {},
      'For any other fund: search for its symbol and the word holdings, or go to the site of the company that runs it. Every large one publishes daily holdings on the fund’s own page, under a tab usually called Holdings, with a Download or Export button near it.',
    ),
    el(
      'p',
      {},
      'If you already own a fund through work or a broker, the fund’s detail page on your broker’s site will usually link to the same page.',
    ),
  ]);
  root.appendChild(step1);

  const step2 = el('section');
  append(step2, [
    el('h2', {}, 'Step two: keep it wherever it lands'),
    el(
      'p',
      {},
      'Your downloads folder is fine. You do not need to rename it or convert it — this page reads CSV files and spreadsheets as the fund companies actually publish them, including the untidy ones with a few lines of preamble above the real table.',
    ),
  ]);
  root.appendChild(step2);

  const step3 = el('section');
  append(step3, [
    el('h2', {}, 'Step three: do it again for a second fund'),
    el('p', {}, 'This is the one you want to look at. It could be:'),
  ]);
  const why = el('ul');
  for (const item of [
    'A fund you already own, to see how it lines up against a well-known one it is meant to resemble.',
    'Another company’s version of the same thing — three different firms all run a fund following the 500 largest US companies, and they are not identical.',
    'Any two funds you are choosing between.',
  ]) {
    why.appendChild(el('li', {}, item));
  }
  step3.appendChild(why);
  step3.appendChild(
    el(
      'p',
      {},
      'You can add more than two, and it is worth it. With two funds, every difference is simply the gap between the pair. With three or more, there is a group to stand out from.',
    ),
  );
  root.appendChild(step3);

  const step4 = el('section');
  append(step4, [
    el('h2', {}, 'Step four: add them here'),
    el(
      'p',
      {},
      'There is a button for each file, and it names the fund it fills: the first is the Benchmark Fund — the well-known one you are measuring the others against — and the ones after it are Check Fund 1, Check Fund 2, and so on, for as many funds as you add. Those are names for telling them apart in the tables, and you can type over any of them. Before it compares anything, this page shows you what it made of each file — which column it took the symbols from, where the weights came from, and what day the file says it is from. Check that against the file itself. It is much easier to catch the wrong file there than in the report.',
    ),
  ]);
  root.appendChild(step4);

  const step5 = el('section');
  append(step5, [
    el('h2', {}, 'Step five: read it'),
    el('p', {}, 'Two parts matter most, in this order:'),
  ]);
  const parts = el('ul');
  append(parts, [
    el(
      'li',
      {},
      'What some funds hold and others do not. Funds meant to follow the same list of companies mostly hold the same companies, so a name that only some of them hold is often the most telling thing in the report.',
    ),
    el(
      'li',
      {},
      'Where one fund stands furthest from the rest. This is where you would see a fund putting an unusual amount into one corner of the market compared with its peers.',
    ),
  ]);
  step5.appendChild(parts);
  root.appendChild(step5);

  const trouble = el('section');
  append(trouble, [el('h2', {}, 'If something goes wrong')]);
  const problems = el('dl');
  for (const [problem, answer] of [
    [
      'It says it cannot find the table',
      'The file may be a PDF or a picture of a table rather than a data file. Look for a Download or Export button specifically, rather than saving the page you can see.',
    ],
    [
      'A fund shows far fewer companies than you expected',
      'Some pages show only the ten or twenty largest holdings. Make sure you took the full file rather than a summary.',
    ],
    [
      'The weights do not add up to 100%',
      'That is normal, and expected. Cash and anything that is not shares comes out before the comparison, and what is left is scaled back up to 100%. Every row that came out is listed, with the reason.',
    ],
  ]) {
    problems.appendChild(el('dt', {}, problem));
    problems.appendChild(el('dd', {}, answer));
  }
  trouble.appendChild(problems);
  root.appendChild(trouble);

  const actions = el('div', { class: 'actions' });
  append(actions, [
    el('button', { class: 'primary', onclick: () => h.onStart() }, 'Take me to the funds'),
    el('button', { onclick: () => h.onBack() }, 'Back'),
  ]);
  root.appendChild(actions);

  return root;
}
