/**
 * 자료로 만들기 — "묻지 않고 채워도 되나"를 가르는 낱말 규칙(순수 함수, AI 호출 0 · PR 401 채점 뒤).
 *
 * 자료에 적힌 말을 다시 묻지 않으려면 그 말이 뜻 그대로여야 한다. "휴원 없이 정상 수업"(부정) · "고등부만 휴강"(일부) · "폭설이면 휴강"(조건) · "휴원했습니다"(지난 일)는
 * 낱말은 같아도 뜻이 달라, 채우지 않고 되묻거나 비워 둔다. 모르겠으면 묻는 쪽이다(틀린 "센터가 쉽니다"가 나가는 것보다 한 번 더 묻는 것이 낫다).
 *   - wholeRest: 소식지 공휴일 칸 "휴원" — 적힌 말이 통째로 "센터가 쉰다"일 때만(아는 말로만 이루어진 글, 모르는 낱말이 하나라도 있으면 아님)
 *   - restDoubt: 쉬는 낱말이 든 문장이 부정 · 일부 · 조건 · 지난 일이거나 쉬는 것이 센터 · 수업이 아닌가("셔틀버스 휴무")(알림 종류 · 소식지 일정 종류)
 *   - otherRest: 자료의 그 날 문장에 센터 아닌 것이 쉰다는 말이 있나(AI 가 "휴무"로만 줄여 왔을 때 — PR 401 재채점 한계 1)
 *   - clearText: 날짜 · 시각 · 달 …이 부정 · 조건 · 지난 일이 아닌 문장만 남긴 글(읽기 전 되묻기에서 "이미 적었다"고 볼지)
 * 시험: __tests__/make-from-nl.test.ts "뜻이 반대 · 일부 · 조건 · 지난 일"
 */
import { HOLIDAYS } from '../holidays.ts';

/** 쉰다는 낱말 */
export const REST_WORD = /휴원|휴강|휴무|쉽니다|쉬어|쉬는(?!\s?시간)|쉬고|쉰다|쉼(?!터)|문을 닫/;

/**
 * 쉬는 낱말을 부정하는 말("휴강 없이 정상 수업" · "휴원하지 않습니다" · "쉬지 않고" · "정상 운영") — 이때는 휴원으로 정하지 않는다(채점 #308 −4: 뜻이 반대).
 * 쉬는 낱말 뒤 6자 안의 없이 · 없습니다 · 하지 않 · 은 없 · 아님 · 취소, 또는 "정상 수업 · 운영 · 진행 · 등원"이 있으면 부정으로 본다.
 */
export const REST_DENIED =
  /(휴원|휴강|휴무|쉬는 날|쉼)[^.\n]{0,6}?(없이|없습니다|없어|없고|없음|없는|없다|안\s?(?:합|하|함)|하지 않|은 없|는 없|아니|아닌|아닙|아님|아녜|취소|철회)|쉬지\s?(?:않|는 않)|안\s?(?:쉬|쉽)|문을 닫지 않|정상\s*(?:적으로\s*)?(?:수업|운영|진행|등원)|평소(?:대로|와 같이|처럼)|그대로\s*(?:수업|운영|진행|등원)|수업(?:은|을|이|도)?\s?(?:합니다|있습니다|있음|진행합니다|진행됩니다|그대로)|등원(?:합니다|해 주세요|하세요)/;

/** 일부만: "고등부만" · "오전만" · "중2 휴강" · "영어 수업은 쉽니다" · "초등부 제외" */
const PART =
  /[가-힣\d○◯O]만(?=[\s,.)·]|$)|(?:유아|유치|초등|중등|고등|저학년|고학년|신입|재원|초|중|고)(?:부|생|반|학생)|(?:초|중|고)\s?\d|\d\s?학년|(?:초등|중등|고등|저학년|고학년)(?=[\s,]|$)|(?:^|[\s(])[가-힣A-Za-z○◯\d]{0,8}반(?=[은는이가도만\s,)]|$)|오전|오후|저녁|\d\s?시|\d\s?교시|\d\s?관|본관|별관|일부(?!터)|부분|제외|빼고|외에|이외|나머지|선생님|강사|수학|영어|국어|과학|사회|논술|코딩|특강|보강|상담|단축|엽니다|열려 있|개방/;
