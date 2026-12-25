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
import { knownNamesIn, plainName, spacedPattern } from './name-known.ts';
import { dropPeople, findPeople, isContactHead, looksName, type PeopleColumn, type PeopleSheet } from './sheet-people.ts';

const WHO = '참가자|참가학생|참석자|참여자|수상자|우수자|우수학생|합격자|입상자|신청자|수강생|응시자|장학생|선발자|발표자|대상자|대표학생|학생|원생|조원|팀원|명단|이름|성명';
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
const ORDINARY = new Set('학생 원생 학부모 보호자 어머니 아버지 부모 가족 친구 형제 초등 중등 고등 초등부 중등부 고등부 재원생 신입생 신규 선착순 추후 별도 문의 전화 문자 이메일 메일 방문 온라인 현장 무료 유료 없음 미정 확인 공지 비고 학교 학년 점수 연락처 전화번호 명단 이름 성명 외 총 및 준비물 필기구 실내화 간식 물통 도시락 교과서 공책 신청서 동의서 일정 장소 날짜 대상 일시 내용 주제'.split(' '));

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

/** 머리 줄을 괄호로 두른 꼴("<참가자>" · "[수상자]")은 괄호를 걷고, 머리만 적은 줄 끝의 "입니다"도 걷고 본다 */
const headLine = (line: string): string =>
  line
    .replace(/^(\s*)[<＜[［【〈《「『(（]\s*([가-힣A-Za-z0-9 ]{2,24}?)\s*[>＞\]］】〉》」』)）]/u, '$1$2 ')
    .replace(/(명단|참가자|수상자|우수자|발표자|대상자|합격자)\s*(?:입니다|이에요|예요)\s*[.!:：]*\s*$/u, '$1');
/** 머리 뒤에 붙은 수("수상자 명단 3명")는 머리로 본다 */
const HEAD_COUNT = /^[:：]?\s*(?:총\s*)?\d+\s*(?:명|인)?\s*[:：]?$/u;

const HONOR_END = /^(?:학생|어린이|군|양|님|원생|친구)$/u;
/** 명단 줄에서는 안내말로 끝나는 이름("김수업" · "정시간")도 성 + 두 글자면 이름으로 본다 */
const surnamed = (w: string): boolean => /^[가-힣]{3}$/u.test(w) && NAME_LISTS.surnames1.has(w[0]) && !ORDINARY.has(w) && !/(?:학년|학교|학원|센터|교실|과정)$/u.test(w);
/**
 * 명단 머리 아래의 한 줄 → 이름 · 건너뛸 줄(빈 묶음 이름 · 괄호 · 숫자만: "중등부" · "(가나다순)" · "2학년") · 끝(null).
 * 한 줄에 한 명씩 적은 꼴: "1. 이하은" · "이하은(가짜중 2)" · "가짜중 이하은" · "이하은 학생" · "이솔 2학년".
 */
function rosterLine(raw: string): string[] | null {
  const line = raw.replace(new RegExp(LEAD, 'u'), '').replace(/^\s*[①-⑳]\s*/u, '');
  if (line.length > 80) return null;
  if (/[,，、·•/;；]/u.test(line)) {
    const found = namesIn(line, true);
    return found.length ? found : null;
  }
  const words = line.replace(/[(（[][^)）\]]*[)）\]]/gu, ' ').replace(AWARD_LEAD, '').split(/[\s*_]+/u).filter((w) => w && !HONOR_END.test(w) && !/\d/u.test(w) && !/^[^가-힣A-Za-z]+$/u.test(w));
  if (!words.length) return [];
  if (words.length === 2 && words[0].length === 1 && NAME_LISTS.surnames1.has(words[0]) && /^[가-힣]{2}$/u.test(words[1])) return [words.join(' ')];
  if (/(?:다|요|세요|니다)[.!]?$/u.test(line.trim()) && words.length > 1) return null;
  if (words.length === 1) {
    const w = words[0];
    if (full(w) || (possible(w) && !GROUP_END.test(w)) || surnamed(w)) return [w];
    return GROUP_END.test(w) ? [] : null;
  }
  if (words.length > 5) return null;
  const strong = words.filter((w) => full(w) || (surnamed(w) && !GROUP_END.test(w)));
  if (strong.length) return strong;
  // "가짜중 이솔": 묶음 이름을 뺀 낱말이 하나면 그것
  const rest = words.filter((w) => !GROUP_END.test(w));
  if (rest.length) return rest.length === 1 && possible(rest[0]) ? rest : null;
  // "가짜중 이현중": 모두 묶음 끝 글자면 맨 끝의 성 + 두 글자
  const end = words[words.length - 1];
  return surnamed(end) ? [end] : [];
}
/** 머리 없이 순위로 늘어놓은 줄: "이하은 1등, 김서준 2등" · "금상: 이하은 은상: 정도윤". 둘 이상일 때만 */
function rankedNames(line: string): string[] {
  const after = [...line.matchAll(new RegExp(`(?<![가-힣])([가-힣]{2,4})\\s*(?:\\d{1,2}\\s?(?:등|위)|${AWARD}|대상)(?![가-힣])`, 'gu'))].map((m) => m[1]).filter(full);
  const before = [...line.matchAll(new RegExp(`(?:\\d{1,2}\\s?(?:등|위)|${AWARD}|대상)\\s*[:：-]?\\s*([가-힣]{2,4})(?![가-힣])`, 'gu'))].map((m) => m[1]).filter(full);
  const found = uniq([...before, ...after]);
  return found.length >= 2 ? found : [];
}

