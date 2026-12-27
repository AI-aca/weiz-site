/**
 * 입력에 없는 추천 말(실제 AI 시험 12-28 C1 — "꼼꼼히 공부하려는 학생에게 잘 맞습니다"가 메모에 없는데 나와 광고처럼 읽혔다). 순수 모듈.
 * 개강반(class_open)만 쓴다(handler.ts fitGuard).
 *
 * 막는 꼴: 꾸미는 말 + 사람(학생 · 아이 · 분 …) + 추천 말이 한 문장에 있을 때
 *   ① "~하려는 학생에게 잘 맞습니다 · 좋습니다 · 권합니다 · 알맞은 수업입니다"   ② "~하고 싶은 학생을 위한 반입니다"
 *   ③ "~하는 학생이라면 들어 보시길 권합니다"                               ④ "~하는 학생이 듣기 좋은 수업입니다"
 * 막지 않는 꼴
 *   - 꾸미는 말이 없는 "학생에게 알맞은 반을 정합니다"
 *   - 반을 고르는 일("상담을 받은 학생에게 알맞은 반을 정해 드립니다") · 수업에서 하는 일("먼저 푼 학생에게 좋은 질문을 던집니다")
 *   - 입력(메모 · 한 줄 설명 · 고칠 점)에 대상 말이 하나라도 있을 때(hasAudience). 바꿔 말한 문장("수포자" → "수학이 어려운 학생")을 잘못 막지 않게
 *     글자를 맞대지 않는다 — 그래서 입력의 대상과 다른 대상을 쓴 문장은 놓친다(지시문과 사람 확인 몫).
 */

const PERSON = '(?:학생|아이|자녀|친구|분|사람)(?:들)?';
/** 한 문장에서 보는 길이(정규식이 긴 글에서 느려지지 않게) */
const SENTENCE_MAX = 400;

/** 꾸미는 꼴(ㄴ · ㄹ 받침 — 하려는 · 싶은 · 어려운 · 배울). 이름씨 "반" 같은 말은 뺀다 */
const NOT_MODIFIER = new Set(['반', '우리반', '일반', '본인', '수업은', '반은', '과정은', '수학은', '과학은', '센터는']);
/** 받침은 같지만 조사인 끝(간담회에서는 · 수업을 · 과제를) — "있을 · 들을"처럼 꾸미는 꼴은 남긴다 */
const JOSA_END_RE = /(?:에서|에|에게|으로|부터|까지)는$|를$|(?<![있없찾들읽얻받넣적쌓])을$/u;
function modifies(word: string): boolean {
  const last = [...word].at(-1) ?? '';
  const code = last.codePointAt(0) ?? 0;
  if (code < 0xac00 || code > 0xd7a3 || NOT_MODIFIER.has(word) || JOSA_END_RE.test(word)) return false;
  const jong = (code - 0xac00) % 28;
  return jong === 4 || jong === 8;
}

/** 추천 말(사람 뒤) */
const FIT = '(?:맞(?:습|는|춘|을|고|아요)|알맞|안성맞춤|좋(?:습|은|을|고|아요)|어울(?:리|립|려)|적합|적절|제격|유익|유용|필요(?:한|합)|도움이\\s?(?:되|됩|될)|권(?:합|해|하|장)|추천)';
const COURSE = '(?:수업|반|과정|강좌|강의|프로그램|특강)';
const MID = '(?:[^\\s,]+\\s){0,3}?';
const AFTER_PERSON = [
  new RegExp(`^(?:에게|께|한테)(?:는|도|만|나)?\\s${MID}(?:꼭|잘|딱|더)?\\s?${FIT}`, 'u'),
  new RegExp(`^(?:을|를)\\s위(?:한|해)\\s${MID}${COURSE}`, 'u'),
  new RegExp(`^(?:이라면|라면|이면|일수록)\\s(?:[^\\s,]+,?\\s){0,5}?(?:꼭|잘|딱|더)?\\s?${FIT}`, 'u'),
  new RegExp(`^(?:이|가)\\s(?:듣|들으|수강하|다니|참여하|배우)[^\\s,]{0,4}\\s(?:딱\\s|더\\s)?${FIT}`, 'u'),
];
/** 추천 말이 뒤 이름씨를 꾸미는 꼴(알맞은 · 맞는 · 적합한 · 도움이 되는 · 맞춘). 서술어(맞습니다 · 권해 드립니다)는 아님 */
const MODIFYING_RE = /[은는한된될춘을할던]$/u;
/** 꾸미는 꼴은 뒤 세 낱말 안에 수업 이름씨가 있을 때만 추천이다("맞는 속도로 설명합니다" · "좋은 질문을 던집니다"는 수업에서 하는 일) */
const COURSE_NEAR_RE = new RegExp(`^\\s(?:[^\\s,.]+\\s){0,2}?(?:${COURSE}|시간|자리)(을|를)?(?=$|[\\s.,]|입니다|이|은|에|으로)(.{0,40})`, 'u');
const CHOOSE_RE = /정하|정합|정해|찾|고르|고릅|골라|안내|소개|살펴|편성|배정|추천/u;

