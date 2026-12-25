/**
 * 자료로 만들기 → 직접 쓰기(AI 없이): AI 가 꺼졌거나 · 하루 상한에 닿았거나 · 오류 · 늦음으로 자료를 읽지 못해도
 * 이 기기에서 이미 읽은 글자(한글 · 워드 · 엑셀 · 텍스트 · 글자 있는 PDF · 메모 · 되묻기 답)를 글 만들기의 칸으로 가져간다(AI 꺼짐 걷기 2026-12-25).
 *
 *   이름: 넘기기 전에 화면이 묻고(make-from-input.ts — AI 로 보낼 때와 같은 물음 상자), 여기서는 "이름이 아닙니다"로 답한 낱말만 그대로 둔다.
 *     답하지 않은 낱말 · 묻기를 건너뛴 낱말은 모두 가린 꼴(김O현)로 들어간다(PR 380 채점). 연락처 열은 넣지 않는다.
 *   글자: 전화 · 이메일 · 이름을 가린 뒤 본문으로(표 · 소제목은 본문 문법 그대로). 소식지만 [메모로 일정 넣기] 칸으로 — 머리말에 온 자료를 싣지 않게.
 *   개강반: 반 표를 프로그램이 읽어 개설 반 칸으로(make-from-classes.ts). 짐작한 값(연도 · 오후 …)은 넣지 않고 비운다 — 확인 걸음을 거치지 않으므로.
 *   개강반(반 표 없음) · 설명회 · 간담회 · 행사: [메모로 칸 채우기] 칸에도 넣어 [칸 채우기]로 일시 · 장소를 채우게.
 *   PDF · 사진 속 글자는 이 기기에서 읽지 못한다 — 어느 파일인지와 할 일을 적는다. 사진은 사진 후보로만(고른 장마다 얼굴 가리기 — write.ts docPhotoBox).
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/make-from-direct.test.ts).
 */
import type { ClassRow, TemplateCode } from '../post-template.ts';
import { NAME_LISTS } from '../ai-guard.ts';
import { splitTableRow, tableSpans } from '../body-table.ts';
import { emailPattern, phonePattern, rrnPattern } from '../privacy-patterns.ts';
import { answerOf, askKey, maskMemo, type NameAnswers } from './ai-write.ts';
import { maskRosterName } from './editor/roster-input.ts';
import { knowable } from './name-known.ts';
import { cleanMarks, dropMarks, markOf, takeMarks, type HiddenText } from './name-undo.ts';
import { dropContacts, hideNames, listNames } from './name-list.ts';
import { classTableIndexes, readClassTable } from './make-from-classes.ts';
import { classRows, eventEnrolledHint, eventKindFrom, MF_ADMISSION, MF_DAILY, MF_LIMITS, type MfExtracted } from './make-from-read.ts';
import { admissionCategoryFrom, lessonFrom } from './make-from-pass.ts';
import type { EventKind } from '../post-event.ts';

const n = (v: number) => v.toLocaleString('en-US');

export const DIRECT_TEXT = {
  body: '넣은 자료의 글자를 본문 칸에 넣었습니다. 방문자에게 보일 글로 고쳐 주세요.',
  bodyLater: '넣은 자료의 글자를 본문에 넣어 두었습니다. 방문자에게 보일 글로 고쳐 주세요.',
  newsletter: '넣은 자료의 글자를 [메모로 일정 넣기] 칸에 넣었습니다. 달을 고르고 [일정 줄 채우기]를 누르면 날짜가 있는 줄이 일정으로 들어갑니다.',
  classes: (c: number) => `반 표에서 반 ${c}개를 개설 반 칸에 넣었습니다. 맞는지 확인해 주세요.`,
  guessBlank: '연도 · 오전/오후처럼 자료에 없어 짐작해야 하는 칸은 비워 두었습니다.',
  fill: '일시 · 장소 같은 칸은 [칸 채우기]를 누르면 자료에서 찾아 넣습니다.',
  photos: (c: number) => `사진 ${c}장은 사진 칸의 사진 후보에 있습니다. 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.`,
  unread: (names: readonly string[]) => `PDF · 사진 속 글자는 가져오지 못했습니다(${names.slice(0, 3).join(', ')}${names.length > 3 ? ` 외 ${names.length - 3}개` : ''}). 필요한 글자는 직접 적어 주세요.`,
  masked: (c: number) => `전화번호 · 이메일 · 이름으로 보이는 ${n(c)}곳은 가려 두었습니다(전화번호는 [전화번호], 이름은 김O현 꼴). 그대로 두거나 고쳐 주세요.`,
  contacts: '표의 연락처 열은 넣지 않았습니다.',
  hidden: (c: number) => `가려서 넣은 낱말 ${c}개입니다. 이름이 아니면 낱말을 눌러 되돌리세요. 이름이면 그대로 두세요.`,
  back: (w: string) => `"${w}" 되돌리기`,
  backDone: (w: string, left: number) => `"${w}" 낱말을 되돌렸습니다.${left ? ` 글을 고친 곳 ${left}곳은 찾지 못했습니다. 직접 고쳐 주세요.` : ''}`,
  /** 글 종류를 고르지 않고 가져왔을 때 틀 고르기 맨 위(가져온 것이 보이지 않아 처음 화면으로 돌아온 것처럼 보였다 — 첫날 따라가기 2026-12-26) */
  pick: '아래에서 글 종류를 고르면 이어집니다. 맞는 종류가 없으면 [일반 공지]를 고르세요.',
  leave: '가져온 자료의 글자 · 사진은 아직 저장되지 않아 이 화면을 떠나면 사라집니다. 이어 쓰려면 [취소]를 누르고 글 종류를 고르세요. 그래도 떠날까요?',
  cut: (chars: number, max: number) => `자료 글 ${n(chars)}자 가운데 앞 ${n(max)}자만 넣었습니다.`,
} as const;

