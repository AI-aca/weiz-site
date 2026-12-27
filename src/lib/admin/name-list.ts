/**
 * 호칭 없이 적힌 이름 찾기 — 글의 "모양"으로만 본다(PR 380 채점: 한글 문서의 "참가자: 이름, 이름" 줄과 이름 열 표가 가려지지 않고 공개까지 갔다).
 * 호칭 · 조사로 찾는 규칙(../ai-guard.ts)은 넓히지 않는다. 여기서 보는 자리는 다섯뿐이다.
 *   1) 사람을 늘어놓는 머리(참가자 · 명단 · 수상자 · 우수자 · 금상 …) 뒤에 이어 적은 낱말   2) 그 머리 줄 바로 아래에 줄마다 적은 이름
 *   3) 표의 이름 열 · 칸(./sheet-people.ts findPeople — 엑셀에서 열을 고를 때와 같은 판정)
 *   4) 한 줄 · 한 칸에서 점수 · 등수 · 상 · 학교 · 학년 · 합격이 바로 따라오는 낱말(rowNames — "- 김가짜 98점", PR 427 채점)
 *   5) 머리가 합격자 · 수상자 · 명단 · 이름 · 학생 … 으로 끝나는 표의 그 칸(rowNames — "최종 합격자")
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

// ── 점수 · 학교 · 합격과 나란히 적은 이름, 합격자 · 명단 표의 칸(PR 427 채점) ─────────
// 이름 꼴을 끝없이 맞히지 않는다: 자리(바로 뒤에 오는 말 · 표 머리)로 고르고 사람에게 묻는다. 묶음 밖 꼴은 docs/08 "알려진 한계"

const SCHOOL = '(?:[가-힣]{1,8}(?:초등학교|중학교|고등학교|학교|초|중|고|대)|영재원|영재교육원)';
/** 이름 뒤에 오는 결과 말: 점수 · 등수 · 상 · 합격(조사가 붙어도) */
const RESULT = new RegExp(`^(?:\\d{1,3}(?:\\.\\d+)?(?:점|등급|등|위)|만점|수석|차석|${AWARD}|금메달|은메달|동메달|입선|수상|합격|최종합격|진학|입학|선발)(?:자|생)?(?:을|를|으로|로|에|이|은|입니다|했습니다|하였습니다|받음|함)?$`, 'u');
/** 학교 · 학년("가람중" · "중2" · "2학년") */
const PLACE = new RegExp(`^(?:${SCHOOL}\\d?(?:학년)?|(?:예비)?[초중고]\\d(?:학년)?|\\d학년)$`, 'u');
/** 학교 · 학년 · "대상"(상)은 흔한 말이라, 그 뒤가 줄 끝까지 이런 말뿐일 때만 본다 */
const REST = /^(?:\d+|대상|상|수상자?|반|\d+반)$/u;
const SCHOOL_ONLY = new RegExp(`^${SCHOOL}$`, 'u');
/** 이름과 결과 말 사이에 끼는 과목 · 시험 말("김가짜 수학 98점") */
const BETWEEN = /^(?:수학|과학|국어|영어|사회|역사|한국사|물리|화학|생물|생명|지구과학|통합과학|공통수학|내신|중간고사|기말고사|중간|기말|평균|총점|전교|전체|학년|반|학생|최종|모두|각각|\d반|\d학기|[가-힣A-Za-z]{0,10}(?:대회|경시|올림피아드|공모전|고사))$/u;
/** 결과 · 학교 말 앞에 오지만 이름이 아닌 낱말(과목 · 시험 · 시기 · 대상). 성으로 시작하는 세 글자와 이름 글자 두 개짜리만 적는다 */
const NOT_ROW = new Set(
  ('전과목 한국사 주관식 서술형 선택형 고난도 정답률 배점표 문제당 지필고 전국대 도대회 시대회 구대회 국제대 본대회 예선전 본선 예선 결선 전교 전체 최종 최초 최저 조기 수시 정시 추가 추합 우선 종합 상위 하위 상반기 하반기 이번 지난 올해 작년 ' +
    '재학생 재원생 준비생 졸업생 신입생 수험생 고학년 저학년 전학년 전학년반 성취도 이해도 정확도 난이도 만족도 기본점 가산점 감점 기준점 하한선 상한선 원점수 변환점 심화 기초 기본 실전 선행 정규 신규 모집 정원 대상 인원 현재 이후 이전 이내 남은 반드시 무조건 소수 ' +
    '수학 과학 국어 영어 사회 역사 기하 대수 확통 미적 물리 화학 생물 생명 지구 연산 도형 규칙 사고력 창의력 문해력 논술 탐구 실험 경시 내신 중간 기말 수행 지필 모의 단원 기출 유형 공통수학 통합과학 연속 전원 모두 각각 총점 평균 합계 만점 환산 석차 표준 최소 최대 ' +
    '우수 최우수 장려 특별 금상 은상 동상 금메달 은메달 동메달 대회 공모전 올림피 주제 주요 소개 안내 진단 정오표 반배치 성적표 추천 지원 지원자 응시 선발 배치 진학 입학 합격 수상 ' +
    // PR 428 채점: W-HUB 내신 우수자 명단 첫머리의 "- 기준: 90점 이상", 합격 · 진학 줄의 흔한 말
    '기준 만점자 인문계 이공계').split(' '),
);
/**
 * 뒤가 학년뿐일 때("- 유리수 중1")만 묻지 않는 주제 · 교재 낱말(PR 428 채점이 찾은 것). 꼴로는 "- 김가짜 중1"과 가를 수 없어 낱말로만 뺀다.
 * 점수 · 상 · 학교가 붙으면 그대로 묻는다. 이 목록은 늘리지 않는다 — 묶음 밖 낱말은 묻는 쪽을 남긴다(docs/08 "알려진 한계")
 */
