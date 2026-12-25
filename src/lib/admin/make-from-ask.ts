/**
 * 자료로 만들기 — 되묻기 칸 만들기(프로그램 질문, AI 호출 0 · 계획서 Mf8Qz3Lk6Rt2Wn9 7절 · P5).
 *
 * AI 부르기 전: 자료가 짧거나(띄어쓰기 뺀 40자 미만) 규칙 읽기(memo-parse.ts readMemo)로 날짜 · 학년 · 반 낱말을 하나도 못 읽으면
 *   "빠진 것만 알려 주세요" + 그 틀의 필수 칸을 묻는다(beforeAsks). 넣은 값은 메모 끝에 "날짜: 2027-01-05" 꼴 줄로 붙여 보낸다(askLines)
 *   — 서버 맞대기가 자료 글자로 그대로 통과한다. AI 호출 수는 같다(1).
 * AI 읽은 뒤: 고른 틀의 필수 칸 가운데 빈 것만(missingAsks) — 최대 8칸, 넘으면 more 로 수만. 넣은 값은 사람이 넣은 값(노란 칸 아님).
 * 일반 공지(원장님 요구 2026-12-22 "정보가 부족한 경우에는 되묻는 형태"): 무슨 알림인지 · 언제 · 누구에게 — 글 맨 위 알림 상자 칸(모두 선택이라 건너뛸 수 있다).
 * 종류를 "모름"으로 두면 날짜 · 시작 시각 · 장소 · 대상 가운데 메모에 없는 것만 묻는다. AI 에게 다시 묻지 않는다.
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/make-from-nl.test.ts).
 */
import { ADMISSION_INFO_LIMITS, CLASS_FIELDS, type TemplateCode } from '../post-template.ts';
import { admissionCategoryFrom } from './make-from-pass.ts';
import { CLASS_KEYS, CLASS_LABEL, EVENT_LABEL, MF_TEXT, generalKindFrom, noticeKindOf, type ClassKey, type EventKey, type MfExtracted, type MfField } from './make-from-read.ts';
import { REST_WORD, clearText } from './make-from-sure.ts';
import { readMemo, type MemoRead, type ReadOptions } from './memo-parse.ts';

/** 묻는 칸의 입력 모양(화면이 날짜 고르기 · time-pick · grade-pick … 를 고른다) */
export type AskInput = 'date' | 'time' | 'grade' | 'days' | 'subject' | 'text' | 'month' | 'notice_kind' | 'adm_category';

export interface AskField {
  /** 화면 열쇠: 읽기 전은 b.{칸}, 읽은 뒤는 make-from-read 칸 열쇠(c.0.grade · ev.date) */
  key: string;
  label: string;
  input: AskInput;
  /** 글 만들기 화면 · 검사에서 꼭 있어야 하는 칸인지(읽은 뒤 빠진 칸 이름표 (필수)/(선택) — PR #321 채점 D1). 읽기 전 물음은 모두 답하지 않아도 되므로 넣지 않는다 */
  required?: boolean;
  /** 칸 아래 한 줄(자료에 있던 긴 글 등). 없으면 입력 모양의 도움말만 */
  hint?: string;
}

export const MF_ASK_TEXT = {
  /** 요일 칸에 적은 글을 요일로 읽지 못함 */
  daysBad: '요일을 알아보지 못했습니다. "화, 목"이나 "화목"처럼 월~일 가운데에서 적어 주세요.',
  /** "화-목" · "화~목": 뜻이 둘이라 고르게 한다 */
  daysWhich: (list: string, range: string, all: string) => `${list}인가요, ${range}(${all})인가요?`,
  title: '빠진 것만 알려 주세요',
  help: '자료가 짧아 읽을 것이 적습니다. 아는 것만 넣고 [넣고 읽기]를 누르세요. 모르면 [이대로 읽기].',
  /** 종류를 "모름"으로 둔 때 */
  pick: '위 [무엇을 만들까요?]를 고르면 그 종류에 맞는 칸으로 바뀝니다. 몰라도 아래 칸만 넣고 읽을 수 있습니다.',
  skip: '이대로 읽기',
  send: '넣고 읽기',
  missing: (n: number) => `빠진 것 ${n}가지`,
  more: (n: number) => `나머지 ${n}칸은 다음 걸음에서 넣습니다.`,
  later: '나중에 넣기',
  /** AI 꺼짐 화면에 남겨 두는 되묻기 답(읽기 전용 — [직접 쓰기]로 함께 넘긴다) */
  kept: '되묻기에 적어 둔 답',
  keptHelp: '[직접 쓰기]를 누르면 메모와 함께 가져갑니다.',
} as const;

