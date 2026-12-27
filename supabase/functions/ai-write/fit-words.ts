/**
 * 입력에 없는 추천 말(실제 AI 시험 12-28 C1 — "꼼꼼히 공부하려는 학생에게 잘 맞습니다"가 메모에 없는데 나와 광고처럼 읽혔다). 순수 모듈.
 * 개강반(class_open)만 쓴다(handler.ts fitGuard).
 *
 * 막지 않는 알림이다(PR 433 채점 — 메모에 "기초반"처럼 적힌 대상을 다 알아볼 수 없어, 막으면 메모대로 쓴 글까지 막힌다). 결과 화면에서 사람이 확인한다.
 *
 * 알리는 꼴: 꾸미는 말 + 사람(학생 · 아이 · 분 …) + 추천 말이 한 문장에 있을 때
 *   ① "~하려는 학생에게 잘 맞습니다 · 좋습니다 · 권합니다 · 알맞은 수업입니다"   ② "~하고 싶은 학생을 위한 반입니다"
 *   ③ "~하는 학생이라면 들어 보시길 권합니다"                               ④ "~하는 학생이 듣기 좋은 수업입니다"
 * 알리지 않는 꼴
 *   - 꾸미는 말이 없는 "학생에게 알맞은 반을 정합니다"
 *   - 반을 고르는 일("상담을 받은 학생에게 알맞은 반을 정해 드립니다") · 수업에서 하는 일("먼저 푼 학생에게 좋은 질문을 던집니다")
 *   - 보충 수업 · 질문 시간 · 진단 테스트 · 상담을 권하는 문장("상담을 먼저 권합니다"). 반 추천이 함께 들면 알린다
 *   - 입력(메모 · 한 줄 설명 · 고칠 점)이 그 추천을 받칠 때(supported): 대상을 적은 줄이 있고, 그 줄과 추천 문장이 같은 뜻 묶음 · 같은 단원일 때.
 *     어떤 학생인지 적었는데 뜻을 가릴 수 없는 줄도 받치는 것으로 본다.
 *     바꿔 말한 문장("수포자" → "수학에 자신이 없는 학생")은 뜻 묶음으로 본다. 묶음은 적은 수로 고정한다 — 고정 시험 묶음(fit-cases-1228.mjs) 밖의 꼴은
 *     알림이 더 나오거나 덜 나올 수 있고, 사람이 확인한다(막지 않는 알림이라 끝없이 늘리지 않는다).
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
const FIT = '(?:맞(?:습|는|춘|을|고|으|아요)|알맞|안성맞춤|좋(?:습|은|을|고|아요)|어울(?:리|립|려)|적합|적절|제격|유익|유용|필요(?:한|합)|도움이\\s?(?:되|됩|될)|권(?:합|해|하|장)|추천)';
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
const CHOOSE_RE = /정하|정합|정해|찾|고르|고릅|골라|안내|소개|살펴|편성|배정|추천|둡니/u;

const sentences = (text: string) => text.normalize('NFC').split(/(?<=[.?!。])\s+|\n+/u).map((s) => s.replace(/\s+/gu, ' ').trim()).filter(Boolean);

/** 반이 아니라 다른 일(권하는 것이 이것이면 반 추천이 아니다) */
const OTHER_OFFER_RE = /보충\s?수업|질문\s?시간|진단\s?(?:테스트|평가)|상담/u;

/** 문장 속 추천 말(꾸미는 말 앞 한 낱말부터 추천 말까지)과 어떤 학생인지 적은 앞말(다섯 낱말까지). 없으면 null */
function fitIn(sentence: string): { words: string; who: string } | null {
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
      // "~께는 상담을 먼저 권합니다" · "~학생을 위해 수업 뒤 질문 시간을 둡니다"
      if (OTHER_OFFER_RE.test(/^(?:을|를)\s위해/u.test(rest) ? rest.slice(0, hit[0].length + 15) : hit[0])) continue;
      // "도움이 될 수 있습니다"는 꾸미는 꼴이 아니라 서술어
      const can = /^\s수\s있/u.test(tail.slice(end.length));
      if (re !== AFTER_PERSON[1] && !can && MODIFYING_RE.test(hit[0] + end)) {
        const course = COURSE_NEAR_RE.exec(tail.slice(end.length));
        if (!course || (course[1] && CHOOSE_RE.test(course[2]))) continue;
      }
      return { words: `${before.slice(-2).join(' ')} ${m[0]}${hit[0]}${end}`, who: before.slice(-5).join(' ') };
    }
  }
  return null;
}

/** 누구를 위한 반인지 적은 줄의 꼴("기초반" · "애들 위주" · "대상: …" · "느려도 괜찮은" · "막히면 이 반으로") */
const AUDIENCE_RE =
  /반(?:으로|입니다|이에요|임)?(?:\s오\S*)?[.!]?$|대상(?!\s학년)|추천|권합|권해|권장|환영|위주|위한|맞는|맞춘|알맞|적합|괜찮|가능|들어도|들으면|좋음|좋습|좋아요|딱|수포자|초보|희망자|애들|(?:상|중|하)위권|고학년|저학년|예비\s?(?:초|중|고)/u;
