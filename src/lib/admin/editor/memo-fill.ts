/**
 * 메모 → 칸 채우기(W-C, 계획서 Rw7Kp3Nx9Bq2Lt5 1-4 · 1-7 "되돌리기"). 학급개설안내 반 칸 · 설명회 일정 칸.
 *
 * - 읽기는 ../memo-parse.ts(W-A, AI 없음, 브라우저 안에서 바로)가 한다. 이 파일은 읽은 값을 지금 칸 값과 맞대어 "채우기 계획"을 만든다.
 * - 지키는 것(계획서 1-4 규칙 · 1-7 되돌리기)
 *   1. 이미 값이 든 칸은 덮어쓰지 않는다. 메모 값이 다르면 differs 표시만 하고 [메모 값 쓰기]로 운영실이 고른다.
 *   2. 메모에 없는 값은 만들지 않는다. 빈칸은 missing("메모에 없음")으로 보인다. 한 줄 설명은 메모에서 읽지 않는다.
 *   3. 짐작(memo-parse GuessKind: 연도 · 오후 · 오전 · 쯤 · 여러 반 공통 · 예비 학년 · 요일 다름 · 종류 짐작)으로 채운 칸은 guess(노란 칸) —
 *      [맞음]을 누르거나 값을 고치기 전에는 다음 걸음으로 가지 않는다(write.ts).
 *   4. 칸마다 메모의 원문 조각(quote)을 붙인다. quote 는 화면 메모리에만 두고 기기 보관본에는 넣지 않는다(PendingGuess 는 quote 없음).
 * - 화면 조각(markEl)은 표시 한 덩어리만 그린다. 어디에 붙일지 · 언제 다시 그릴지는 write.ts 가 정한다.
 * data-memo-mark · data-memo-key · data-memo-ok · data-memo-fix · data-memo-use 로 시험한다(write.e2e.mjs).
 */
import { DAYS, MAX_CLASSES, type ClassRow } from '../../post-template.ts';
import { GUESS_TEXT, UNREAD_TEXT, dateText, type ClassesRead, type EventRead, type Found, type GuessKind } from '../memo-parse.ts';
import type { EventForm } from '../post-event-input.ts';
import { emptyClass, type ClassMarkKey } from './classes.ts';
import { extractTargetGrades, mentionsEnrolled } from './grade-pick.ts';
import { kindMention, kindOfText, kindUnsure } from '../event-kind.ts';
import { EVENT_KIND_LABEL, isEventKind } from '../../post-event.ts';
import { DEADLINE_TEXT, problemText, type Deadline } from '../event-deadline.ts';
import { h } from '../dom.ts';