const TOPIC = new Set('유리수 소인수 기하학 현미경 전자석 전기장 소금물 원운동 신소재 유전자 우주선 도형판 현대사 고대사 하이탑'.split(' '));
/** 같은 주제 말("조합론 고1"). 끝 글자로 빼지 않는다 — "김아론 중1"을 놓친다(PR 432 채점) */
const THEORY = /^(?:정수|조합|진화)론$/u;
const GRADE = /^(?:(?:예비)?[초중고]\d(?:학년)?|\d학년)$/u;
/** 점수 이름(가장 높은 · 낮은 점수). 끝 글자 "점"으로 빼지 않는다 — "김은점 98점"을 놓친다(PR 432 채점) */
const EDGE_SCORE = /^최[고저]점$/u;
const rowWord = (w: string): boolean => /^[가-힣]{2,4}$/u.test(w) && !EDGE_SCORE.test(w) && !NOT_ROW.has(w) && !BETWEEN.test(w);
/** 성 + 두 글자(복성 포함) */
const rowFull = (w: string): boolean => rowWord(w) && full(w);
/** 성이 없는 두 글자 이름("서율") · 두 글자 성명: 이름 글자로만 된 낱말 */
const rowGiven = (w: string): boolean => rowWord(w) && w.length === 2 && possible(w) && !GROUP_END.test(w) && NAME_LISTS.isNameShape(w);

/** 줄 · 칸 → 토막("김가짜(가람중)98점" → 김가짜 · 가람중 · 98점). 가린 글자(O · ○ · *)는 낱말에 남아 이름 꼴이 아니게 된다 */
const rowTokens = (s: string): string[] =>
  s
    .replace(/\*\*/gu, '')
    .replace(/(?<![가-힣])([가-힣]{2,4})(?=\d)/gu, (m) => (/^예비[초중고]$/u.test(m) ? m : `${m} `))
    .replace(/(\d)\s+(점|등급|등|위|학년)(?![가-힣])/gu, '$1$2')
    .replace(/([초중고])\s(\d)(?!\d|점)/gu, '$1$2')
    .split(/[\s,，、·•/;；:：|()（）[\]<>~→=]+|(?<=\s|^)[-–—]+(?=\s|$)/u)
    .filter(Boolean);

