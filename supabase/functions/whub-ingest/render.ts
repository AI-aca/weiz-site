/**
 * whub-ingest 글 만들기(설계 design-prep.md 4절). 순수 모듈(Deno · Node 둘 다).
 *
 * 본문은 src/lib/post-body.ts 의 제한된 마크다운만 쓴다: "## 소제목" · "- 목록" · 표(| 머리 | / | --- | / | 값 |) · "[이미지 1]".
 * 표 규칙은 src/lib/body-table.ts 와 같다(시험 render.test.mjs 가 parseBody 로 다시 읽어 본다).
 *   - 2열 이후 머리 글자는 4자 안(비중 · 비고 · 문항 수 · 비율): 360px 카드 표의 td::before 칸 폭이 72px(PostArticle.astro)
 *   - 칸 글자: 빈칸 · 줄바꿈은 빈칸 하나, | 는 \|(post-body.ts tableCell 과 같음)
 *   - 선택 열(비고 · 비율)은 값이 하나도 없으면 뺀다
 * 유형 A 문항별 자료(questions)가 있으면 "## 눈여겨볼 문항"(메모가 있는 문항만 — 하나도 없으면 "## 난이도 상 문항" 목록, 상도 없으면 뺌)과
 *   "## 문항별 분석"(접는 문항표 "::: 문항표: 제목" + 4~5칸 표 + ":::" — post-body.ts)을 둔다. 단원의 "[중2]" · "(22개정)" 꼬리표는 이 두 곳에서만 뗀다.
 *   checkBody 는 문항표를 뺀 본문이다 — 같은 메모를 두 번 세지 않게(문항 칸은 guard.ts 가 따로 본다).
 * 지어낸 대괄호 자리표시는 만들지 않는다(본문 이미지 자리 "[이미지 1]"은 공개 검사가 자리표시로 보지 않는 꼴).
 * 기본 제목 · 요약에서 "센터 전체"(학교) · "전체"(학년)는 겹치는 말이라 뺀다. "중등 전체"처럼 범위가 드러나는 값은 그대로 둔다.
 * 유형 B 는 cover_url 을 비워 둔다(.post__cover 3:2 자르기를 피함) — 이미지는 images 에 원본 비율 그대로(.post-figure img height auto).
 * 유형 C(명단)는 그림 없이 본문에 묶음마다 접는 명단(post-body.ts "::: 명단: 제목" + 4칸 표 + ":::")을 둔다.
 *   글 머리: (caption 또는 기본 한 문장) + 목록(기준 · 인원). 묶음 제목은 "중1 · 12명". 전체 줄 수가 HONORS_LIST_OPEN_MAX 까지면
 *   모두 펼쳐 두고, 넘으면 모두 접는다(제목 줄 4개만 보이고 원하는 학년을 눌러 펼친다 — 240줄이면 펼친 채로는 휴대폰 화면 30장 길이).
 *   checkBody 는 명단을 뺀 본문(머리 글)이다 — 사람 이름 검사가 가린 이름 수백 개를 의심으로 세지 않게(명단 칸은 guard.ts 가 따로 본다).
 */
import { NOTABLE_HEADING } from '../_shared/content-rules.ts';
import { HONORS_ALL_SCHOOL, HONORS_LIST_OPEN_MAX } from './config.ts';
import type { AnalysisRequest, DistRow, ExamQuestion, HonorsListRequest, HonorsRequest, IngestRequest } from './request.ts';

export interface RenderedImage {
  url: string;
  alt: string;
}

export interface RenderedPost {
  title: string;
  summary: string;
  body: string;
  cover_url: null;
  images: RenderedImage[];
  /** 글자 안전장치가 본문 대신 볼 글자(유형 C — 명단을 뺀 머리 글, 유형 A — 문항표를 뺀 글). 없으면 body 를 본다 */
  checkBody?: string;
}

/** 2열 이후 머리 글자 상한(글자 수) */
export const HEADER_MAX = 4;
/** 사진 설명 상한(글자 수) */
export const ALT_MAX = 120;

/** 칸 글자 하나: 빈칸 · 줄바꿈은 빈칸 하나, | 는 \|(post-body.ts tableCell 과 같은 규칙) */
export function tableCell(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
}

