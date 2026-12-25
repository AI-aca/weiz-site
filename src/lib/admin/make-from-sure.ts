/**
 * 자료로 만들기 — "묻지 않고 채워도 되나"를 가르는 낱말 규칙(순수 함수, AI 호출 0 · PR 401 채점 뒤).
 *
 * 자료에 적힌 말을 다시 묻지 않으려면 그 말이 뜻 그대로여야 한다. "휴원 없이 정상 수업"(부정) · "고등부만 휴강"(일부) · "폭설이면 휴강"(조건) · "휴원했습니다"(지난 일)는
 * 낱말은 같아도 뜻이 달라, 채우지 않고 되묻거나 비워 둔다. 모르겠으면 묻는 쪽이다(틀린 "센터가 쉽니다"가 나가는 것보다 한 번 더 묻는 것이 낫다).
 *   - wholeRest: 소식지 공휴일 칸 "휴원" — 적힌 말이 통째로 "센터가 쉰다"일 때만(아는 말로만 이루어진 글, 모르는 낱말이 하나라도 있으면 아님)
 *   - restDoubt: 쉬는 낱말이 든 문장이 부정 · 일부 · 조건 · 지난 일인가(알림 종류 · 소식지 일정 종류)
 *   - clearText: 날짜 · 시각 · 달 …이 부정 · 조건 · 지난 일이 아닌 문장만 남긴 글(읽기 전 되묻기에서 "이미 적었다"고 볼지)
 * 시험: __tests__/make-from-nl.test.ts "뜻이 반대 · 일부 · 조건 · 지난 일"
 */
import { HOLIDAYS } from '../holidays.ts';

/** 쉰다는 낱말 */
export const REST_WORD = /휴원|휴강|휴무|쉽니다|쉬어|쉬는|쉬고|쉰다|쉼(?!터)|문을 닫/;

/**
 * 쉬는 낱말을 부정하는 말("휴강 없이 정상 수업" · "휴원하지 않습니다" · "쉬지 않고" · "정상 운영") — 이때는 휴원으로 정하지 않는다(채점 #308 −4: 뜻이 반대).
 * 쉬는 낱말 뒤 6자 안의 없이 · 없습니다 · 하지 않 · 은 없 · 아님 · 취소, 또는 "정상 수업 · 운영 · 진행 · 등원"이 있으면 부정으로 본다.
 */
export const REST_DENIED =
  /(휴원|휴강|휴무|쉬는 날|쉼)[^.\n]{0,6}?(없이|없습니다|없어|없고|없음|없는|없다|안\s?(?:합|하|함)|하지 않|은 없|는 없|아니|아닙|아님|아녜|취소|철회)|쉬지\s?(?:않|는 않)|안\s?(?:쉬|쉽)|문을 닫지 않|정상\s*(?:적으로\s*)?(?:수업|운영|진행|등원)|평소(?:대로|와 같이|처럼)|그대로\s*(?:수업|운영|진행|등원)|수업(?:은|을|이|도)?\s?(?:합니다|있습니다|있음|진행합니다|진행됩니다|그대로)|등원(?:합니다|해 주세요|하세요)/;

/** 일부만: "고등부만" · "오전만" · "중2 휴강" · "영어 수업은 쉽니다" · "초등부 제외" */
const PART =
  /[가-힣\d○◯O]만(?=[\s,.)·]|$)|(?:유아|유치|초등|중등|고등|저학년|고학년|신입|재원|초|중|고)(?:부|생|반|학생)|(?:초|중|고)\s?\d|\d\s?학년|(?:초등|중등|고등|저학년|고학년)(?=[\s,]|$)|(?:^|[\s(])[가-힣A-Za-z○◯\d]{0,8}반(?=[은는이가도만\s,)]|$)|오전|오후|저녁|\d\s?시|\d\s?교시|\d\s?관|본관|별관|일부|부분|제외|빼고|외에|이외|나머지|선생님|강사|수학|영어|국어|과학|사회|논술|코딩|특강|보강|상담/;
/** 조건 · 정해지지 않은 말 · 묻는 말 */
const COND =
  /(?:하|되|오|이|르|리|지|으|심하|많|내리|발령되|나)면(?=[\s,]|$)|경우|(?:시|때)(?:에는|엔|는)|(?:우천|폭설|폭우|태풍|한파|발령|발생|필요)\s?시(?=[\s,에]|$)|만약|만일|혹시|미정|미확정|검토|가능성|여부|추후|따로 (?:알|안내)|정해지지|정하지|[할될]\s?수(?:도|\s)?\s?있|[할될일]지\s?(?:모|도)|또는|혹은|[?？]|나요|까요|문의/;
