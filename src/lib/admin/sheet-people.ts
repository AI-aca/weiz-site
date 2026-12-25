/**
 * 엑셀 · CSV 표에서 사람 칸(학생 이름 · 연락처)으로 보이는 열 "고르기" — 빼는 것은 사용자가 화면에서 체크해 확정한 열만이다
 * (총괄 결정 2026-12-24, PR 355 재채점: 이름 꼴을 짐작해 저절로 빼는 규칙은 늘릴수록 안내 글 · 일시 · 준비물까지 사라졌다).
 *
 *  - findPeople: 후보를 고른다. 머리 말이 분명한 열(이름 · 성명 · 학생 · 연락처 …)은 sure(미리 체크), 칸 모양만 이름 같거나 애매하면 sure = false(확인해 주세요).
 *    후보는 칸 자리의 묶음이라, 후보에 든 칸 말고는 아무것도 빠지지 않는다. 명단 아래 안내 글 · 새 표 · 항목표는 그 열에 넣지 않는다.
 *  - dropPeople: 고른 후보의 칸만 비운다. 뺀 이름이 다른 칸에 또 있으면 그 이름만 ○○○로 가리고 몇 곳인지 돌려준다(칸은 남는다).
 *  - 묶음은 넷: 열(col) · 세로 신청서의 줄(row, "이름 | 값") · 한 칸 안의 "이름: 값"(cell) · 시트 이름(sheet).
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
const NOT_PERSON = /^(?:반|교구|물품|강좌|수업|과목|과정|교재|학교|센터|지점|학원|기관|행사|프로그램|시험|대회|영역|단원|파일|상품|문의|대표|안내|상담|접수|신청|예약|사무실|데스크)/;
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
  '번호|순번|연번|학번|no|학교|학교명|학년|반|반명|반이름|강좌|강좌명|과목|과목명|요일|시간|수업시간|시각|날짜|일시|일자|장소|대상|개강|개강일|종강|종강일|시작|시작일|종료|종료일|기간|정원|인원|비고|메모|내용|구분|센터|지점|강사|담임|담당|담당자|선생님|교재|준비물|수강료|교육비|금액|비용|등록일|신청일|접수일|상태|출석|결석|점수|등급|성적|레벨|과정|단계|주소|성별|나이|분류|제목|항목|안내|문의|신청|신청방법|접수|접수방법|혜택|명단|희망과목|희망요일|희망시간|합계|평균|순위|결과|영역|교실|강의실|차시|회차|주차|주제|단원|진도|숙제|과제|특이사항|수업|수업명|수업일|프로그램|행사|행사명';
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
const isSmallCount = (cell: string): boolean => /^\d{1,3}\s?명?$/.test(cell.trim());
const STAFF_HEAD = /강사|담임|담당|선생|교사/;
/** 성으로 시작하는 두 ~ 네 글자(김솔 · 남궁가온) — 이름 머리 아래에서만 쓴다 */
const nameish = (word: string): boolean => new RegExp(`^[${SURNAME}][가-힣]{1,3}$`).test(word) && !NOT_NAME_END.test(word) && !isLabel(word);
/** 한 칸에 적은 낱말들("박다솜(초5), 최도담" → 둘) */
const words = (cell: string): string[] =>
  cell
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .split(/[\s,·、/;&+]+/)
    .filter(Boolean);
