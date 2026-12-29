/**
 * 확인 대기 글의 참고 경고(원장님 확인 화면 "자동 검사" 아래) — 사람 이름 의심 · 말투 경고.
 *
 * W-HUB 수신 함수(supabase/functions/whub-ingest/guard.ts)는 같은 검사를 하지만 수만 whub_ingest_logs(서버 전용 표)에 남긴다.
 * 그 표는 화면에서 읽을 수 없으므로, 확인 화면이 지금 글을 서버와 같은 공용 모듈로 다시 잰다(W-HUB 글만이 아니라 확인 대기 글 전부).
 *   사람 이름(확실, 이름 + 호칭): ai-guard.ts personNameMatches — 서버는 이 꼴을 막아(422) W-HUB 글에는 없지만, 운영실 글에는 있을 수 있다
 *   사람 이름 의심: ai-guard.ts personNameSuspects(서버는 _shared 복사본 — 같은 코드). 확실한 이름과 같은 자리는 확실 쪽에만 적는다
 *   말투:           tone.ts toneCheck, source 'human', 경고(warn)만
 *   말투 확인 필요(exam_formal): 센터 이야기 "내신분석" 글에 합니다체가 아닌 문장이 있음(원장님 결정 2026-12-29 — formal-tone.ts. 수신 함수 polish.ts 는 말끝 두 꼴만 바꾸고 나머지를 여기 남긴다).
 *                  수신 함수가 다듬지 못한 글(스위치 꺼짐 · AI 실패)도 글을 다시 재므로 여기에 나온다
 * 공개를 막지 않는다(노란 표시). 공개 막음은 publish-check.ts 가 한다.
 *
 * 서버와 다른 점(숨기지 않는다):
 *   - 잰 칸: 제목 · 요약 · 본문만. 서버는 학교 이름 · 시험 이름(요청 칸, DB 에 따로 없음) · 사진 설명도 이름 의심을 잰다.
 *   - 본문: 방문자에게 보이는 글자(표 나눔 줄 · 칸 기호 · 소제목 #, 목록 -, 이미지 줄을 뺀 글자). 서버는 마크다운 그대로 잰다.
 *   - 글이 수신 뒤 고쳐졌으면 지금 글 기준이다.
 *
 * 이 모듈은 ai-guard(큰 검사 모듈)를 가져오므로 화면(screens/review.ts)이 import() 로 늦게 받는다 — 목록 · 확인 화면 첫 그림을 늦추지 않게.
 */
import { personNameMatches, personNameSuspects } from '../ai-guard.ts';
import { TONE_RULE_LABEL, toneCheck, type ToneField, type ToneRule } from '../tone.ts';
import { stripHidden } from '../text-guard.ts';
import { questionsOf, splitTableRow, tableSpans } from '../body-table.ts';
import { examInformal } from '../formal-tone.ts';

export type WarnField = ToneField;

export const WARN_FIELD_LABEL: Readonly<Record<WarnField, string>> = { title: '제목', summary: '요약', body: '본문' };

/** 내신분석 글의 합니다체 아닌 문장(말투 규칙 이름) */
export const EXAM_FORMAL = 'exam_formal';
const EXAM_CATEGORY = '내신분석';
const isExam = (p: WarnText) => p.type === 'story' && p.category === EXAM_CATEGORY;

export interface NameWarn {
  field: WarnField;
  /** 이름일 수 있는 말 */
  word: string;
  /** 그 말이 든 문장(80자까지) */
  sentence: string;
  why: string;
}

export interface ToneWarn {
  field: WarnField;
  rule: ToneRule | typeof EXAM_FORMAL;
  sentence: string;
  why: string;
}

export interface ReviewWarnings {
  /** 사람 이름(확실 — 이름 + 호칭) */
  sure: NameWarn[];
  /** 사람 이름일 수 있는 말(의심) */
  names: NameWarn[];
  tone: ToneWarn[];
}

export interface WarnText {
  title?: unknown;
  summary?: unknown;
  body?: unknown;
  /** 글 틀(소식지면 요약이 프로그램이 만든 문장인지 본다 — autoSummary) */
  template?: unknown;
  /** 글 종류(posts.type) — 말투 갈래(docs/19 0절): 'story' 는 해요체, 'notice' · 'admission' 은 부드러운 합니다체. 없으면 갈래 없는 옛 검사 */
  type?: unknown;
  /** 분류(posts.category) — '내신분석'은 센터 이야기 가운데 합니다체로 잰다 */
  category?: unknown;
}

