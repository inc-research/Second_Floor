// SPDX-License-Identifier: MIT

/**
 * The downloadable bundle (docs/algorithm-spec.md, "Output contract").
 *
 * The oracle wrote a dated folder of CSVs, a JSON manifest and a plain-text
 * readme. Second Floor is a static page with no filesystem, so the equivalent
 * is one zip the reader can save, holding the same files under the same names.
 *
 * Written by hand, stored rather than deflated. A zip's stored format is a
 * local header, the bytes, and a central directory — about eighty lines — and
 * the alternative is a runtime dependency in a bundle whose whole claim is that
 * you can read it end to end (SF-16). `DecompressionStream` is already used to
 * read a spreadsheet; this is the same trick in the other direction, minus the
 * compression, because a few hundred kilobytes of CSV does not need it and
 * deflating would add a second failure mode for no benefit the reader can see.
 */

import type { ConsensusReport } from './schema/types.ts';

// ---------------------------------------------------------------------------
// CRC-32
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// CSV writing
// ---------------------------------------------------------------------------

/** RFC 4180 quoting, so a company name with a comma survives the round trip. */
function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(headers: readonly string[], rows: readonly unknown[][]): string {
  return [headers.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// The zip
// ---------------------------------------------------------------------------

export interface BundleEntry {
  name: string;
  text: string;
}

const encoder = new TextEncoder();

function writeUint32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Pack entries into a stored (uncompressed) zip.
 *
 * No ZIP64 and no encryption, which bounds this at four gigabytes and a
 * bundle is kilobytes. Dates are written as a fixed DOS timestamp rather than
 * the current clock, so building the same report twice produces the same bytes
 * — a determinism worth more here than a modification time nobody reads.
 */
export function zip(entries: readonly BundleEntry[]): Uint8Array {
  const parts: { name: Uint8Array; data: Uint8Array; crc: number; offset: number }[] = [];
  let offset = 0;
  const chunks: Uint8Array[] = [];

  // 1 January 2026, 00:00:00, in DOS date and time.
  const DOS_TIME = 0;
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = encoder.encode(entry.text);
    const crc = crc32(data);

    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    writeUint32(view, 0, 0x04034b50);
    view.setUint16(4, 20, true); // version needed
    view.setUint16(6, 0, true); // flags
    view.setUint16(8, 0, true); // method 0 = stored
    view.setUint16(10, DOS_TIME, true);
    view.setUint16(12, DOS_DATE, true);
    writeUint32(view, 14, crc);
    writeUint32(view, 18, data.length);
    writeUint32(view, 22, data.length);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true); // extra length
    header.set(name, 30);

    parts.push({ name, data, crc, offset });
    chunks.push(header, data);
    offset += header.length + data.length;
  }

  const directoryStart = offset;
  for (const part of parts) {
    const record = new Uint8Array(46 + part.name.length);
    const view = new DataView(record.buffer);
    writeUint32(view, 0, 0x02014b50);
    view.setUint16(4, 20, true); // version made by
    view.setUint16(6, 20, true); // version needed
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true); // stored
    view.setUint16(12, DOS_TIME, true);
    view.setUint16(14, DOS_DATE, true);
    writeUint32(view, 16, part.crc);
    writeUint32(view, 20, part.data.length);
    writeUint32(view, 24, part.data.length);
    view.setUint16(28, part.name.length, true);
    view.setUint16(30, 0, true); // extra
    view.setUint16(32, 0, true); // comment
    view.setUint16(34, 0, true); // disk
    view.setUint16(36, 0, true); // internal attrs
    writeUint32(view, 38, 0); // external attrs
    writeUint32(view, 42, part.offset);
    record.set(part.name, 46);
    chunks.push(record);
    offset += record.length;
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeUint32(endView, 0, 0x06054b50);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, parts.length, true);
  endView.setUint16(10, parts.length, true);
  writeUint32(endView, 12, offset - directoryStart);
  writeUint32(endView, 16, directoryStart);
  endView.setUint16(20, 0, true);
  chunks.push(end);

  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The report, as files