/** 조건 · 정해지지 않은 말 · 묻는 말 */
const COND =
  /(?:하|되|오|이|르|리|지|으|심하|많|내리|발령되|나)면(?=[\s,]|$)|경우|(?:시|때)(?:에는|엔|는)|(?:우천|폭설|폭우|태풍|한파|발령|발생|필요)\s?시(?=[\s,에]|$)|만약|만일|혹시|미정|미확정|검토|가능성|여부|추후|따로 (?:알|안내)|정해지지|정하지|[할될]\s?수(?:도|\s)?\s?있|[할될일]지\s?(?:모|도)|또는|혹은|[?？]|나요|까요|문의/;
/** 지난 일 */
const PAST = /(?:휴원|휴강|휴무)(?:을|를)?\s?(?:했|하였|이었|였)|쉬었|쉰\s|예정이었|지난|저번|작년|전년|어제|예전/;

/** 문장으로 나누기(줄 · 문장 끝 부호. 날짜의 점 "3.1"은 나누지 않는다) */
const sentencesOf = (s: string): string[] => s.split(/\r?\n|(?<=[가-힣)\]][.!?])\s*|(?<=[?？])\s*/).map((t) => t.trim()).filter(Boolean);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s?');
/** 공휴일 이름(공휴일 자료 + 흔히 쓰는 다른 이름), 긴 이름 먼저 */
const HOLIDAY_WORDS = [
  ...new Set([...HOLIDAYS.map((h) => h.name.replace(/^대체공휴일\((.+)\)$/, '$1')), '삼일절', '설 연휴', '설날 연휴', '구정', '설', '추석 연휴', '한가위', '석가탄신일', '성탄절', '크리스마스', '신정', '새해 첫날', '근로자의 날', '지방선거', '선거일']),
].sort((a, b) => b.length - a.length);
const HOLIDAY = HOLIDAY_WORDS.map(esc).join('|');
/** 센터 전체를 가리키는 말(다른 센터일 수 있는 "○○센터"는 아는 말로 보지 않는다) */
const ALL = String.raw`(?:저희|우리|본)?\s?(?:전\s?|모든\s?)?(?:센터|학원)(?:\s?전체)?|전체(?:\s?수업)?|모든\s?수업|전\s?수업|전원|전면`;
/** 날짜 한 덩이 */
const DATE = String.raw`(?:20\d{2}\s?[년.\-/]\s?)?(?:\d{1,2}\s?[월.\-/]\s?)?\d{1,2}(?:\s?일)?\.?(?:\s?\(?[월화수목금토일](?:요일)?\)?)?|\(?[월화수목금토일](?:요일|\))`;
const FILL = new RegExp(
  String.raw`^(?:${HOLIDAY}|${ALL}|${DATE}|대체\s?(?:공휴일|휴일)|임시\s?공휴일|공휴일|연휴|기간|당일|전날|다음\s?날|하루|종일|이틀|사흘|\d일간|동안|내내|안내|공지|알림|이므로|이라서|이라|으로 인해|로 인해|을 맞아|를 맞아|맞이|관계로|에는|부터|까지|으로|로|은|는|에|이|가|도|을|를|모두|[\s,·~∼～\-–—:()])*$`,
);
const REST_END = /(휴원일|휴원|휴무일|휴무|휴강|쉬는 날|쉽니다|쉬어 갑니다|쉬어요|쉼|문을 닫습니다)\s*(?:합니다|입니다|해요|이에요|예요|함|하겠습니다|할 예정입니다|예정입니다)?(?:\s?안내(?:드립니다|합니다|입니다)?)?\s*[.!]?\s*$/;
const TAG = /[[【<][^\]】>]*[\]】>]/g;