/** 짧은 자료 기준(띄어쓰기 뺀 글자 수) */
export const THIN_CHARS = 40;
/** 읽은 뒤 묻는 칸 상한 */
export const ASK_MAX = 8;

/** 자료가 짧거나 규칙 읽기로 아무것도 못 읽었나(AI 부르기 전 되묻기) */
export function tooThin(text: string, opts: ReadOptions): boolean {
  if ([...text.replace(/\s+/g, '')].length < THIN_CHARS) return true;
  return readMemo(text, opts).status !== 'read';
}

/** 칸 → 입력 모양 */
const CLASS_INPUT: Readonly<Record<ClassKey, AskInput>> = {
  name: 'text',
  subject: 'subject',
  grade: 'grade',
  days: 'days',
  start_time: 'time',
  end_time: 'time',
  start_date: 'date',
};
const EVENT_INPUT: Readonly<Record<EventKey, AskInput>> = {
  date: 'date',
  end_date: 'date',
  start_time: 'time',
  end_time: 'time',
  place: 'text',
  target: 'text',
  capacity: 'text',
};
/** 학급개설안내 필수 칸(post-template.ts CLASS_FIELDS 의 required — 틀이 바뀌면 같이 바뀐다) */
export const CLASS_REQUIRED: readonly ClassKey[] = CLASS_FIELDS.filter((f) => f.required && (CLASS_KEYS as readonly string[]).includes(f.key)).map((f) => f.key as ClassKey);
/** 설명회 · 간담회 · 행사에서 묻는 칸(계획서 7절: 날짜 · 시각 · 장소 · 대상) */
export const EVENT_ASK: readonly EventKey[] = ['date', 'start_time', 'place', 'target'];
/** 그 가운데 글 만들기 · 검사(post-event-input.ts)가 꼭 받는 칸 — 일시(날짜 · 시작 시각)만. 장소 · 대상은 (선택) */
export const EVENT_REQUIRED: readonly EventKey[] = ['date', 'start_time'];

/** 빠진 칸 상자 안내 갈래: 모두 필수 · 모두 선택 · 섞임 */
export function missingKind(items: readonly AskField[]): 'required' | 'optional' | 'mixed' {
  const req = items.filter((f) => f.required).length;
  return req === items.length ? 'required' : req === 0 ? 'optional' : 'mixed';
}

/** 일반 공지에서 묻는 칸(글 맨 위 알림 상자: 무슨 알림 · 언제 · 누구에게) */
export const GENERAL_ASK = [
  { name: 'kind', label: '무슨 알림인가요', input: 'notice_kind' },
  { name: 'date', label: '언제인가요(날짜)', input: 'date' },
  { name: 'target', label: '누구에게 알리나요(대상)', input: 'text' },
] as const satisfies readonly { name: string; label: string; input: AskInput }[];

/** 통합 입시정보 필수 두 칸(분류 · 어떤 내용 — 글 만들기 화면 admission-fields.ts 와 같은 이름) */
export const ADMISSION_ASK = [
  { name: 'category', label: '분류(영재학교 · 과학고 · 영재교육원 · 일반)', input: 'adm_category' },
  { name: 'topic', label: '어떤 내용인가요', input: 'text' },
] as const satisfies readonly { name: string; label: string; input: AskInput }[];