export interface DirectPass {
  template: TemplateCode | typeof MF_DAILY | null;
  body: string;
  templateData: unknown;
  category: string;
  /** [메모로 칸 채우기] · 소식지 [메모로 일정 넣기]에 넣을 글 */
  fillMemo: string;
  eventKind: EventKind | null;
  enrolledHint: boolean;
  note: string;
  /** 이름으로 정해져 가린 낱말 모두(확인 요청 · 공개 전 검사가 다시 본다 — publish-check.ts NotNameStore.confirm) */
  hiddenNames: string[];
  /** 그 가운데 사람이 답하지 않아 가린 낱말 — 본문 위에서 한 번 눌러 되돌린다(name-undo.ts) */
  unanswered: string[];
  bodyMarks: HiddenText;
  memoMarks: HiddenText;
}

const EMPTY: MfExtracted = { kind_suggest: '', title: '', points: [], sections: [], tables: [], facts: { classes: [], event: null, dates: [] }, omitted: [] };

/** 자료 글(문서 · 메모를 이은 것 — make-from-files.ts joinTexts) → 본문 글: "== 문서 n ==" 줄을 빼고, 소제목은 본문 소제목(##)으로 */
export function sourceBody(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !/^== (?:문서 \d+|메모) ==$/.test(l.trim()))
    .map((l) => l.replace(/^#\s+/, '## '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 의심 낱말 가운데 이름 꼴(두 글자 이름 · 성으로 시작하는 세 ~ 다섯 글자). "개학식" · "월 20일"처럼 이름일 수 없는 말은 가리지도 묻지도 않는다 */
export const nameShaped = (word: string): boolean => {
  const w = askKey(word);
  return /^[가-힣]{2,5}$/u.test(w) && (w.length === 2 || NAME_LISTS.surnames1.has(w[0]) || NAME_LISTS.surnames2.some((s) => w.startsWith(s)));
};

/**
 * 본문에 넣을 글의 이름 · 연락처를 가린다. 이름은 답(answers)과 상관없이 "이름이 아닙니다"로 답한 것만 빼고 모두 — 이름 + 호칭, 이름일 수 있는 말,
 * 이름이 늘어선 자리(./name-list.ts), more(문서 표에서 뺀 열의 이름).
 */
export function maskForBody(raw: string, answers: NameAnswers, more: readonly string[] = [], token?: (w: string) => string): { text: string; masked: number; contacts: number; words: string[] } {
  const cut = dropContacts(raw);
  const seen = maskMemo(cut.text, cut.text.length);
  const no = new Set(answers.notNames);
  const words = [...listNames(cut.text), ...more, ...seen.names, ...seen.asks.map((x) => x.word).filter(nameShaped), ...answers.names].map(askKey).filter((w, i, all) => knowable(w) && !no.has(w) && all.indexOf(w) === i);
  const names = hideNames(cut.text, words, token);
  let { text, masked } = names;
  for (const [re, to] of [[rrnPattern(), '[주민번호]'], [emailPattern(), '[이메일]'], [phonePattern(), '[전화번호]']] as const)
    text = text.replace(re, () => {
      masked += 1;
      return to;
    });
  return { text, masked, contacts: cut.dropped, words };
}

/** 개설 반 칸으로 넘긴 반 표를 본문에서 뺀다. marked = 가린 자리 표식이 든 같은 글(줄 수가 같다) (같은 반이 두 번 보이지 않게 — withoutClassTables 와 같은 규칙) */
function dropClassTables(text: string, names: readonly string[], marked: string): string {
  const lines = text.split('\n');
  const spans = tableSpans(lines);
  const tables = spans.map((s) => ({ head: splitTableRow(lines[s.head]), rows: lines.slice(s.head + 2, s.end + 1).map(splitTableRow) }));
  const drop = new Set(classTableIndexes(tables, names).flatMap((i) => Array.from({ length: spans[i].end - spans[i].head + 1 }, (_, k) => spans[i].head + k)));
  return marked.split('\n').filter((_, i) => !drop.has(i)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function directPass(o: {
  /** 고른 종류(무엇을 만들까요 — 모르면 '') */
  kind: string;
  /** 자료 글(가리기 전) */
  text: string;
  answers: NameAnswers;
  /** 문서 표에서 뺀 열의 이름(표 밖의 글에 또 있으면 가린다) */
  dropped?: readonly string[];
  /** 오늘(한국 날짜 — 반 표의 연도 없는 날짜 읽기) */
  base: string;
  /** 사진 후보 수 · 글자를 읽지 못한 파일 이름(PDF · 사진) */
  photos: number;
  unread: readonly string[];
  /** 일부 쪽만 읽은 PDF: 못 읽은 쪽과 까닭(pdf-text.ts PDF_TEXT_WORDS.gaps) */
  gaps?: readonly string[];
}): DirectPass {
  const max = MF_LIMITS.docxWide;
  // 가린 자리마다 보이지 않는 표식을 붙여 두었다가 끝에 걷는다 — 어느 낱말을 가렸는지 자리로 되돌리려고(name-undo.ts)
  const seen: string[] = [];
  const mark = (w: string): string => {
    if (!seen.includes(w)) seen.push(w);
    return maskRosterName(w) + markOf(seen.indexOf(w));
  };
  const m = maskForBody(cleanMarks([...o.text].slice(0, max).join('').trim()), o.answers, o.dropped, mark);
  const marked = sourceBody(m.text);
  const src = dropMarks(marked);
  let bodyMarked = marked;
  const template = (o.kind || null) as DirectPass['template'];
  const out: DirectPass = { template, body: src, templateData: null, category: '', fillMemo: src, eventKind: null, enrolledHint: false, note: '', hiddenNames: m.words, unanswered: seen.filter((w) => answerOf(o.answers, w) !== 'yes'), bodyMarks: { base: '', at: [] }, memoMarks: { base: '', at: [] } };
  const notes: string[] = [];
  if (template === 'newsletter') {
    out.body = '';
    if (src) notes.push(DIRECT_TEXT.newsletter);
  } else if (template === 'class_open') {
    const read = readClassTable(src, { base: o.base, limit: max });
    // 짐작한 칸(노란 칸)은 비운다: 이 길에는 [맞음]을 누르는 확인 걸음이 없다
    const guessed = Boolean(read?.classes.some((c) => Object.values(c).some((f) => f.status === 'guess')));
    const rows: ClassRow[] = read
      ? classRows({ ...EMPTY, facts: { ...EMPTY.facts, classes: read.classes.map((c) => Object.fromEntries(Object.entries(c).map(([k, f]) => [k, f.status === 'guess' ? { ...f, value: k === 'days' ? [] : '' } : f])) as typeof c) } })
      : [];
    if (rows.length) {
      out.templateData = { classes: rows };
      bodyMarked = dropClassTables(src, rows.map((r) => r.name), marked);
      out.body = dropMarks(bodyMarked);
      out.fillMemo = '';
      notes.push(DIRECT_TEXT.classes(rows.length), ...(guessed ? [DIRECT_TEXT.guessBlank] : []), ...(read?.notes ?? []));
    } else if (src) notes.push(DIRECT_TEXT.fill);
    if (out.body) notes.unshift(DIRECT_TEXT.body);
  } else {
    if (src) notes.push(template ? DIRECT_TEXT.body : DIRECT_TEXT.bodyLater);
    if (template === 'event_notice' && src) {
      out.eventKind = eventKindFrom(EMPTY, src);
      out.enrolledHint = eventEnrolledHint(EMPTY, src);
      notes.push(DIRECT_TEXT.fill);
    }
    if (template === 'class_look') {
      const lesson = lessonFrom(src);
      if (lesson) out.templateData = { lesson };
    }
    if (template === MF_ADMISSION) out.category = admissionCategoryFrom(src);
  }
  if (o.photos) notes.push(DIRECT_TEXT.photos(o.photos));
  if (o.unread.length) notes.push(DIRECT_TEXT.unread(o.unread));
  if (o.gaps?.length) notes.push(...o.gaps);
  if (src && m.masked) notes.push(DIRECT_TEXT.masked(m.masked));
  if (src && m.contacts) notes.push(DIRECT_TEXT.contacts);
  const chars = [...o.text].length;
  if (chars > max) notes.push(DIRECT_TEXT.cut(chars, max));
  const tokens = seen.map(maskRosterName);
  if (out.body) out.bodyMarks = takeMarks(bodyMarked, seen, tokens);
  if (out.fillMemo) out.memoMarks = takeMarks(marked, seen, tokens);
  out.note = notes.join(' ');
  return out;
}