// ---------------------------------------------------------------------------

/** A stamp naming what the files are of, and when the report was made. */
export function stamp(report: ConsensusReport): string {
  const run = report.generated_at.slice(0, 10);
  const { as_of_min: lo, as_of_max: hi } = report.totals;
  if (hi === null) return `asof_UNKNOWN_run_${run}`;
  return lo === hi ? `asof_${hi}_run_${run}` : `asof_${lo}_to_${hi}_run_${run}`;
}

/**
 * The plain-language page that sits on top of the bundle.
 *
 * Same job as the oracle's readme: say what the reader is looking at before
 * they open a spreadsheet of basis points. It states what the reference is and
 * what it is not, because a number measured against four funds is not a number
 * measured against an index, and the difference is the whole method.
 */
export function readMeFirst(report: ConsensusReport): string {
  const t = report.totals;
  const lines = [
    'WHAT THIS IS',
    '='.repeat(70),
    '',
    `${t.fund_count} funds were compared against each other on ${report.generated_at.slice(0, 10)}.`,
    `Between them they hold ${t.union_tickers} different companies. ${t.held_by_all} of those are held by all ${t.fund_count}.`,
    '',
    'There is no index in here. The thing each fund is measured against is the',
    'average of the other funds you chose. That means a fund shown as holding',
    'more of something than the group says nothing about whether it tracks any',
    'index — only that it differs from these particular funds.',
    '',
    'No money figures appear anywhere. Everything is a share of the fund.',
    '',
    'THE TWO THINGS WORTH READING FIRST',
    '-'.repeat(70),
    '',
    `1. What some funds hold and others do not — ${t.membership_exceptions} ${t.membership_exceptions === 1 ? 'company' : 'companies'}.`,
    '   Funds meant to track the same thing should hold the same names, so a',
    '   name only some of them hold is worth more attention than any',
    '   difference in weighting. That file is 01_membership_exceptions.csv.',
    '',
    '2. Where one fund stands furthest from the rest. That is 03_general_profile.csv.',
    '   Read the Peer_Delta_bp column: it compares each fund with the average of',
    '   the OTHERS, leaving that fund out. The plain Delta_bp column includes the',
    '   fund in its own average, which pulls the average toward it and makes the',
    '   difference look smaller than it is.',
    '',
    'WHAT A BASIS POINT IS',
    '-'.repeat(70),
    '',
    'A hundredth of one per cent. If a fund puts 5.00% of its money into a',
    'company and the group average is 4.95%, that is 5 basis points more.',
    '',
    'THE BAND WHERE A DIFFERENCE IS NOT A DIFFERENCE',
    '-'.repeat(70),
    '',
    `Anything inside ${t.tolerance_bp} basis points is treated as no difference at all.`,
    t.tolerance_source === 'explicit'
      ? 'That figure was set by hand for this run.'
      : `That comes from the least precise fund here. It publishes weights rounded finely enough to say ${t.resolution_floor_bp} basis points and no finer, so a smaller difference would be the rounding rather than the fund.`,
    '',
    'THE FUNDS',
    '-'.repeat(70),
    '',
  ];

  // The column was eight wide, from the days when an id was a four-letter
  // ticker; a fund is named for its place in the set now — `Benchmark Fund`,
  // `Check Fund 1` — so the width comes from the names actually in this report.
  // And the label is the id unless the reader gave a separate one, so it is
  // printed only when it says something the id does not.
  const idWidth = Math.max(8, ...report.funds.map((f) => f.id.length));
  const indent = ' '.repeat(idWidth + 3);
  for (const f of report.funds) {
    lines.push(
      f.label === f.id ? `  ${f.id}` : `  ${f.id.padEnd(idWidth)} ${f.label}`,
      `${indent}${f.positions} holdings, from ${f.as_of ?? 'an unstated date'}`,
      `${indent}weights ${f.basis === 'market_value' ? 'worked out from what each holding is worth' : 'as the fund published them'}${f.rows_excluded > 0 ? `, ${f.rows_excluded} rows set aside` : ''}`,
      '',
    );
  }

  if (report.warnings.length > 0) {
    lines.push('WORTH KNOWING', '-'.repeat(70), '');
    report.warnings.forEach((w, i) => lines.push(`  [${i + 1}] ${w.message}`, ''));
  } else {
    lines.push('Nothing needed flagging on this run.', '');
  }

  return lines.join('\n');
}

