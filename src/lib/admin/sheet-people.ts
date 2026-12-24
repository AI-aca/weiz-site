/**
 * 엑셀 · CSV 표에서 사람 칸(학생 이름 · 연락처) 빼기 — sheet-extract.ts 가 문단 · 표로 나누기 전에 시트 전체에 쓴다.
 *
 * 원칙: 화면이 "뺐습니다"라고 한 것은 보내는 글 어디에도 없어야 한다. 이름인지 확신이 없으면 보내지 않는다(PR 355 채점 −6 · −2).
 *  1. 이름 · 연락처 머리 칸을 만나면 그 열을 시트 끝까지 비운다. 빈 줄 · 되풀이 머리 · 두 줄 머리에서 멈추지 않고,
 *     그 열이 다른 뜻인 새 머리 줄(칸이 모두 머리 낱말)이 나올 때만 멈춘다.
 *  2. 세로 신청서(이름 | 값 / 과목 | 값)가 확실하면 그 줄만, 머리 줄인지 신청서인지 모르면 그 줄과 열을 모두 비운다.
 *  3. 머리 칸이 없거나 다른 말이어도 칸 모양이 이름인 열은 비운다.
 *  4. 뺀 이름이 다른 칸(다른 시트 포함)에 또 있으면 그 칸도 비운다.
 *
 * 화면 · DOM 에 기대지 않는 순수 함수. 시험: __tests__/sheet-extract.test.ts
 */

