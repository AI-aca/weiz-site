/**
 * 자료로 만들기 — 소식지 채우기(프로그램, AI 추가 호출 없음 · 계획서 Mf8Qz3Lk6Rt2Wn9 1절 · P5).
 *
 * AI 가 읽은 결과(make-from-read.ts MfExtracted — 서버 맞대기를 거친 값)에서 소식지 입력 자료(editor/newsletter.ts NlInput)를 만든다.
 *   - 달: 자료의 제목 줄 · 첫 문장에 "2월 소식지(입니다)"라고 적혀 있으면 그 달(titleMonths), 적힌 달과 일정의 달이 다른데 정할 수 없으면 되묻기, 적힌 달이 없으면 facts.dates 의 YYYY-MM 가운데 가장 많은 달. 가장 많은 달이 둘 이상이면 고르지 않고 choices 로 돌려준다(되묻기 — 화면이 고르게 함).
 *   - 공휴일: 그 달을 fillHolidays(기존)로. 자료가 그날 "센터가 쉰다"고 분명히 적은 것만 휴원, 나머지는 고르지 않은 채(null) — 사람이 고른다.
 *   - 주차: 비워 둔다(코드가 나누지 않는다).
 *   - 주요 일정: 그 달의 facts.dates → events. 종류는 일정 글의 낱말(memo-parse.ts readSchedule — 휴원 · 시험 · 개강 · 납부 · 설명회 …),
 *     못 고르면 "행사" + 노란 칸, 낱말이 섞였거나 부정하는 말이 붙어 짐작한 종류도 노란 칸. 날짜 · 글이 짐작 · 확인 필요면 노란 칸. 다른 달 일정은 넣지 않고 "글에 넣지 않은 것"으로.
 *   - 소식 카드: AI 표(칸 글자는 자료 그대로만 통과한 것) → 카드 표, 표 이름 → 카드 제목. 파일에서 읽은 칸(file_cells)이 있는 카드는 노란 칸.
 *   - AI 문장(제목 · 요점 · 소제목 · 단락)은 카드 설명에 넣지 않고 "글에 넣지 않은 것"에 둔다(소식지는 "AI 를 쓰지 않음" 표시 — 결정 C1).
 * 소식지 한도(NL_LIMITS: 일정 60 · 카드 15 · 표 6칸 × 20줄 · 글자 수)를 넘는 것은 자르지 않고 "글에 넣지 않은 것"으로 돌린다.
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/make-from-nl.test.ts).
 */
import { NL_KINDS, NL_LIMITS, parseYmd, type NlKind } from '../post-newsletter.ts';
import { emptyNl, fillHolidays, monthMismatch, type MonthMismatch, type NlCardIn, type NlEventIn, type NlInput } from './editor/newsletter.ts';
import { ASK_MAX, type AskField } from './make-from-ask.ts';
import type { MfExtracted, MfField } from './make-from-read.ts';
import { otherRest, restDoubt, shakenDay, wholeRest } from './make-from-sure.ts';
import { readSchedule } from './memo-parse.ts';

/**
 * 일정 글의 소식지 종류 — 메모 일정 읽기(memo-parse.ts readSchedule)와 같은 낱말 규칙을 그대로 쓴다
 * (본 내용의 가장 뒤 낱말, 종류 낱말이 섞이거나 부정하는 말이 붙으면 짐작 — guess true).
 * readSchedule 은 날짜가 있는 줄만 읽으므로 고정 날짜를 앞에 붙여 한 줄로 읽는다(날짜 값은 쓰지 않음). 못 찾으면 null.
 * (memo-parse.ts 는 서버 memo-rules.ts 와 글자 그대로 같아야 해서 이 파일에서 새 함수를 꺼내지 않는다)
 */
export function scheduleKindRead(label: string): { kind: NlKind | null; guess: boolean } {
  const one = label.replace(/\s+/g, ' ').trim();
  if (!one) return { kind: null, guess: false };
  // 내용에 날짜가 함께 적히면("3월 1일은 센터가 쉽니다") 일정이 둘로 나뉘어 종류를 놓친다 — 통째로 "센터가 쉰다"면 휴원이다
  if (wholeRest(one)) return { kind: 'closed', guess: false };
  const k = readSchedule(`2000-01-01 ${one}`, { base: '2000-01-01' }).items[0]?.kind;
  return { kind: k?.value ?? null, guess: Boolean(k?.guess?.length) };
}
export const scheduleKindOf = (label: string): NlKind | null => scheduleKindRead(label).kind;

