/** 엑셀(.xlsx) 시험용 가짜 바이트(단위 시험 sheet-extract.test.ts · 화면 시험 make-from.e2e.mjs). 칸 모양 1 = h:mm, 2 = yyyy-mm-dd, 3 = #,##0"원" */
import { buildZip } from './hwp-fixtures.ts';

export interface FakeSheet {
  name: string;
  rows: readonly string[];
  state?: string;
  cols?: string;
  merges?: readonly string[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** 글자 칸으로 된 줄('' 은 칸 없음) */
export const inlineRow = (r: number, cells: readonly string[], attrs = ''): string =>
  `<row r="${r}" ${attrs}>${cells.map((c, i) => (c ? `<c r="${String.fromCharCode(65 + i)}${r}" t="inlineStr"><is><t>${esc(c)}</t></is></c>` : '')).join('')}</row>`;

export function sheetFile(sheets: readonly FakeSheet[], o: { shared?: readonly string[]; extra?: readonly string[] } = {}): Uint8Array {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  return buildZip([
    { name: 'xl/workbook.xml', content: `<?xml version="1.0"?><workbook ${NS}><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" ${s.state ? `state="${s.state}"` : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>` },
    { name: 'xl/styles.xml', content: `<styleSheet ${NS}><numFmts><numFmt numFmtId="176" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="177" formatCode="#,##0&quot;원&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="20"/><xf numFmtId="176"/><xf numFmtId="177"/></cellXfs></styleSheet>` },
    ...(o.shared ? [{ name: 'xl/sharedStrings.xml', content: `<sst ${NS}>${o.shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>` }] : []),
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: `<worksheet ${NS}>${s.cols ?? ''}<sheetData>${s.rows.join('')}</sheetData>${s.merges ? `<mergeCells>${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`,
    })),
    ...(o.extra ?? []).map((name) => ({ name, content: '[가짜]' })),
  ]);
}
