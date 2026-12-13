/**
 * whub-ingest 글 만들기(설계 design-prep.md 4절). 순수 모듈(Deno · Node 둘 다).
 *
 * 본문은 src/lib/post-body.ts 의 제한된 마크다운만 쓴다: "## 소제목" · "- 목록" · 표(| 머리 | / | --- | / | 값 |) · "[이미지 1]".
 * 표 규칙은 src/lib/body-table.ts 와 같다(시험 render.test.mjs 가 parseBody 로 다시 읽어 본다).
 *   - 2열 이후 머리 글자는 4자 안(비중 · 비고 · 문항 수 · 비율): 360px 카드 표의 td::before 칸 폭이 72px(PostArticle.astro)
 *   - 칸 글자: 빈칸 · 줄바꿈은 빈칸 하나, | 는 \|(post-body.ts tableCell 과 같음)
 *   - 선택 열(비고 · 비율)은 값이 하나도 없으면 뺀다
 * 지어낸 대괄호 자리표시는 만들지 않는다(본문 이미지 자리 "[이미지 1]"은 공개 검사가 자리표시로 보지 않는 꼴).
 * 기본 제목 · 요약에서 "센터 전체"(학교) · "전체"(학년)는 겹치는 말이라 뺀다. "중등 전체"처럼 범위가 드러나는 값은 그대로 둔다.
 * 유형 B 는 cover_url 을 비워 둔다(.post__cover 3:2 자르기를 피함) — 이미지는 images 에 원본 비율 그대로(.post-figure img height auto).
 */
import { HONORS_ALL_SCHOOL } from './config.ts';
import type { AnalysisRequest, DistRow, HonorsRequest, IngestRequest } from './request.ts';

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

export function analysisBody(req: AnalysisRequest): string {
  const a = req.analysis;
  const parts: string[] = ['## 시험 개요', paragraph(a.overview)];
  const meta: string[] = [];
  if (a.total_questions !== null) meta.push(`- 총 문항 수: ${a.total_questions}문항`);
  if (a.difficulty) meta.push(`- 체감 난이도: ${oneLine(a.difficulty)}`);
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
  if (a.form_dist.length) parts.push('## 문항 유형 분포', distTable('유형', a.form_dist));
  if (a.difficulty_dist.length) parts.push('## 난이도 분포', distTable('난이도', a.difficulty_dist));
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
  };
}

// ── 유형 B: 내신 우수자 ─────────────────────────────────

export function defaultHonorsTitle(req: HonorsRequest): string {
  return words(`${req.year}년`, req.semester, scopeWords(req), req.subject, req.exam_name, '우수자');
}

export function defaultHonorsSummary(req: HonorsRequest): string {
  return `${words(scopeWords(req), `${req.year}년`, req.semester, req.exam_name, req.subject)} 우수자 소식입니다.`;
}

/** 사진 설명: caption(한 줄, 120자) 또는 "{학교} {학년} {시험} {과목} 우수자" */
export function honorsAlt(req: HonorsRequest): string {
  return req.caption ? cut(oneLine(req.caption), ALT_MAX) : words(scopeWords(req), req.exam_name, req.subject, '우수자');
}

export function honorsBody(req: HonorsRequest): string {
  const lead = req.caption ? oneLine(req.caption) : `${words(scopeWords(req), req.exam_name, req.subject)} 우수자를 이미지로 소개합니다.`;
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

export function renderPost(req: IngestRequest, imageUrl = ''): RenderedPost {
  return req.kind === 'exam_analysis' ? renderExamAnalysis(req) : renderExamHonors(req, imageUrl);
}
