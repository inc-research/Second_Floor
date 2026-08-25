// SPDX-License-Identifier: MIT

/**
 * The lint that actually runs over Second Floor's deck.
 *
 * The vendored `lint.ts` matches First Floor's eight words — the ones that turn
 * a measurement into a forecast or a promise. Second Floor bans seventeen more,
 * the ones that turn a weight difference into a verdict, and they live in
 * `banned.ts` because extending the list is a Second Floor change and the
 * vendored file is not edited in place (SF-17).
 *
 * The gap between those two facts is the reason this module exists. Calling the
 * vendored `lintText` over the deck checks First Floor's list and silently
 * ignores Second Floor's, so `overweight` and `concentrated` could ship in the
 * copy with the lint green — which is the exact failure the additions were
 * written to prevent, and the one v2's vocabulary invites hardest.
 *
 * Same machinery, same shape, whole list.
 */

import { BANNED_WORDS, TYPOGRAPHY_PATTERNS } from './banned.ts';
import type { LintFinding } from './lint.ts';

const PATTERNS = BANNED_WORDS.map((w) => [w, new RegExp(`\\b${w}\\b`, 'i')] as const);

/**
 * Find banned words in one string, against the full list.
 *
 * Word boundaries, so `willing` and `safety` survive while `will` and `safe` do
 * not, and `outperformance` is caught by `outperform`.
 */
export function lintDeckText(location: string, text: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const [word, pattern] of PATTERNS) {
    const m = pattern.exec(text);
    if (!m) continue;
    const start = Math.max(0, m.index - 40);
    findings.push({
      location,
      word,
      excerpt: (start > 0 ? '…' : '') + text.slice(start, m.index + word.length + 40).trim(),
    });
  }
  return findings;
}

/** Lint every string in a nested object, reporting dotted paths. */
export function lintDeckDeep(root: unknown, prefix = ''): LintFinding[] {
  const findings: LintFinding[] = [];
  const walk = (node: unknown, path: string): void => {
    if (typeof node === 'string') {
      findings.push(...lintDeckText(path, node));
    } else if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(root, prefix);
  return findings;
}

/**
 * Straight apostrophes and quotation marks, which the deck must not contain.
 *
 * The deck's strings are single-quoted, so a straight apostrophe closes one and
 * breaks the build on its own — but a straight double quote does not, and this
 * catches that half.
 */
export function lintTypography(root: unknown, prefix = ''): LintFinding[] {
  const findings: LintFinding[] = [];
  const walk = (node: unknown, path: string): void => {
    if (typeof node === 'string') {
      for (const [name, pattern] of TYPOGRAPHY_PATTERNS) {
        const m = pattern.exec(node);
        if (m) {
          const start = Math.max(0, m.index - 40);
          findings.push({
            location: path,
            word: name,
            excerpt: (start > 0 ? '…' : '') + node.slice(start, m.index + 40).trim(),
          });
        }
      }
    } else if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(root, prefix);
  return findings;
}