/** 메모 끝에 붙일 줄의 이름표(규칙 읽기 · 서버 맞대기가 읽는 꼴) */
const LINE_LABEL: Readonly<Record<string, string>> = {
  kind: '알림 종류',
  category: '분류',
  topic: '어떤 내용',
  name: '반 이름',
  subject: '과목',
  grade: '학년',
  days: '요일',
  start_time: '시간',
  end_time: '끝 시간',
  start_date: '개강일',
  date: '날짜',
  place: '장소',
  target: '대상',
  month: '달',
};

/**
 * 규칙 읽기가 값으로 뽑지는 못해도 메모에 적혀 있는 것을 알아보는 낱말(물을지 말지만 정한다 — 값으로 쓰지 않는다. 값은 AI 가 읽고, 못 읽으면 ③에서 묻는다. PR 340 채점 −1).
 * "한시적" · "두 시간" · "초등학교 앞"은 시각 · 대상이 아니다.
 */
const TIME_WORD = /정오|(?<![가-힣])(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)\s?시(?=\s?반(?![가-힣])|\s?(?:쯤|경|무렵|정도|정각|부터|까지|이후|이전|시작)|에|\s(?!간)|$|[,.~)])/mu;
/** 장소가 아니라 그곳의 일 · 물건 이야기("본관 도색" · "3층 화장실 공사" · "센터에서 알립니다") */
const NOT_PLACE_AFTER = String.raw`(?!(?:에서|으로|로)?\s*(?:화장실|복도|계단|도색|공사|청소|수리|점검|이전|교재|교구|소음|휴관|이용|사용|운영|안내(?!\s*데스크)|신청|예약|소식|공지|알려|알립|알림|드립|보냅|전합|준비|마련|제공|발송|배부))`;
/** 방 이름 */
const ROOM = '(?:강당|강의실|세미나실|회의실|상담실|시청각실|실험실|체험실|다목적실|도서관|체육관|문화회관|구민회관|주민센터|아트홀|로비)';
const GRADE = String.raw`(?:(?:예비\s?)?[초중고]\s?\d|초등|중등|고등|전\s?학년)`;
const PLACE_WORD = new RegExp(
  [
    // 방 · 건물 이름
    String.raw`${ROOM}${NOT_PLACE_AFTER}`,
    // "강당에서 안내 초6" · "강의실에서 신청자만"은 그 자리에서 하는 일("강당에서 안내드립니다"는 알리는 말)
    String.raw`(?:${ROOM}|\d\s?교실|\d\s?층)에서\s*(?:신청자|예약자|안내(?![가-힣]|\s+(?:드|말씀)))`,
    // 다른 말에 자주 붙는 말은 자리를 가리키는 토씨까지 있을 때만("영재교실 교재" · "본관 도색" · "센터 소식"은 장소가 아님)
    String.raw`(?:교실|(?<![가-힣])(?:본관|별관|본원)|센터)\s?(?:에서|으로|로)(?![가-힣])${NOT_PLACE_AFTER}`,
    // 토씨가 없어도 장소(PR 342 채점 −1): 번호 붙은 교실 · 학년이 바로 뒤에 오는 교실 · 건물 · 시각이나 학년 바로 뒤의 건물
    String.raw`\d\s?교실${NOT_PLACE_AFTER}`,
    String.raw`교실\s+${GRADE}(?![^\n]*(?:모집|접수|개강))`,
    String.raw`(?<![가-힣])(?:본관|별관|본원)\s+${GRADE}`,
    String.raw`(?:\d\s?시|시\s?반|\d\s?분|:\d\d|[초중고]\s?\d)\s+(?:본관|별관|본원)(?![가-힣])${NOT_PLACE_AFTER}`,
    String.raw`(?:지하\s?)?\d\s?층${NOT_PLACE_AFTER}`,
    String.raw`(?<!\d)\d{3,4}\s?호(?![가-힣])${NOT_PLACE_AFTER}|\d{3,4}\s?호(?:에서|로)`,
    // 온라인으로 여는 자리
    String.raw`(?<![가-힣])줌\s?(?:으로|에서|(?:화상\s?)?(?:회의|강의|설명회|간담회))|온라인\s?(?:으로|에서|설명회|간담회|강의|수업)|비대면으로|(?<![a-z])zoom(?![a-z])`,
  ].join('|'),
  'iu',
);
const TARGET_WORD = /학부모|재원생|신입생|초등학생|중학생|고등학생|(?:초등|중등|고등)(?!\s?학교|학)|예비\s?(?:초|중|고)|유치부|전\s?학년|고학년|저학년|누구나/u;