/** 한 칸에 이름을 여럿 적었는가 */
const manyNames = (cell: string): boolean => {
  const w = words(cell);
  const n = w.filter(looksName).length;
  return n >= 2 && n * 2 > w.length;
};
const anyName = (cell: string): boolean => nameish(cell.replace(/\s+/g, '')) || words(cell).some(nameish);
/** 전화 · 이메일이 들었는가(날짜는 아니다). mobile: 휴대전화 · 이메일 — 센터 대표번호가 아닌 것 */
const mobile = (cell: string): boolean => /@|01\d[\s.)-]*\d{3,4}[\s.-]*\d{4}|(?<!\d)10\d{8}(?!\d)/.test(cell);
const contactish = (cell: string): boolean => mobile(cell) || /(?<!\d)0\d{1,3}[\s.)-]*\d{3,4}[\s.-]*\d{4}/.test(cell);
const weakContact = (cell: string): boolean => PLAIN_CONTACT.test(bare(cell));
/** 연락처 머리인가("연락처" · "학부모 전화"). 이름과 묶어 적은 머리("이름/연락처")는 아니다 */
export const isContactHead = (cell: string): boolean => parts(cell).length > 0 && parts(cell).every((x) => CONTACT_HEAD.test(bare(x)) && !NAME_HEAD.test(bare(x)));
/** 이름 머리가 틀림없는가("교구 이름" · "겨울 이름"은 값까지 보고 정한다) */
const surelyPerson = (cell: string): boolean =>
  parts(cell).some((x) => {
    const s = bare(x);
    return WHO_ONLY.test(s) || WHO_HEAD.test(s) || PRIVATE_HEAD.test(s) || WHO_IN.test(s) || new RegExp(`^(?:필수|선택)?(?:${NAME})$`).test(s) || CONTACT_HEAD.test(s);
  });
/** 물건 · 장소 · 과목 이름이나 안내 글이 들어가는 머리 — 아래 칸이 이름 꼴이어도 묻지 않는 것은 이것과 강사 머리뿐이다. 그 밖의 항목 낱말(결석 · 수업 · 시간 …)은 묻는다 */
const THING_HEAD = /(?:학교|학교명|반|반명|반이름|강좌|강좌명|과목|과목명|요일|수업명|장소|센터|지점|교재|준비물|과정|단계|레벨|주소|영역|교실|강의실|주제|단원|진도|프로그램|행사|행사명|안내|문의|신청방법|접수방법|혜택)$/;
/** 강사 머리("담당"). "담당 학생"처럼 사람이 함께 적혔으면 아니다 */
const staffHead = (cell: string): boolean => STAFF_HEAD.test(cell) && !WHO_IN.test(cell);
const thingHead = (cell: string): boolean => staffHead(cell) || (labelLike(cell) && THING_HEAD.test(bare(cell)));

export interface PeopleColumn {
  id: string;
  /** 시트 차례(0부터) */
  sheet: number;
  kind: 'col' | 'row' | 'cell' | 'sheet';
  /** 머리 칸 글자('' = 머리 칸 없음) */
  head: string;
  /** 첫 값 세 개까지(화면에서 보고 정한다) */
  samples: string[];
  /** 빠질 칸 수(머리 칸은 세지 않음) */
  count: number;
  /** 머리 말이 분명함 — 미리 체크 */
  sure: boolean;
  /** 비울 칸 [줄, 열] */
  cells: [number, number][];
}
export interface PeopleSheet {
  name: string;
  /** 줄마다 칸(빈 줄은 빈 배열) */
  grid: string[][];
}

const headText = (c: string) => c.replace(/\s+/g, ' ').trim().slice(0, 30);
/** 한 칸 안의 "이름: 값" — 다음 항목("과목: …") · 줄바꿈 앞까지가 값 */
const INLINE = /(^|[\n,/])(\s*)([^:：\n,/]{1,20})([:：]\s*)([^\n]*?)(?=\s*[,/]\s*[^:：\n,/]{1,12}[:：]|\n|$)/g;
/** 학생이 함께 적힌 말("담당 학생")과 그 값의 이름 */
const whoName = (key: string, value: string): boolean => WHO_IN.test(key) && words(value).some(looksName);
const inlinePerson = (key: string, value: string): boolean => Boolean(value.trim()) && (isPersonHead(key) ? (whoOnly(key) ? anyName(value) : !weakContact(key)) : whoName(key, value));

/** 시트들에서 사람 칸으로 보이는 후보를 고른다(아무것도 빼지 않는다) */
export function findPeople(sheets: readonly PeopleSheet[]): PeopleColumn[] {
  return sheets.flatMap((s, i) => {
    const found = sheetPeople(s.grid, i);
    if (sheets.length > 1 && looksName(s.name)) found.push({ id: `${i}:sheet:`, sheet: i, kind: 'sheet', head: '', samples: [s.name], count: 1, sure: false, cells: [] });
    return found;
  });
}

