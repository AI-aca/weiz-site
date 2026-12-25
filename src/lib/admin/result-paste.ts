/**
 * 합격 실적 여러 건 붙여넣기 해석(관리자 화면 screens/results.ts, 글 자동화 9단계 ④).
 * 엑셀 · 한글 표에서 복사한 줄(칸은 탭, 줄은 줄바꿈)을 입력 값(EntryInput)으로 나누고 줄마다 문제를 적는다.
 * DOM 을 쓰지 않는 순수 함수라 node --test 로 바로 시험한다(src/lib/admin/__tests__/result-entries.test.ts).
 *
 * 칸 순서(PASTE_COLUMNS): 학년도 · 구분 · 합격 학교 · 세부 · 이름 · 출신 학교 · 학년 · 표시
 *   - 학년도: 2027 / "2019 이전" / 비움 · "없음"(연도 없음 — 영재교육원 · 경시대회만, 계획서 3절 정함)
 *   - 구분: 화면 이름(CATEGORY_INFO label · short)이나 코드. 띄어쓰기 · 가운뎃점은 무시한다
 *   - 출신 학교 칸이 "○○중3" 처럼 학년 숫자로 끝나고 학년 칸이 비었으면 학년으로 나눈다
 *   - 표시: '우'(우선선발) · '조'(조기합격)가 든 글자. 둘 다 가능
 * 첫 줄이 칸 이름(첫 칸 "학년도")이면 건너뛴다. 빈 줄은 건너뛴다. 실명은 문제 문구에 넣지 않는다.
 */
import { CATEGORY_INFO, RESULT_CATEGORIES, isResultCategory, type ResultCategory } from '../results.ts';
import { btrim, checkEntryInput, maskName, type EntryInput } from './result-entries.ts';

/** 붙여넣기 칸 순서(안내 · 미리보기 표 머리) */
export const PASTE_COLUMNS = ['학년도', '구분', '합격 학교', '세부', '이름', '출신 학교', '학년', '표시'] as const;

/** 한 번에 넣는 최대 줄 수(계획서 3절 정함) */
export const PASTE_MAX = 200;

/** 연도 없음은 이 구분만(계획서 3절: 새로 넣는 줄은 학년도 필수, 영재교육원 · 경시대회는 "없음" 가능) */
export const YEARLESS_CATEGORIES: readonly ResultCategory[] = ['gifted_center', 'contest'];
export const YEARLESS_TEXT = '연도 없음은 영재교육원 · 경시대회만 고를 수 있습니다.';

export interface PasteRow {
  /** 붙여 넣은 글의 줄 번호(1부터) */
  line: number;
  /** 나눈 칸 글자(미리보기용) */
  cells: string[];
  input: EntryInput;
  /** 문제(있으면 저장하지 않는다) */
  problems: string[];
}

const squash = (s: string): string => s.replace(/[\s·・.,]/g, '');

/** 구분 칸 글자 → 코드. 모르면 null */
export function parseCategory(cell: string): ResultCategory | null {
  const t = squash(cell);
  if (t === '') return null;
  if (isResultCategory(t)) return t;
  for (const code of RESULT_CATEGORIES) {
    const info = CATEGORY_INFO[code];
    if (squash(info.label) === t || squash(info.short) === t) return code;
  }
  return null;
}

export type YearCell = { ok: true; school_year: number | null; year_before: boolean } | { ok: false };

/** 학년도 칸: '2027' · '2027학년도' · '2019 이전' · ''/'없음'/'미기재' */
export function parseYear(cell: string): YearCell {
  const t = cell.replace(/\s/g, '');
  if (t === '' || t === '없음' || t === '미기재' || t === '-') return { ok: true, school_year: null, year_before: false };
  const m = /^(\d{4})(학년도)?(이전)?$/.exec(t);
  if (!m) return { ok: false };
  return { ok: true, school_year: Number(m[1]), year_before: m[3] === '이전' };
}

/** 학년 칸: '3' · '중3' · '3학년' → 3. 비면 null, 틀리면 NaN */
export function parseGrade(cell: string): number | null {
  const t = cell.replace(/\s/g, '');
  if (t === '') return null;
  const m = /^(?:초|중|고)?([1-6])(?:학년)?$/.exec(t);
  return m ? Number(m[1]) : Number.NaN;
}