/** 이 글에서 이름이 늘어선 자리의 낱말(처음 나온 차례, 같은 낱말은 한 번) */
export function listNames(text: string): string[] {
  const lines = text.normalize('NFC').split('\n');
  const tables = tablesOf(lines);
  const inTable = new Set(tables.flatMap(({ span }) => Array.from({ length: span.end - span.head + 1 }, (_, i) => span.head + i)));
  const at: { line: number; word: string }[] = [];
  for (const { span, sheet } of tables) for (const c of findPeople([sheet])) for (const word of peopleWords(sheet.grid, c)) at.push({ line: span.head, word });
  for (let i = 0; i < lines.length; i += 1) {
    if (inTable.has(i)) continue;
    for (const word of rankedNames(lines[i])) at.push({ line: i, word });
    const m = HEAD.exec(headLine(lines[i]));
    if (!m) continue;
    const rest = m[3].trim();
    if (rest) {
      const sep = /[:：|\-–—]/u.test(m[2]);
      const found = namesIn(rest, sep || /[,，、]/u.test(rest));
      const award = new RegExp(`(?:${AWARD})$`, 'u').test(m[1]);
      // 붙임표 없이 이은 줄("참가자는 …" · "참가자 …")은 성 + 이름 꼴이 둘 이상일 때만. 상 이름 뒤는 하나여도
      if (sep || (award ? found.some(full) : found.filter(full).length >= 2)) for (const word of found) at.push({ line: i, word });
      if (found.length) continue;
      if (!/^[:：]?$/u.test(rest) && !HEAD_COUNT.test(rest)) continue;
    }
    // 머리 줄 아래에 줄마다 적은 이름. 한글 · 워드에서 읽은 글은 문단 사이마다 빈 줄이 하나씩 있다 — 빈 줄이 이어 두 번이면 끝
    for (let j = i + 1, gap = 0; j < lines.length && !inTable.has(j); j += 1) {
      if (!lines[j].trim()) {
        if ((gap += 1) > 1) break;
        continue;
      }
      gap = 0;
      // 다음 머리(머리 낱말 + 붙임표 · 머리만 적은 줄)에서 끝 — 그 줄은 바깥 고리가 다시 본다
      const next = HEAD.exec(headLine(lines[j]));
      if (next && (/[:：|\-–—]/u.test(next[2]) || !next[3].trim()) && !HONOR_END.test(lines[j].trim().split(/\s+/u).at(-1) ?? '')) break;
      const found = rosterLine(lines[j]);
      if (!found) break;
      for (const word of found) at.push({ line: j, word });
    }
  }
  return uniq(at.sort((a, b) => a.line - b.line).map((x) => x.word));
}

/** 이 낱말이 글에 들어 있는가(앞뒤에 무엇이 붙었든 — ./name-known.ts) */
export const hasName = (text: string, word: string): boolean => knownNamesIn(text, [word]).length > 0;

/** 이름으로 정해진 낱말을 가린 꼴(김O현)로 바꾼다: 앞뒤에 무엇이 붙었든 글자열이 들어 있으면 모두(긴 낱말부터), 띄어 쓴 꼴("이 하은")도 */
export function hideNames(text: string, words: readonly string[], token: (w: string) => string = maskRosterName): { text: string; masked: number } {
  let masked = 0;
  let out = text.normalize('NFC');
  for (const w of uniq(words).sort((a, b) => key(b).length - key(a).length)) {
    const hide = () => {
      masked += 1;
      return token(key(w));
    };
    out = out.replaceAll(plainName(w), hide).replace(spacedPattern(w), hide);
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