/** 종류를 "모름"으로 둔 메모에 이미 있는 칸인가(대상은 학년만 있어도 있는 것으로 본다) */
const memoHas: Readonly<Partial<Record<EventKey, (m: MemoRead) => boolean>>> = {
  date: (m) => m.dates.length > 0,
  start_time: (m) => m.times.length > 0 || TIME_WORD.test(m.text),
  place: (m) => m.places.length > 0 || PLACE_WORD.test(m.text),
  target: (m) => m.targets.length > 0 || m.grades.length > 0 || TARGET_WORD.test(m.text),
};

/** 종류를 골랐을 때 메모에 이미 있는 칸인가 — 적은 것을 또 묻지 않는다(만들기 걷기 1226: "3월 센터 소식"이라 적었는데 소식지 달을 물었다) */
const pickedHas: Readonly<Record<string, (m: MemoRead) => boolean>> = {
  name: (m) => m.names.length > 0,
  subject: (m) => m.subjects.length > 0,
  grade: (m) => m.grades.length > 0,
  days: (m) => m.days.length > 0,
  start_date: (m) => m.dates.length > 0,
  kind: (m) => Boolean(generalKindFrom(m.text)),
  category: (m) => Boolean(admissionCategoryFrom(m.text)),
  // 달이 여럿이거나 일정과 어긋나면 ③ 이 다시 묻는다(make-from-nl.ts pickMonth)
  month: (m) => m.dates.length > 0 || /(?<!\d)(?:1[0-2]|0?[1-9])\s?월(?!\d)/u.test(m.text),
};
/**
 * 메모에서 뜻이 뚜렷한 것만(PR 401 채점 뒤): "1월 5일이 아니라" · "수학 말고" · "지난 3월" · "장소는 미정"처럼 부정 · 조건 · 지난 일인 문장의 값, 마감 날짜("1월 5일까지"),
 * 쉬는 요일("화요일은 쉽니다")은 적은 것으로 보지 않고 묻는다
 */
function sureOf(m: MemoRead): MemoRead {
  const text = clearText(m.text);
  const keep = <T extends { start: number; end: number; quote: string }>(list: T[]): T[] => list.filter((f) => text.slice(f.start, f.end) === f.quote);
  const after = (f: { end: number }) => text.slice(f.end, f.end + 12);
  const lineOf = (f: { start: number; end: number }) => text.slice(text.lastIndexOf('\n', f.start - 1) + 1).split('\n')[0];
  return {
    ...m,
    text,
    dates: keep(m.dates).filter((f) => !/^\s*(?:\([월화수목금토일]\)\s*)?(?:까지|이전|전까지|마감)/.test(after(f)) || f.value.end !== ''),
    times: keep(m.times),
    grades: keep(m.grades),
    days: keep(m.days).filter((f) => !REST_WORD.test(lineOf(f))),
    subjects: keep(m.subjects),
    names: keep(m.names),
    places: keep(m.places),
    targets: keep(m.targets),
  };
}
const known = (name: string, read: MemoRead | null): boolean => Boolean(read && (memoHas[name as EventKey] ?? pickedHas[name])?.(name === 'kind' ? read : sureOf(read)));

/**
 * AI 부르기 전에 물을 칸(종류를 골랐으면 그 틀의 칸) 가운데 메모(read)에 없는 것. 종류가 "모름"(null)이면 어느 종류에나 쓰이는 네 칸(날짜 · 시작 시각 · 장소 · 대상) 가운데 메모(read)에 없는 것만 —
 * 칸 이름이 설명회와 같아 뒤에 종류를 골라도 적은 답이 남는다. 다 있으면 빈 목록(묻지 않고 읽는다).
 */