/** 줄을 칸으로: 탭이 있으면 탭, 없으면 쉼표 */
function splitCells(line: string): string[] {
  const cells = line.includes('\t') ? line.split('\t') : line.split(',');
  return cells.map((c) => c.replace(/^"|"$/g, '').trim());
}

/**
 * 붙여 넣은 글 → 줄 목록. centerId 는 넣은 센터(보일 센터 = [centerId]), centerIds 는 실제 센터 목록(검사용).
 * 줄 수가 PASTE_MAX 를 넘으면 tooMany 에 전체 줄 수를 적고 rows 는 비운다.
 */
export function parsePaste(text: string, centerId: string, centerIds?: readonly string[]): { rows: PasteRow[]; tooMany: number | null } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const picked: { line: number; cells: string[] }[] = [];
  lines.forEach((raw, i) => {
    if (raw.trim() === '') return;
    const cells = splitCells(raw);
    if (picked.length === 0 && cells[0]?.replace(/\s/g, '') === '학년도') return;
    picked.push({ line: i + 1, cells });
  });
  if (picked.length > PASTE_MAX) return { rows: [], tooMany: picked.length };
  return { rows: picked.map(({ line, cells }) => toRow(line, cells, centerId, centerIds)), tooMany: null };
}

function toRow(line: number, cells: string[], centerId: string, centerIds?: readonly string[]): PasteRow {
  const [yearCell = '', catCell = '', inst = '', detail = '', name = '', originCell = '', gradeCell = '', markCell = ''] = cells;
  const problems: string[] = [];
  if (cells.length > PASTE_COLUMNS.length) problems.push(`칸이 ${cells.length}개입니다. ${PASTE_COLUMNS.length}칸까지만 넣으세요.`);
  const category = parseCategory(catCell);
  if (!category) problems.push('구분을 알 수 없습니다(영재학교 · 과학고 · 자사고·외고·국제고 · 영재교육원 · 경시대회).');
  const year = parseYear(yearCell);
  if (!year.ok) problems.push('학년도는 2027 · "2019 이전" · 비움(연도 없음) 가운데 하나로 적으세요.');
  let origin = originCell;
  let grade = parseGrade(gradeCell);
  if (grade === null) {
    const m = /^(.*\D)([1-6])$/.exec(originCell);
    if (m) {
      origin = m[1];
      grade = Number(m[2]);
    }
  }
  if (Number.isNaN(grade)) problems.push('학년은 1~6 숫자로 적으세요(예: 3, 중3).');
  const input: EntryInput = {
    center_id: centerId,
    center_ids: [centerId],
    category: (category ?? catCell) as ResultCategory,
    institution: inst,
    detail: detail === '' ? null : detail,
    school_year: year.ok ? year.school_year : null,
    year_before: year.ok ? year.year_before : false,
    student_name: name,
    origin_school: origin === '' ? null : origin,
    origin_grade: grade === null || Number.isNaN(grade) ? null : grade,
    is_priority: markCell.includes('우'),
    is_early: markCell.includes('조'),
    is_visible: false,
  };
  if (category && year.ok && year.school_year === null && !YEARLESS_CATEGORIES.includes(category)) problems.push(YEARLESS_TEXT);
  for (const p of checkEntryInput(input, centerIds)) {
    // 구분 · 학년 문제는 위에서 칸 글자 기준으로 이미 적었다
    if (!category && p === '구분을 고르세요.') continue;
    if (!problems.includes(p)) problems.push(p);
  }
  return { line, cells, input, problems };
}

/** 같은 줄 찾기 열쇠: 구분 · 합격 학교 · 학년도 · 가린 이름 · 출신 학교 · 학년(가린 이름이 같으면 같은 학생일 수 있음 — 경고만) */
export function entryKey(e: {
  category: string;
  institution: string;
  school_year?: number | null;
  year_before?: boolean;
  masked_name: string;
  origin_school?: string | null;
  origin_grade?: number | null;
}): string {
  return [e.category, btrim(e.institution), e.school_year ?? '', e.year_before ? '이전' : '', e.masked_name, btrim(e.origin_school ?? ''), e.origin_grade ?? ''].join('|');
}

/** 입력 값의 같은 줄 열쇠(저장 전, 가린 이름은 미리보기 규칙) */
export function inputKey(v: EntryInput): string {
  return entryKey({ ...v, masked_name: maskName(v.student_name) });
}