function sheetPeople(grid: readonly (readonly string[])[], sheet: number): PeopleColumn[] {
  const width = grid.reduce((m, r) => Math.max(m, r.length), 0);
  const src = grid.map((r) => Array.from({ length: width }, (_, k) => r[k] ?? ''));
  const found = new Map<string, PeopleColumn>();
  const taken = new Set<number>();
  const values = new Map<string, Set<string>>();
  const add = (kind: PeopleColumn['kind'], head: string, sure: boolean, i: number, k: number, isHead = false): void => {
    const at = i * width + k;
    if (taken.has(at) || !src[i][k]) return;
    taken.add(at);
    const id = `${sheet}:${kind}:${headText(head)}`;
    let c = found.get(id);
    if (!c) {
      c = { id, sheet, kind, head: headText(head), samples: [], count: 0, sure, cells: [] };
      found.set(id, c);
      values.set(id, new Set());
    }
    c.sure ||= sure;
    c.cells.push([i, k]);
    if (isHead) return;
    c.count++;
    const v = src[i][k].replace(/\s+/g, ' ').slice(0, 24);
    if (c.samples.length < 3 && !values.get(id)?.has(v)) {
      values.get(id)?.add(v);
      c.samples.push(v);
    }
  };
  const isHead = (c: string) => isPersonHead(c) || labelLike(c);
  /** 칸 하나뿐인 안내 글 · 묶음 제목 줄("실내화를 가져오세요" · "심화반") — 열에 넣지 않는다 */
  const isNote = (r: readonly string[]): boolean => {
    const only = r.filter(Boolean);
    if (only.length !== 1 || isPersonHead(only[0]) || looksName(only[0]) || manyNames(only[0])) return false;
    const c = only[0].trim();
    return labelLike(c) || NOT_NAME_END.test(c) || /[※.!?]/.test(c) || c.length >= 8 || (/\s/.test(c) && c.length >= 6);
  };

  /** 지금 이어지는 사람 열(열 → 머리) */
  const active = new Map<number, { head: string; sure: boolean; contact: boolean }>();

  for (let a = 0; a < src.length; ) {
    if (!src[a].some(Boolean)) {
      a++;
      continue;
    }
    let b = a;
    while (b < src.length && src[b].some(Boolean)) b++;
    block(a, b);
    a = b;
  }

  function block(a: number, b: number): void {
    const rows = Array.from({ length: b - a }, (_, x) => a + x).filter((i) => !isNote(src[i]));
    const filled = (i: number) => src[i].flatMap((c, k) => (c ? [k] : []));
    const headRow = (i: number) => filled(i).every((k) => isHead(src[i][k]));
    const nearName = rows.some((i) => src[i].some((c) => isPersonHead(c) && !weakContact(c) && !whoOnly(c)));
    /** i 줄 아래 그 열의 값(다음 머리 줄 전까지) */
    const below = (i: number, k: number): string[] => {
      const v: string[] = [];
      for (const x of rows) {
        if (x <= i) continue;
        if (v.length && filled(x).length > 1 && headRow(x)) break;
        if (src[x][k] && !(headRow(x) && filled(x).length > 1)) v.push(src[x][k]);
      }
      return v;
    };

    // 항목표 · 세로 신청서("접수방법 | 전화", "이름 | 값"): 첫 칸이 거의 다 서로 다른 항목 이름
    const firsts = rows.map((i) => src[i][filled(i)[0]]);
    const top = rows[0];
    const roster = top !== undefined && filled(top).length > 1 && filled(top).some((k) => isPersonHead(src[top][k]) && (headRow(top) || !(weakContact(src[top][k]) || whoOnly(src[top][k]))) && below(top, k).some(weakContact(src[top][k]) ? contactish : anyName));
    const keyed = !roster && rows.length >= 2 && new Set(firsts.filter(isHead).map(bare)).size >= rows.length * 0.6 && rows.filter((i) => filled(i).length >= 2).length * 2 > rows.length;
    /** 항목 | 값 | 항목 | 값 줄 */
    const pairs = (i: number) => {
      const at = filled(i);
      for (let j = 0; j < at.length; ) {
        const key = src[i][at[j]];
        const next = at[j + 1] === undefined ? '' : src[i][at[j + 1]];
        if (!isHead(key) || !next) j++;
        else if (!isPersonHead(key)) {
          // "접수방법 | 전화": 전화는 값이다. "학교 | (빈칸) | 연락처 | 010…"이면 연락처가 다음 항목
          const value = isPersonHead(next) && (at[j + 2] === undefined || isHead(src[i][at[j + 2]]));
          j += isHead(next) && !value ? 1 : 2;
        } else {
          const vals: number[] = [];
          for (j++; j < at.length && !isHead(src[i][at[j]]); j++) vals.push(at[j]);
          const names = vals.filter((k) => anyName(src[i][k])).length;
          if (!vals.length || (whoOnly(key) && !names) || (weakContact(key) && !nearName)) continue;
          add('row', key, surelyPerson(key) && (!whoOnly(key) || names * 2 > vals.length), i, at[at.indexOf(vals[0]) - 1], true);
          for (const k of vals) add('row', key, false, i, k);
        }
      }
    };
    if (keyed) for (const i of rows) pairs(i);
    else {
      // 빈 줄 뒤에 머리 줄 없이 이어지는가: 그 열의 칸이 거의 이름(번호)이면 같은 열, 하나도 아니면 다른 표, 섞였으면 따로 묻는다
      if (top !== undefined && !(headRow(top) && filled(top).length > 1)) {
        for (const [k, c] of [...active]) {
          // 첫 줄에 항목 이름이 있고 그 열 칸이 이름(번호)이 아니면 머리 줄이 있는 새 표다("결석 | 최도담"은 명단이 이어진 것)
          const same = c.contact ? contactish(src[top][k]) : anyName(src[top][k]);
          if (isLabel(src[top][k]) || (!same && filled(top).some((x) => isLabel(src[top][x])))) {
            active.delete(k);
            continue;
          }
          const v = rows.map((i) => src[i][k]).filter((x) => x && !isLabel(x));
          const like = v.filter(c.contact ? contactish : (x) => anyName(x)).length;
          if (!v.length || like * 2 > v.length) continue;
          active.delete(k);
          if (like) for (const i of rows) if (!isLabel(src[i][k])) add('col', `${c.head}(아래에 이어진 칸)`, false, i, k);
        }
      }
      let headBefore = false;
      for (const i of rows) {
        const r = src[i];
        const at = filled(i);
        const allHeads = headRow(i) && (at.length > 1 || below(i, at[0]).length > 0 || rows.length === 1);
        // 명단에 바로 붙은 "장소 | 3층" 한 줄("결석 | 최도담"처럼 이름 열에 이름이 있으면 명단의 줄이다)
        const member = active.has(at[1]) && anyName(r[at[1]]) && !staffHead(r[at[0]]);
        if (!allHeads && at.length === 2 && isLabel(r[at[0]]) && !isPersonHead(r[at[0]]) && !member) {
          pairs(i);
          continue;
        }
        // "접수방법 | 전화" · "대상 | 학부모" 한 줄: 아래 칸이 번호 · 이름이 아니면 머리가 아니라 값이다
        const second = at.length === 2 ? r[at[1]] : '';
        if (isPersonHead(second) && isLabel(r[at[0]]) && !isPersonHead(r[at[0]]) && (weakContact(second) || whoOnly(second)) && !below(i, at[1]).some(weakContact(second) ? contactish : (x) => anyName(x) || isSmallCount(x))) continue;
        // 다른 뜻의 새 머리 줄이면 그 열은 여기서 끝난다(두 줄 머리의 둘째 줄은 빈 칸이어도 이어진다)
        if (allHeads && at.length > 1) for (const k of [...active.keys()]) if (r[k] ? !isPersonHead(r[k]) : !headBefore) active.delete(k);
        for (const k of at) {
          const c = r[k];
          if (!isPersonHead(c) || taken.has(i * width + k)) continue;
          const under = below(i, k);
          const right = at.filter((x) => x > k && !isHead(r[x]));
          const who = whoOnly(c);
          const weak = weakContact(c);
          const named = under.filter(anyName).length;
          const numbers = under.filter(contactish).length;
          if (allHeads) {
            if (under.length && under.every(isHead)) continue;
            if (who && under.length && under.every(isSmallCount)) continue;
            // 두 칸 줄 "접수방법 | 전화" · "대상 | 학부모": 아래 칸이 번호 · 이름일 때만 머리
            const lone = at.length === 2 && !at.some((x) => x !== k && isPersonHead(r[x]));
            // 표 가운데 "전화 | 이메일" 줄도 값이다(신청 방법)
            if (weak && !numbers && i !== rows[0] && !headBefore && at.every((x) => !isPersonHead(r[x]) || weakContact(r[x]))) continue;
            if (lone && ((weak && !numbers) || (who && under.length > 0 && !named) || ((weak || who) && !under.length))) continue;
          } else {
            // 머리 줄이 아닌 줄: 오른쪽이 이름 · 번호이거나 아래가 항목 이름이면 그 줄만, 아니면 아래로 이어지는 열
            const rowLike = right.length > 0 && (right.some((x) => (weak ? contactish(r[x]) : anyName(r[x]))) || (!weak && !who && (!under.length || isHead(under[0]))));
            if (rowLike && !(named * 2 > under.length)) {
              if (weak && !nearName) continue;
              const stop = at.find((x) => x > k && isHead(r[x])) ?? width;
              const vals = right.filter((x) => x < stop);
              if (!vals.length) continue;
              add('row', c, surelyPerson(c), i, k, true);
              for (const x of vals) add('row', c, false, i, x);
              continue;
            }
            // "비고" 칸에 적은 "학부모" 한 낱말은 머리가 아니다 — 표 맨 윗줄이거나 아래가 세 글자 이름일 때만
            const strict = who && i !== rows[0] && !under.some((x) => looksName(x) || manyNames(x));
            if ((weak && !numbers) || (who && !named) || strict || !under.length) continue;
          }
          const sure = weak ? nearName || under.some(mobile) || !numbers : who ? !under.length || named * 2 > under.length : surelyPerson(c) || named * 2 > under.length;
          active.set(k, { head: c, sure, contact: weak });
          add('col', c, sure, i, k, true);
          // 머리 칸이 빈 오른쪽 열이 이름이면 합친 머리(두 열)
          for (let x = k + 1; x < width && !r[x] && !weak; x++) {
            const v = below(i, x);
            if (v.length && v.filter(anyName).length * 2 > v.length) active.set(x, { head: c, sure, contact: false });
          }
        }
        for (const [k, c] of active) if (r[k] && (isPersonHead(r[k]) || !isLabel(r[k]))) add('col', c.head, c.sure, i, k, isPersonHead(r[k]) && allHeads);
        headBefore = allHeads;
      }
    }

    // 머리 말로 찾지 못한 이름 모양 열 · 줄: 미리 체크하지 않고 묻기만 한다
    const free = (i: number, k: number) => Boolean(src[i][k]) && !taken.has(i * width + k);
    /** 왼쪽이 항목 이름인 값("강사 | 김하늘" · "준비물 | 색종이, 고무줄") */
    const labelled = (i: number, k: number) => {
      const left = filled(i).filter((x) => x < k).at(-1);
      return left !== undefined && (keyed || filled(i).length === 2) && thingHead(src[i][left]) && !headRow(i) && isLabel(src[i][left]) && !WHO_IN.test(src[i][k]);
    };
    // "담당 학생 | 박다솜" 한 줄
    for (const i of rows) {
      const at = filled(i);
      at.slice(1).forEach((k, j) => {
        const key = src[i][at[j]];
        if (!free(i, at[j]) || !free(i, k) || key.length > 14 || !whoName(key, src[i][k])) return;
        add('row', key, false, i, at[j], true);
        add('row', key, false, i, k);
      });
    }
    for (let k = 0; k < width; k++) {
      const cells = rows.filter((i) => free(i, k));
      const body = cells.filter((i) => !labelLike(src[i][k]) && !labelled(i, k));
      if (!cells.length) continue;
      const first = src[rows[0]][k];
      // 머리에 학생이 함께 적혔으면("담당 학생") 이름 하나만 있어도 묻는다
      const who = WHO_IN.test(first);
      const names = body.filter((i) => nameish(src[i][k].replace(/\s+/g, '')) || manyNames(src[i][k]) || (i !== rows[0] && whoName(first, src[i][k])));
      if (!names.length) continue;
      const head = first && rows[0] < names[0] && !manyNames(first) ? first : '';
      if (head && thingHead(head)) continue;
      const many = names.some((i) => manyNames(src[i][k]));
      // 머리 칸은 세지 않는다(세면 "날짜 | 보강" 아래 이름 둘 · 없음 하나가 절반을 넘지 못해 묻지 않았다 — PR 358 채점 −3)
      const count = body.filter((i) => !head || i !== rows[0]).length;
      // 이름 하나뿐이면 머리가 있고 그 아래가 모두 이름일 때만("날짜 | 결석" 아래 한 줄)
      const few = new Set(names.map((i) => src[i][k])).size < 2 && !(head && !keyed && names.length === count);
      if (!many && !(who && head) && (!names.some((i) => looksName(src[i][k])) || few || names.length * 2 <= count)) continue;
      if (head) add('col', head, false, rows[0], k, true);
      // 여럿 적은 칸 때문에 고른 열도 열 전체를 보인다
      for (const i of body) if (src[i][k] !== head) add('col', head, false, i, k);
    }
    for (const i of rows) {
      const at = filled(i).filter((k) => free(i, k) && !labelLike(src[i][k]) && !(i !== rows[0] && thingHead(src[rows[0]][k])));
      const names = at.filter((k) => looksName(src[i][k]));
      if (new Set(names.map((k) => src[i][k])).size < 3 || names.length * 2 <= filled(i).length || thingHead(src[i][filled(i)[0]])) continue;
      for (const k of names) add('col', '', false, i, k);
    }
  }

  src.forEach((r, i) =>
    r.forEach((c, k) => {
      if (!c || taken.has(i * width + k)) return;
      for (const m of c.matchAll(INLINE)) {
        if (!inlinePerson(m[3], m[5])) continue;
        const id = `${sheet}:cell:${headText(m[3])}`;
        const p = found.get(id) ?? { id, sheet, kind: 'cell' as const, head: headText(m[3]), samples: [], count: 0, sure: isPersonHead(m[3]) && surelyPerson(m[3]), cells: [] };
        found.set(id, p);
        p.count++;
        p.cells.push([i, k]);
        if (p.samples.length < 3) p.samples.push(m[5].slice(0, 24));
      }
    }),
  );
  return [...found.values()].filter((c) => c.count > 0);
}