/** 지난 일 */
const PAST = /(?:휴원|휴강|휴무)(?:을|를)?\s?(?:했|하였|이었|였)|쉬었|쉰\s|예정이었|지난|저번|작년|전년|어제|예전/;

/** 문장으로 나누기(줄 · 문장 끝 부호. 날짜의 점 "3.1"은 나누지 않는다) */
const sentencesOf = (s: string): string[] => s.split(/\r?\n|(?<=[가-힣)\]][.!?])\s*|(?<=[?？])\s*/).map((t) => t.trim()).filter(Boolean);

/** 쉬는 말 한 문장이 부정이면 'denied', 일부 · 조건 · 지난 일이면 'unsure', 뚜렷하면 '' */
function doubtIn(s: string): 'denied' | 'unsure' | '' {
  if (REST_DENIED.test(s)) return 'denied';
  return PART.test(s) || COND.test(s) || PAST.test(s) ? 'unsure' : '';
}

/** 글 전체에서 쉬는 말이 뚜렷하지 않은가: 부정은 글 어디에 있어도(뒤 문장 "고등부는 정상 수업"), 나머지는 쉬는 낱말이 든 문장에서만 */
export function restDoubt(text: string): 'denied' | 'unsure' | '' {
  const t = text.replace(/[ \t]+/g, ' ');
  if (REST_DENIED.test(t)) return 'denied';
  return sentencesOf(t).some((s) => REST_WORD.test(s) && doubtIn(s)) ? 'unsure' : '';
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s?');
/** 공휴일 이름(공휴일 자료 + 흔히 쓰는 다른 이름), 긴 이름 먼저 */
const HOLIDAY_WORDS = [
  ...new Set([...HOLIDAYS.map((h) => h.name.replace(/^대체공휴일\((.+)\)$/, '$1')), '삼일절', '설 연휴', '설날 연휴', '구정', '설', '추석 연휴', '한가위', '석가탄신일', '성탄절', '크리스마스', '신정', '새해 첫날', '근로자의 날', '지방선거', '선거일']),
].sort((a, b) => b.length - a.length);
const HOLIDAY = HOLIDAY_WORDS.map(esc).join('|');
/** 센터 전체를 가리키는 말(다른 센터일 수 있는 "○○센터"는 아는 말로 보지 않는다) */
const ALL = String.raw`(?:저희|우리|본)?\s?(?:전\s?|모든\s?)?(?:센터|학원)(?:\s?전체)?|전체(?:\s?수업)?|모든\s?수업|전\s?수업|전원|전면`;
const DATE = String.raw`(?:20\d{2}\s?[년.\-/]\s?)?(?:\d{1,2}\s?[월.\-/]\s?)?\d{1,2}(?:\s?일)?\.?(?:\s?\(?[월화수목금토일](?:요일)?\)?)?|\(?[월화수목금토일](?:요일|\))`;
const FILL = new RegExp(
  String.raw`^(?:${HOLIDAY}|${ALL}|${DATE}|대체\s?(?:공휴일|휴일)|임시\s?공휴일|공휴일|연휴|기간|당일|전날|다음\s?날|하루|종일|이틀|사흘|\d일간|동안|내내|안내|공지|알림|이므로|으로 인해|로 인해|을 맞아|를 맞아|맞이|관계로|에는|부터|까지|으로|로|은|는|에|모두|[\s,·~∼～\-–—:()])*$`,
);
const REST_END = /(휴원일|휴원|휴무일|휴무|휴강|쉬는 날|쉽니다|쉬어 갑니다|쉼)\s*(?:합니다|입니다|해요|이에요|예요|함|하겠습니다)?(?:\s?안내(?:드립니다|합니다|입니다)?)?\s*[.!]?\s*$/;
const TAG = /[[【<][^\]】>]*[\]】>]/g;

/**
 * 이 글이 통째로 "센터(전체)가 쉰다"인가 — "삼일절 휴원" · "2/9~2/11 설 연휴 휴원" · "3월 1일은 저희 센터 휴원합니다".
 * 쉬는 낱말 앞에 아는 말(공휴일 이름 · 날짜 · 센터 전체)만 있어야 한다. "휴강"은 한 반 수업만 뜻할 수 있어 전체 · 센터 · 모든 수업이 함께 적힌 때만.
 */
