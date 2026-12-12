/**
 * 정리 그림(자료로 만들기 W-I, 계획서 Rw7Kp3Nx9Bq2Lt5 1-6 I1 · 사전 조사 wij-prep 1장) — 요점 상자 틀(일반 공지 · 수업 살펴보기 ·
 * 우수 학습노트)의 template_data 에 선택으로 얹는 두 블록: 핵심 요점(points 0~3줄) · 주요 일정 띠(timeline 0~10건).
 * 원장님 결정(2026-12-09): 정리 그림은 그림 파일이 아니라 화면 요소(HTML/CSS)로 그린다 — 글자가 틀릴 일 없고, 화면 읽기 · 360px 맞춤.
 *
 * 자료(template_data 안 선택 열쇠 — DB 변경 없음, 새 틀 코드 없음):
 *   points?:   string[]                                   0~3줄, 줄마다 1~60자 한 줄
 *   timeline?: { date, end_date?, label }[]                0~10건, date · end_date 는 YYYY-MM-DD(end_date ≥ date), label 1~40자 한 줄
 *   열쇠가 없거나 null 이면 빈 목록으로 본다(기존 글 그대로 통과). 빈 목록은 검사 결과 · 저장 값에서 열쇠째 뺀다(기존 JSON 모양 유지).
 *
 * 마크업(요점 상자 post-facts.ts 껍데기 .post-facts · __head · __title 를 그대로 쓴다 — CSS 는 PostArticle.astro):
 *   <section class="post-facts" aria-label="핵심 요점"><p class="post-facts__head"><span class="post-facts__title">핵심 요점</span></p>
 *     <ul class="post-facts__pts"><li>{요점}</li>…</ul></section>
 *   <section class="post-facts" aria-label="주요 일정"><p class="post-facts__head"><span class="post-facts__title">주요 일정</span></p>
 *     <ol class="post-tl"><li class="post-tl__i"><span class="post-tl__d">{날짜}</span><span class="post-tl__t">{일정}</span></li>…</ol></section>
 *   줄이 없으면 상자째 그리지 않는다(null — 빈 상자 · 빈 ul · 빈 ol 없음).
 *
 * 마크업 나무는 post-facts.ts 의 FactsNode 와 같은 모양이라 HTML 문자열(factsHtml) · DOM(factsDom, textContent 만) · 글꼴 글자(factsText)를
 * 그대로 쓴다. post-template.ts 가 { t: 'facts', node } 블록으로 넣으므로 post-fonts.ts postGlyphs 는 고치지 않아도 두 글꼴에 든다.
 * 날짜 표기(요일 · 연도 규칙)는 post-template.ts classDate 를 그리는 쪽이 넘긴다(이 파일은 post-template.ts 를 import 하지 않는다 — 고리 방지).
 */
import type { FactsNode } from './post-facts.ts';
import { FACTS_CLASS } from './post-facts.ts';
import { INVISIBLE_ONLY_MESSAGE, isBlankText, textProblem } from './text-guard.ts';

export interface TimelineItem {
  /** YYYY-MM-DD (필수) */
  date: string;
  /** YYYY-MM-DD (선택, date 이상). 없으면 열쇠째 없음 */
  end_date?: string;
  /** 일정 제목 (필수, 1~40자, 한 줄) */
  label: string;
}

/** 요점 상자 틀 자료에 선택으로 합쳐지는 정리 그림 칸 */
export interface SummaryVisualData {
  /** 핵심 요점 (0~3줄, 줄마다 1~60자, 한 줄) */
  points: string[];
  /** 일정 띠 (0~10건) */
  timeline: TimelineItem[];
}

/** 검사 결과 · 저장 값에 얹는 모양: 빈 목록은 열쇠째 뺀다 */
export type VisualFields = Partial<SummaryVisualData>;

/** 한도(points 는 ai-extract EXTRACT_LIMITS.points · point 와 같음, label 은 FACT_SHORT_MAX 와 같음) */
export const VISUAL_LIMITS = { points: 3, point: 60, timeline: 10, label: 40 } as const;