/** 고르기 상자 글(screens/make-from-input.ts peopleBox) */
export const PEOPLE_TEXT = {
  title: 'AI 에 보내지 않을 열을 확인해 주세요',
  help: '학생 이름 · 연락처로 보이는 열입니다. 체크한 열만 빼고 나머지는 그대로 넣습니다.',
  unsure: '이름인지 확실하지 않습니다. 학생 이름 · 연락처면 체크해 주세요.',
  drop: (n: number) => (n ? `체크한 ${n}개 빼고 넣기` : '빼지 않고 모두 넣기'),
  dropped: (names: readonly string[]) => `AI 에 보내지 않습니다: ${names.join(', ')}.`,
  kept: (names: readonly string[]) => `확인하고 그대로 넣었습니다: ${names.join(', ')}.`,
  change: '다시 고르기',
  first: '엑셀에서 AI 에 보내지 않을 열을 먼저 확인해 주세요.',
  /** AI 가 꺼져 있을 때(글자를 글 만들기로 가져가기만 한다 — AI 에 보내지 않으므로 AI 말을 쓰지 않는다) */
  offTitle: '글에 넣지 않을 열을 확인해 주세요',
  offDropped: (names: readonly string[]) => `글에 넣지 않습니다: ${names.join(', ')}.`,
  offFirst: '엑셀에서 글에 넣지 않을 열을 먼저 확인해 주세요.',
  /** 한글 · 워드 · 텍스트 문서의 표(../name-list.ts docPeople): 처음에 모두 체크해 둔다(이름일 수 있으면 빼는 쪽) */
  docFirst: '문서의 표에서 AI 에 보내지 않을 열을 먼저 확인해 주세요.',
  docOffFirst: '문서의 표에서 글에 넣지 않을 열을 먼저 확인해 주세요.',
  docUnsure: '이름인지 확실하지 않습니다. 학생 이름 · 연락처가 아니면 체크를 풀어 주세요.',
  docEmpty: '체크한 열을 빼면 문서에 남는 글이 없습니다. 이름 · 연락처가 아닌 열은 체크를 풀어 주세요.',
  /** 후보 이름(시트가 여럿이면 시트 이름을 앞에) */
  name: (c: Pick<PeopleColumn, 'kind' | 'head'>, sheet = ''): string => {
    const what = c.kind === 'sheet' ? '시트 이름' : c.kind === 'cell' ? `칸 안의 '${c.head}'` : c.head ? `'${c.head}' ${c.kind === 'row' ? '줄' : '열'}` : '머리 글이 없는 열';
    return sheet && c.kind !== 'sheet' ? `${sheet} 시트 ${what}` : what;
  },
  samples: (c: Pick<PeopleColumn, 'samples' | 'count'>): string => `${c.samples.join(' / ')}${c.count > c.samples.length ? ` … 모두 ${c.count.toLocaleString('en-US')}칸` : ''}`,
} as const;

