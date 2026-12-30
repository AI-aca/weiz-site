/**
 * whub-ingest 글자 안전장치(설계 design-prep.md 3.1). 순수 모듈 — supabase/functions/_shared 의 개별 검사를 목적에 맞게 묶는다.
 *
 * aiTextCheck(AI 문장 전용 원칙 1 — 숫자 · 학년 · 학교 · 서식 기호 전면 차단)는 쓰지 않는다: 내신 분석 글에는 학년 · 학교 · 문항 수가 본래 들어간다.
 *
 * 막음(422 — 글을 만들지 않는다)
 *   hidden      보이지 않는 글자 · 글자 방향 제어 문자(text-guard.ts — 공개 버튼 검사 publish-check.ts 와 같은 기준 + 폭 0 글자)
 *   privacy     주민번호 → 이메일 → 전화 순(찾은 자리는 지워 같은 숫자를 두 번 세지 않음, privacy-patterns.ts)
 *   person_name 확실한 사람 이름(이름 + 호칭, ai-guard.ts personNames)
 *   banned      금지 문구(content-rules.ts findBanned — 공개 버튼 검사 · 배포 검사와 같은 목록)
 *   hq_result   본사 실적 꼴(와이즈만 · 본사 · 전국 뒤 40자 안 숫자 — ai-guard.ts HQ_RE 와 같은 식)
 *   exaggeration 과장 · 단정 낱말 · 성과 100%(tone.ts findExaggeration — 배포 검사 visible-exaggeration 과 같음)
 *   unmasked_name 유형 C 명단의 이름이 가림 꼴이 아님(실명일 수 있음 — src/lib/roster-rules.ts MASKED_NAME_RE). 칸 자리(groups[i].rows[j].name)만 알린다
 *   bad_row_school_form 유형 C 명단의 학교 칸이 학교 이름 꼴이 아님(끝이 config.ts HONORS_LIST_SCHOOL_ENDINGS 가 아님 — 실명이 학교 칸으로 들어오는 길을 막음)
 *   name_suspect 유형 C 명단의 학교 칸에 사람 이름 의심(personNameSuspects)이 1건이라도 있음(학교 칸은 이름이 올 자리가 아니므로 막는다)
 * 유형 C 명단: 본문 검사는 명단을 뺀 머리 글(RenderedPost.checkBody)만 본다 — 가린 이름 수백 개가 사람 이름 의심 수에 들지 않게.
 *   제목 · 요약 · 학교 · 시험 · 기준 같은 자유 글 칸의 이름 검사는 그대로다. 명단의 학교 칸은 줄마다(같은 글자는 한 번만 재고) 같은 막음 검사를 한다.
 * 금지 · 과장 낱말의 예외는 하나: 문항 메모 안에 붙여 쓴 교재 단계 이름(content-rules.ts blankCourseLevel, 총괄 결정 2026-12-29).
 *   메모 칸에만 준다 — 총평 · 경향 등에 메모 모양을 흉내 내 써도 막고, 메모 안에 표 · 목록 · 소제목이 있으면 막는다.
 * 유형 A 문항별 자료: 본문 검사는 문항표를 뺀 글(checkBody)을 보고, 문항마다 메모 · 난이도 · 형태 · 유형 · 단원을 따로 막음 검사한다(칸 자리 analysis.questions[i].칸).
 * 말투 갈래: 유형 A 는 합니다체(원장님 결정 2026-12-29), 유형 B · C 는 센터 이야기 해요체.
 * 경고(guard_summary 에 수만 남기고 pending 으로 넣는다 — 원장님이 /admin/review/ 에서 본다)
 *   name_suspect 사람 이름 의심(ai-guard.ts personNameSuspects)
 *   tone         말투(tone.ts toneCheck, source 'human')
 * 응답 · 기록에는 칸 이름 · 규칙 이름 · 수만 넣는다(걸린 글자 · 개인정보 원문은 넣지 않는다).
 */