/** 방문자 화면 글자 · 칸 이름 */
export const VISUAL_TEXT = { points: '핵심 요점', timeline: '주요 일정', timelineDates: '주요 일정 날짜' } as const;

export const POINTS_CLASS = 'post-facts__pts';
export const TIMELINE_CLASS = 'post-tl';

/** post-template.ts TemplateProblem 과 같은 모양(고리 import 를 피하려고 여기 다시 적는다) */
export interface VisualProblem {
  row: number | null;
  item?: string;
  field: string | null;
  message: string;
}

type Rec = Record<string, unknown>;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** YYYY-MM-DD 이고 실제 있는 날이면 true(2027-02-30 은 false) */
export function isIsoDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** 한 줄 글자: 문제 글(없으면 null) */
function lineProblem(s: string, max: number): string | null {
  const bad = textProblem(s, { required: true }) ?? (isBlankText(s) ? INVISIBLE_ONLY_MESSAGE : null);
  if (bad) return bad;
  if (s.length > max) return `${max}자를 넘습니다(${s.length}자).`;
  if (/[\r\n]/.test(s)) return '줄바꿈 없이 한 줄로 씁니다.';
  return null;
}

/** 목록 열쇠: 없거나 null 이면 [], 배열이 아니면 null(문제를 적는다) */
function listOf(r: Rec, key: string, item: string, max: number, unit: string, problems: VisualProblem[]): unknown[] | null {
  const v = r[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    problems.push({ row: null, item, field: null, message: '목록이 아닙니다.' });
    return null;
  }
  if (v.length > max) problems.push({ row: null, item, field: null, message: `${max}${unit}까지 넣을 수 있습니다(지금 ${v.length}${unit}).` });
  return v;
}

/**
 * 정리 그림 칸 검사(요점 상자 틀 검사 validateGeneralNotice · validateClassLook · validateStudyNote 끝에서 부른다).
 * 문제는 problems 에 더하고, 통과한 값은 빈 목록을 뺀 모양으로 돌려준다(문제가 있으면 부른 쪽이 검사 전체를 실패로 본다 → 본문만 그림).
 */
export function validateVisuals(r: Rec, problems: VisualProblem[]): VisualFields {
  const out: VisualFields = {};
  const rawPoints = listOf(r, 'points', VISUAL_TEXT.points, VISUAL_LIMITS.points, '줄', problems);
  if (rawPoints && rawPoints.length) {
    out.points = rawPoints.map((x, i) => {
      const add = (message: string) => problems.push({ row: i + 1, item: VISUAL_TEXT.points, field: null, message });
      if (typeof x !== 'string') {
        add('글자가 아닙니다.');
        return '';
      }
      const s = x.trim();
      const bad = lineProblem(s, VISUAL_LIMITS.point);
      if (bad) add(bad);
      return s;
    });
  }
  const rawTl = listOf(r, 'timeline', VISUAL_TEXT.timeline, VISUAL_LIMITS.timeline, '건', problems);
  if (rawTl && rawTl.length) {
    out.timeline = rawTl.map((x, i) => {
      const add = (field: string | null, message: string) => problems.push({ row: i + 1, item: VISUAL_TEXT.timeline, field, message });
      if (!x || typeof x !== 'object' || Array.isArray(x)) {
        add(null, '일정 모양이 아닙니다.');
        return { date: '', label: '' };
      }
      const o = x as Rec;
      const text = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : o[k] === undefined || o[k] === null ? '' : null);
      const date = text('date');
      const end = text('end_date');
      const label = text('label');
      if (date === null) add('날짜', '글자가 아닙니다.');
      else if (!date) add('날짜', '비어 있습니다.');
      else if (!isIsoDate(date)) add('날짜', `"${date}" — 날짜가 아닙니다.`);
      if (end === null) add('끝나는 날', '글자가 아닙니다.');
      else if (end) {
        if (!isIsoDate(end)) add('끝나는 날', `"${end}" — 날짜가 아닙니다.`);
        else if (date && isIsoDate(date) && end < date) add('끝나는 날', '날짜와 같거나 뒤여야 합니다.');
      }
      if (label === null) add('일정', '글자가 아닙니다.');
      else {
        const bad = lineProblem(label, VISUAL_LIMITS.label);
        if (bad) add('일정', bad);
      }
      const item: TimelineItem = { date: date ?? '', label: label ?? '' };
      if (end) item.end_date = end;
      return item;
    });
  }
  return out;
}