/** 토막들에서 결과 · 학교 말이 따라오는(또는 결과 말 바로 뒤의 성 + 이름) 낱말 */
function resultNames(tokens: readonly string[], place: boolean): string[] {
  const out: string[] = [];
  const tail = (k: number): boolean => k < tokens.length && tokens.slice(k).every((w) => PLACE.test(w) || RESULT.test(w) || BETWEEN.test(w) || REST.test(w)) && tokens.slice(k).some((w) => !/^\d+$/u.test(w));
  const joined = tokens.map((w, i) => (w.length === 1 && NAME_LISTS.surnames1.has(w) && rowGiven(tokens[i + 1] ?? '') ? `${w} ${tokens[i + 1]}` : null));
  for (let i = 0; i < tokens.length; i += 1) {
    const spaced = joined[i];
    const w = spaced ? spaced.replace(' ', '') : tokens[i];
    let k = i + (spaced ? 2 : 1);
    const isFull = rowFull(w);
    if (!isFull && !(!spaced && rowGiven(w))) continue;
    if ((TOPIC.has(w) || THEORY.test(w)) && k < tokens.length && tokens.slice(k).every((x) => GRADE.test(x))) continue;
    if (isFull) for (let n = 0; n < 2 && BETWEEN.test(tokens[k] ?? ''); n += 1) k += 1;
    const next = tokens[k] ?? '';
    const prev = tokens[i - 1] ?? '';
    // "김가짜 98": 점 없이 적은 점수(50~100)는 줄 끝일 때만
    const bareScore = isFull && place && k === tokens.length - 1 && /^\d{2,3}(?:\.\d+)?$/u.test(next) && Number(next) >= 50 && Number(next) <= 100;
    // "가람중 2학년 김가짜": 학교로 시작해 이름으로 끝나는 줄
    const afterSchool = isFull && place && k === tokens.length && i > 0 && SCHOOL_ONLY.test(tokens[0]) && tokens.slice(1, i).every((x) => PLACE.test(x) || REST.test(x));
    if (RESULT.test(next) || bareScore || afterSchool || (isFull && (place || next === '대상') && tail(k)) || (isFull && i === 1 && RESULT.test(prev) && tokens.length === (spaced ? 3 : 2))) {
      // "김가짜, 이가짜 합격": 바로 앞에 이어 적은 성 + 이름 꼴도 같이
      let from = i;
      while (from > 0 && rowFull(tokens[from - 1])) from -= 1;
      out.push(...tokens.slice(from, i), spaced ?? w);
      if (spaced) i += 1;
    }
  }
  return out;
}

/** 사람 이름이 들어가는 표 머리: 끝이 합격자 · 수상자 · 명단 · 이름 · 학생 …("최종 합격자" · "학생 현황" · "우수 학생들"). "학생 수" · "학생 준비물"은 아니다 */
const PEOPLE_HEAD = /(?:(?:합격|입상|수상|우수|당첨|선정|선발|참석|참가|참여|신청|응시|발표|장학|만점|진학)(?:자|생)|학생|원생|재원생|졸업생|어린이|명단|이름|성명|성함)(?:들|님)?(?:현황|명단|목록|소개|이름|성명)?$/u;
/** 물건 · 반의 이름 */
const THING_NAME = /^(?:반|강좌|수업|과목|과정|교재|학교|센터|지점|학원|기관|행사|프로그램|시험|대회|영역|단원|파일|상품|교구|물품|책|도서|실험|주제|활동|강사|선생님|담당|담임)/u;
const headKey = (c: string): string => c.replace(/\([^)]*\)|\[[^\]]*\]/gu, '').replace(/[^가-힣A-Za-z/·,+]/gu, '');
const peopleHead = (c: string): boolean => c.length <= 40 && headKey(c).split(/[/·,+]/u).some((x) => PEOPLE_HEAD.test(x) && !(THING_NAME.test(x) && !/학생|원생|어린이/u.test(x)));
/** 그 머리 아래 칸의 이름: 괄호 안을 걷고 이름을 적은 자리로 본다(성 없는 이름도). "중등 심화반" · "재학생" 같은 대상 말은 아니다 */
const cellNames = (cell: string): string[] => {
  const found = namesIn(cell.replace(/\*\*/gu, ''), true).filter((w) => rowFull(w) || (rowWord(w.replace(/\s/gu, '')) && !/(?:생|반|원|부|년)$/u.test(w)));
  // "서율 / 가람중": 이름과 나란히 적은 학교는 뺀다
  const plain = found.filter((w) => !GROUP_END.test(w));
  return plain.length ? plain : found;
};