export const MF_NL_TEXT = {
  pickMonth: '자료에 여러 달의 일정이 비슷하게 있습니다. 소식지의 달을 골라 주세요.',
  noMonth: '자료에서 날짜를 찾지 못해 소식지의 달을 정하지 못했습니다. 달을 골라 주세요.',
  /** 고른 달과 일정의 달이 어긋남 */
  offHelp: '소식지에는 소식지 달의 일정만 들어갑니다. 그대로 두면 다른 달 일정은 빠집니다.',
  /** 자료에 적힌 달("2월 소식지")을 먼저 넣어 둠 */
  saidMonth: (said: string) => `자료의 "${said}"에서 읽은 달입니다. 다르면 바꾸세요.`,
  /** 자료에 적힌 달과 일정의 달이 다른데 프로그램이 정할 수 없음 */
  saidOther: (said: string) => `자료에 적힌 "${said}"와 일정의 달이 다릅니다. 소식지의 달을 골라 주세요.`,
  otherMonth: (date: string, label: string) => `다른 달 일정: ${date} ${label}`.trim(),
  overEvents: (n: number) => `일정 ${n}개는 한도(${NL_LIMITS.events}개)를 넘어 넣지 않았습니다.`,
  overCards: (n: number) => `표 ${n}개는 카드 한도(${NL_LIMITS.cards}개)를 넘어 넣지 않았습니다.`,
  tableCut: (title: string) => `"${title}" 표가 카드 표 크기(${NL_LIMITS.tableCols}칸 × ${NL_LIMITS.tableRows}줄)를 넘어 카드에 넣지 않았습니다.`,
  kindGuess: `일정 글에서 종류를 찾지 못해 "${NL_KINDS.event}"로 두었습니다.`,
  /** 낱말로 정한 종류를 확인받을 때(낱말이 섞임 · "고등부만 휴강"처럼 일부 · 조건 · 지난 일) */
  kindCheck: (label: string) => `일정 종류를 "${label}"${/[원강]$/.test(label) ? '으로' : '로'} 두었습니다. 자료의 뜻과 다르면 다음 화면에서 바꾸세요.`,
  /** 자료에 휴원이라 적혀 묻지 않고 넣은 공휴일 */
  restSet: (names: string) => `자료에 적힌 대로 공휴일 칸에 휴원으로 넣습니다: ${names}. 방문자 글에 "센터가 쉽니다"로 나옵니다. 다르면 다음 화면의 [공휴일]에서 바꾸세요.`,
  /** 고르지 않고 비워 둔 공휴일 */
  restAsk: (names: string) => `다음 화면의 [공휴일]에서 정상수업 · 휴원을 골라 주세요: ${names}`,
  /** 내용(제목)이 빈 일정 칸 — 자료의 일정 글이 길어 비운 것. 다음 화면 [다음]이 막으므로 여기서 미리 알린다(최종 걸어 보기 1222 G6) */
  emptyTitle: '일정 내용이 비어 있습니다. 다음 화면에서 내용을 넣거나 이 일정을 지워야 [다음]으로 갈 수 있습니다.',
  /** 자료에 날짜만 있고 내용이 없는 일정은 일정 칸에 넣지 않는다 — 넣으면 다음 화면 [다음]이 "내용: 비어 있습니다"로 막는다(PR #321 채점 D4) */
  noLabel: (date: string) => `${date} 일정은 자료에 내용이 없어 넣지 않았습니다. 필요하면 다음 화면에서 일정을 더해 주세요.`,
  /** 읽은 뒤 되묻기에서 넣지 못한 값이 남음 */
  askLeft: `아직 넣지 못한 값이 있습니다. 일정은 소식지 달의 날짜와 내용을 함께 넣고, 내용 · 제목은 ${NL_LIMITS.eventTitle}자 안으로 넣어 주세요.`,
  askMonth: '소식지 달',
  askDate: '넣을 일정의 날짜',
  askLabel: '넣을 일정의 내용',
  askNoEvent: '자료에서 이 달 일정을 찾지 못했습니다. 넣을 일정이 있으면 날짜와 내용을 함께 넣으세요.',
  askEvent: (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 일정 내용`,
  askEventNone: '자료에 날짜만 있습니다. 내용을 넣어야 일정에 들어갑니다.',
  askLong: (text: string, max: number) => `${max}자 안으로 줄여 주세요. 자료 글: ${text}`,
  askCard: (n: number) => `표 ${n} 카드 제목`,
  aiText: '자료에서 읽은 아래 문장은 칸에 바로 넣지 않았습니다. 다음 화면의 [AI 로 소식 문장 만들기]가 자료 글을 함께 읽어 머리말 · 카드 설명을 씁니다.',
} as const;

const SAID = String.raw`(?:(20\d{2})\s?년\s?)?(1[0-2]|[1-9])\s?월\s?(?:호\s?)?(?:소식지|소식|뉴스레터|학사\s?일정|일정표|월간\s?일정)`;
/**
 * 한 줄(또는 한 문장)이 통째로 제목인 꼴: "[가짜] 와이즈만 송도센터 2027년 2월 소식지 (안내)" · "2월 소식지입니다." · "2월 소식지를 보내 드립니다."
 * 그 밖의 문장 속 말은 이번 호인지 다른 호인지 가를 수 없어 읽지 않는다. 앞말에 토씨(은 · 는 · 을 · 를)가 붙으면 문장으로 본다("자세한 내용은 송도센터 3월 소식지")
 */
const TITLE_LINE = new RegExp(
  String.raw`^\s*(?:[[(<【〈《][^\])>】〉》]*[\])>】〉》]\s*)*(?:안녕하세요[.,!]?\s*)?(?:이번\s?(?:달|호)?\s*)?(?:(?:[가-힣A-Za-z]+(?<![은는을를])\s+){0,3}[가-힣A-Za-z]*(?:센터|학원|본원|본관|캠퍼스|와이즈만|영재교육|영재교육원|[Ww][Ee][Ii][Zz][Mm][Aa][Nn]{1,2})\s+)?(${SAID})\s*(?:안내|입니다|(?:를|을)?\s?(?:보내|전해)\s?드립니다)?\s*[.!]?\s*$`,
  'u',
);
/** 이번 호인지 가르지 못한 "N월 소식지"("…에서 · …에 이어"처럼 다른 호를 가리키는 꼴은 뺀다) */
const SAID_LOOSE = /(?<![\d.~-])(?:(20\d{2})\s?년\s?)?(1[0-2]|[1-9])\s?월\s?(?:호\s?)?(?:소식지|뉴스레터)(?!\s?(?:에|가 아니|는 아니|이 아니|말고|아님|아닙))/gu;
/** 줄 → 문장(마침표 · 느낌표 · 물음표 뒤 빈칸에서) */
const sentences = (s: string): string[] => s.split(/\r?\n|(?<=[.!?])\s+/).filter((t) => t.trim());
const SAID_ANY = new RegExp(String.raw`(?<![\d.~-])${SAID}`, 'gu');
/** 다른 호를 가리키는 말(지난번 · 다음 · 이전 …)이 든 줄은 제목이어도 읽지 않는다 */
const OTHER_ISSUE = /지난|저번|다음|이전|앞선|작년|전년|전달|전월|내달|참고|예고/u;
/**
 * 자료의 제목 줄에 적힌 소식지 달("2027년 2월 소식지"). 해가 없으면 일정 날짜에 그 달이 한 해로만 있을 때 그 해, 모르면 빈 값.
 * 서로 다른 달의 제목이 둘 이상이면 모두 돌려준다(화면이 고르게 한다). "지난번 2월 소식지에 이어" · "3월 소식지에서 알려 드립니다"는 읽지 않는다(PR 345 채점 −2).
 * x.title 은 AI 가 줄여 쓴 것일 수 있어, 보낸 글에서 그 달이 문장 속에만 나오면 제목으로 보지 않는다.
 */
export function titleMonths(x: MfExtracted, sent = ''): { month: string; said: string }[] {
  const have = new Set(x.facts.dates.map(dateOf).filter(Boolean).map((d) => d.slice(0, 7)));
  const found = new Map<string, { month: string; said: string }>();
  const mention = new Set([...sent.matchAll(SAID_ANY)].map((m) => m[2]));
  const plain = (line: string) => (OTHER_ISSUE.test(line) ? null : TITLE_LINE.exec(line));
  // 줄이 통째로 제목이 아니면 그 줄의 첫 문장 · 인사말 다음 문장("[가짜] 안녕하세요. 송도센터 1월 소식지입니다. 새 학기 …")
  const lines = sent.split(/\r?\n/).flatMap((line) => {
    if (plain(line)) return [line];
    const s = sentences(line);
    return s.slice(0, /안녕하세요[.!]?\s*$/u.test(s[0] ?? '') ? 2 : 1);
  });
  const read = plain;
  const inSent = new Set(lines.map((l) => read(l)?.[3]).filter(Boolean));
  for (const line of [x.title, ...lines]) {
    const m = read(line);
    if (!m || (line === x.title && mention.has(m[3]) && !inSent.has(m[3]))) continue;
    const mm = m[3].padStart(2, '0');
    const same = [...have].filter((h) => h.slice(5) === mm);
    const month = m[2] ? `${m[2]}-${mm}` : same.length === 1 ? same[0] : '';
    const key = month || mm;
    if (!found.has(key)) found.set(key, { month, said: m[1].trim() });
  }
  return [...found.values()];
}

/**
 * 달 고르기: 자료의 제목 줄에 적힌 달(titleMonths — said 에 그 글자)이 먼저, 그런 달이 둘 이상이면 고르지 않고 choices, 없으면 가장 많은 달 하나면 month, 둘 이상이면 choices(같은 수인 달들, 앞선 달 먼저), 날짜가 없으면 둘 다 빈 값.
 * 적힌 달이 자료의 날짜에 없으면 말없이 날짜 쪽을 넣지 않는다: 해까지 알면 적힌 달(화면이 일정의 달로 바꿀지 묻는다 — nlMismatch), 모르면 비우고 choices + said.
 * 제목으로 읽지 못했어도 글에 "N월 소식지"가 있는데 일정이 많은 달과 다르면 비우고 묻는다(PR 346 채점 −3).
 */
export function pickMonth(x: MfExtracted, sent = ''): { month: string; choices: string[]; said?: string } {
  const said = titleMonths(x, sent);
  if (said.length > 1) return { month: '', choices: said.map((s) => s.month).filter(Boolean).sort() };
  const t = said[0];
  if (t?.month) return { month: t.month, choices: [], said: t.said };
  const count = new Map<string, number>();
  for (const d of x.facts.dates) {
    const v = typeof d.date.value === 'string' ? d.date.value : '';
    if (d.date.status === 'empty' || !parseYmd(v)) continue;
    const m = v.slice(0, 7);
    count.set(m, (count.get(m) ?? 0) + 1);
  }
  if (!count.size) return { month: '', choices: [] };
  const top = Math.max(...count.values());
  const best = [...count.entries()]
    .filter(([, n]) => n === top)
    .map(([m]) => m)
    .sort();
  const have = [...count.keys()].sort();
  if (t) {
    // 해를 모르는 적힌 달: 그 달 일정이 없거나(다른 달뿐) 두 해에 걸쳐 있다
    const mm = /(\d{1,2})\s?월/.exec(t.said)?.[1].padStart(2, '0');
    const years = have.filter((m) => m.slice(5) === mm);
    return years.length ? { month: '', choices: years } : { month: '', choices: have, said: t.said };
  }
  if (best.length > 1) return { month: '', choices: best };
  const loose = [x.title, ...sentences(sent)].filter((s) => !OTHER_ISSUE.test(s)).flatMap((s) => [...s.matchAll(SAID_LOOSE)]);
  const mine = (m: RegExpMatchArray) => best[0].slice(5) === m[2].padStart(2, '0') && (!m[1] || best[0].startsWith(m[1]));
  if (loose.length && !loose.some(mine)) {
    const others = have.filter((h) => loose.some((m) => h.slice(5) === m[2].padStart(2, '0')));
    return { month: '', choices: [...new Set([...others, best[0]])].sort(), said: loose[0][0].trim() };
  }
  return { month: best[0], choices: [] };
}

const text = (f: MfField): string => (Array.isArray(f.value) ? f.value.join(' ') : f.value).trim();
const yellow = (f: MfField) => f.status === 'guess' || f.status === 'check';

/** 읽기 전 되묻기에서 고른 소식지 달(보낸 글의 "달: 2027-03" 줄 — make-from-ask.ts askLines). 없으면 '' */
export const askedMonth = (sent: string): string => /^달: *(\d{4}-(?:0[1-9]|1[0-2]))\s*$/m.exec(sent)?.[1] ?? '';

const size = (s: string) => [...s].length;
const one = (s: string) => s.replace(/\s+/g, ' ').trim();
const dateOf = (d: MfExtracted['facts']['dates'][number]): string => (d.date.status !== 'empty' && typeof d.date.value === 'string' && parseYmd(d.date.value) ? d.date.value : '');

/**
 * 소식지를 읽은 뒤 빠진 것(프로그램 질문, AI 호출 0): 달 · 내용이 없거나 한도보다 긴 일정 · 이 달 일정이 하나도 없을 때 넣을 일정 하나 · 제목이 한도보다 긴 카드.
 * 필수는 비우면 다음 화면이 막는 것만(달 · 긴 일정 내용 · 긴 카드 제목). 달이 없으면 달부터(달을 넣으면 그 달 일정으로 다시 묻는다).
 * tables: 되묻기로 고칠 수 있는 표 수(화면에서 더 넣은 넘침 표는 원본에 없어 뺀다). 최대 ASK_MAX 칸, 넘는 수는 more.
 */
export function nlAsks(x: MfExtracted, month: string, tables = x.tables.length): { items: AskField[]; more: number } {
  const all: AskField[] = [];
  if (!month) all.push({ key: 'nl.month', label: MF_NL_TEXT.askMonth, input: 'month', required: true });
  const mine = x.facts.dates.map((d, k) => ({ d, k, date: dateOf(d) })).filter((e) => e.date && (!month || e.date.startsWith(month)));
  if (month)
    for (const { d, k, date } of mine) {
      const label = text(d.label);
      // 이름 물음이 열린 칸은 그 물음이 묻는다
      if (!label && d.label.problem !== 'pending_name') all.push({ key: `nl.l.${k}`, label: MF_NL_TEXT.askEvent(date), input: 'text', required: false, hint: MF_NL_TEXT.askEventNone });
      else if (size(label) > NL_LIMITS.eventTitle) all.push({ key: `nl.l.${k}`, label: MF_NL_TEXT.askEvent(date), input: 'text', required: true, hint: MF_NL_TEXT.askLong(label, NL_LIMITS.eventTitle) });
    }
  if (!mine.length) {
    all.push({ key: 'nl.n.date', label: MF_NL_TEXT.askDate, input: 'date', required: false, hint: MF_NL_TEXT.askNoEvent });
    all.push({ key: 'nl.n.label', label: MF_NL_TEXT.askLabel, input: 'text', required: false });
  }
  x.tables.slice(0, tables).forEach((t, k) => {
    if (cardOf(t, k + 1)?.title === '') all.push({ key: `nl.t.${k}`, label: MF_NL_TEXT.askCard(k + 1), input: 'text', required: true, hint: MF_NL_TEXT.askLong(one(t.caption), NL_LIMITS.cardTitle) });
  });
  return { items: all.slice(0, ASK_MAX), more: Math.max(0, all.length - ASK_MAX) };
}

/**
 * 되묻기 답(nlAsks 열쇠)을 넣은 복사본. 사람이 넣은 값이라 노란 칸이 아니고 자료 자리도 없다.
 * 넣지 못한 답(날짜만 · 내용만 · 다른 달 날짜 · 한도보다 긴 글)은 버리지 않고 left 로 돌려준다(화면이 상자를 닫지 않는다).
 */
export function fillNlAsks(x: MfExtracted, values: Readonly<Record<string, string>>, month: string): { x: MfExtracted; month: string; left: string[] } {
  const next: MfExtracted = structuredClone(x);
  const left: string[] = [];
  const f = (value: string): MfField => ({ value, quote: '', status: 'ok', guess: [], problem: null });
  const v = Object.fromEntries(Object.entries(values).map(([k, s]) => [k, one(s)]).filter(([, s]) => s)) as Record<string, string>;
  const date = parseYmd(v['nl.n.date'] ?? '') ? v['nl.n.date'] : '';
  const label = v['nl.n.label'] ?? '';
  const m = /^\d{4}-(?:0[1-9]|1[0-2])$/.test(v['nl.month'] ?? '') ? v['nl.month'] : month || date.slice(0, 7);
  for (const [key, s] of Object.entries(v)) {
    const [, part, n] = key.split('.');
    if (part === 'l' && next.facts.dates[Number(n)]) {
      if (size(s) > NL_LIMITS.eventTitle) left.push(key);
      else next.facts.dates[Number(n)].label = f(s);
    } else if (part === 't' && next.tables[Number(n)]) {
      if (size(s) > NL_LIMITS.cardTitle) left.push(key);
      else next.tables[Number(n)].caption = s;
    }
  }
  if (date && label && date.startsWith(m) && size(label) <= NL_LIMITS.eventTitle) next.facts.dates.push({ date: f(date), label: f(label) });
  else left.push(...['nl.n.date', 'nl.n.label'].filter((k) => v[k]));
  return { x: next, month: m, left };
}

/** 고른 달과 자료 일정의 달이 어긋났는지(editor/newsletter.ts monthMismatch — 이 화면은 다른 달 일정을 넘기지 않으므로 넘기기 전에 묻는다) */
export const nlMismatch = (x: MfExtracted, month: string): MonthMismatch | null => monthMismatch(x.facts.dates.map(dateOf), month);

export interface NlFill {
  data: NlInput;
  /** 확인이 필요한 칸 열쇠: nl.e.{i}.start · nl.e.{i}.title · nl.e.{i}.kind · nl.c.{i} */
  yellow: string[];
  /** 글에 넣지 않은 것(다른 달 일정 · 한도 넘침 · AI 문장 안내) */
  left: string[];
  /** 자료에 적힌 대로 휴원으로 넣은 공휴일 이름(확인 화면이 알린다) */
  rest: string[];
  /** 공휴일 자료에 그 해가 있나(없으면 화면이 "공휴일을 직접 넣어 주세요") */
  holidaysKnown: boolean;
}

/** 표 → 카드(카드 표 크기를 넘으면 null — 자르지 않음) */
function cardOf(t: MfExtracted['tables'][number], n: number): NlCardIn | null {
  if (t.head.length > NL_LIMITS.tableCols || t.rows.length > NL_LIMITS.tableRows) return null;
  const fit = (s: string) => s.replace(/\s+/g, ' ').trim();
  if ([...t.head, ...t.rows.flat()].some((c) => [...fit(c)].length > NL_LIMITS.tableCell)) return null;
  const title = fit(t.caption) || `표 ${n}`;
  return {
    title: [...title].length > NL_LIMITS.cardTitle ? '' : title,
    period: '',
    target: '',
    desc: '',
    table: { head: t.head.map(fit), rows: t.rows.map((r) => t.head.map((_, i) => fit(r[i] ?? ''))) },
    monthly: false,
  };
}

/**
 * 소식지 입력 자료 만들기. month 를 주면 그 달로(되묻기에서 고른 달), 주지 않으면 pickMonth 가 하나로 정할 때만.
 * sent: 보낸 자료 글 — 공휴일을 휴원으로 넣기 전에 그 날을 말하는 다른 문장("단, 고등부는 정상 수업합니다")을 본다.
 * 달이 없으면 일정 · 공휴일은 비운 채 카드만 채우고, 일정은 모두 left 로(달을 고른 뒤 다시 부르면 들어간다).
 */
export function nlFromExtract(x: MfExtracted, month = pickMonth(x).month, sent = ''): NlFill {
  const data = emptyNl(month);
  const yellowKeys: string[] = [];
  const left: string[] = [];
  const hol = month ? fillHolidays(month) : { list: [], known: false };
  data.holidays = hol.list;

  /** 일정마다 근거 글(내용 · 자료 자리) */
  const said: string[][] = [];
  let overEvents = 0;
  for (const d of x.facts.dates) {
    const date = typeof d.date.value === 'string' ? d.date.value : '';
    const label = text(d.label);
    if (d.date.status === 'empty' || !parseYmd(date)) continue;
    if (!month || date.slice(0, 7) !== month) {
      left.push(MF_NL_TEXT.otherMonth(date, label));
      continue;
    }
    // 날짜만 있고 내용이 없는 일정: 칸에 넣으면 다음 화면 [다음]에서 막히므로 넣지 않은 것으로(PR #321 채점 D4 — 최종 걸어 보기 1222 G6)
    if (!label) {
      left.push(MF_NL_TEXT.noLabel(date));
      continue;
    }
    if (data.events.length >= NL_LIMITS.events) {
      overEvents += 1;
      continue;
    }
    const i = data.events.length;
    const read = scheduleKindRead(label);
    // "휴원 없이 정상 수업"은 휴원 일정이 아니다. 일부 · 조건 · 지난 일("고등부만 휴강")은 종류를 확인받는다
    const texts = [label, d.label.quote, d.date.quote].filter(Boolean);
    const doubt = read.kind === 'closed' ? (texts.some((t) => restDoubt(t) === 'denied') ? 'denied' : texts.some((t) => restDoubt(t)) || otherRest(sent, date) ? 'unsure' : '') : '';
    const found = doubt === 'denied' ? null : read.kind;
    const kindGuess = read.guess || doubt !== '';
    said.push(texts);
    const kind: NlKind = found ?? 'event';
    const title = [...label].length > NL_LIMITS.eventTitle ? '' : label;
    // 범위 일정("2/9~2/11 설 연휴 휴원")은 끝 날짜도 — 서버가 같은 자료 글자에서 읽은 끝 날짜(verify.ts rangeEnd)가 시작 뒤일 때만(실제 시험 12-23 F6)
    const endRaw = d.end_date && d.end_date.status !== 'empty' && typeof d.end_date.value === 'string' ? d.end_date.value : '';
    const end = parseYmd(endRaw) && endRaw > date ? endRaw : '';
    const ev: NlEventIn = { start: date, end, kind, title, target: '', note: '' };
    data.events.push(ev);
    if (yellow(d.date) || (end && d.end_date && yellow(d.end_date))) yellowKeys.push(`nl.e.${i}.start`);
    if (yellow(d.label) || (label && !title)) yellowKeys.push(`nl.e.${i}.title`);
    if (!found || kindGuess) yellowKeys.push(`nl.e.${i}.kind`);
  }
  if (overEvents) left.push(MF_NL_TEXT.overEvents(overEvents));
  // 자료가 그 공휴일에 "센터가 쉰다"고 분명히 적었으면 "정상수업 · 휴원"을 다시 묻지 않는다(만들기 걷기 1226). 부정 · 일부 · 조건 · 지난 일이거나 모르겠으면 비워 사람이 고른다(PR 401 채점)
  const doc = [sent, x.title, ...x.points.map((p) => p.text), ...x.sections.flatMap((s) => [s.heading, ...s.paragraphs]), ...x.omitted, ...said.flatMap((t, i) => t.map((s) => `${data.events[i].start} ${s}`))].join('\n');
  const rest: string[] = [];
  data.holidays = data.holidays.map((hd) => {
    if (hd.open !== null) return hd;
    const on = data.events.map((e, i) => ({ e, i })).filter(({ e }) => e.start <= hd.date && hd.date <= (e.end || e.start));
    const closing = on.filter(({ e, i }) => e.kind === 'closed' && wholeRest(said[i][0]));
    if (!closing.length) return hd;
    // 같은 날 다른 일정(특강 · 시험 · 일부 휴강)이 있으면 센터 전체가 쉬는지 모른다(교육비 납부 기간은 괜찮다)
    if (on.some(({ e, i }) => e.kind !== 'pay' && !closing.some((c) => c.i === i))) return hd;
    if (shakenDay(doc, hd, closing.flatMap(({ i }) => said[i]))) return hd;
    rest.push(hd.name);
    return { ...hd, open: false };
  });

  let overCards = 0;
  x.tables.forEach((t, k) => {
    const card = cardOf(t, k + 1);
    if (!card) {
      left.push(MF_NL_TEXT.tableCut(t.caption.trim() || `표 ${k + 1}`));
      return;
    }
    if (data.cards.length >= NL_LIMITS.cards) {
      overCards += 1;
      return;
    }
    if (t.file_cells?.length || !card.title) yellowKeys.push(`nl.c.${data.cards.length}`);
    data.cards.push(card);
  });
  if (overCards) left.push(MF_NL_TEXT.overCards(overCards));

  const aiText = [x.title, ...x.points.map((p) => p.text), ...x.sections.flatMap((s) => [s.heading, ...s.paragraphs])].map((s) => s.trim()).filter(Boolean);
  if (aiText.length) left.push(MF_NL_TEXT.aiText, ...aiText);
  left.push(...x.omitted);
  return { data, yellow: yellowKeys, left, rest, holidaysKnown: hol.known };
}