/** 머리 줄 + 나눔 줄 + 자료 줄 */
export function tableMarkdown(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${head.map((_, i) => tableCell(cells[i] ?? '')).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

/** 한 줄 글자(목록 항목 · 설명) */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 문단 글자: 줄 끝 빈칸을 떼고 빈 줄 여럿은 하나로 */
const paragraph = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const cut = (s: string, max: number) => ([...s].length > max ? [...s].slice(0, max).join('').trim() : s);

/** 기본 문구의 대상(학교 · 학년). "센터 전체" · "전체"는 뺀다 */
export function scopeWords(req: Pick<IngestRequest, 'school_name' | 'grade'>): string[] {
  const out: string[] = [];
  if (req.school_name !== HONORS_ALL_SCHOOL) out.push(req.school_name);
  if (req.grade !== '전체') out.push(req.grade);
  return out;
}

const words = (...parts: (string | readonly string[])[]) => parts.flat().filter((p) => p !== '').join(' ');

// ── 유형 A: 내신 분석 ───────────────────────────────────

export function defaultAnalysisTitle(req: AnalysisRequest): string {
  return words(`${req.year}년`, req.semester, scopeWords(req), req.subject, req.exam_name, '분석');
}

/** 내신분석은 센터 이야기 가운데 합니다체로 쓴다(원장님 결정 2026-12-29, docs/19 0-1) */
export function defaultAnalysisSummary(req: AnalysisRequest): string {
  const a = req.analysis;
  const topics = [a.trend ? '출제 경향' : '', a.unit_weights.length ? '단원별 비중' : '', a.study_tips.length ? '학습 전략' : ''].filter(Boolean);
  const head = words(scopeWords(req), `${req.year}년`, req.semester, req.exam_name, req.subject);
  return topics.length ? `${head} ${topics.join(' · ')}을 정리했습니다.` : `${head} 시험 분석입니다.`;
}

function distTable(first: string, rows: readonly DistRow[]): string {
  const withRatio = rows.some((r) => r.ratio);
  const head = withRatio ? [first, '문항 수', '비율'] : [first, '문항 수'];
  return tableMarkdown(
    head,
    rows.map((r) => (withRatio ? [r.label, `${r.count}문항`, r.ratio ?? ''] : [r.label, `${r.count}문항`])),
  );
}

/** 단원 이름에서 앞 학년 표시 "[중2]" 와 뒤 교육과정 표시 "(22개정)" 를 뺀다(빼기만 한다). 남는 글자가 없으면 받은 그대로 */
export function shortUnit(unit: string): string {
  const t = oneLine(unit)
    .replace(/^\[[초중고]\s?\d(?:-\d|학년)?\]\s*/u, '')
    .replace(/\s*\(\s*\d{2,4}\s*개정\s*\)$/u, '');
  return t || oneLine(unit);
}

/** 숫자 번호는 번호순으로 먼저, 글 번호("서답형 1")는 그 뒤에 받은 차례대로 */
const byNo = (a: ExamQuestion, b: ExamQuestion) => (typeof a.no === 'number' ? a.no : Infinity) - (typeof b.no === 'number' ? b.no : Infinity) || 0;
/** 문항 이름: 숫자면 "13번", 글이면 그 글 그대로. 비어 있는 조각은 뺀다 */
const questionTitle = (q: ExamQuestion, parts: readonly string[]) => [typeof q.no === 'number' ? `${q.no}번` : q.no, ...parts.map(oneLine)].filter(Boolean).join(' · ');

/** 눈여겨볼 문항: 메모가 있는 문항만. 하나도 없으면 난이도 "상" 문항 목록, 그것도 없으면 빈 목록(구역을 두지 않음) */
export function notableQuestions(questions: readonly ExamQuestion[]): string[] {
  const rows = [...questions].sort(byNo);
  const noted = rows.filter((q) => q.note);
  if (noted.length) {
    return [`## ${NOTABLE_HEADING}`, ...noted.flatMap((q) => [`### ${questionTitle(q, [q.difficulty && `난이도 ${q.difficulty}`, q.type, shortUnit(q.unit)])}`, paragraph(q.note ?? '')])];
  }
  const hard = rows.filter((q) => q.difficulty === '상');
  return hard.length ? ['## 난이도 상 문항', hard.map((q) => `- ${questionTitle(q, [q.type, shortUnit(q.unit)])}`).join('\n')] : [];
}

/** 접는 문항표(메모가 하나도 없으면 메모 열을 뺀다) */
export function questionTable(questions: readonly ExamQuestion[]): string {
  const withNote = questions.some((q) => q.note);
  const head = ['번호', '난이도', '유형', '단원', ...(withNote ? ['메모'] : [])];
  const rows = [...questions].sort(byNo).map((q) => [String(q.no), q.difficulty, q.type, shortUnit(q.unit), ...(withNote ? [q.note ?? ''] : [])]);
  return [`::: 문항표: 전체 ${questions.length}문항 보기`, tableMarkdown(head, rows), ':::'].join('\n');
}

/** withTable false: 접는 문항표를 뺀 본문(글자 안전장치용) */
export function analysisBody(req: AnalysisRequest, withTable = true): string {
  const a = req.analysis;
  const parts: string[] = ['## 시험 개요', paragraph(a.overview)];
  const meta: string[] = [];
  if (a.total_questions !== null) meta.push(`- 총 문항 수: ${a.total_questions}문항`);
  if (a.difficulty) meta.push(`- 난이도: ${oneLine(a.difficulty)}`);
  if (meta.length) parts.push(meta.join('\n'));
  if (a.trend) parts.push('## 출제 경향', paragraph(a.trend));
  if (a.unit_weights.length) {
    const withNote = a.unit_weights.some((u) => u.note);
    const head = withNote ? ['단원', '비중', '비고'] : ['단원', '비중'];
    parts.push(
      '## 단원별 출제 비중',
      tableMarkdown(
        head,
        a.unit_weights.map((u) => (withNote ? [u.unit, u.weight, u.note ?? ''] : [u.unit, u.weight])),
      ),
    );
  }
  if (a.form_dist.length) parts.push('## 문항 형태', distTable('형태', a.form_dist));
  if (a.type_dist.length) parts.push('## 문항 유형 분포', distTable('유형', a.type_dist));
  if (a.difficulty_dist.length) parts.push('## 난이도 분포', distTable('난이도', a.difficulty_dist));
  if (a.questions.length) {
    parts.push(...notableQuestions(a.questions));
    if (withTable) parts.push('## 문항별 분석', questionTable(a.questions));
  }
  if (a.study_tips.length) parts.push('## 학습 전략', a.study_tips.map((t) => `- ${oneLine(t)}`).join('\n'));
  return parts.join('\n\n');
}

export function renderExamAnalysis(req: AnalysisRequest): RenderedPost {
  return {
    title: req.title ?? defaultAnalysisTitle(req),
    summary: req.summary ?? defaultAnalysisSummary(req),
    body: analysisBody(req),
    cover_url: null,
    images: [],
    ...(req.analysis.questions.length ? { checkBody: analysisBody(req, false) } : {}),
  };
}

// ── 유형 B: 내신 우수자 ─────────────────────────────────

export function defaultHonorsTitle(req: HonorsRequest): string {
  return words(`${req.year}년`, req.semester, scopeWords(req), req.subject, req.exam_name, '우수자');
}

export function defaultHonorsSummary(req: HonorsRequest): string {
  return `${words(scopeWords(req), `${req.year}년`, req.semester, req.exam_name, req.subject)} 우수자 소식이에요.`;
}

/** 사진 설명: caption(한 줄, 120자) 또는 "{학교} {학년} {시험} {과목} 우수자" */
export function honorsAlt(req: HonorsRequest): string {
  return req.caption ? cut(oneLine(req.caption), ALT_MAX) : words(scopeWords(req), req.exam_name, req.subject, '우수자');
}

export function honorsBody(req: HonorsRequest): string {
  const lead = req.caption ? oneLine(req.caption) : `${words(scopeWords(req), req.exam_name, req.subject)} 우수자를 소개해요.`;
  return `${lead}\n\n[이미지 1]`;
}

/** imageUrl: 저장소 공개 주소(검사 단계에서는 아직 없어 '' 로 부른다 — 글자 칸은 주소와 무관) */
export function renderExamHonors(req: HonorsRequest, imageUrl: string): RenderedPost {
  return {
    title: req.title ?? defaultHonorsTitle(req),
    summary: req.summary ?? defaultHonorsSummary(req),
    body: honorsBody(req),
    cover_url: null,
    images: [{ url: imageUrl, alt: honorsAlt(req) }],
  };
}

// ── 유형 C: 내신 우수자 명단 ───────────────────────────

/** 명단 표 머리(4칸 — 2열 이후 4자 안) */
export const ROSTER_HEAD = ['이름', '학교', '학년', '점수'] as const;

export const rosterCount = (req: Pick<HonorsListRequest, 'groups'>) => req.groups.reduce((n, g) => n + g.rows.length, 0);

/** 점수 글자: 받은 수 그대로(100 · 95.5) */
export const scoreText = (n: number) => String(n);

export function defaultHonorsListTitle(req: HonorsListRequest): string {
  return words(`${req.year}년`, req.semester, scopeWords(req), req.subject, req.exam_name, '우수자');
}

export function defaultHonorsListSummary(req: HonorsListRequest): string {
  // "…이상 학생"처럼 기준 바로 뒤에 호칭을 두면 사람 이름 검사가 기준 낱말을 이름으로 의심한다 — "우수자 n명의 명단"으로 쓴다.
  // 본문 첫 문장(honorsListLead)과 낱말이 많이 겹치면 말투 검사(summary_repeat)에 걸리므로 연도 · 학기는 본문 첫 문장에만 둔다.
  return `${words(scopeWords(req), req.exam_name, req.subject, oneLine(req.criteria))} 우수자 ${rosterCount(req)}명의 명단이에요.`;
}

/** 글 머리(명단 위): 한 문장 + 기준 · 인원. 접힌 명단이면 펼치는 법을 한 줄 더한다 */
export function honorsListLead(req: HonorsListRequest): string {
  const total = rosterCount(req);
  const lead = req.caption
    ? paragraph(req.caption)
    : `${words(`${req.year}년`, req.semester, scopeWords(req), req.exam_name, req.subject)} 우수자를 학년별로 소개해요.`;
  const facts = [`- 기준: ${oneLine(req.criteria)}`, `- 인원: ${total}명`].join('\n');
  const hint = total > HONORS_LIST_OPEN_MAX ? ['학년 제목을 누르면 명단을 볼 수 있어요.'] : [];
  return [lead, facts, ...hint].join('\n\n');
}

/** 학교 이름 가나다순 비교(한국어 정렬) */
const SCHOOL_ORDER = new Intl.Collator('ko');

/**
 * 묶음 안 줄 순서(원장님 결정 2026-12-14): 학교 이름 가나다순, 같은 학교 안에서는 받은 순서 그대로(점수순으로 바꾸지 않는다).
 * Array.prototype.sort 는 안정 정렬이라 같은 학교의 줄은 받은 순서가 유지된다. 받은 배열은 바꾸지 않는다.
 */
export function sortRowsBySchool<T extends { school: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => SCHOOL_ORDER.compare(a.school, b.school));
}

/** 묶음 하나: 여는 줄 + 4칸 표 + 닫는 줄(post-body.ts 접는 명단). 줄은 학교순(sortRowsBySchool) */
export function rosterMarkdown(group: HonorsListRequest['groups'][number], open: boolean): string {
  const table = tableMarkdown(
    ROSTER_HEAD,
    sortRowsBySchool(group.rows).map((r) => [r.name, r.school, r.grade, scoreText(r.score)]),
  );
  return [`::: 명단${open ? ' 펼침' : ''}: ${group.label} · ${group.rows.length}명`, table, ':::'].join('\n');
}

export function honorsListBody(req: HonorsListRequest): string {
  const open = rosterCount(req) <= HONORS_LIST_OPEN_MAX;
  return [honorsListLead(req), ...req.groups.map((g) => rosterMarkdown(g, open))].join('\n\n');
}

export function renderExamHonorsList(req: HonorsListRequest): RenderedPost {
  return {
    title: req.title ?? defaultHonorsListTitle(req),
    summary: req.summary ?? defaultHonorsListSummary(req),
    body: honorsListBody(req),
    cover_url: null,
    images: [],
    checkBody: honorsListLead(req),
  };
}

export function renderPost(req: IngestRequest, imageUrl = ''): RenderedPost {
  if (req.kind === 'exam_analysis') return renderExamAnalysis(req);
  if (req.kind === 'exam_honors_list') return renderExamHonorsList(req);
  return renderExamHonors(req, imageUrl);
}