/** 쉬는 까닭 · 때 · 글 제목으로 흔히 앞에 오는 말 — 쉬는 것(주어)이 아니다. 모르는 말은 쉬는 것으로 보고 묻는다 */
const LEAD =
  /^(?:저희|우리|본|전|모든|학부모님?|안녕하세요|안녕하십니까|\d{1,2}월(?:호|달)?|\d+\s?(?:일|주|박)(?:간)?|이번|다음|올해|내년|매년|주|주말|달|평일|방학|여름|겨울|봄|가을|(?:여름|겨울|봄|가을)?(?:방학|휴가)|휴가|명절|정기|임시|한시적?|자체|긴급|전면|부득이(?:하게)?|아래(?:와)?|다음과|같이|함께|소식지?|일정|학사|월간|센터소식|공사|내부|사정|방역|소독|점검|정전|단수|폭설|한파|태풍|코로나\d*|[월화수목금토일]요일|수업|강의|등원|이날|그날|이날은|모두|및|과|와|꼭|참고|[월화수목금토일]|이틀간|사흘간|일주일(?:간)?|보름(?:간)?|열흘(?:간)?|한|잠시|계속|쭉|푹|개원\s?기념일?|창립\s?기념일?|기념일?|\d+)$/;
/** 쉬는 것이 될 수 있는 센터 · 수업 — 이름을 붙인 센터("청라센터")는 이 글을 쓰는 센터인지 모르므로 뺀다 */
const CENTER_SUBJECT = /^(?:저희|우리|본|전|모든|전체)?(?:센터|학원)(?:전체|수업)?$|^(?:전체|모든|전|정규)?(?:수업|강의|등원)$|^(?:전체|전원|모두|모든반|전과목)$/;
/** 풀이말 · 이음말로 끝난 말("알려 드립니다" · "공사로 인해" · "맞아") — 쉬는 것이 아니다 */
const NOT_SUBJECT = /(?:니다|세요|어요|아요|해요|습니까|하여|해서|인해|되어|위해|위한|따라|맞아|맞이하여|하고|되고|하며|이며|이라|이어서|라서|으로|로|에|에서|에는|에도|까지|부터|동안|을|를|간|의|중)$/;

/** "휴원 · 휴강"은 버스 · 접수처에는 쓰지 않는 말이라, 앞말이 곳 · 부서 · 이름 붙인 센터일 때만 다른 것이 쉰다고 본다("눈이 많이 와서 휴원"은 센터다) */
const PLACE_END = /(?:센터|학원|실|관|점|부|버스|셔틀|차량|데스크|님)$/;

const knownBit = (w: string): boolean => w === '' || [...w].length > 30 ? w === '' : FILL.test(w) || LEAD.test(w) || CENTER_SUBJECT.test(w);
/** 토씨를 뗀 말("셔틀버스는" → "셔틀버스"). 토씨가 없으면 null */
const subjectOf = (w: string): string | null => /^(.{1,30}?)(?:께서는|께서|에서는|은|는|이|가|도)$/.exec(w)?.[1] ?? null;

/**
 * 쉬는 것이 센터 · 수업이 아닌(또는 모르는) 문장인가 — "셔틀버스는 쉽니다" · "3월 1일 데스크 휴무" · "청라센터 휴원" · "휴무: 셔틀버스".
 * 쉬는 낱말 앞의 토씨 붙은 말(은 · 는 · 이 · 가 · 도)과, 날짜 · 공휴일 · 까닭을 걷어 낸 바로 앞 낱말을 본다. 모르는 말이면 참(한 번 더 묻는다).
 */