/** 뺀 이름이 다른 칸에 있을 때 바꿔 적는 글자 */
export const NAME_MASK = '○○○';

/** 고른 후보의 칸만 비운 새 시트들. masked: 뺀 이름이 다른 칸에 또 있어 ○○○로 가린 곳 수 */
export function dropPeople(sheets: readonly PeopleSheet[], drop: readonly PeopleColumn[]): { sheets: PeopleSheet[]; masked: number } {
  const out = sheets.map((s) => ({ name: s.name, grid: s.grid.map((r) => [...r]) }));
  const names = new Set<string>();
  const remember = (text: string) => {
    for (const w of [text.replace(/\s+/g, ''), ...words(text)]) if (looksName(w) || (w.length !== 3 && nameish(w))) names.add(w);
  };
  for (const c of drop) {
    if (c.kind === 'sheet') {
      remember(sheets[c.sheet].name);
      out[c.sheet].name = '';
    }
    for (const [i, k] of c.cells) {
      const cell = out[c.sheet].grid[i][k];
      if (c.kind !== 'cell') {
        if (!isPersonHead(cell)) remember(cell);
        out[c.sheet].grid[i][k] = '';
      } else {
        out[c.sheet].grid[i][k] = cell
          .replace(INLINE, (all: string, lead: string, _s: string, key: string, _c: string, value: string) => {
            if (headText(key) !== c.head || !inlinePerson(key, value)) return all;
            remember(value);
            return lead === '\n' ? '\n' : '';
          })
          .replace(/^[\s,/]+/, '');
      }
    }
  }
  let masked = 0;
  const hide = (text: string): string => {
    const r = maskNames(text, names);
    masked += r.n;
    return r.text;
  };
  if (names.size) for (const s of out) Object.assign(s, { name: hide(s.name), grid: s.grid.map((r) => r.map(hide)) });
  return { sheets: out, masked };
}

/** 세 · 네 글자 이름은 글 속에서(사이 빈칸이 있어도), 두 글자 이름은 다른 낱말과 겹치기 쉬워 칸 전체가 같을 때만 */
function maskNames(text: string, names: ReadonlySet<string>): { text: string; n: number } {
  if (!text) return { text, n: 0 };
  const at = [...text].length === text.length ? Array.from({ length: text.length }, (_, i) => i).filter((i) => !/\s/.test(text[i])) : [];
  if (names.has(text.trim())) return { text: NAME_MASK, n: 1 };
  let out = '';
  let from = 0;
  let n = 0;
  for (let i = 0; i < at.length; i++) {
    const len = [4, 3].find((l) => i + l <= at.length && names.has(at.slice(i, i + l).map((x) => text[x]).join('')));
    if (!len) continue;
    out += text.slice(from, at[i]) + NAME_MASK;
    from = at[i + len - 1] + 1;
    i += len - 1;
    n++;
  }
  return n ? { text: out + text.slice(from), n } : { text, n };
}
