import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { strToU8, zipSync } from 'fflate';
import { formatTimestampIST, paiseToInput } from '@rjps/shared';
import i18n, { currentLang } from './i18n';
import { fetchAllRecordsForReport, fetchSummary, type RecordFilters, type RecordRow, type Summary } from './api';
import { categoryName, dateLabel, inr, kindLabel, recordCategory } from './format';

export interface ReportInput {
  filters: RecordFilters;
  filterLabels: string[]; // human-readable filter description
}

const t = (k: string, o?: Record<string, unknown>): string => i18n.t(k, o ?? {}) as string;
const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function load(input: ReportInput): Promise<{ summary: Summary; rows: RecordRow[] }> {
  const f = input.filters;
  // Both the totals and the rows come from the same server functions the dashboard uses.
  const [summary, rows] = await Promise.all([
    fetchSummary({ from: f.from, to: f.to, siteId: f.siteId, workerId: f.workerId }),
    fetchAllRecordsForReport(f),
  ]);
  return { summary, rows };
}

const statusLabel = (r: RecordRow) => (r.is_reversed ? t('statuses.reversed') : t(`statuses.${r.status}`));

function summaryLines(s: Summary): [string, number][] {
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

export async function exportPdf(input: ReportInput) {
  const { summary, rows } = await load(input);
  const generated = formatTimestampIST(new Date().toISOString(), currentLang());
  const lines = summaryLines(summary).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${esc(inr(v))}</td></tr>`).join('');
  const cats = summary.by_category.map((c) => `<tr><td>${esc(categoryName(c.category_id, null, { en: c.name_en, hi: c.name_hi }))}</td><td class="n">${esc(inr(c.company_expense))}</td></tr>`).join('');
  const sites = summary.by_site.map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${esc(inr(c.company_expense))}</td></tr>`).join('');
  const tx = rows.map((r) => `<tr>
      <td>${esc(dateLabel(r.business_date, true))}</td><td>${esc(kindLabel(r.kind))}</td><td>${esc(r.worker_name ?? '—')}</td>
      <td>${esc(r.site_name)}</td><td>${esc(r.category_id ? recordCategory(r) : '—')}</td><td>${esc(statusLabel(r))}</td>
      <td>${esc(r.payment_method ? t(`methods.${r.payment_method}`) : '—')}</td><td>${esc(r.reference ?? '')}</td>
      <td class="n">${esc(inr(r.amount_paise))}</td></tr>`).join('');
  const html = `<!doctype html><html lang="${currentLang()}"><head><meta charset="utf-8"/>
  <style>
    body { font-family: 'Noto Sans Devanagari', 'Noto Sans', Roboto, sans-serif; color: #0E1A2B; font-size: 10.5px; margin: 24px; }
    h1 { font-size: 18px; margin: 0; } h2 { font-size: 13px; margin: 18px 0 6px; border-bottom: 1px solid #CFC8BA; padding-bottom: 4px; }
    .meta { color: #5A6A80; margin: 4px 0 0; }
    table { width: 100%; border-collapse: collapse; } td, th { padding: 4px 6px; border-bottom: 1px solid #E4DFD4; text-align: left; vertical-align: top; }
    th { background: #EFEBE2; font-weight: 600; } .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .two { display: flex; gap: 16px; } .two > div { flex: 1; } .note { color: #5A6A80; margin-top: 12px; }
  </style></head><body>
  <h1>RJ Power Solutions — ${esc(t('report.title'))}</h1>
  <p class="meta">${esc(t('report.filters'))}: ${esc(input.filterLabels.join(' · '))}</p>
  <p class="meta">${esc(t('report.generated'))}: ${esc(generated)} (IST)</p>
  <h2>${esc(t('report.summary'))}</h2><table>${lines}</table>
  <div class="two"><div><h2>${esc(t('owner.bySite'))}</h2><table>${sites}</table></div>
  <div><h2>${esc(t('owner.byCategory'))}</h2><table>${cats}</table></div></div>
  <h2>${esc(t('report.transactions'))} (${rows.length})</h2>
  <table><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('records.type'))}</th><th>${esc(t('common.worker'))}</th><th>${esc(t('common.site'))}</th>
  <th>${esc(t('common.category'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.method'))}</th><th>${esc(t('common.reference'))}</th><th class="n">${esc(t('common.amount'))}</th></tr></thead>
  <tbody>${tx}</tbody></table>
  <p class="note">${esc(t('report.noAttachments'))}</p>
  </body></html>`;
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595 }); // A4 landscape
  const dest = new File(Paths.cache, `RJPS-report-${Date.now()}.pdf`);
  await new File(uri).move(dest);
  await Sharing.shareAsync(dest.uri, { mimeType: 'application/pdf', dialogTitle: t('records.exportPdf') });
}

/* ------------------------------------------------------------------ XLSX (Office Open XML written directly) */
const x = (s: string) => esc(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const col = (i: number) => { let s = ''; let n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
type Cell = string | number | null;

function sheetXml(rows: Cell[][], moneyCols: number[]): string {
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${col(ci)}${ri + 1}`;
    if (c === null) return '';
    if (typeof c === 'number') return `<c r="${ref}"${moneyCols.includes(ci) ? ' s="1"' : ''}><v>${c}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="2"' : ''}><is><t xml:space="preserve">${x(c)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

// Rupee values from integer paise: exact decimal text, parsed once by Excel for display.
const rupees = (p: number) => Number(paiseToInput(p));

export async function exportXlsx(input: ReportInput) {
  const { summary, rows } = await load(input);
  const generated = formatTimestampIST(new Date().toISOString(), currentLang());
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
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Transactions" sheetId="2" r:id="rId2"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml(summaryRows, [1])),
    'xl/worksheets/sheet2.xml': strToU8(sheetXml(txRows, [9, 10, 11])),
  };
  const zipped = zipSync(files, { level: 6 });
  const dest = new File(Paths.cache, `RJPS-report-${Date.now()}.xlsx`);
  dest.create({ overwrite: true });
  await dest.write(zipped);
  await Sharing.shareAsync(dest.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: t('records.exportXlsx') });
}