const el = (tag: string, attrs: Record<string, string>, ...children: FactsNode[]): FactsNode => ({ tag, attrs, children });
const txt = (tag: string, attrs: Record<string, string>, text: string): FactsNode => ({ tag, attrs, text });

function box(title: string, list: FactsNode): FactsNode {
  return el('section', { class: FACTS_CLASS, 'aria-label': title }, el('p', { class: 'post-facts__head' }, txt('span', { class: 'post-facts__title' }, title)), list);
}

/** 핵심 요점 상자. 줄이 없으면 null(상자째 빼기) */
export function pointsNode(points: readonly string[] | undefined): FactsNode | null {
  const list = (points ?? []).filter((p) => p.trim() !== '');
  if (!list.length) return null;
  return box(VISUAL_TEXT.points, el('ul', { class: POINTS_CLASS }, ...list.map((p) => txt('li', {}, p))));
}

/** 일정 한 건의 날짜 글자: 6월 7일(월) ~ 6월 9일(수). 끝나는 날이 없거나 같으면 하나. fmt 는 post-template.ts classDate(연도 규칙) */
export function timelineDateText(item: Pick<TimelineItem, 'date' | 'end_date'>, fmt: (iso: string) => string | null): string {
  const a = fmt(item.date) ?? item.date;
  const b = item.end_date && item.end_date !== item.date ? (fmt(item.end_date) ?? item.end_date) : '';
  return b ? `${a} ~ ${b}` : a;
}

/** 주요 일정 띠(넣은 순서대로). 건이 없으면 null(상자째 빼기) */
export function timelineNode(items: readonly TimelineItem[] | undefined, fmt: (iso: string) => string | null): FactsNode | null {
  const list = (items ?? []).filter((x) => x.label.trim() !== '');
  if (!list.length) return null;
  return box(
    VISUAL_TEXT.timeline,
    el(
      'ol',
      { class: TIMELINE_CLASS },
      ...list.map((x) => el('li', { class: 'post-tl__i' }, txt('span', { class: 'post-tl__d' }, timelineDateText(x, fmt)), txt('span', { class: 'post-tl__t' }, x.label))),
    ),
  );
}

/**
 * 공개 버튼 자동 검사 · 배포 검사용 글자(post-template.ts templateTexts 가 덧붙인다). 열쇠가 있을 때만 칸을 낸다(기존 글의 칸 목록은 그대로).
 * 모양이 틀려도 글자는 모두 낸다.
 */
export function visualTexts(r: Rec): { label: string; text: string }[] {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const out: { label: string; text: string }[] = [];
  if (r.points !== undefined && r.points !== null) {
    out.push({ label: VISUAL_TEXT.points, text: (Array.isArray(r.points) ? r.points : []).map(s).filter((x) => x.trim() !== '').join('\n') });
  }
  if (r.timeline !== undefined && r.timeline !== null) {
    const rows = (Array.isArray(r.timeline) ? r.timeline : []).map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Rec) : {}));
    const col = (...keys: string[]) => rows.map((x) => keys.map((k) => s(x[k])).filter((v) => v.trim() !== '').join(' ')).filter((v) => v !== '').join('\n');
    out.push({ label: VISUAL_TEXT.timeline, text: col('label') }, { label: VISUAL_TEXT.timelineDates, text: col('date', 'end_date') });
  }
  return out;
}