/** The report as the set of files the oracle wrote, ready to be zipped. */
export function bundleFiles(report: ConsensusReport): BundleEntry[] {
  const s = stamp(report);
  const ids = report.funds.map((f) => f.id);
  const entries: BundleEntry[] = [];
  const add = (key: string, text: string): void => {
    entries.push({ name: `${s}__${key}`, text });
  };

  add('READ_ME_FIRST.txt', readMeFirst(report));

  add(
    '01_membership_exceptions.csv',
    toCsv(
      ['Ticker', 'Company', 'Funds_Holding', 'Funds_Total', 'Held_By', 'Missing_From', 'Mean_Weight_Pct_Among_Holders'],
      report.membership.map((m) => [
        m.ticker,
        m.name ?? '',
        m.held_by.length,
        report.totals.fund_count,
        m.held_by.join(', '),
        m.missing_from.join(', '),
        m.mean_weight_among_holders,
      ]),
    ),
  );

  add(
    '02_fund_summary.csv',
    toCsv(
      ['Fund', 'Label', 'As_Of', 'As_Of_Source', 'Positions', 'Weight_Basis', 'Basis_Column',
       'Resolution_Floor_bp', 'Raw_Weight_Sum_Pct', 'Rows_Excluded', 'Excluded_Weight_Pct',
       'Duplicates_Folded', 'Mapping', 'Above', 'Below', 'In_Line', 'Absent'],
      report.funds.map((f) => {
        let above = 0, below = 0, inLine = 0, absent = 0;
        for (const t of report.consensus) {
          const row = t.rows.find((r) => r.fund_id === f.id);
          if (!row) continue;
          if (row.verdict === 'above') above++;
          else if (row.verdict === 'below') below++;
          else if (row.verdict === 'in_line') inLine++;
          else absent++;
        }
        return [f.id, f.label, f.as_of ?? '', f.as_of_source, f.positions, f.basis,
                f.basis_column, f.resolution_floor_bp, f.raw_weight_sum, f.rows_excluded,
                f.excluded_weight, f.duplicates_folded, f.mapping_name,
                above, below, inLine, absent];
      }),
    ),
  );

  add(
    '03_general_profile.csv',
    toCsv(
      ['Ticker', 'Company', 'Fund', 'Weight_Pct', 'Mean_Weight_Pct', 'Median_Weight_Pct',
       'Delta_bp', 'Peer_Delta_bp', 'Delta_Pct_of_Mean', 'Verdict', 'Held',
       'Funds_Holding', 'Funds_Total'],
      report.consensus.flatMap((t) =>
        t.rows.map((r) => [
          t.ticker, t.name ?? '', r.fund_id, r.weight ?? '', t.mean_weight, t.median_weight,
          r.delta_bp ?? '', r.peer_delta_bp ?? '', r.delta_pct_of_mean ?? '', r.verdict,
          r.weight !== null, t.held_by.length, report.totals.fund_count,
        ]),
      ),
    ),
  );

  add(
    '04_weight_matrix.csv',
    toCsv(
      ['Ticker', 'Company', ...ids],
      report.consensus.map((t) => [
        t.ticker,
        t.name ?? '',
        ...ids.map((id) => t.rows.find((r) => r.fund_id === id)?.weight ?? ''),
      ]),
    ),
  );

  add(
    '05_delta_bp_matrix.csv',
    toCsv(
      ['Ticker', 'Company', ...ids],
      report.consensus.map((t) => [
        t.ticker,
        t.name ?? '',
        ...ids.map((id) => t.rows.find((r) => r.fund_id === id)?.delta_bp ?? ''),
      ]),
    ),
  );

  if (report.focus_tickers.length > 0) {
    const focused = report.consensus.filter((t) => report.focus_tickers.includes(t.ticker));
    add(
      '06_focus_profile.csv',
      toCsv(
        ['Ticker', 'Company', 'Fund', 'Weight_Pct', 'Mean_Weight_Pct', 'Delta_bp',
         'Peer_Delta_bp', 'Verdict'],
        focused.flatMap((t) =>
          t.rows.map((r) => [
            t.ticker, t.name ?? '', r.fund_id, r.weight ?? '', t.mean_weight,
            r.delta_bp ?? '', r.peer_delta_bp ?? '', r.verdict,
          ]),
        ),
      ),
    );
    const focusMembership = report.membership.filter((m) =>
      report.focus_tickers.includes(m.ticker),
    );
    if (focusMembership.length > 0) {
      add(
        '07_focus_membership.csv',
        toCsv(
          ['Ticker', 'Company', 'Held_By', 'Missing_From', 'Mean_Weight_Pct_Among_Holders'],
          focusMembership.map((m) => [
            m.ticker, m.name ?? '', m.held_by.join(', '), m.missing_from.join(', '),
            m.mean_weight_among_holders,
          ]),
        ),
      );
    }
  }

  add(
    '08_load_diagnostics.csv',
    toCsv(
      ['Fund', 'Source_File', 'Header_Row', 'Blocks_Found', 'Mapping', 'Weight_Basis',
       'Basis_Column', 'Disclosed_Decimals', 'Resolution_Floor_bp', 'Rows_Read',
       'Positions', 'Rows_Excluded', 'Duplicates_Folded', 'Tickers_Shortened',
       'Raw_Weight_Sum_Pct', 'As_Of', 'As_Of_Source'],
      report.funds.map((f) => [
        f.id, f.source_filename ?? '', f.header_row + 1, f.blocks_found, f.mapping_name,
        f.basis, f.basis_column, f.disclosed_decimals ?? '', f.resolution_floor_bp,
        f.rows_read, f.positions, f.rows_excluded, f.duplicates_folded, f.tickers_shortened,
        f.raw_weight_sum, f.as_of ?? '', f.as_of_source,
      ]),
    ),
  );

  if (report.excluded.length > 0) {
    add(
      '09_excluded_rows.csv',
      toCsv(
        ['Identifier', 'Name', 'Reason', 'Weight_Pct'],
        report.excluded.map((e) => [e.identifier, e.name ?? '', e.reason, e.weight_raw ?? '']),
      ),
    );
  }

  if (report.date_alignment.length > 0) {
    add(
      '00_date_alignment.csv',
      toCsv(
        ['Fund_A', 'Fund_B', 'Names_Compared', 'Median_Price_Gap_Pct', 'Dispersion_Pct',
         'Pct_Within_Tolerance', 'Same_Date'],
        report.date_alignment.map((d) => [
          d.fund_a, d.fund_b, d.names_compared, d.median_price_gap_pct, d.dispersion_pct,
          d.pct_within_tolerance, d.same_date,
        ]),
      ),
    );
  }

  if (report.remaps.length > 0) {
    add(
      '10_ticker_remaps.csv',
      toCsv(['Fund', 'From', 'To'], report.remaps.map((r) => [r.fund_id, r.from, r.to])),
    );
  }

  // The whole document, so a reader who wants to bring it back next quarter has
  // the thing the app actually reads rather than a rendering of it.
  add('report.json', JSON.stringify(report, null, 2));

  return entries;
}

/** The bundle as zip bytes, ready for a blob download. */
export function bundleZip(report: ConsensusReport): Uint8Array {
  return zip(bundleFiles(report));
}

/** A filename for the bundle, dated so a folder of them sorts. */
export function bundleFilename(report: ConsensusReport): string {
  return `second-floor-${stamp(report)}.zip`;
}