import { NAME_LISTS, personNames, personNameSuspects } from '../_shared/ai-guard.ts';
import { isMaskedName } from '../_shared/roster-rules.ts';
import { HONORS_LIST_SCHOOL_ENDINGS, HONORS_LIST_SCHOOL_GRADE_TAIL, QUESTION_NO_WORDS } from './config.ts';
import { blankCourseLevel, findBanned, isPlainNote } from '../_shared/content-rules.ts';
import { emailPattern, phonePattern, rrnPattern } from '../_shared/privacy-patterns.ts';
import { HIDDEN_CHAR_RE, hasBidiControl, hiddenTextHits, stripHidden } from '../_shared/text-guard.ts';
import { findExaggeration, toneCheck } from '../_shared/tone.ts';
import type { IngestRequest } from './request.ts';
import { renderPost, type RenderedPost } from './render.ts';

/** ai-guard.ts 의 HQ_RE 와 같은 식(그 파일은 내보내지 않는다 — 시험 guard 묶음이 aiTextCheck 결과와 맞대 본다) */
export const HQ_SOURCE = '(?:와이즈만|본사|전국)[^\\n]{0,40}?\\p{N}';
const hqRe = () => new RegExp(HQ_SOURCE, 'gu');

export type BlockRule =
  | 'hidden'
  | 'privacy'
  | 'person_name'
  | 'banned'
  | 'hq_result'
  | 'exaggeration'
  | 'unmasked_name'
  | 'bad_row_school_form'
  | 'name_suspect';

export interface BlockHit {
  field: string;
  rule: BlockRule;
}

export interface GuardSummary {
  /** 검사판(기록을 읽을 때 기준이 바뀐 것을 알게) */
  version: string;
  name_suspect_count: number;
  tone_warn_count: number;
  /** 걸린 말투 규칙 이름(겹침 없음, 순서대로) */
  tone_rules: string[];
}

export interface GuardResult {
  blocks: BlockHit[];
  summary: GuardSummary;
}

export const GUARD_VERSION = 'whub-guard-4';

/** 가린 이름 판정(한 곳 — src/lib/roster-rules.ts, 서버는 _shared 복사본). 시험이 같은 함수를 부르게 다시 내보낸다 */
export { isMaskedName };

/** 명단 학교 칸이 학교 이름 꼴인가(끝의 학년 숫자 한 자를 뗀 뒤 끝 글자가 HONORS_LIST_SCHOOL_ENDINGS 가운데 하나) */
export const isSchoolForm = (school: string): boolean => {
  const s = school.replace(HONORS_LIST_SCHOOL_GRADE_TAIL, '');
  return HONORS_LIST_SCHOOL_ENDINGS.some((e) => s.length > e.length && s.endsWith(e));
};

/** 검사용 글자: NFC + 보이지 않는 글자 지움(010(U+200B)-… 가 빠져나가지 않게) */
const forCheck = (s: string) => stripHidden(s.normalize('NFC'));

/** 검사할 칸(이름 → 글자). 본문은 분석 칸 · 캡션이 모두 들어간 최종 글이다 */
export function guardFields(req: IngestRequest, post: RenderedPost): [string, string][] {
  const fields: [string, string][] = [
    ['title', post.title],
    ['summary', post.summary],
    ['school_name', req.school_name],
    ['exam_name', req.exam_name],
    ['body', post.checkBody ?? post.body],
  ];
  if (req.kind === 'exam_honors_list') fields.push(['criteria', req.criteria]);
  post.images.forEach((img, i) => fields.push([`images[${i}].alt`, img.alt]));
  return fields;
}

/** 금지 · 과장 낱말을 찾을 메모 글자(교재 단계 이름만 빈칸으로 — 꾸밈 없는 메모일 때) */
const noteWords = (note: string): string => (isPlainNote(note) ? blankCourseLevel(note) : note);

/** 금지 · 과장 낱말을 찾을 본문: 유형 A 는 메모만 위처럼 바꿔 다시 그린 글, 나머지는 본문 그대로 */
function wordsBody(req: IngestRequest, post: RenderedPost): string {
  if (req.kind !== 'exam_analysis' || !req.analysis.questions.some((q) => q.note)) return post.checkBody ?? post.body;
  const questions = req.analysis.questions.map((q) => ({ ...q, note: q.note && noteWords(forCheck(q.note)) }));
  const again = renderPost({ ...req, analysis: { ...req.analysis, questions } }, '');
  return again.checkBody ?? again.body;
}

