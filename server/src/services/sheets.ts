import type { sheets_v4 } from 'googleapis';
import { HttpError } from '../errors.js';
import { normalizeKey } from '../render.js';

export const STATUS_HEADER = 'MailMerge Status';
export const EMAIL_HEADER = 'email';

/** Accepts a full Google Sheets URL or a bare spreadsheet ID. */
export function parseSheetId(input: string): string {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const id = fromUrl ? fromUrl[1] : trimmed;
  if (!/^[a-zA-Z0-9-_]{20,}$/.test(id)) {
    throw new HttpError(400, 'invalid_sheet', 'That does not look like a Google Sheets link or ID.');
  }
  return id;
}

/** Converts a 0-based column index to A1 letters (0 -> A, 26 -> AA). */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Quotes a tab name for A1 notation. */
export function a1Tab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

export interface SheetData {
  headers: string[];
  /** Data rows keyed by header; `rowNumber` is the 1-based row in the sheet. */
  rows: { rowNumber: number; values: Record<string, string>; raw: string[] }[];
}

export async function readSheet(sheets: sheets_v4.Sheets, sheetId: string, tab: string): Promise<SheetData> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: a1Tab(tab),
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const values = (res.data.values ?? []) as string[][];
  const headers = (values[0] ?? []).map((h) => String(h));
  const rows = values.slice(1).map((raw, i) => {
    const cells = raw.map((c) => String(c ?? ''));
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      record[h] = cells[idx] ?? '';
    });
    return { rowNumber: i + 2, values: record, raw: cells };
  });
  return { headers, rows };
}

/** Finds the status column, or appends it to the header row. Returns its A1 letter. */
export async function ensureStatusColumn(
  sheets: sheets_v4.Sheets,
  sheetId: string,
  tab: string,
  headers: string[],
): Promise<string> {
  const existing = headers.findIndex((h) => normalizeKey(h) === normalizeKey(STATUS_HEADER));
  if (existing >= 0) return columnLetter(existing);
  const idx = headers.length;
  const letter = columnLetter(idx);
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: `${a1Tab(tab)}!${letter}1`,
    valueInputOption: 'RAW',
    requestBody: { values: [[STATUS_HEADER]] },
  });
  return letter;
}

export async function writeStatusCell(
  sheets: sheets_v4.Sheets,
  sheetId: string,
  tab: string,
  statusCol: string,
  rowNumber: number,
  value: string,
): Promise<void> {
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: `${a1Tab(tab)}!${statusCol}${rowNumber}`,
    valueInputOption: 'RAW',
    requestBody: { values: [[value]] },
  });
}

/** Writes many status cells in one API call. Rows are 1-based sheet row numbers. */
export async function writeStatusCells(
  sheets: sheets_v4.Sheets,
  sheetId: string,
  tab: string,
  statusCol: string,
  updates: { rowNumber: number; value: string }[],
): Promise<void> {
  if (!updates.length) return;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: sheetId,
    requestBody: {
      valueInputOption: 'RAW',
      data: updates.map((u) => ({
        range: `${a1Tab(tab)}!${statusCol}${u.rowNumber}`,
        values: [[u.value]],
      })),
    },
  });
}