const STAFF = /강사|담임|담당|선생|교사/u;
const ITEM = new RegExp(LEAD, 'u');
/** 문장으로 끝나는 줄(목록 표시가 없으면 줄 전체가 이름 · 결과인 짧은 줄만 본다) */
const SENTENCE = /(?:다|요|죠|까)[.!?…]*\s*$/u;

/** 점수 · 학교 · 합격과 나란히 적은 낱말, 합격자 · 명단 표의 그 칸 낱말(줄 번호와 함께) */
function rowNamesAt(lines: readonly string[]): { line: number; word: string }[] {
  const at: { line: number; word: string }[] = [];
  const grid = new Map<number, { cells: string[]; head: string[] }>();
  for (const s of tableSpans(lines)) {
    const head = splitTableRow(lines[s.head]);
    for (let i = s.head; i <= s.end; i += 1) grid.set(i, { cells: i === s.head + 1 ? [] : splitTableRow(lines[i]), head: i === s.head ? [] : head });
  }
  // 나눔 줄이 빠져 표가 되지 않은 | 줄: 이어진 첫 줄을 머리로 본다
  for (let i = 0; i < lines.length; i += 1) {
    if (grid.has(i) || !lines[i].trim().startsWith('|')) continue;
    const above = lines[i - 1]?.trim().startsWith('|') ? grid.get(i - 1) : undefined;
    grid.set(i, { cells: splitTableRow(lines[i]), head: above ? (above.head.length ? above.head : above.cells) : [] });
  }
  lines.forEach((line, i) => {
    const push = (xs: readonly string[]) => xs.forEach((word) => at.push({ line: i, word }));
    const row = grid.get(i);
    if (row) {
      row.cells.forEach((cell, k) => {
        const head = row.head[k] ?? '';
        if (peopleHead(head)) push(cellNames(cell));
        else if (!STAFF.test(head)) push(resultNames(rowTokens(cell), true));
      });
      // 칸을 넘어 이은 줄("김가짜 | 98점"). 강사 칸은 뺀다
      push(resultNames(row.cells.filter((_, k) => !STAFF.test(row.head[k] ?? '')).flatMap(rowTokens), false));
      return;
    }
    const item = line.replace(ITEM, '').replace(/^\s*[①-⑳]\s*/u, '');
    const listed = item !== line.trimStart();
    if (!item.trim() || item.length > 80 || (!listed && (item.length > 40 || SENTENCE.test(item)))) return;
    push(resultNames(rowTokens(item), true));
  });
  return at;
}
/** 점수 · 학교 · 합격과 나란히 적은 낱말, 합격자 · 명단 표의 그 칸 낱말. listNames 에 들어 있고, 내신 우수자 본문(name-check.ts)은 이것만 따로 부른다 */
export const rowNames = (text: string): string[] => uniq(rowNamesAt(text.normalize('NFC').split('\n')).map((x) => x.word));

/** 이 글에서 이름이 늘어선 자리의 낱말(처음 나온 차례, 같은 낱말은 한 번) */
export function listNames(text: string): string[] {
  const lines = text.normalize('NFC').split('\n');
  const tables = tablesOf(lines);
  const inTable = new Set(tables.flatMap(({ span }) => Array.from({ length: span.end - span.head + 1 }, (_, i) => span.head + i)));
  const at: { line: number; word: string }[] = rowNamesAt(lines);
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