/** 문항 하나의 글자 칸 */
const QUESTION_FIELDS = ['note', 'no', 'difficulty', 'form', 'type', 'unit'] as const;

/** 원본 글자 칸 모두(보이지 않는 글자 검사용 — 본문 만들기에서 빈칸이 정리되기 전 값) */
export function rawFields(req: IngestRequest): [string, string][] {
  const out: [string, string][] = [
    ['title', req.title ?? ''],
    ['summary', req.summary ?? ''],
    ['school_name', req.school_name],
    ['exam_name', req.exam_name],
  ];
  if (req.kind === 'exam_honors') {
    out.push(['caption', req.caption ?? '']);
    return out;
  }
  if (req.kind === 'exam_honors_list') {
    out.push(['caption', req.caption ?? ''], ['criteria', req.criteria]);
    req.groups.forEach((g, i) =>
      g.rows.forEach((r, j) => out.push([`groups[${i}].rows[${j}].name`, r.name], [`groups[${i}].rows[${j}].school`, r.school])),
    );
    return out;
  }
  const a = req.analysis;
  out.push(['analysis.overview', a.overview], ['analysis.difficulty', a.difficulty ?? ''], ['analysis.trend', a.trend ?? '']);
  a.unit_weights.forEach((u, i) => out.push([`analysis.unit_weights[${i}]`, `${u.unit}\n${u.weight}\n${u.note ?? ''}`]));
  a.study_tips.forEach((t, i) => out.push([`analysis.study_tips[${i}]`, t]));
  a.form_dist.forEach((r, i) => out.push([`analysis.form_dist[${i}]`, `${r.label}\n${r.ratio ?? ''}`]));
  a.type_dist.forEach((r, i) => out.push([`analysis.type_dist[${i}]`, `${r.label}\n${r.ratio ?? ''}`]));
  a.questions.forEach((q, i) => QUESTION_FIELDS.forEach((k) => out.push([`analysis.questions[${i}].${k}`, String(q[k] ?? '')])));
  a.difficulty_dist.forEach((r, i) => out.push([`analysis.difficulty_dist[${i}]`, `${r.label}\n${r.ratio ?? ''}`]));
  return out;
}

/** 한 칸 글자의 막음 규칙(hidden 은 rawFields 에서 따로 본다). words: 금지 · 과장 낱말을 찾을 글자(문항 메모의 교재 단계 이름만 뺀 것, content-rules.ts) */
function blockRules(t: string, words = t): BlockRule[] {
  const out: BlockRule[] = [];
  if (privacyCount(t) > 0) out.push('privacy');
  if (personNames(t).length > 0) out.push('person_name');
  if (findBanned(words).length > 0) out.push('banned');
  if (hasHqResult(t)) out.push('hq_result');
  if (findExaggeration(words).length > 0) out.push('exaggeration');
  return out;
}

/** 개인정보 모양 수(주민번호 → 이메일 → 전화, 찾은 자리는 지움 — publish-check.ts 와 같은 순서) */
export function privacyCount(text: string): number {
  let rest = text;
  let n = 0;
  const blankOut = (i: number, s: string) => (rest = rest.slice(0, i) + ' '.repeat(s.length) + rest.slice(i + s.length));
  for (const m of text.matchAll(rrnPattern())) {
    n += 1;
    blankOut(m.index ?? 0, m[0]);
  }
  for (const m of rest.matchAll(emailPattern())) {
    n += 1;
    blankOut(m.index ?? 0, m[0]);
  }
  return n + [...rest.matchAll(phonePattern())].length;
}

export function hasHqResult(text: string): boolean {
  return hqRe().test(text);
}

/** 보이지 않는 글자 · 방향 제어 문자가 있나 */
export function hasHidden(text: string): boolean {
  return hasBidiControl(text) || HIDDEN_CHAR_RE.test(text) || hiddenTextHits(text).length > 0;
}

/**
 * 글자 안전장치. centerNames 는 말투 검사(센터 이름으로 시작 등)에 쓰는 센터 이름(DB centers.name).
 * blocks 가 하나라도 있으면 handler 가 422 로 돌려보낸다.
 */
