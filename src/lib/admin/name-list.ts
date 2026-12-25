/**
 * 호칭 없이 적힌 이름 찾기 — 글의 "모양"으로만 본다(PR 380 채점: 한글 문서의 "참가자: 이름, 이름" 줄과 이름 열 표가 가려지지 않고 공개까지 갔다).
 * 호칭 · 조사로 찾는 규칙(../ai-guard.ts)은 넓히지 않는다. 여기서 보는 자리는 셋뿐이다.
 *   1) 사람을 늘어놓는 머리(참가자 · 명단 · 수상자 · 우수자 · 금상 …) 뒤에 이어 적은 낱말   2) 그 머리 줄 바로 아래에 줄마다 적은 이름
 *   3) 표의 이름 열 · 칸(./sheet-people.ts findPeople — 엑셀에서 열을 고를 때와 같은 판정)
 * 찾은 낱말은 이름이라고 단정하지 않는다. 사람에게 묻고(ai-ask.ts 물음 상자 · publish-check.ts 사람 이름 줄), 답이 없으면 가린다.
 *
 * 쓰는 곳: 자료로 만들기(make-from-files.ts · make-from-direct.ts), 확인 요청 · 공개 전 자동 검사(name-check.ts).
 * 화면 · DOM 에 기대지 않는 순수 함수. 시험: __tests__/name-list.test.ts
 */
import { NAME_LISTS } from '../ai-guard.ts';
import { splitTableRow, tableSpans, type TableSpan } from '../body-table.ts';
import { maskRosterName } from './editor/roster-input.ts';
import { dropPeople, findPeople, isContactHead, looksName, type PeopleColumn, type PeopleSheet } from './sheet-people.ts';

const WHO = '참가자|참가학생|참석자|참여자|수상자|우수자|우수학생|합격자|입상자|신청자|수강생|응시자|장학생|선발자|발표자|대표학생|학생|원생|조원|팀원|명단|이름|성명';
/** 상 이름은 붙임표 없이도 이름이 바로 온다("금상 이하은"). "대상"은 "대상: 초등"과 같은 글자라 넣지 않는다 */
const AWARD = '금상|은상|동상|최우수상|우수상|장려상|특별상|입상';
const LEAD = '^[\\s>#*_-]*(?:[•·▪◦○●■□◆▶※]\\s*|\\d{1,2}[.)]\\s*)?';
const NOTE = '(?:\\s*[(（][^)）\\n]{0,20}[)）])?';
/** 머리: 앞 꾸밈말 두 낱말까지("겨울 대회 참가자 명단") */
const HEAD = new RegExp(`${LEAD}((?:[가-힣A-Za-z0-9]{1,10}\\s+){0,3}[가-힣A-Za-z0-9]{0,8}?(?:${WHO}|${AWARD})(?:\\s?(?:명단|이름|학생|발표|안내))?)${NOTE}[*_]*\\s*(은|는|[:：|\\-–—]|\\s|$)(.*)$`, 'u');
const AWARD_LEAD = new RegExp(`^(?:${AWARD}|대상|\\d등|\\d위)\\s*[:：-]?\\s*`, 'u');

/** 학교 · 반 · 묶음 이름의 끝 — 같은 토막에 다른 낱말이 있으면 그쪽을 이름으로 본다("신송중 이하은") */
const GROUP_END = /(?:초|중|고|대|반|부|팀|조|학년|센터|학교|학원|등|위|상)$/u;
const NOT_NAME = /(?:학년|과정|교실|센터|시간|수업|학교|학원|시험|평가|문제|안내|모집|신청|접수|마감|상담|특강|교재|요일|전원|모두|전체|누구나|이상|이하|미만|예정|입니다|습니다|합니다|주세요|으로|에게|까지|부터)$/u;
const ORDINARY = new Set('학생 원생 학부모 보호자 어머니 아버지 부모 가족 친구 형제 초등 중등 고등 초등부 중등부 고등부 재원생 신입생 신규 선착순 추후 별도 문의 전화 문자 이메일 메일 방문 온라인 현장 무료 유료 없음 미정 확인 공지 비고 학교 학년 점수 연락처 전화번호 명단 이름 성명 외 총 및'.split(' '));

/** 이름일 수 있는 낱말인가(한글 2~4자, 닫힌 목록 · 묶음 이름 · 안내말이 아님) */
const possible = (w: string): boolean => /^[가-힣]{2,4}$/u.test(w) && !ORDINARY.has(w) && !NOT_NAME.test(w) && NAME_LISTS.reason(w) === null;
/** 성 + 이름 두 글자(또는 복성) 꼴 */
const full = (w: string): boolean => possible(w) && !GROUP_END.test(w) && (looksName(w) || (w.length >= 3 && (NAME_LISTS.surnames2.some((s) => w.startsWith(s)) || (w.length === 3 && NAME_LISTS.surnames1.has(w[0])))));