function otherSubject(raw: string): boolean {
  // 공휴일 이름은 먼저 걷는다("3·1절"이 가운뎃점에서 나뉘지 않게)
  const s = raw.replace(TAG, ' ').replace(new RegExp(String.raw`(?<![가-힣])(?:${HOLIDAY})`, 'g'), ' ').replace(/[|•▶■□●※*"'“”‘’]|○(?=\s)/g, ' ').replace(/\s+/g, ' ').trim();
  for (const m of s.matchAll(new RegExp(REST_WORD, 'g'))) {
    const words = s.slice(0, m.index).split(/[\s,·:：()~∼～/–—-]+/).filter(Boolean);
    // 앞에서 이미 끝난 풀이말("휴원합니다") 뒤부터가 이 쉬는 낱말의 말이다
    const from = words.findLastIndex((w) => /(?:니다|세요|어요|해요)[.!]?$/.test(w)) + 1;
    const own = words.slice(from).map((w) => w.replace(/[.!?]+$/, ''));
    const other = (n: string): boolean => !knownBit(n) && (!/^휴[원강]/.test(m[0]) || PLACE_END.test(n));
    if (own.some((w) => !knownBit(w) && other(subjectOf(w) ?? ''))) return true;
    // "공사로 쉽니다"처럼 풀이말이면 앞 낱말은 주어가 아니어도 된다. 이름씨만 이어지면("셔틀버스 3월 1일 휴무") 아는 말을 걷어 낸 바로 앞이 쉬는 것이다
    const last = own.findLast((w) => !knownBit(w));
    // "셔틀버스 운행을 쉽니다" · "자습실을 쉽니다": 쉬는 말 바로 앞의 을 · 를도 쉬는 것이다("수업을 · 센터를"은 아는 말). "운영을"은 그 앞말이 무엇인지 본다
    const at = own.findLastIndex((w) => !/^(?:모두|잠시|하루|이틀|당분간|안|못)$/.test(w));
    const object = /^(.{1,30}?)[을를]$/.exec(own[at] ?? '')?.[1];
    if (object && !knownBit(object) && (object !== '운영' || (own[at - 1] !== undefined && !knownBit(own[at - 1])))) return true;
    if (last && subjectOf(last) === null && !NOT_SUBJECT.test(last) && other(last)) return true;
    const after = /^[가-힣]*\s*[:：]\s*([가-힣A-Za-z]+)/.exec(s.slice((m.index ?? 0) + m[0].length));
    if (after && !REST_WORD.test(after[1]) && !knownBit(after[1]) && !knownBit(subjectOf(after[1]) ?? after[1])) return true;
  }
  return false;
}

/** 쉬는 말 한 문장이 부정이면 'denied', 일부 · 조건 · 지난 일이거나 쉬는 것이 센터가 아니면 'unsure', 뚜렷하면 '' */
function doubtIn(s: string): 'denied' | 'unsure' | '' {
  return hardDoubt(s) || (otherSubject(s) ? 'unsure' : '');
}
/** 부정 · 일부 · 조건 · 지난 일만(쉬는 것이 무엇인지는 보지 않음) */
function hardDoubt(s: string): 'denied' | 'unsure' | '' {
  if (REST_DENIED.test(s)) return 'denied';
  return PART.test(s) || COND.test(s) || PAST.test(s) ? 'unsure' : '';
}

/** 글 전체에서 쉬는 말이 뚜렷하지 않은가: 부정은 글 어디에 있어도(뒤 문장 "고등부는 정상 수업"), 나머지는 쉬는 낱말이 든 문장에서만 */
export function restDoubt(text: string): 'denied' | 'unsure' | '' {
  const t = text.replace(/[ \t]+/g, ' ');
  if (REST_DENIED.test(t)) return 'denied';
  const rest = sentencesOf(t).filter((s) => REST_WORD.test(s));
  // 센터가 쉰다는 문장이 따로 있으면("센터가 쉽니다. 셔틀버스도 쉽니다") 셔틀버스 문장은 막지 않는다
  const doubt = rest.some(saysCenter) ? hardDoubt : doubtIn;
  return rest.some((s) => doubt(s)) ? 'unsure' : '';
}

/**
 * 이 글이 통째로 "센터(전체)가 쉰다"인가 — "삼일절 휴원" · "2/9~2/11 설 연휴 휴원" · "3월 1일은 저희 센터 휴원합니다".
 * 쉬는 낱말 앞에 아는 말(공휴일 이름 · 날짜 · 센터 전체)만 있어야 한다. "휴강"은 한 반 수업만 뜻할 수 있어 전체 · 센터 · 모든 수업이 함께 적힌 때만.
 * 문장이 여럿이면 그런 문장이 있고, 나머지는 부정 · 일부 · 조건 · 지난 일이 아니어야 한다("센터가 쉽니다. 셔틀버스도 쉽니다").
 */
export function wholeRest(text: string): boolean {
  const list = sentencesOf(text);
  return list.length > 1 ? list.some(saysCenter) && !list.some((s) => hardDoubt(s)) : wholeOne(text);
}
/** 센터가 쉰다고 이름을 대고 적은 문장인가 — "휴무" 한 마디는 무엇이 쉬는지 말하지 않는다("휴원"은 센터에만 쓰는 말) */
const saysCenter = (s: string): boolean => wholeOne(s) && (/휴원/.test(s) || new RegExp(ALL).test(s));
function wholeOne(text: string): boolean {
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
/** 자료에서 그 날을 적은(또는 날짜를 적지 않은) 문장에 센터 · 수업 아닌 것이 쉰다는 말이 있나 — AI 가 일정 내용을 "휴무"로만 줄여 와도 휴원 일정으로 정하지 않게 */
export const otherRest = (doc: string, ymd: string): boolean => {
  const near = sentencesOf(doc.replace(TAG, ' ')).filter((s) => REST_WORD.test(s) && (saysDay(s, ymd) || !ANY_DATE.test(s)));
  return !near.some(saysCenter) && near.some(otherSubject);
};
const PLAIN_NAME = (name: string) => (/3·1절/.test(name) ? /3·1절|삼일절/ : new RegExp(esc(name.replace(/^대체공휴일\((.+)\)$/, '$1').replace(/ (?:전날|다음 날)$/, ''))));

/**
 * 자료의 다른 자리에 이 공휴일의 휴원을 흔드는 말이 있나: 그 날 · 그 공휴일 · 근거 글(quotes)을 적은 문장, 또는 날짜 없이 쉬는 일 · 수업을 말하는 문장("단, 고등부는 정상 수업")이
 * 부정 · 일부 · 조건 · 지난 일이면 참. 다른 날짜만 적은 문장("3월 20일 고등부만 휴강")은 보지 않는다.
 */
export function shakenDay(doc: string, day: { date: string; name: string }, quotes: readonly string[]): boolean {
  if (quotes.some((q) => q && !wholeRest(q) && doubtIn(q))) return true;
  const name = PLAIN_NAME(day.name);
  const near = quotes.map((q) => q.trim()).filter((q) => q.length > 1);
  const list = sentencesOf(doc.replace(TAG, ' '));
  const isMine = (s: string): boolean => saysDay(s, day.date) || name.test(s) || near.some((q) => s.includes(q));
  const doubt = list.some((s) => (isMine(s) || !ANY_DATE.test(s)) && saysCenter(s)) ? hardDoubt : doubtIn;
  return list.some((s) => {
    const mine = isMine(s);
    if (!mine && ANY_DATE.test(s)) return false;
    if (!mine && !REST_WORD.test(s) && !REST_DENIED.test(s) && !/공휴일|연휴/.test(s)) return false;
    // 그 날을 적었어도 쉬는 일 · 수업 이야기가 아니면("삼일절 특강 문의") 일부 · 조건 낱말만으로 막지 않는다
    return (REST_WORD.test(s) || REST_DENIED.test(s) || /수업|등원|운영|엽니다|열려 있|개방/.test(s)) && doubt(s) !== '';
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