export function beforeAsks(template: TemplateCode | 'newsletter' | null, read: MemoRead | null = null): AskField[] {
  if (template === 'class_open') return CLASS_REQUIRED.filter((k) => !known(k, read)).map((k) => ({ key: `b.${k}`, label: CLASS_LABEL[k], input: CLASS_INPUT[k] }));
  if (template === null || template === 'event_notice') return EVENT_ASK.filter((k) => !known(k, read)).map((k) => ({ key: `b.${k}`, label: EVENT_LABEL[k], input: EVENT_INPUT[k] }));
  if (template === 'newsletter') return known('month', read) ? [] : [{ key: 'b.month', label: '소식지 달', input: 'month' }];
  if (template === 'general_notice') return GENERAL_ASK.filter((f) => !known(f.name, read)).map((f) => ({ key: `b.${f.name}`, label: f.label, input: f.input }));
  if (template === 'admission_info') return ADMISSION_ASK.filter((f) => !known(f.name, read)).map((f) => ({ key: `b.${f.name}`, label: f.label, input: f.input }));
  return [];
}

/**
 * 넣은 값 → 메모 끝에 붙일 줄("날짜: 2027-01-05"). 빈 값은 뺀다. 줄바꿈은 빈칸으로(한 칸 한 줄).
 * values 의 열쇠는 beforeAsks 의 key(b.date …) 또는 칸 이름(date …).
 */
export function askLines(values: Readonly<Record<string, string | readonly string[]>>): string {
  const out: string[] = [];
  for (const [k, v] of Object.entries(values)) {
    const name = k.replace(/^b\./, '');
    const label = LINE_LABEL[name];
    const text = (Array.isArray(v) ? v.join(', ') : String(v)).replace(/\s+/g, ' ').trim();
    if (label && text) out.push(`${label}: ${text}`);
  }
  return out.join('\n');
}

const DAYS = '월화수목금토일';
const tidyDays = (raw: string) =>
  raw
    .replace(/매주/gu, ' ')
    .replace(/([월화수목금토일])요일/gu, '$1')
    .replace(/([월화수목금토일])\s*(?:과|와|및)(?=\s|[월화수목금토일])/gu, '$1 ');
const DAY_SPAN = /([월화수목금토일])\s*[~～∼〜\-‐‑‒–—―−]\s*([월화수목금토일])/gu;
/**
 * 되묻기 "요일" 칸에 적은 글 → 월~일 순서의 요일 목록. "월수" · "화목토" · "월요일 수요일" · "월, 수" · "매주 월 · 수"를 받는다.
 * 두 요일 사이의 줄표 · 물결("화-목")은 뜻이 둘(화와 목 / 화부터 목까지)이라 값으로 넣지 않고 null — 화면이 daysChoice 로 묻는다(PR 345 채점 −1).
 * 요일이 아닌 말이 섞였으면 짐작하지 않고 null(그 자리에서 알린다 — 전체 점검 12-24 2절 1번: 받아 놓고 다음 화면에서 막혔다).
 */
export function readDays(raw: string): string[] | null {
  // "월-화"처럼 이웃한 두 요일은 두 뜻이 같다
  const near = tidyDays(raw).replace(DAY_SPAN, (all, a: string, b: string) => (DAYS.indexOf(b) - DAYS.indexOf(a) === 1 ? a + b : all));
  const s = near.replace(/[\s,·・/、.]+/gu, '');
  if (!s || [...s].some((c) => !DAYS.includes(c))) return null;
  return [...DAYS].filter((c) => s.includes(c));
}