/** 늘어놓은 줄 → 이름. listed: 이름을 적는 자리임이 틀림없음(머리 + 붙임표 · 쉼표로 이은 것) — 성이 없는 이름("하은")도 */
function namesIn(rest: string, listed: boolean): string[] {
  const segments = rest
    .replace(/[(（[][^)）\]]*[)）\]]/gu, ' ')
    .replace(/(?:입니다|이다|이에요|예요)?\s*[.!]*\s*$/u, '')
    .split(/[,，、·•/;；&+|]|\s및\s|\s외\s/u)
    .map((s) => s.replace(AWARD_LEAD, '').replace(/^[\s\d.)*_-]+|[\s*_]+$/gu, '').replace(/^\s*(?:외\s*)?\d+\s*명.*$/u, ''))
    .filter(Boolean);
  const many = segments.length > 1;
  const out = segments.flatMap((s) => {
    const words = s.replace(AWARD_LEAD, '').split(/\s+/u).filter(Boolean);
    // "이 하은"(성을 띄어 씀)
    if (words.length === 2 && words[0].length === 1 && NAME_LISTS.surnames1.has(words[0]) && /^[가-힣]{2}$/u.test(words[1])) return [words.join(' ')];
    if (words.length === 1) return full(words[0]) || (listed && possible(words[0]) && (!GROUP_END.test(words[0]) || looksLikeSurnamed(words[0], many))) ? words : [];
    const strong = words.filter(full);
    // 이름만 띄어 이은 줄이거나, 학교 · 학년과 함께 적은 토막
    return strong.length === words.length || words.every((w) => full(w) || GROUP_END.test(w) || /\d/u.test(w)) ? strong : [];
  });
  // 모두 묶음 끝 글자로 끝나면("이음중, 신송중") 학교를 늘어놓은 줄이다
  return out.some((w) => !GROUP_END.test(w)) ? out : [];
}
/** "이현중"처럼 묶음 끝 글자로 끝나는 이름: 여럿을 늘어놓은 자리의 성 + 두 글자만 */
const looksLikeSurnamed = (w: string, many: boolean): boolean => many && w.length === 3 && NAME_LISTS.surnames1.has(w[0]) && /[중고대위상]$/u.test(w) && !/(?:학교|중학|고등)/u.test(w);

const gridOf = (lines: readonly string[], s: TableSpan): string[][] => [lines[s.head], ...lines.slice(s.head + 2, s.end + 1)].map((l) => splitTableRow(l).map((c) => c.replace(/\*\*/g, '')));
/** 글 속 표들(줄 자리와 칸) */
function tablesOf(lines: readonly string[]): { span: TableSpan; sheet: PeopleSheet }[] {
  return tableSpans(lines).map((span) => ({ span, sheet: { name: '', grid: gridOf(lines, span) } }));
}
/** 고른 열 · 줄 · 칸에 적힌 이름 낱말 */
function peopleWords(grid: readonly (readonly string[])[], c: PeopleColumn): string[] {
  if (isContactHead(c.head)) return [];
  const out: string[] = [];
  for (const [i, k] of c.cells) {
    const cell = grid[i]?.[k] ?? '';
    const value = c.kind === 'cell' ? cell.replace(/^[\s\S]*?[:：]/u, '') : cell;
    out.push(...namesIn(value, c.sure || c.kind === 'cell'));
  }
  return out;
}

/** 물음 · 자동 검사에 보일 까닭 */
export const LIST_WHY = '참가자 · 명단처럼 이름을 늘어놓는 자리에 있는 말입니다.';

const key = (w: string) => w.replace(/\s+/gu, '');
const uniq = (xs: readonly string[]): string[] => [...new Map(xs.map((x) => [key(x), x])).values()];

/** 이 글에서 이름이 늘어선 자리의 낱말(처음 나온 차례, 같은 낱말은 한 번) */
export function listNames(text: string): string[] {
  const lines = text.normalize('NFC').split('\n');
  const tables = tablesOf(lines);
  const inTable = new Set(tables.flatMap(({ span }) => Array.from({ length: span.end - span.head + 1 }, (_, i) => span.head + i)));
  const at: { line: number; word: string }[] = [];
  for (const { span, sheet } of tables) for (const c of findPeople([sheet])) for (const word of peopleWords(sheet.grid, c)) at.push({ line: span.head, word });
  for (let i = 0; i < lines.length; i += 1) {
    if (inTable.has(i)) continue;
    const m = HEAD.exec(lines[i]);
    if (!m) continue;
    const rest = m[3].trim();
    if (rest) {
      const sep = /[:：|\-–—]/u.test(m[2]);
      const found = namesIn(rest, sep || /[,，、]/u.test(rest));
      const award = new RegExp(`(?:${AWARD})$`, 'u').test(m[1]);
      // 붙임표 없이 이은 줄("참가자는 …" · "참가자 …")은 성 + 이름 꼴이 둘 이상일 때만. 상 이름 뒤는 하나여도
      if (sep || (award ? found.some(full) : found.filter(full).length >= 2)) for (const word of found) at.push({ line: i, word });
      if (found.length) continue;
      if (!/^[:：]?$/u.test(rest)) continue;
    }
    // 머리 줄 아래에 줄마다 적은 이름
    for (let j = i + 1, gap = 0; j < lines.length && !inTable.has(j); j += 1) {
      const line = lines[j].replace(new RegExp(LEAD, 'u'), '');
      if (!line.trim()) {
        if ((gap += 1) > 1) break;
        continue;
      }
      if (line.length > 80 || HEAD.test(lines[j])) break;
      const found = namesIn(line, /[,，、]/u.test(line) || /^\s*[가-힣]{2,4}\s*$/u.test(line));
      if (!found.length) break;
      for (const word of found) at.push({ line: j, word });
    }
  }
  return uniq(at.sort((a, b) => a.line - b.line).map((x) => x.word));
}

