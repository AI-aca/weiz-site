/**
 * 확인 대기 글의 참고 경고(원장님 확인 화면 "자동 검사" 아래) — 사람 이름 의심 · 말투 경고.
 *
 * W-HUB 수신 함수(supabase/functions/whub-ingest/guard.ts)는 같은 검사를 하지만 수만 whub_ingest_logs(서버 전용 표)에 남긴다.
 * 그 표는 화면에서 읽을 수 없으므로, 확인 화면이 지금 글을 서버와 같은 공용 모듈로 다시 잰다(W-HUB 글만이 아니라 확인 대기 글 전부).
 *   사람 이름 의심: ai-guard.ts personNameSuspects(서버는 _shared 복사본 — 같은 코드)
 *   말투:           tone.ts toneCheck, source 'human', 경고(warn)만
 * 공개를 막지 않는다(노란 표시). 공개 막음은 publish-check.ts 가 한다.
 *
 * 서버와 다른 점(숨기지 않는다):
 *   - 잰 칸: 제목 · 요약 · 본문만. 서버는 학교 이름 · 시험 이름(요청 칸, DB 에 따로 없음) · 사진 설명도 이름 의심을 잰다.
 *   - 본문: 방문자에게 보이는 글자(표 나눔 줄 · 칸 기호 · 소제목 #, 목록 -, 이미지 줄을 뺀 글자). 서버는 마크다운 그대로 잰다.
 *   - 글이 수신 뒤 고쳐졌으면 지금 글 기준이다.
 *
 * 이 모듈은 ai-guard(큰 검사 모듈)를 가져오므로 화면(screens/review.ts)이 import() 로 늦게 받는다 — 목록 · 확인 화면 첫 그림을 늦추지 않게.
 */
import { personNameSuspects } from '../ai-guard.ts';
import { TONE_RULE_LABEL, splitSentences, toneCheck, type ToneField, type ToneRule } from '../tone.ts';
import { stripHidden } from '../text-guard.ts';
import { splitTableRow, tableSpans } from '../body-table.ts';

export type WarnField = ToneField;

export const WARN_FIELD_LABEL: Readonly<Record<WarnField, string>> = { title: '제목', summary: '요약', body: '본문' };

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
  rule: ToneRule;
  sentence: string;
  why: string;
}

export interface ReviewWarnings {
  names: NameWarn[];
  tone: ToneWarn[];
}

export interface WarnText {
  title?: unknown;
  summary?: unknown;
  body?: unknown;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 서버 guard.ts forCheck 와 같게: NFC + 보이지 않는 글자 지움 */
const forCheck = (s: string) => stripHidden(s.normalize('NFC'));

/**
 * 본문(제한된 마크다운)의 보이는 글자. 줄 · 문단은 그대로 둔다(말투 검사가 줄로 문장을 나눈다).
 * 표는 본문 해석과 같은 판정(body-table.ts tableSpans): 나눔 줄은 빼고 칸은 빈칸으로 잇는다. 이미지 줄 · "[이미지 N]" 줄은 뺀다.
 * 줄 머리의 소제목(#) · 목록(- * 1.) 기호를 빼고, 링크는 글자만, **굵게** 는 글자만 남긴다(posts.ts plainText 와 같은 규칙, 줄만 살림).
 */
export function visibleBody(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const kind = new Map<number, 'sep' | 'row'>();
  for (const sp of tableSpans(lines)) {
    for (let i = sp.head; i <= sp.end; i += 1) kind.set(i, i === sp.head + 1 ? 'sep' : 'row');
  }
  const out: string[] = [];
  lines.forEach((line, i) => {
    const k = kind.get(i);
    if (k === 'sep') return;
    if (k === 'row') {
      out.push(splitTableRow(line).join(' '));
      return;
    }
    if (/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) || /^\s*\[이미지\s*\d+\]\s*$/.test(line)) return;
    out.push(
      line
        .replace(/^\s*(#{1,3}\s+|[-*]\s+|\d+[.)]\s+)/, '')
        .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1'),
    );
  });
  return out.join('\n').trim();
}

/** 검사할 글자(제목 · 요약 · 본문의 보이는 글자) */
export function warnTexts(p: WarnText): Record<WarnField, string> {
  return { title: forCheck(str(p.title)), summary: forCheck(str(p.summary)), body: forCheck(visibleBody(str(p.body))) };
}

const cut = (s: string, n = 80) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);

/** 그 말이 든 문장(없으면 말 둘레 글자) */
function sentenceOf(text: string, word: string, index: number): string {
  const hit = splitSentences(text).find((s) => s.includes(word));
  if (hit) return cut(hit);
  return cut(text.slice(Math.max(0, index - 20), index + word.length + 20).trim());
}

/** 지금 글의 참고 경고. centerNames 는 말투 검사의 센터 이름(서버와 같은 DB centers.name) */
export function reviewWarnings(p: WarnText, centerNames: readonly string[] = []): ReviewWarnings {
  const t = warnTexts(p);
  const names: NameWarn[] = [];
  for (const field of ['title', 'summary', 'body'] as const) {
    if (!t[field]) continue;
    for (const s of personNameSuspects(t[field])) {
      names.push({ field, word: s.text, sentence: sentenceOf(t[field], s.text, s.index), why: s.why });
    }
  }
  const tone = toneCheck(t, { source: 'human', centerNames })
    .hits.filter((x) => x.level === 'warn')
    .map((x) => ({ field: x.field, rule: x.rule, sentence: x.sentence, why: x.why }));
  return { names, tone };
}

export function warnCount(w: ReviewWarnings): number {
  return w.names.length + w.tone.length;
}

/** 쉬운 말 한 줄 */
export function nameLine(x: NameWarn): string {
  return `${WARN_FIELD_LABEL[x.field]}: "${x.word}" — 문장 "${x.sentence}" · ${x.why}`;
}

export function toneLine(x: ToneWarn): string {
  return `${WARN_FIELD_LABEL[x.field]} · ${TONE_RULE_LABEL[x.rule]}: "${x.sentence}" — ${x.why}`;
}

export const WARN_TEXT = {
  namesOk: '사람 이름으로 보이는 말 없음',
  names: (n: number) => `사람 이름일 수 있는 말 ${n}건`,
  namesNote: '학생 · 선생님 · 학부모 이름이면 [고쳐서 공개]로 빼세요. 이름이 아니면 그대로 공개해도 됩니다.',
  toneOk: '말투 경고 없음',
  tone: (n: number) => `말투 경고 ${n}건`,
  toneNote: '홈페이지 글 말투 기준(docs/19)과 다른 곳입니다. 참고만 하세요.',
  note: '아래 두 가지는 참고 경고입니다. 공개를 막지 않습니다.',
  /** 목록 카드 한 줄 */
  card: (w: ReviewWarnings) =>
    [w.names.length ? `이름 의심 ${w.names.length}건` : '', w.tone.length ? `말투 경고 ${w.tone.length}건` : ''].filter(Boolean).join(' · '),
  failed: '참고 경고(사람 이름 의심 · 말투)를 재지 못했습니다. 새로 고침 해 보세요.',
} as const;