/** "화-목"처럼 두 요일 사이에 줄표 · 물결이 있는 글의 두 뜻: list = 적힌 요일만, range = 사이 요일까지. 그런 글이 아니거나 다른 말이 섞였으면 null */
export function daysChoice(raw: string): { list: string[]; range: string[]; ask: string } | null {
  const s = tidyDays(raw);
  const spans = [...s.matchAll(DAY_SPAN)];
  const list = readDays(s.replace(DAY_SPAN, '$1 $2'));
  if (!spans.length || !list || spans.some(([, a, b]) => DAYS.indexOf(a) >= DAYS.indexOf(b))) return null;
  const range = readDays(s.replace(DAY_SPAN, (_, a: string, b: string) => DAYS.slice(DAYS.indexOf(a), DAYS.indexOf(b) + 1))) ?? list;
  const short = spans.length === 1 && list.length === 2 ? list.join(' ~ ') : raw.trim();
  return { list, range, ask: MF_ASK_TEXT.daysWhich(list.join(' · '), short, range.join(' · ')) };
}

const emptyOf = (f: MfField | undefined) => !f || f.status === 'empty';

/**
 * AI 가 읽은 뒤 빠진 필수 칸(고른 틀 기준). 학급개설안내는 반마다, 반이 없으면 반 1 칸을 묻는다.
 * 설명회는 날짜 · 시작 시각 · 장소 · 대상. 일반 공지는 무슨 알림 · 언제 · 누구에게(text = 보낸 자료 글 — 알림 종류 낱말 찾기).
 * 소식지는 make-from-nl.ts nlAsks 가 묻는다. 그 밖의 틀은 묻지 않는다. 최대 ASK_MAX 칸, 넘는 수는 more.
 */
export function missingAsks(x: MfExtracted, template: TemplateCode, text = ''): { items: AskField[]; more: number } {
  const all: AskField[] = [];
  if (template === 'class_open') {
    const classes = x.facts.classes.length ? x.facts.classes : [null];
    classes.forEach((c, i) =>
      CLASS_REQUIRED.forEach((k) => {
        if (emptyOf(c?.[k])) all.push({ key: `c.${i}.${k}`, label: `${MF_TEXT.classN(i + 1)} ${CLASS_LABEL[k]}`, input: CLASS_INPUT[k], required: true });
      }),
    );
  }
  if (template === 'event_notice') {
    EVENT_ASK.forEach((k) => {
      if (emptyOf(x.facts.event?.[k])) all.push({ key: `ev.${k}`, label: EVENT_LABEL[k], input: EVENT_INPUT[k], required: EVENT_REQUIRED.includes(k) });
    });
  }
  if (template === 'general_notice') {
    const ev = x.facts.event;
    const kindKnown = Boolean(noticeKindOf(typeof x.facts.notice_kind?.value === 'string' && x.facts.notice_kind.status !== 'empty' ? x.facts.notice_kind.value : '') || generalKindFrom(text));
    const dateKnown = !emptyOf(ev?.date) || x.facts.dates.filter((d) => !emptyOf(d.date)).length === 1;
    for (const f of GENERAL_ASK) {
      if (f.name === 'kind' && !kindKnown) all.push({ key: 'gn.kind', label: f.label, input: f.input, required: false });
      if (f.name === 'date' && !dateKnown) all.push({ key: 'ev.date', label: f.label, input: f.input, required: false });
      if (f.name === 'target' && emptyOf(ev?.target)) all.push({ key: 'ev.target', label: f.label, input: f.input, required: false });
    }
  }
  if (template === 'admission_info') {
    const known = (f: MfField | undefined) => !emptyOf(f) && typeof f?.value === 'string' && f.value.trim() !== '';
    const catKnown = known(x.facts.adm_category) || Boolean(admissionCategoryFrom(`${text}\n${x.title}`));
    const topicKnown = known(x.facts.adm_topic) || (x.title.trim() !== '' && [...x.title.trim()].length <= ADMISSION_INFO_LIMITS.topic);
    if (!catKnown) all.push({ key: 'ad.category', label: ADMISSION_ASK[0].label, input: ADMISSION_ASK[0].input, required: true });
    if (!topicKnown) all.push({ key: 'ad.topic', label: ADMISSION_ASK[1].label, input: ADMISSION_ASK[1].input, required: true });
  }
  return { items: all.slice(0, ASK_MAX), more: Math.max(0, all.length - ASK_MAX) };
}