/** 이름 뒤에 올 수 있는 말(두 글자 낱말이 다른 말의 앞부분과 겹치지 않게) */
const AFTER = '(?=$|[^가-힣]|(?:이|가|은|는|을|를|의|와|과|도|에게|께|님|군|양|씨|학생|입니다|이다|이가|이는|이를|이의|이도|이에게)(?:$|[^가-힣]))';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** 이 낱말이 글에 이름 자리로 있는가 · 있는 자리마다 바꾼다(긴 낱말부터, 글자 사이 빈칸 하나까지) */
const finder = (word: string): RegExp => new RegExp(`(?<![가-힣])${[...key(word)].map(escape).join(' ?')}${[...key(word)].length > 2 ? '' : AFTER}`, 'gu');
export const hasName = (text: string, word: string): boolean => finder(word).test(text);

/** 낱말들을 가린 꼴(김O현)로 바꾼다 */
export function hideNames(text: string, words: readonly string[], token: (w: string) => string = maskRosterName): { text: string; masked: number } {
  let masked = 0;
  let out = text;
  for (const w of uniq(words).sort((a, b) => key(b).length - key(a).length)) {
    out = out.replace(finder(w), () => {
      masked += 1;
      return token(key(w));
    });
  }
  return { text: out, masked };
}

// ── 문서 속 표의 사람 열(엑셀과 같은 확인 상자 — screens/make-from-input.ts peopleBox) ─────────

/** 문서 글 속 표에서 이름 · 연락처로 보이는 열. 시트 차례 = 표 차례 */
export function docPeople(text: string): { sheets: PeopleSheet[]; list: PeopleColumn[] } {
  const sheets = tablesOf(text.split('\n')).map((t, i) => ({ ...t.sheet, name: `표 ${i + 1}` }));
  return { sheets, list: findPeople(sheets).filter((c) => c.kind !== 'sheet') };
}

/** 고른 열의 이름 낱말(다른 줄에 또 있으면 묻는다) */
export const columnNames = (sheets: readonly PeopleSheet[], columns: readonly PeopleColumn[]): string[] => uniq(columns.flatMap((c) => peopleWords(sheets[c.sheet].grid, c)));

/** 고른 열을 뺀 문서 글. 표에서만 빼고(빈 열 · 빈 줄은 없앤다), 표 밖의 같은 이름은 이름 물음이 다룬다 */
export function applyDocPeople(text: string, drop: readonly PeopleColumn[]): string {
  if (!drop.length) return text;
  const lines = text.split('\n');
  const tables = tablesOf(lines);
  const cut = tables.map(({ sheet }, i) => dropPeople([sheet], drop.filter((c) => c.sheet === i).map((c) => ({ ...c, sheet: 0 }))).sheets[0].grid);
  for (let t = tables.length - 1; t >= 0; t -= 1) {
    if (!drop.some((c) => c.sheet === t)) continue;
    const { span, sheet } = tables[t];
    const width = Math.max(...sheet.grid.map((r) => r.length));
    const keep = Array.from({ length: width }, (_, k) => k).filter((k) => cut[t].some((r) => r[k]) || !sheet.grid.some((r) => r[k]));
    const rows = cut[t].filter((r, i) => r.some(Boolean) || !sheet.grid[i].some(Boolean));
    const line = (r: readonly string[]) => `| ${keep.map((k) => (r[k] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`;
    const made = keep.length && rows.length ? [line(rows[0]), `| ${keep.map(() => '---').join(' | ')} |`, ...rows.slice(1).map(line)] : [];
    lines.splice(span.head, span.end - span.head + 1, ...made);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 본문에 넣을 글의 표에서 연락처 열을 뺀다(메모에 붙여 넣은 표처럼 확인 상자를 거치지 않은 것까지) */
export function dropContacts(text: string): { text: string; dropped: number } {
  const { list } = docPeople(text);
  const contact = list.filter((c) => isContactHead(c.head));
  return { text: applyDocPeople(text, contact), dropped: contact.length };
}