/** 글 종류 → 말투 갈래. 센터 이야기 틀(수업 살펴보기 · 학습노트)이면 종류가 없어도 이야기 */
export function warnGenre(p: WarnText): 'notice' | 'story' | undefined {
  if (isExam(p)) return 'notice';
  if (p.type === 'story' || p.template === 'class_look' || p.template === 'study_note') return 'story';
  if (p.type === 'notice' || p.type === 'admission') return 'notice';
  return undefined;
}

/**
 * 프로그램이 만든 요약인가: 소식지 요약은 입력 칸이 없고 자료에서 만든다(post-newsletter.ts newsletterSummary —
 * "송도센터 2027년 1월 소식지 — 주요 일정 7건", 일정이 없으면 "… 소식지"까지). 이 문장은 센터 이름으로 시작하게 만들어져 있어 사람이 쓴 글의 말투 기준을 대지 않는다.
 * 소식지 틀이 아니거나 모양이 다르면(사람이 쓴 요약) false — 그대로 잰다.
 */
const NL_SUMMARY_RE = /^(?:[^\s—]+ )?\d{4}년 (?:[1-9]|1[0-2])월 소식지(?: — 주요 일정 \d+건)?$/u;
export function autoSummary(p: WarnText): boolean {
  return p.template === 'newsletter' && NL_SUMMARY_RE.test(str(p.summary).trim());
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** ai-guard.ts FILLER_RE 와 같은 한글 채움 문자 · 점자 빈칸 */
const FILLER_RE = /[\u115F\u1160\u3164\uFFA0\u2800]/gu;

/**
 * 서버 guard.ts forCheck 와 같게: NFC + 보이지 않는 글자 지움. 채움 문자도 지운다 — 이름 검사(normalizeForCheck)가 안에서 지우는 글자라
 * 미리 지워 두면 이름 검사가 돌려주는 자리(index)가 이 글자와 같아진다(말투 검사도 안에서 지우므로 결과는 같다).
 */
const forCheck = (s: string) => stripHidden(s.normalize('NFC')).replace(FILLER_RE, '');

/** 줄 안 기호: 링크는 글자만, **굵게** 는 글자만 */
const inlinePlain = (s: string) => s.replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*([^*\n]+?)\*\*/g, '$1');

/**
 * 본문(제한된 마크다운)의 보이는 글자. 줄 · 문단은 그대로 둔다(말투 검사가 줄로 문장을 나눈다).
 * 표는 본문 해석과 같은 판정(body-table.ts tableSpans): 나눔 줄은 빼고 칸은 빈칸으로 잇는다. 이미지 줄 · "[이미지 N]" 줄은 뺀다.
 * 줄 머리의 소제목(#) · 목록(- * 1.) 기호를 빼고, 링크는 글자만, **굵게** 는 글자만 남긴다(post-description.ts plainText 와 같은 규칙, 줄만 살림).
 * 접는 명단(post-body.ts roster — 여는 줄 + 표 + 닫는 줄)은 여는 · 닫는 줄을 빼고, 표의 첫 칸(이름)도 뺀다:
 * 접는 문항표(whub-ingest 내신분석)는 여는 · 닫는 줄을 빼고 칸을 잇는다.
 *   명단 이름은 가린 꼴(김O현)이라 이름 의심으로 세지 않고, 가린 꼴인지는 자동 검사(publish-check.ts roster_name)가 따로 본다.
 */
const ROSTER_OPEN_LINE = /^:::\s*명단(\s+펼침)?\s*:\s*\S/;
const ROSTER_CLOSE_LINE = /^:::$/;