/** 괄호 안 덧말 · 빈칸 · 꾸밈 글자를 걷은 머리 칸 글자 */
const bare = (cell: string): string =>
  cell
    .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）/g, '')
    .replace(/[\s·*:：.※★#_-]/g, '')
    .toLowerCase();

const WHO = '학생|원생|아동|아이|자녀|수강생|회원|신청자|신청인|참가자|참석자|응시자|합격자|대상자|보호자|학부모|부모|모|부|엄마|아빠|어머니|아버지|형제|본인|가족';
const NAME = '이름|성명|성함|name';
const CONTACT = '연락처|연락번호|전화|전화번호|휴대폰|휴대폰번호|휴대전화|휴대전화번호|휴대번호|핸드폰|핸드폰번호|폰번호|폰|이메일|메일|메일주소|hp|tel|phone|mobile|email';
/** 사람이 아닌 것의 이름 · 연락처 */
const NOT_PERSON = /^(?:반|강좌|수업|과목|과정|교재|학교|센터|지점|학원|기관|행사|프로그램|시험|대회|영역|단원|파일|상품|문의|대표|안내|상담|접수|신청|예약|사무실|데스크)/;
/** 사람이 아닌 낱말로 시작해도 사람이 함께 적힌 머리("상담 학생 이름")는 사람 칸 */
const WHO_IN = /학생|원생|아동|아이|자녀|수강생|회원|신청자|참가자|보호자|학부모|부모|어머니|아버지/;
const WHO_ONLY = new RegExp(`^(?:${WHO})님?$`);
const WHO_HEAD = new RegExp(`^(?:${WHO})님?(?:명|의?(?:${NAME}|${CONTACT}))$`);
const NAME_HEAD = new RegExp(`(?:${NAME})$`);
const CONTACT_HEAD = new RegExp(`(?:${CONTACT})$`);
const PLAIN_CONTACT = new RegExp(`^(?:${CONTACT})$`);
const PRIVATE_HEAD = /^(?:주민등록번호|주민번호|생년월일|생일|카톡아이디|카카오톡아이디)$/;

const parts = (cell: string): string[] => cell.split(/[/,&+·\n]|및/).filter((x) => x.trim());
/** "학생" · "학생, 학부모"처럼 사람을 가리키는 낱말뿐인 칸 — 머리 칸일 수도, "대상"의 값일 수도 있다 */
const whoOnly = (cell: string): boolean => parts(cell).every((x) => WHO_ONLY.test(bare(x)));

/** 사람을 가리키는 머리 칸인가("반 이름" · "센터 연락처" · "강사"는 아니다). 이름/연락처처럼 묶어 적은 칸은 하나라도 사람이면 그렇다 */
export function isPersonHead(cell: string): boolean {
  if (!cell || cell.length > 40) return false;
  return parts(cell).some((part) => {
    const s = bare(part);
    if (!s || s.length > 14) return false;
    if (WHO_ONLY.test(s) || WHO_HEAD.test(s) || PRIVATE_HEAD.test(s)) return true;
    return (!NOT_PERSON.test(s) || WHO_IN.test(s)) && (NAME_HEAD.test(s) || CONTACT_HEAD.test(s));
  });
}

const LABELS =
  '번호|순번|연번|학번|no|학교|학교명|학년|반|반명|반이름|강좌|강좌명|과목|과목명|요일|시간|수업시간|시각|날짜|일시|일자|장소|대상|개강|개강일|종강|종강일|시작|시작일|종료|종료일|기간|정원|인원|비고|메모|내용|구분|센터|지점|강사|담임|담당|담당자|선생님|교재|준비물|수강료|교육비|금액|비용|등록일|신청일|접수일|상태|출석|결석|점수|등급|성적|레벨|과정|단계|주소|성별|나이|분류|제목|항목|안내|문의|신청|신청방법|접수|접수방법|혜택|희망과목|희망요일|희망시간|합계|평균|순위|결과|영역|교실|강의실|차시|회차|주차|주제|단원|진도|숙제|과제|특이사항|수업|수업명|수업일|프로그램|행사|행사명';
const LABEL = new RegExp(`^(?:${LABELS})$`);
const LABEL_END = new RegExp(`(?:${LABELS})$`);
/** 머리 낱말 그 자체(이름일 수 없는 칸) */
const isLabel = (cell: string): boolean => LABEL.test(cell.replace(/[\s·*:：.※★#_-]/g, '').toLowerCase());
/** 머리 칸으로 보이는가: 짧은 한글 낱말은 이름일 수 있어 정확히 맞을 때만, 긴 말은 머리 낱말로 끝나면 */
const labelLike = (cell: string): boolean => isLabel(cell) || LABEL.test(bare(cell).replace(/^필수|^선택/, '')) || (!/^[가-힣]{2,4}$/.test(cell.trim()) && cell.length <= 20 && LABEL_END.test(bare(cell)));

const SURNAME = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용';
const NAMEISH = new RegExp(`^[${SURNAME}][가-힣]{2}$`);
const NOT_NAME_END = /(?:반|부|요일|학년|과정|초|중|고|대|교실|센터|시간|수업|학교|학원|시험|평가|문제|안내|모집|신청|접수|마감|상담|특강|교재|비|료|층|관|실|동|구|시|회|차|식|날|일|용|형)$/;
/** 세 글자 이름 모양(성 + 두 글자). 반 이름 · 요일 같은 낱말 끝은 뺀다 */
export const looksName = (cell: string): boolean => {
  const s = cell.replace(/\s+/g, '');
  return NAMEISH.test(s) && !NOT_NAME_END.test(s) && !isLabel(s);
};
/** 전화 · 이메일 모양 */
const isContactValue = (cell: string): boolean => /@/.test(cell) || (/^[\d\s()+.~-]+$/.test(cell) && (cell.match(/\d/g)?.length ?? 0) >= 7);
/** 이름 머리 옆에 올 수 있는 값이 아니라 틀림없는 수(명 수 등) */
const isSmallCount = (cell: string): boolean => /^\d{1,3}\s?명?$/.test(cell.trim());
const STAFF_HEAD = /강사|담임|담당|선생|교사|원장|실장/;

export interface PeopleCut {
  /** 뺀 머리 칸 이름(화면 알림) */
  dropped: Set<string>;
  /** 뺀 이름(다른 칸에 남았는지 다시 본다) */
  names: Set<string>;
}
export const newCut = (): PeopleCut => ({ dropped: new Set(), names: new Set() });

const headText = (c: string) => c.replace(/\s+/g, ' ').trim().slice(0, 30);

/** 시트 하나의 격자(빈 줄은 빈 배열)에서 사람 칸을 비운 새 격자 */
export function cutPeople(grid: readonly (readonly string[])[], cut: PeopleCut): string[][] {
  const width = grid.reduce((m, r) => Math.max(m, r.length), 0);
  const src = grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  const out = src.map((r) => [...r]);
  const blank = (i: number, k: number) => {
    const c = src[i][k];
    if (!c) return;
    out[i][k] = '';
    if (looksName(c)) cut.names.add(c.replace(/\s+/g, ''));
  };
  /** i 줄 아래 같은 덩어리(빈 줄 전까지, 30줄까지)의 그 열 칸 */
  const below = (i: number, k: number): string[] => {
    const v: string[] = [];
    for (let x = i + 1; x < src.length && x <= i + 30 && src[x].some(Boolean); x++) if (src[x][k]) v.push(src[x][k]);
    return v;
  };
  const active = new Set<number>();

  src.forEach((r, i) => {
    const at = r.flatMap((c, k) => (c ? [k] : []));
    if (!at.length) return;
    const person = at.filter((k) => isPersonHead(r[k]));
    /** 이 줄의 칸이 모두 머리 낱말 · 사람 머리인가 */
    const allHeads = at.every((k) => person.includes(k) || labelLike(r[k]));
    // 다른 뜻의 새 머리 줄: 그 열은 여기서부터 다시 보낸다
    if (at.length >= 2 && allHeads) for (const k of [...active]) if (isLabel(r[k]) && !person.includes(k)) active.delete(k);

    const dropRow = new Set<number>();
    for (const k of person) {
      const head = r[k];
      const under = below(i, k);
      const right = at.find((x) => x > k);
      // "학생" 한 낱말은 값일 수도 있다("대상 | 학부모"): 머리 칸이 나란하거나 바로 아래가 이름일 때만
      if (whoOnly(head) && !(at.length >= 3 || person.length >= 2 || looksName(under[0] ?? ''))) continue;
      // 명 수를 적은 열("학생 | 학부모" 아래 12 · 30명)은 사람 칸이 아니다
      if (whoOnly(head) && under.length && under.every(isSmallCount)) continue;
      // "연락처 | 02-000-0000" 안내 줄(센터 번호): 둘레에 이름 칸이 없을 때만 둔다 — 휴대전화 · 이메일은 보내기 전 가리기가 따로 가린다
      if (PLAIN_CONTACT.test(bare(head)) && right !== undefined && at.length === 2 && isContactValue(r[right]) && !nearName(src, i)) continue;
      const labelsUnder = under.length > 0 && under.every((c) => isLabel(c) || isPersonHead(c));
      // 아래 칸이 모두 항목 이름이면 신청서: 그 줄만 비운다(열에는 이름이 없다)
      const headRow = !labelsUnder && (allHeads || under.filter(looksName).length * 2 > under.length);
      if (!headRow) for (const x of at) dropRow.add(x);
      if (!labelsUnder) {
        active.add(k);
        // 머리 칸이 빈 오른쪽 열은 합친 머리(이름 두 열)일 수 있다
        for (let x = k + 1; x < width && !r[x]; x++) active.add(x);
      }
      cut.dropped.add(headText(head));
    }
    for (const k of active) if (!isLabel(r[k])) blank(i, k);
    for (const k of dropRow) blank(i, k);
    // 한 칸에 "이름: 값"
    for (const k of at) {
      const m = /^([^:：]{1,20})[:：]\s*(\S[\s\S]*)$/.exec(out[i][k]);
      if (!m || !isPersonHead(m[1]) || (whoOnly(m[1]) && !looksName(m[2])) || (PLAIN_CONTACT.test(bare(m[1])) && isContactValue(m[2].trim()))) continue;
      cut.dropped.add(headText(m[1]));
      if (looksName(m[2])) cut.names.add(m[2].replace(/\s+/g, ''));
      out[i][k] = '';
    }
  });

  // 머리 칸으로 찾지 못한 열: 덩어리 안에서 서로 다른 이름 모양이 셋 이상이고 절반을 넘으면 이름 열로 본다
  for (let a = 0; a < out.length; ) {
    let b = a;
    while (b < out.length && src[b].some(Boolean)) b++;
    for (let k = 0; k < width && b > a; k++) {
      const cells = Array.from({ length: b - a }, (_, x) => ({ i: a + x, c: out[a + x][k] })).filter((x) => x.c);
      const body = cells.filter((x) => !labelLike(x.c));
      const named = body.filter((x) => looksName(x.c));
      if (new Set(named.map((x) => x.c)).size < 3 || named.length * 2 <= body.length) continue;
      const head = cells[0].i < named[0].i ? cells[0].c : '';
      if (STAFF_HEAD.test(head)) continue;
      cut.dropped.add(head ? headText(head) : NO_HEAD);
      for (const x of cells) if (!isLabel(x.c)) blank(x.i, k);
    }
    a = Math.max(b, a + 1);
  }
  return out;
}
/** 머리 칸 없이 이름 모양으로 뺀 열의 화면 이름 */
export const NO_HEAD = '이름으로 보이는 열';

/** 같은 덩어리(빈 줄 사이)에 이름 머리 칸이 있는가 */
function nearName(src: readonly (readonly string[])[], i: number): boolean {
  const has = (r: readonly string[]) => r.some((c) => isPersonHead(c) && !PLAIN_CONTACT.test(bare(c)) && !whoOnly(c));
  for (let x = i; x >= 0 && x > i - 50 && src[x].some(Boolean); x--) if (has(src[x])) return true;
  for (let x = i + 1; x < src.length && x < i + 50 && src[x].some(Boolean); x++) if (has(src[x])) return true;
  return false;
}

/** 뺀 이름이 이 글에 들어 있는가 */
export function hasCutName(text: string, cut: PeopleCut): boolean {
  if (!cut.names.size) return false;
  const s = text.replace(/\s+/g, '');
  for (let i = 0; i + 3 <= s.length; i++) if (cut.names.has(s.slice(i, i + 3))) return true;
  return false;
}