export function checkIngestText(req: IngestRequest, post: RenderedPost, centerNames: readonly string[] = []): GuardResult {
  const blocks: BlockHit[] = [];
  const add = (field: string, rule: BlockRule) => {
    if (!blocks.some((b) => b.field === field && b.rule === rule)) blocks.push({ field, rule });
  };

  for (const [field, value] of rawFields(req)) if (value && hasHidden(value)) add(field, 'hidden');

  let suspects = 0;
  // 유형 A 문항: 글자마다 한 번만 재고, 걸린 문항 자리를 먼저 적는다. 문항표에만 나오는 글자(본문 검사 글에 없는 것)는 이름 의심도 센다
  if (req.kind === 'exam_analysis') {
    const seen = new Map<string, BlockRule[]>();
    const body = forCheck(post.checkBody ?? post.body);
    req.analysis.questions.forEach((q, i) =>
      QUESTION_FIELDS.forEach((k) => {
        const t = forCheck(String(q[k] ?? ''));
        if (!t) return;
        // 메모는 예외가 있어 다른 칸과 따로 기억한다
        const key = `${k === 'note'}\n${t}`;
        let rules = seen.get(key);
        if (!rules) {
          seen.set(key, (rules = blockRules(t, k === 'note' ? noteWords(t) : t)));
          if (k !== 'note' && !body.includes(t)) suspects += personNameSuspects(t).length;
          // 번호 칸에 이름만 적힌 글(호칭이 없어 이름 검사가 세지 않는다)
          if (k === 'no' && NAME_LISTS.isNameShape(t) && !QUESTION_NO_WORDS.includes(t)) suspects += 1;
        }
        for (const rule of rules) add(`analysis.questions[${i}].${k}`, rule);
      }),
    );
  }
  const bodyWords = forCheck(wordsBody(req, post));
  for (const [field, value] of guardFields(req, post)) {
    const t = forCheck(value);
    if (!t) continue;
    for (const rule of blockRules(t, field === 'body' ? bodyWords : t)) add(field, rule);
    suspects += personNameSuspects(t).length;
  }

  // 유형 C 명단: 이름은 가림 꼴만 보고(이름 글자를 이름 검사에 넣지 않는다), 학교는 학교 꼴 · 사람 이름 의심 · 같은 막음 검사
  // (같은 글자는 한 번만 잰다). 칸 자리는 받은 요청의 자리다(글에서는 학교순으로 다시 놓지만 W-HUB 가 찾을 수 있게).
  if (req.kind === 'exam_honors_list') {
    const schoolRules = new Map<string, BlockRule[]>();
    const schoolCheck = (t: string): BlockRule[] => {
      if (!t) return [];
      const out: BlockRule[] = [];
      if (!isSchoolForm(t)) out.push('bad_row_school_form');
      const rules = blockRules(t);
      out.push(...rules);
      if (!rules.includes('person_name') && personNameSuspects(t).length > 0) out.push('name_suspect');
      return out;
    };
    req.groups.forEach((g, i) =>
      g.rows.forEach((r, j) => {
        if (!isMaskedName(r.name)) add(`groups[${i}].rows[${j}].name`, 'unmasked_name');
        const t = forCheck(r.school);
        let rules = schoolRules.get(t);
        if (!rules) schoolRules.set(t, (rules = schoolCheck(t)));
        for (const rule of rules) add(`groups[${i}].rows[${j}].school`, rule);
      }),
    );
  }

  const tone = toneCheck(
    { title: forCheck(post.title), summary: forCheck(post.summary), body: forCheck(post.checkBody ?? post.body) },
    // 센터 이야기 갈래(docs/19 0절 2026-12-22): 고정 문구는 해요체. W-HUB 가 보낸 글이 합니다체면 섞임 경고(사람 글이라 막지 않음)
    // 내신분석(유형 A)은 합니다체라 공지 갈래로 잰다(원장님 결정 2026-12-29)
    { source: 'human', centerNames, genre: req.kind === 'exam_analysis' ? 'notice' : 'story' },
  );
  const toneWarns = tone.hits.filter((h) => h.level === 'warn');
  const toneRules = [...new Set(toneWarns.map((h) => h.rule))];

  return {
    blocks,
    summary: { version: GUARD_VERSION, name_suspect_count: suspects, tone_warn_count: toneWarns.length, tone_rules: toneRules },
  };
}