const sentences = (text: string) => text.normalize('NFC').split(/(?<=[.?!。])\s+|\n+/u).map((s) => s.replace(/\s+/gu, ' ').trim()).filter(Boolean);

/** 문장 속 추천 말(꾸미는 말 앞 한 낱말부터 추천 말까지). 없으면 null */
function fitIn(sentence: string): string | null {
  const s = sentence.slice(0, SENTENCE_MAX);
  for (const m of s.matchAll(new RegExp(`(?<=\\s)${PERSON}`, 'gu'))) {
    const before = s.slice(0, m.index).trim().split(' ');
    if (!modifies(before.at(-1) ?? '')) continue;
    const rest = s.slice(m.index + m[0].length);
    for (const re of AFTER_PERSON) {
      const hit = re.exec(rest);
      if (!hit) continue;
      const tail = rest.slice(hit[0].length);
      const end = /^[^\s,.?!]*/u.exec(tail)?.[0] ?? '';
      if (re !== AFTER_PERSON[1] && MODIFYING_RE.test(hit[0] + end)) {
        const course = COURSE_NEAR_RE.exec(tail.slice(end.length));
        if (!course || (course[1] && CHOOSE_RE.test(course[2]))) continue;
      }
      return `${before.slice(-2).join(' ')} ${m[0]}${hit[0]}${end}`;
    }
  }
  return null;
}

/** 입력에 누구를 위한 반인지 적은 말이 있는가. 적는 꼴이 여럿이라 넓게 본다(있으면 추천 말을 막지 않는다) */
const AUDIENCE_RE =
  /대상|추천|권합|권해|권장|환영|누구나|수포자|초보|입문|희망자|초심자|처음(?:인|이신|\s?배우|\s?듣|\s?시작|\s?접하)|맞는(?!지|\s?답)|맞춘|알맞|적합|어울|(?:어려운|부족한|약한|필요한|원하는|싶은|관심\s?있는)\s?(?:경우|때)|(?:하려는|싶은|원하는|바라는)|(?:학생|아이|자녀|친구)(?:들)?(?:도|용|을\s?위|를\s?위|이라면|라면)/u;
export function hasAudience(input: string): boolean {
  const t = input.normalize('NFC').replace(/\s+/gu, ' ');
  if (AUDIENCE_RE.test(t)) return true;
  // "계산 실수가 잦은 학생" · "중위권 학생" · "개념이 약한 아이들"
  for (const m of t.matchAll(new RegExp(`([^\\s,.]+)\\s${PERSON}(?![가-힣]{3})`, 'gu'))) if (modifies(m[1]) || /(?:권|준비|부족|수준|초보)$/u.test(m[1])) return true;
  return false;
}

/** 글에 나온 추천 말 가운데 입력에 대상 말이 없는 것(같은 말은 한 번) */
export function unsupportedFits(text: string, input: string): string[] {
  if (hasAudience(input)) return [];
  const out: string[] = [];
  for (const s of sentences(text)) {
    const w = fitIn(s);
    if (w && !out.includes(w)) out.push(w);
  }
  return out;
}

/** 화면에 나오는 까닭(운영실이 읽는다 — 무엇 때문에 막혔고 어떻게 하면 되는지) */
export const FIT_WHY =
  '메모와 반 설명에 없는 추천 말입니다. 이대로 쓰지 말고 다시 만들어 주세요. 이 말을 넣고 싶으면 어떤 학생에게 맞는 반인지 메모에 적은 뒤 다시 만들면 됩니다.';