export function visibleBody(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const kind = new Map<number, 'sep' | 'row' | 'roster-row' | 'fence' | 'question-row'>();
  const flat = (s: string) => s.replace(/\s+/g, ' ');
  const whole = flat(body);
  for (const sp of tableSpans(lines)) {
    const roster =
      ROSTER_OPEN_LINE.test((lines[sp.head - 1] ?? '').trim()) && ROSTER_CLOSE_LINE.test((lines[sp.end + 1] ?? '').trim());
    const questions = !roster && questionsOf(lines, sp) !== null;
    for (let i = sp.head; i <= sp.end; i += 1) kind.set(i, i === sp.head + 1 ? 'sep' : roster ? 'roster-row' : questions ? 'question-row' : 'row');
    if (roster || questions) {
      kind.set(sp.head - 1, 'fence');
      kind.set(sp.end + 1, 'fence');
    }
  }
  const out: string[] = [];
  lines.forEach((line, i) => {
    const k = kind.get(i);
    if (k === 'sep' || k === 'fence') return;
    if (k === 'question-row') {
      // 문항표의 메모가 위 "눈여겨볼 문항"에도 있으면 한 번만 잰다(같은 경고가 두 줄 나오지 않게). 표에만 있으면 그대로 잰다
      const cells = splitTableRow(line);
      out.push(cells.filter((c, n) => n < 4 || whole.split(flat(c)).length <= 2).map(inlinePlain).join(' '));
      return;
    }
    if (k === 'row' || k === 'roster-row') {
      const cells = splitTableRow(line).map(inlinePlain);
      out.push((k === 'roster-row' ? cells.slice(1) : cells).join(' '));
      return;
    }
    if (/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) || /^\s*\[이미지\s*\d+\]\s*$/.test(line)) return;
    out.push(inlinePlain(line.replace(/^\s*(#{1,3}\s+|[-*]\s+|\d+[.)]\s+)/, '')));
  });
  return out.join('\n').trim();
}

/** 검사할 글자(제목 · 요약 · 본문의 보이는 글자) */
export function warnTexts(p: WarnText): Record<WarnField, string> {
  return { title: forCheck(str(p.title)), summary: forCheck(str(p.summary)), body: forCheck(visibleBody(str(p.body))) };
}

const cut = (s: string, n = 80) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);

/**
 * 걸린 자리(index)가 든 문장. 문장 나누기는 tone.ts splitSentences 와 같은 경계(마침표 · 물음표 · 느낌표 뒤 빈칸, 줄바꿈).
 * 같은 말이 여러 문장에 있어도 걸린 자리의 문장을 고른다. 자리가 글 밖이면 말 둘레 글자.
 */
export function sentenceAt(text: string, index: number, length = 1): string {
  const re = /(?<=[.?!。])\s+|\n+/gu;
  let start = 0;
  for (const m of text.matchAll(re)) {
    const end = m.index ?? 0;
    if (index < end) return cut(text.slice(start, end).trim());
    start = end + m[0].length;
  }
  if (index < text.length) return cut(text.slice(start).trim());
  return cut(text.slice(Math.max(0, index - 20), index + length + 20).trim());
}

/** 지금 글의 참고 경고. centerNames 는 말투 검사의 센터 이름(서버와 같은 DB centers.name) */
export function reviewWarnings(p: WarnText, centerNames: readonly string[] = []): ReviewWarnings {
  const t = warnTexts(p);
  const sure: NameWarn[] = [];
  const names: NameWarn[] = [];
  for (const field of ['title', 'summary', 'body'] as const) {
    const text = t[field];
    if (!text) continue;
    const spans: [number, number][] = [];
    for (const m of personNameMatches(text)) {
      spans.push([m.index, m.index + m.match.length]);
      sure.push({ field, word: m.match.trim(), sentence: sentenceAt(text, m.index, m.match.length), why: WARN_TEXT.sureWhy });
    }
    for (const s of personNameSuspects(text)) {
      // 확실한 이름과 겹친 자리는 확실 쪽에만 적는다
      if (spans.some(([a, b]) => s.index < b && s.end > a)) continue;
      names.push({ field, word: s.text, sentence: sentenceAt(text, s.index, s.end - s.index), why: s.why });
    }
  }
  // 같은 칸 · 같은 규칙 · 같은 문장은 한 줄로(한 문장에 느낌표 두 개 등)
  const seen = new Set<string>();
  const tone: ToneWarn[] = [];
  // 내신분석: 합니다체가 아닌 문장을 먼저 적고, 같은 문장의 해요체 · 반말 경고는 겹쳐 적지 않는다
  if (isExam(p)) {
    for (const s of new Set(examInformal(forCheck(str(p.body))))) tone.push({ field: 'body', rule: EXAM_FORMAL, sentence: cut(s), why: WARN_TEXT.formalWhy });
  }
  const informal = tone.map((x) => x.sentence);
  // 프로그램이 만든 요약(소식지)은 말투 경고에서 뺀다 — 사람이 고칠 칸이 없다. 사람이 쓴 요약은 그대로 잰다.
  const toneText = autoSummary(p) ? { ...t, summary: '' } : t;
  for (const x of toneCheck(toneText, { source: 'human', centerNames, genre: warnGenre(p) }).hits) {
    if (x.level !== 'warn') continue;
    if (informal.length && x.field === 'body' && ['haeyo', 'banmal', 'banmal_maybe'].includes(x.rule) && informal.some((s) => s.startsWith(x.sentence.replace(/…$/u, '')) || x.sentence.includes(s))) continue;
    const key = `${x.field}\u0000${x.rule}\u0000${x.sentence}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tone.push({ field: x.field, rule: x.rule, sentence: x.sentence, why: x.why });
  }
  return { sure, names, tone };
}

export function warnCount(w: ReviewWarnings): number {
  return w.sure.length + w.names.length + w.tone.length;
}

/** 쉬운 말 한 줄 */
export function nameLine(x: NameWarn): string {
  return `${WARN_FIELD_LABEL[x.field]}: "${x.word}" — 문장 "${x.sentence}" · ${x.why}`;
}

export function toneLine(x: ToneWarn): string {
  return `${WARN_FIELD_LABEL[x.field]} · ${x.rule === EXAM_FORMAL ? WARN_TEXT.formal : TONE_RULE_LABEL[x.rule]}: "${x.sentence}" — ${x.why}`;
}

export const WARN_TEXT = {
  sure: (n: number) => `사람 이름 ${n}건`,
  sureNote: '이름과 호칭이 함께 적혀 있습니다. 학생 · 선생님 · 학부모 이름이면 [고쳐서 공개]로 빼세요.',
  sureWhy: '이름 뒤에 학생 · 선생님 같은 호칭이 붙은 꼴입니다.',
  namesOk: '사람 이름으로 보이는 말 없음',
  /** 확실한 이름은 있고 의심은 없을 때 */
  namesOkOther: '그 밖에 사람 이름일 수 있는 말 없음',
  names: (n: number) => `사람 이름일 수 있는 말 ${n}건`,
  namesNote: '학생 · 선생님 · 학부모 이름이면 [고쳐서 공개]로 빼세요. 이름이 아니면 그대로 공개해도 됩니다.',
  toneOk: '말투 경고 없음',
  tone: (n: number) => `말투 경고 ${n}건`,
  /** 내신분석 글에 합니다체가 아닌 문장이 있을 때 */
  formal: '말투 확인 필요',
  formalWhy: '내신분석 글은 합니다체(~습니다 · ~입니다)로 씁니다.',
  toneTitle: (w: ReviewWarnings) => {
    const n = w.tone.filter((x) => x.rule === EXAM_FORMAL).length;
    return n ? `말투 확인 필요 — 합니다체가 아닌 문장 ${n}개${w.tone.length > n ? ` · 그 밖의 말투 경고 ${w.tone.length - n}건` : ''}` : WARN_TEXT.tone(w.tone.length);
  },
  toneNote: '홈페이지 글 말투 기준과 다른 곳입니다. 참고만 하세요.',
  note: '아래는 참고 경고입니다. 공개를 막지 않습니다.',
  /** 목록 카드 한 줄 */
  card: (w: ReviewWarnings) =>
    [w.sure.length ? `이름 ${w.sure.length}건` : '', w.names.length ? `이름 의심 ${w.names.length}건` : '', w.tone.some((x) => x.rule === EXAM_FORMAL) ? '말투 확인 필요' : w.tone.length ? `말투 경고 ${w.tone.length}건` : ''].filter(Boolean).join(' · '),
  /** 머리 줄 고리 */
  jump: (n: number) => `참고 경고 ${n}건 — 아래 자동 검사에서 확인`,
} as const;