/** 어떤 학생인지 적은 말: "계산 실수가 잦은 학생" · "글쓰기 약한 친구" · "처음인 학생도". "틀린 학생은 다시 풉니다"처럼 하는 일을 적은 줄은 아니다 */
const WHO_RE = new RegExp(`([^\\s,.]+)\\s${PERSON}(?=$|[\\s,.]|에게|께|한테|도|용|을\\s위|를\\s위|이라면|라면|이\\s많)`, 'gu');
/** 대상을 적은 것이 아닌 말: "알맞은 반을 정합니다" · "상담을 환영합니다" */
const NOT_AUDIENCE_RE = /(?:알맞은|맞는|적합한|어울리는)\s반을\s(?:[^\s,.]+\s)?(?:정|찾|고르|골라|안내|추천)\S*|(?:상담|문의|방문)(?:을|은|도)?\s?(?:환영|권)\S*/gu;
/** 모두를 받는 반이면 어떤 추천도 받친다 */
const ANYONE_RE = /누구나|수준\s?(?:상관|무관)/u;

/** 뜻 묶음: 메모와 추천 문장이 같은 묶음이면 바꿔 말한 것으로 본다 */
const HARD_PROBLEM_RE = /어려운\s?문제|고난도/gu;
const MEANINGS: readonly RegExp[] = [
  /기초|다지|부족|약[한하해]|어려[운워우]|느[린려리]|막히|틀리|실수|깎이|자신[이은도]?\s?없|힘[든들]|수포자|보강|보충|싫어|못\s?하|(?:중|하)위권|천천히/u,
  /심화|상위권|경시|도전|영재/u,
  /내신|시험|기말|중간고사|대비|경시/u,
  /예비|초등|중등|고등|고학년|저학년|초[1-6]|중[1-3]/u,
  /처음|초보|입문|초심/u,
  /좋아하|흥미|관심|재미/u,
  /꼼꼼|습관|숙제/u,
  /혼자|스스로/u,
  /선행/u,
];
/** 단원 · 활동: 둘 다 적혔는데 하나도 겹치지 않으면 다른 이야기다("연산이 느린" ↔ "발표를 어려워하는") */
const TOPICS: readonly RegExp[] = [/계산|연산/u, /도형/u, /분수/u, /방정식/u, /문장제/u, /서술형/u, /발표|말하기/u, /글쓰기|글로|글을/u, /실험|탐구/u];
const keys = (text: string, list: readonly RegExp[]) => list.flatMap((re, i) => (re.test(text) ? [i] : []));
const shares = (a: readonly number[], b: readonly number[]) => a.some((x) => b.includes(x));

/** 입력 가운데 대상을 적은 줄 */
function audienceLines(input: string): string[] {
  return sentences(input)
    .map((s) => s.replace(NOT_AUDIENCE_RE, ' ').trim())
    .filter((s) => AUDIENCE_RE.test(s) || ANYONE_RE.test(s) || tellsWho(s));
}
/** 어떤 학생인지 사람으로 적은 줄("집중 시간이 짧은 아이" · "질문 많은 애들") */
const tellsWho = (s: string): boolean => /애들/u.test(s) || [...s.matchAll(WHO_RE)].some((m) => modifies(m[1]));

/** 메모의 대상 줄이 이 추천(who = 어떤 학생인지 적은 말)을 받치는가 */
function supported(who: string, lines: readonly string[]): boolean {
  const mean = (s: string) => keys(s.replace(HARD_PROBLEM_RE, '심화'), MEANINGS);
  return lines.some((line) => {
    if (ANYONE_RE.test(line)) return true;
    const [a, b] = [keys(who, TOPICS), keys(line, TOPICS)];
    if (a.length && b.length) return shares(a, b);
    const m = mean(line);
    // 어떤 학생인지 적었는데 뜻을 가릴 수 없으면 알리지 않는다(맞게 옮긴 글마다 알림이 나오면 읽지 않게 된다)
    if (!m.length && !b.length) return tellsWho(line);
    return shares(mean(who), m);
  });
}

/** 고칠 점에서 "추천 말을 빼 주세요" 같은 문장은 근거가 아니다(빼 달라는 말 때문에 알림이 꺼지지 않게) */
const DROP_ASK_RE = /빼|지워|지우|없애|삭제|제거|광고\s?같|안\s?(?:쓰|썼|넣)|쓰지\s?(?:마|말|않)|넣지\s?(?:마|말|않)/u;
export const againBasis = (again: string): string => sentences(again).filter((s) => !DROP_ASK_RE.test(s)).join('\n');

/** 글에 나온 추천 말 가운데 입력이 받치지 않는 것(같은 말은 한 번) */
export function unsupportedFits(text: string, input: string): string[] {
  const lines = audienceLines(input);
  const out: string[] = [];
  for (const s of sentences(text)) {
    const w = fitIn(s);
    if (w && !supported(w.who, lines) && !out.includes(w.words)) out.push(w.words);
  }
  return out;
}

/** 화면에 나오는 한 줄(운영실이 읽는다 — 막지 않는 알림) */
export const FIT_WHY = '메모에 없는 추천 말이 있는지 확인해 주세요.';