export function wholeRest(text: string): boolean {
  const s = text.replace(TAG, ' ').replace(/\s+/g, ' ').trim();
  const m = REST_END.exec(s);
  if (!m || doubtIn(s)) return false;
  const head = s.slice(0, m.index);
  return FILL.test(head) && (m[1] !== '휴강' || new RegExp(ALL).test(head));
}

const ANY_DATE = /(?<!\d)(?:1[0-2]|0?[1-9])\s?(?:월\s?|[/.\-]\s?)(?:3[01]|[12]\d|0?[1-9])(?!\d)/;
/** 그 날(YYYY-MM-DD)을 적은 글인가("3월 1일" · "3/1" · "3.1" · "2027-03-01") */
function saysDay(s: string, ymd: string): boolean {
  const [, m, d] = ymd.split('-').map(Number);
  return new RegExp(String.raw`(?<![\d])0?${m}\s?(?:월\s?|[/.\-]\s?)0?${d}(?!\d)`).test(s);
}
const PLAIN_NAME = (name: string) => (/3·1절/.test(name) ? /3·1절|삼일절/ : new RegExp(esc(name.replace(/^대체공휴일\((.+)\)$/, '$1').replace(/ (?:전날|다음 날)$/, ''))));

/**
 * 자료의 다른 자리에 이 공휴일의 휴원을 흔드는 말이 있나: 그 날 · 그 공휴일 · 근거 글(quotes)을 적은 문장, 또는 날짜 없이 쉬는 일 · 수업을 말하는 문장("단, 고등부는 정상 수업")이
 * 부정 · 일부 · 조건 · 지난 일이면 참. 다른 날짜만 적은 문장("3월 20일 고등부만 휴강")은 보지 않는다.
 */
export function shakenDay(doc: string, day: { date: string; name: string }, quotes: readonly string[]): boolean {
  if (quotes.some((q) => q && doubtIn(q))) return true;
  const name = PLAIN_NAME(day.name);
  const near = quotes.map((q) => q.trim()).filter((q) => q.length > 1);
  return sentencesOf(doc.replace(TAG, ' ')).some((s) => {
    const mine = saysDay(s, day.date) || name.test(s) || near.some((q) => s.includes(q));
    if (!mine && ANY_DATE.test(s)) return false;
    if (!mine && !REST_WORD.test(s) && !REST_DENIED.test(s) && !/공휴일|연휴/.test(s)) return false;
    // 그 날을 적었어도 쉬는 일 · 수업 이야기가 아니면("삼일절 특강 문의") 일부 · 조건 낱말만으로 막지 않는다
    return (REST_WORD.test(s) || REST_DENIED.test(s) || /수업|등원|운영/.test(s)) && doubtIn(s) !== '';
  });
}

/** 자료에 적혔어도 그 값이 아닌 말: "수학 말고" · "1월 5일이 아니라" · "장소는 미정" · "지난 3월" · "초등부 제외" */
const NOT_VALUE = /말고|아니(?:라|고|며|에요|다)|아닙|아님|제외|빼고|취소|미정|미확정|정해지지|정하지|못 정|추후|바뀔 수|변경될|지난|저번|작년|전년|어제|예정이었|만약|만일|경우|우천|(?:하|되|오|이)면(?=[\s,]|$)/;
/** 일이 없다는 말("시간 변경은 없습니다" · "행사 없이") — 종류를 고를 때만 본다. 날짜 · 대상은 그대로다("3월 1일 휴원 없이 정상 수업"의 3월 1일) */
const NOT_THERE = /없(?:이|습니다|음|어요|고|는)|하지 않/;

/** 뜻이 뚜렷한 문장만 남긴 글 — 나머지 문장은 같은 길이의 빈칸으로(자리가 바뀌지 않게). kind: 종류 낱말을 고르는 글이면 "없습니다"도 뺀다 */
export function clearText(text: string, kind = false): string {
  let out = text;
  let from = 0;
  for (const s of sentencesOf(text)) {
    const at = text.indexOf(s, from);
    if (at < 0) continue;
    from = at + s.length;
    if (NOT_VALUE.test(s) || (kind && NOT_THERE.test(s))) out = out.slice(0, at) + ' '.repeat(s.length) + out.slice(from);
  }
  return out;
}