/** 메모 칸 안내(계획서 1-7 "안내 문구") */
export const FILL_TEXT = {
  label: '메모 붙여넣기',
  help: '핵심 정보를 적거나 붙여 넣으세요. 대충 써도 됩니다. 학생 이름 · 전화번호는 적지 마세요.',
  fill: '칸 채우기',
  undo: '채우기 되돌리기',
  undone: '채우기 전 값으로 되돌렸습니다.',
  ok: '맞음',
  /** 노란 칸이 둘 이상일 때 한 번에 확인(되돌릴 수 있다) */
  okAll: (n: number) => `노란 칸 ${n}곳 모두 맞음`,
  okAllUndo: '모두 맞음 되돌리기',
  okAllDone: (n: number) => `노란 칸 ${n}곳을 맞음으로 했습니다. 틀린 곳이 있으면 [모두 맞음 되돌리기]를 누르세요.`,
  okAllUndone: '모두 맞음을 되돌렸습니다. 노란 칸을 하나씩 확인해 주세요.',
  fix: '고치기',
  use: '메모 값 쓰기',
  differs: '메모 값과 다릅니다',
  missing: '메모에 없음',
  confirmed: '확인함',
  keep: '메모는 이 기기에 보관하지 않습니다. 화면을 닫으면 사라집니다.',
  personal: (n: number) => `메모에 전화번호 · 이메일 · 학생 이름으로 보이는 곳이 ${n}곳 있습니다. 칸에는 넣지 않지만 메모에서 지워 주세요.`,
  /**
   * 칸 채우기 결과 한 줄. left = 지금 남은 노란 칸 수(확인할 때마다 줄어든다), hadGuesses = 채울 때 노란 칸이 있었는지
   * (있었는데 0곳이 되면 끝난 상태 문구).
   */
  result: (filled: number, left: number, differs: number, hadGuesses: boolean = left > 0) =>
    [
      filled ? `칸 ${filled}개를 채웠습니다.` : '새로 채운 칸이 없습니다.',
      left ? `노란 칸 ${left}곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.` : hadGuesses ? '노란 칸을 모두 확인했습니다.' : '',
      differs ? `이미 넣은 값과 메모 값이 다른 칸 ${differs}곳은 그대로 두었습니다.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  same: '메모에서 읽은 값이 이미 칸에 들어 있습니다.',
  /** 다음 걸음으로 갈 때 남은 노란 칸 */
  pending: (n: number) => `노란 칸 ${n}곳을 아직 확인하지 않았습니다. 맞으면 [맞음]을, 아니면 [고치기]를 누르세요.`,
  unreadTitle: '메모에서 칸에 넣지 않은 곳',
  pastOpen: '지난 글에서 반 가져오기',
  pastClose: '지난 글 닫기',
  pastLoading: '지난 개강반 글을 불러오는 중…',
  pastNone: '이 센터의 지난 개강반 글이 없습니다.',
  pastHelp: '반 이름 · 과목 · 학년 · 요일 · 시각 · 한 줄 설명을 가져옵니다. 개강일은 비워 둡니다. 새 개강일을 넣어 주세요.',
  pastUse: '이 반 다시 열기',
  /** 이름이 이미 "반"으로 끝나면("중1 심화반" · "지난 반") 뒤에 "반"을 또 붙이지 않는다 */
  pastAdded: (name: string, at: number) =>
    `반 ${at}에 ${name ? (/반$/.test(name) ? `"${name}"` : `"${name}" 반`) : '이름 없는 반'}을 넣었습니다. 개강일은 비워 두었습니다. 새 개강일을 넣어 주세요.`,
  pastFull: `반은 ${MAX_CLASSES}개까지입니다. 반을 빼고 다시 누르세요.`,
} as const;

/** 노란 칸 옆 짧은 말(긴 설명은 GUESS_TEXT) */
export const GUESS_SHORT: Readonly<Record<GuessKind, string>> = {
  year: '연도 짐작',
  pm: '오후로 읽음',
  am: '오전으로 읽음',
  approx: '어림한 값',
  shared: '여러 반 공통',
  prep: '예비 학년',
  weekday: '요일 다름',
  kind: '종류 짐작',
  title: '제목 짐작',
};

export type MarkState = 'filled' | 'guess' | 'differs' | 'missing';

/** 칸 하나의 채우기 표시 */
export interface FillMark {
  state: MarkState;
  /** 메모에서 읽은 값(칸 값과 같은 모양: 요일은 "월,화", 일시는 YYYY-MM-DDTHH:mm). missing 은 '' */
  value: string;
  /** 메모 원문 조각(여럿이면 " · "로 이음). 새로 고침으로 되살린 표시는 '' */
  quote: string;
  guess: GuessKind[];
}

/** 칸 이름: 반 칸은 "0.start_date"(0부터 센 반 번호 · 칸), 설명회 칸은 "ev.at" */
export type MarkKey = string;
export const classMarkKey = (index: number, key: ClassMarkKey): MarkKey => `${index}.${key}`;

/** 반 복사(classes.ts copyClass) 때 비우는 칸 — 값이 없으니 표시도 가져가지 않는다 */
export const COPY_CLEARED_KEYS: readonly ClassMarkKey[] = ['start_date'];

/**
 * 반 순서가 바뀐 뒤(옮기기 · 빼기 · 복사 · 더하기) 반 칸 표시를 그 반을 따라 옮긴다.
 * order[새 번호] = 옛 번호(새로 생긴 반 · 복사본은 null). 뺀 반의 표시는 버린다. 설명회 칸(ev.*)은 그대로.
 * 반 번호로만 붙이면 옮긴 뒤 옆 반(같은 값)에 "메모에서 읽음 · 확인함" 표시가 붙을 수 있어서다(채점 103 작음 4).
 *
 * copies[새 번호] = 복사해 온 원래 반의 옛 번호(복사본만, 나머지는 null · 없음). 복사본은 값을 그대로 가져가므로 그 칸의 표시도
 * 같은 상태로 따로(객체를 나눠) 가져간다 — 노란 칸(짐작 값)은 복사본에서도 [맞음]을 받아야 하고, 이미 확인한 칸은 확인한 채로.
 * 복사 때 비우는 칸(COPY_CLEARED_KEYS, 개강일)은 표시도 없다. 원래 반을 빼도 짐작 값이 확인 없이 남는 길이 없게 한다(재채점 103 작음).
 */
export function remapClassMarks<T extends object>(
  marks: ReadonlyMap<MarkKey, T>,
  order: readonly (number | null)[],
  copies: readonly (number | null)[] = [],
): Map<MarkKey, T> {
  const to = new Map<number, number>();
  order.forEach((old, now) => {
    if (old !== null) to.set(old, now);
  });
  const out = new Map<MarkKey, T>();
  for (const [key, m] of marks) {
    const cm = /^(\d+)\.([a-z_]+)$/.exec(key);
    if (!cm) {
      out.set(key, m);
      continue;
    }
    const old = Number(cm[1]);
    const now = to.get(old);
    if (now !== undefined) out.set(`${now}.${cm[2]}`, m);
    if ((COPY_CLEARED_KEYS as readonly string[]).includes(cm[2])) continue;
    copies.forEach((src, at) => {
      if (src === old && order[at] === null) out.set(`${at}.${cm[2]}`, { ...m });
    });
  }
  return out;
}

export type EventFillKey = 'at' | 'end' | 'apply' | 'location' | 'target' | 'capacity';
export const EVENT_FILL_KEYS: readonly EventFillKey[] = ['at', 'end', 'apply', 'location', 'target', 'capacity'];
export const eventMarkKey = (key: EventFillKey): MarkKey => `ev.${key}`;
/** 설명회 제목 칸 표시(제목은 일정 칸이 아니라 글 제목 state.title — 관리자 점검 1220 (가) 7) */
export const EVENT_TITLE_KEY: MarkKey = 'ev.title';
/** 종류 칸 표시(처음부터 "설명회"가 골라져 있어 빈칸으로 가를 수 없다 — planEventFill kindSet) */
export const EVENT_KIND_KEY: MarkKey = 'ev.kind';
/** 메모에서 못 찾은 칸에 무엇을 넣을지(그 칸 아래 "메모에 없음" 옆) */
export const MISSING_HINT: Readonly<Record<MarkKey, string>> = {
  [EVENT_TITLE_KEY]: '메모에서 행사 이름(설명회 · 간담회 · 행사 …)을 찾지 못했습니다. 제목 칸에 적어 주세요. 예: 겨울방학 영재원 대비 설명회',
};

export const CLASS_FILL_KEYS: readonly ClassMarkKey[] = ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date'];

const CLASS_LABEL: Readonly<Record<ClassMarkKey, string>> = {
  name: '반 이름',
  subject: '과목',
  grade: '대상 학년',
  days: '요일',
  start_time: '시작 시각',
  end_time: '끝 시각',
  start_date: '개강일',
};

/** 요일 목록 → 칸 비교용 글자(월~일 순서, 목록 밖 요일은 뒤에) */
export function daysText(days: readonly string[]): string {
  const known = DAYS.filter((d) => days.includes(d));
  const other = days.filter((d) => !(DAYS as readonly string[]).includes(d));
  return [...known, ...other].join(',');
}

/** 반 칸의 지금 값(비교용 글자, 앞뒤 빈칸 뺌) */
export function classValue(row: ClassRow, key: ClassMarkKey): string {
  return key === 'days' ? daysText(row.days) : String(row[key] ?? '').trim();
}

/** 반 칸에 비교용 글자 값을 넣는다(요일은 "월,화" → 목록) — [메모 값 쓰기] */
export function setClassValue(row: ClassRow, key: ClassMarkKey, value: string): void {
  if (key === 'days') row.days = value ? value.split(',') : [];
  else row[key] = value;
}

/** 표시가 지금 칸 값에 비추어 아직 유효한가 — 운영실이 값을 고치면 짐작 · 출처 표시는 사라지고, 메모 값으로 바꾸면 differs 가 filled 가 된다 */
export function liveState(mark: FillMark, current: string): MarkState | null {
  const cur = current.trim();
  if (mark.state === 'missing') return cur ? null : 'missing';
  // 손으로 메모 값과 같게 고쳤다: 운영실이 넣은 값이라 노란 칸으로 두지 않는다([메모 값 쓰기]는 write.ts 가 상태를 guess · filled 로 바꾼다)
  if (mark.state === 'differs') return cur === mark.value ? 'filled' : cur ? 'differs' : null;
  return cur === mark.value ? mark.state : null;
}

export interface FillPlan<T> {
  /** 채운 뒤 값 */
  next: T;
  marks: Map<MarkKey, FillMark>;
  filled: number;
  guesses: number;
  differs: number;
  /** 칸에 넣지 못한 곳(읽지 못한 글 · 값이 둘 이상 · 칸 없는 값) — 화면에 그대로 보인다 */
  notes: string[];
}

const quoteOf = (...fs: (Found<unknown> | undefined)[]): string =>
  [...new Set(fs.filter((f): f is Found<unknown> => Boolean(f)).map((f) => f.quote.trim()))].join(' · ');

function unreadNotes(read: ClassesRead['read']): string[] {
  return read.unread.filter((u) => u.reason !== 'noDate').map((u) => `"${u.quote.trim()}" — ${UNREAD_TEXT[u.reason]}`);
}

/** 한 칸 맞대기: 빈칸이면 채우고, 같으면 출처만, 다르면 differs */
function settle(marks: Map<MarkKey, FillMark>, key: MarkKey, current: string, memoValue: string, quote: string, guess: GuessKind[], put: (v: string) => void, count: { filled: number; guesses: number; differs: number }): void {
  const cur = current.trim();
  if (!cur) {
    put(memoValue);
    count.filled++;
    if (guess.length) count.guesses++;
    marks.set(key, { state: guess.length ? 'guess' : 'filled', value: memoValue, quote, guess });
  } else if (cur === memoValue) {
    // 손으로 넣은 값과 같다: 운영실이 이미 확인한 값이라 짐작이어도 노란 칸으로 두지 않는다
    marks.set(key, { state: 'filled', value: memoValue, quote, guess: [] });
  } else {
    count.differs++;
    marks.set(key, { state: 'differs', value: memoValue, quote, guess });
  }
}

/**
 * 반 칸 채우기 계획. 메모의 n 번째 반 → n 번째 반 칸(없으면 새 반, MAX_CLASSES 까지). 메모에 반이 적으면 남는 반 칸은 그대로.
 * 메모에 없는 칸은 지금 비어 있을 때만 missing 표시.
 */
export function planClassFill(current: readonly ClassRow[], read: ClassesRead, max: number = MAX_CLASSES): FillPlan<ClassRow[]> {
  const next = current.map((r) => ({ ...r, days: [...r.days] }));
  const marks = new Map<MarkKey, FillMark>();
  const count = { filled: 0, guesses: 0, differs: 0 };
  const notes = unreadNotes(read.read);
  read.classes.forEach((c, i) => {
    if (i >= max) {
      if (i === max) notes.push(`반은 ${max}개까지라 메모의 ${max + 1}번째 반부터는 넣지 않았습니다.`);
      return;
    }
    if (!next[i]) next[i] = emptyClass();
    const row = next[i];
    for (const key of CLASS_FILL_KEYS) {
      const f = c[key] as Found<string | string[]> | undefined;
      const mk = classMarkKey(i, key);
      if (!f) {
        if (!classValue(row, key)) marks.set(mk, { state: 'missing', value: '', quote: '', guess: [] });
        continue;
      }
      const memoValue = Array.isArray(f.value) ? daysText(f.value) : f.value.trim();
      settle(marks, mk, classValue(row, key), memoValue, quoteOf(f), [...f.guess], (v) => setClassValue(row, key, v), count);
    }
    for (const cf of c.conflicts) {
      const label = CLASS_LABEL[cf.field as ClassMarkKey];
      if (label) notes.push(`반 ${i + 1} ${label}: 메모에 서로 다른 값(${cf.found.map((x) => `"${x.quote.trim()}"`).join(', ')})이 있어 비워 두었습니다.`);
    }
  });
  return { next, marks, ...count, notes };
}

/** 설명회 일정 칸의 지금 값(비교용) */
export function eventValue(form: EventForm, key: EventFillKey): string {
  return String(form[key] ?? '').trim();
}

/**
 * 설명회 · 간담회 칸 채우기 계획(일시 · 끝 시각 · 장소 · 대상 · 정원). 일시는 날짜와 시작 시각이 둘 다 메모에 있을 때만 채운다
 * (한쪽만 있으면 지어내지 않고 notes 에 남긴다). 여러 날 행사의 끝 날 · 준비물은 칸이 없어 notes 에만.
 * 재원생 대상(enrolled_only)은 채우지 않는다 — 메모에 "재원생"이 있으면 enrolledHint 만 true(화면이 체크 옆에 알림, 관리자가 직접 고름).
 * 종류: 메모에 행사 이름이 있을 때만 자료로 만들기와 같은 규칙(../event-kind.ts)으로 고른다. kindSet(사람이 골랐거나 저장된 글 · 자료에서 온 값)이면
 * 덮지 않고 differs 표시만 한다.
 * targetLocked(대상 학년 · 재원생 대상을 저장할 수 없는 DB): 대상 학년을 떼어 내지 않고 대상 글 그대로 덧붙이는 말 칸에 넣으며,
 * 두 칸(target_grades · enrolled_only)은 지금 값 그대로 두고 알림도 내지 않는다.
 */
export function planEventFill(
  current: EventForm,
  ev: EventRead,
  base: string,
  opts: { targetLocked?: boolean; title?: string; deadline?: Deadline | null; kindSet?: boolean } = {},
): FillPlan<EventForm> & { enrolledHint: boolean; title: string } {
  const locked = opts.targetLocked === true;
  const next: EventForm = { ...current, target_grades: [...current.target_grades] };
  const marks = new Map<MarkKey, FillMark>();
  const count = { filled: 0, guesses: 0, differs: 0 };
  const notes = unreadNotes(ev.read);
  const put = (key: EventFillKey, f: Found<string> | undefined, value?: string, quote?: string, guess?: GuessKind[]) => {
    const mk = eventMarkKey(key);
    if (!f) {
      if (!eventValue(next, key)) marks.set(mk, { state: 'missing', value: '', quote: '', guess: [] });
      return;
    }
    settle(marks, mk, eventValue(next, key), (value ?? f.value).trim(), quote ?? quoteOf(f), guess ?? [...f.guess], (v) => (next[key] = v), count);
  };
  if (ev.date && ev.start_time) {
    put('at', ev.date, `${ev.date.value}T${ev.start_time.value}`, quoteOf(ev.date, ev.start_time), [...new Set([...ev.date.guess, ...ev.start_time.guess])]);
  } else {
    put('at', undefined);
    if (ev.date) notes.push(`일시: 메모에 시작 시각이 없어 날짜(${dateText(ev.date.value, base)})만으로는 채우지 않았습니다.`);
    if (ev.start_time) notes.push(`일시: 메모에 날짜가 없어 시각(${ev.start_time.value})만으로는 채우지 않았습니다.`);
  }
  put('end', ev.end_time);
  // 신청 마감(../event-deadline.ts): 적혀 있을 때만. 없는 것은 흔한 일이라 "메모에 없음"으로 알리지 않는다
  const dl = opts.deadline;
  if (dl?.value) {
    settle(marks, eventMarkKey('apply'), eventValue(next, 'apply'), dl.value, dl.quote, [...dl.guess], (v) => (next.apply = v), count);
    if (dl.timed) notes.push(`"${dl.quote}" — ${DEADLINE_TEXT.timed}`);
  } else if (dl?.problem) notes.push(problemText(dl));
  put('location', ev.place);
  if (ev.target && locked) {
    put('target', ev.target);
  } else if (ev.target) {
    const split = extractTargetGrades(ev.target.value);
    if (split.grades.length && next.target_grades.length === 0) {
      next.target_grades = split.grades;
      count.filled += 1;
    }
    if (split.rest) put('target', ev.target, split.rest);
    else if (split.grades.length === 0) put('target', ev.target);
  } else {
    put('target', undefined);
  }
  // 재원생 대상은 켜지 않는다(부정문 · 섞인 글을 글자로 가를 수 없다) — 메모에 그 말이 있으면 알림만
  const enrolledHint = !locked && mentionsEnrolled(`${ev.read.text} ${ev.target?.value ?? ''}`);
  put('capacity', ev.capacity);
  // 종류: 행사 이름(제목) · 설명회 · 간담회라는 말이 메모에 있을 때만. 처음 값 "설명회"는 빈칸으로 본다(kindSet 이 아닐 때).
  // 설명회와 간담회가 둘 다 남는 메모는 하나를 채우되 노란 칸으로 묻는다(고른 값이 처음 값 "설명회"와 같아도)
  const kindQuote = ev.title?.quote ?? ev.read.text.split('\n').find((l) => kindMention(l, '설명회') || kindMention(l, '간담회'));
  if (kindQuote) {
    const kind = kindOfText(ev.title?.value ?? '', ev.read.text);
    const guess: GuessKind[] = kindUnsure(ev.read.text) ? ['kind'] : [];
    const keep = opts.kindSet || (next.kind === kind && !guess.length);
    settle(marks, EVENT_KIND_KEY, keep ? next.kind : '', kind, kindQuote.trim(), guess, (v) => (next.kind = v), count);
  }
  // 제목: 메모의 행사 이름(readEventTitle). 손으로 넣은 제목은 덮지 않는다. 못 찾고 비어 있으면 missing(무엇을 넣을지 MISSING_HINT)
  let title = opts.title ?? '';
  if (ev.title) settle(marks, EVENT_TITLE_KEY, title, ev.title.value, quoteOf(ev.title), [...ev.title.guess], (v) => (title = v), count);
  else if (!title.trim()) marks.set(EVENT_TITLE_KEY, { state: 'missing', value: '', quote: '', guess: [] });
  if (ev.end_date) notes.push(`"${ev.end_date.quote.trim()}" — 여러 날 행사의 끝 날은 칸이 없어 넣지 않았습니다. 본문에 적어 주세요.`);
  if (ev.supplies) notes.push(`"${ev.supplies.quote.trim()}" — 준비물은 칸이 없어 넣지 않았습니다. 본문에 적어 주세요.`);
  const label: Record<string, string> = { date: '날짜', time: '시각', place: '장소', target: '대상', capacity: '정원', supplies: '준비물' };
  for (const c of ev.conflicts) notes.push(`${label[c] ?? c}: 메모에 서로 다른 값이 있어 비워 두었습니다.`);
  return { next, marks, ...count, notes, enrolledHint, title };
}

/** 기기 보관본에 남기는 노란 칸(원문 조각 없이 — 메모 글자를 보관하지 않는다) */
export interface PendingGuess {
  key: MarkKey;
  value: string;
  guess: GuessKind[];
}

/** 보관본의 노란 칸 목록 읽기(모양이 틀리면 버림) */
export function pendingFrom(raw: unknown): PendingGuess[] {
  if (!Array.isArray(raw)) return [];
  const kinds = Object.keys(GUESS_SHORT);
  return raw.flatMap((x) => {
    const r = x && typeof x === 'object' ? (x as Record<string, unknown>) : null;
    if (!r || typeof r.key !== 'string' || typeof r.value !== 'string' || !r.value || !/^(?:\d{1,2}\.[a-z_]+|ev\.[a-z]+)$/.test(r.key)) return [];
    const guess = Array.isArray(r.guess) ? r.guess.filter((g): g is GuessKind => typeof g === 'string' && kinds.includes(g)) : [];
    return guess.length ? [{ key: r.key, value: r.value, guess }] : [];
  });
}

/** 남은 노란 칸(지금 값으로 본 상태가 guess 인 것)만 보관본 모양으로 */
export function pendingOf(marks: ReadonlyMap<MarkKey, FillMark>, valueOf: (key: MarkKey) => string | null): PendingGuess[] {
  const out: PendingGuess[] = [];
  for (const [key, m] of marks) {
    const cur = valueOf(key);
    if (cur !== null && liveState(m, cur) === 'guess') out.push({ key, value: m.value, guess: [...m.guess] });
  }
  return out;
}

/** 지금 칸 값으로 본 노란 칸 열쇠 목록(화면 순서) */
export function openGuesses(marks: ReadonlyMap<MarkKey, FillMark>, valueOf: (key: MarkKey) => string | null): MarkKey[] {
  return pendingOf(marks, valueOf).map((p) => p.key);
}

/** 짐작 설명 한 줄(긴 말) */
export function guessLine(guess: readonly GuessKind[]): string {
  return guess.map((g) => GUESS_TEXT[g]).join(' ');
}

// ── 화면 조각 ────────────────────────────────────────

export interface MarkActions {
  ok: () => void;
  fix: () => void;
  use: () => void;
}

/**
 * 칸 아래 표시 한 덩어리. state 마다:
 * - filled: 메모: "…" (작게)
 * - guess: 노란 줄 — 짧은 말 · 긴 설명 · [맞음] [고치기]
 * - differs: 메모 값과 다릅니다(메모: "…") [메모 값 쓰기]
 * - missing: 회색 "메모에 없음"
 */
export function markEl(key: MarkKey, mark: FillMark, state: MarkState, label: string, act: MarkActions): HTMLElement {
  const box = h('div', { class: `adm-memo-mark adm-memo-mark--${state}`, 'data-memo-mark': state, 'data-memo-key': key });
  const src = mark.quote ? h('span', { class: 'adm-memo-mark__src' }, `메모: "${mark.quote}"`) : null;
  if (state === 'missing') {
    box.append(h('span', { class: 'adm-memo-mark__src' }, FILL_TEXT.missing));
    if (MISSING_HINT[key]) box.append(' ', h('span', { class: 'adm-memo-mark__src', 'data-memo-hint': key }, MISSING_HINT[key]));
    return box;
  }
  if (state === 'filled') {
    if (!src) return box;
    box.append(src);
    return box;
  }
  if (state === 'differs') {
    box.append(
      h('p', { class: 'adm-memo-mark__t' }, FILL_TEXT.differs, key === EVENT_KIND_KEY && isEventKind(mark.value) ? `(${EVENT_KIND_LABEL[mark.value]})` : null, src ? ' ' : null, src),
      h('div', { class: 'adm-memo-mark__acts' }, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-memo-use': key, 'aria-label': `${label}: ${FILL_TEXT.use}`, onclick: act.use }, FILL_TEXT.use)),
    );
    return box;
  }
  box.append(
    h('p', { class: 'adm-memo-mark__t' }, h('strong', {}, mark.guess.map((g) => GUESS_SHORT[g]).join(' · ')), ' ', guessLine(mark.guess)),
    ...(src ? [src] : []),
    h(
      'div',
      { class: 'adm-memo-mark__acts' },
      h('button', { type: 'button', class: 'adm-btn adm-btn--small adm-btn--primary', 'data-memo-ok': key, 'aria-label': `${label}: ${FILL_TEXT.ok}`, onclick: act.ok }, FILL_TEXT.ok),
      h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-memo-fix': key, 'aria-label': `${label}: ${FILL_TEXT.fix}`, onclick: act.fix }, FILL_TEXT.fix),
    ),
  );
  return box;
}

/** 칸 이름(버튼 aria-label 용) */
export function markLabel(key: MarkKey): string {
  const m = /^(\d+)\.(.+)$/.exec(key);
  if (m) return `반 ${Number(m[1]) + 1} ${CLASS_LABEL[m[2] as ClassMarkKey] ?? m[2]}`;
  const ev: Record<string, string> = { 'ev.title': '제목', 'ev.kind': '종류', 'ev.at': '일시', 'ev.end': '끝 시각', 'ev.apply': '신청 마감', 'ev.location': '장소', 'ev.target': '대상', 'ev.capacity': '정원' };
  return ev[key] ?? key;
}

/** 한국 날짜(YYYY-MM-DD) — 연도 없는 날짜를 읽는 기준 날 */
export function kstDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
