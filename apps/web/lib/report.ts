'use client';
import { strToU8, zipSync } from 'fflate';
import { formatTimestampIST, paiseToInput } from '@rjps/shared';
import { currentLang, translate as t } from './i18n';
import { fetchAllRecordsForReport, fetchSummary, type RecordFilters, type RecordRow, type Summary } from './api';
import { categoryName, kindLabel, recordCategory } from './format';

export interface ReportInput { filters: RecordFilters; filterLabels: string[] }

/** Totals and rows come from the same server functions as the dashboard, so they reconcile. */
export async function loadReport(input: ReportInput): Promise<{ summary: Summary; rows: RecordRow[]; generated: string }> {
  const f = input.filters;
  const [summary, rows] = await Promise.all([
    fetchSummary({ from: f.from, to: f.to, siteId: f.siteId, workerId: f.workerId }),
    fetchAllRecordsForReport(f),
  ]);
  return { summary, rows, generated: formatTimestampIST(new Date().toISOString(), currentLang()) };
}

export const statusLabel = (r: RecordRow) => (r.is_reversed ? t('statuses.reversed') : t(`statuses.${r.status}`));

export function summaryLines(s: Summary): [string, number][] {
  return [
    [t('report.advances'), s.period.advances],
    [t('report.companyExpense'), s.period.company_expense],
    [t('report.pending'), s.period.pending_amount],
    [t('report.returns'), s.period.returns],
    [t('report.reimbursements'), s.period.reimbursements],
    [t('report.advanceHeld'), s.balances.advance_held],
    [t('report.owed'), s.balances.reimbursement_owed],
  ];
}

/* ------------------------------------------------------------------ XLSX (Office Open XML written directly) */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const col = (i: number) => { let s = ''; let n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
type Cell = string | number | null;
const rupees = (p: number) => Number(paiseToInput(p));

function sheetXml(rows: Cell[][], moneyCols: number[]): string {
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${col(ci)}${ri + 1}`;
    if (c === null) return '';
    if (typeof c === 'number') return `<c r="${ref}"${moneyCols.includes(ci) ? ' s="1"' : ''}><v>${c}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="2"' : ''}><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export async function buildXlsx(input: ReportInput): Promise<Blob> {
  const { summary, rows, generated } = await loadReport(input);
  const summaryRows: Cell[][] = [
    ['RJ Power Solutions — ' + t('report.title'), null],
    [t('report.filters'), input.filterLabels.join(' · ')],
    [t('report.generated'), generated + ' IST'],
    [null, null],
    ...summaryLines(summary).map(([k, v]) => [k, rupees(v)] as Cell[]),
    [null, null],
    [t('owner.bySite'), null],
    ...summary.by_site.map((s) => [s.name, rupees(s.company_expense)] as Cell[]),
    [null, null],
    [t('owner.byCategory'), null],
    ...summary.by_category.map((c) => [categoryName(c.category_id, null, { en: c.name_en, hi: c.name_hi }), rupees(c.company_expense)] as Cell[]),
    [null, null],
    [t('report.noAttachments'), null],
  ];
  const txRows: Cell[][] = [
    [t('common.date'), t('records.type'), t('common.worker'), t('common.site'), t('common.category'), t('common.status'), t('common.method'), t('common.reference'), t('common.note'), t('common.amount') + ' (INR)', t('funding.advancePart'), t('funding.personalPart')],
    ...rows.map((r) => [
      r.business_date, kindLabel(r.kind), r.worker_name ?? '', r.site_name, r.category_id ? recordCategory(r) : '', statusLabel(r),
      r.payment_method ? t(`methods.${r.payment_method}`) : '', r.reference ?? '', r.note ?? '', rupees(r.amount_paise),
      r.advance_paise === null ? null : rupees(r.advance_paise), r.personal_paise === null ? null : rupees(r.personal_paise),
    ] as Cell[]),
  ];
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Transactions" sheetId="2" r:id="rId2"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'xl/styles.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml(summaryRows, [1])),
    'xl/worksheets/sheet2.xml': strToU8(sheetXml(txRows, [9, 10, 11])),
  };
  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Android share sheet when the browser supports sharing files, otherwise a normal download. */
export async function shareOrDownload(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: filename }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
