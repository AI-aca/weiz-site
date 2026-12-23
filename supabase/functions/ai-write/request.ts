/**
 * ai-write 요청 검사 · 가리기(계획서 1-B 요청 모양 · 3 · 4, 1-C "입력 가리기"). 순수 모듈.
 *
 * 요청 { template, center_id, post_id, data, memo, again_reason? }
 *   template      'class_open' | 'event_notice' | 'admission_info' | 'class_look' | 'study_note' | 'general_notice' | 'center_misc' | 'newsletter'
 *   step          (class_look · study_note · center_misc · newsletter 만) 'first' | 'answers' | 'again' — 수업 살펴보기 data 모양과 걸음은 look-request.ts · handler.ts 머리말 표
 *   center_id     센터 코드 | null(통합 — 원장님만). admission_info 는 null 만(통합 글)
 *   post_id       저장된 글 번호 | null(저장 전)
 *   data          학급개설안내 { classes: [{ subject, desc }] } / 설명회 · 간담회 { kind, topics[] }
 *                 일반 공지 {}(메모 한 덩어리만 — 무엇을 · 언제 · 누구에게. 메모가 비면 general_no_memo. data 의 다른 칸은 읽지 않는다)
 *                 센터 이모저모 { line, photos, facts?, answers? }(look-request.ts — 센터 글 · 저장한 글만)
 *                 소식지 { month, events?, cards?, source?, answers? } + step(newsletter-request.ts — 센터 글만, 저장 전 글도 됨)
 *                 입시정보 { category, topic, schools?, schedules?, points?, reference? } (입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-G)
 *                   category   분류(ADMISSION_CATEGORIES 가운데 하나, 필수)
 *                   topic      주제 한 줄(필수, 60자)
 *                   schools    대상 학교(40자 × 0~10, 빈 칸은 버림)
 *                   schedules  일정 줄(0~10줄) [{ label, note }] — label(무엇, 40자)이 빈 줄은 버린다. note(덧붙임, 40자).
 *                              날짜 · 끝 날 · 시간 등 다른 칸은 들어 있어도 읽지 않고 버린다(AI · 기록에 넣지 않음 — 1-C 질문 1 ①)
 *                   points     꼭 들어갈 요점(60자 × 0~6, 빈 칸은 버림)
 *                   reference  참고 자료(붙여 넣은 모집 요강 글, 2,500자까지 — 넘으면 거절). 가린 뒤 AI 에 보낸다
 *   memo          메모(1,000자까지, 빈 글 허용)
 *   again_reason  [다시 만들기] 때 고치고 싶은 점(100자까지, 선택)
 *   screen_masked 화면이 보내기 전에 먼저 가린 곳 수(선택, 0~10,000 정수 · 그 밖의 값은 0 으로 보고 실패시키지 않는다).
 *                 화면이 가린 글은 서버가 다시 셀 것이 없으므로 이 수를 더해 ai_runs.masked_count 에 남긴다(2026-12-09 운영 시험 뒤).
 *                 화면이 보낸 수라 기록용일 뿐 검사 · 차단에는 쓰지 않는다.
 *   name_answers  사람 이름 의심에 사람이 한 답(선택, PR #89 4차 — docs/07 "이름 검사 방침") { names: [이름입니다 낱말], not_names: [이름이 아닙니다 낱말] }.
 *                 낱말은 띄어 쓴 성을 붙인 의심 글자 그대로(suspects[].text). 칸마다 50개 · 낱말 20자까지(ANSWER_MAX · ANSWER_WORD_MAX), 모양이 틀리면 bad_answers.
 *                 names 는 확실 이름과 같게 가리고(AI 에 보내는 글 · 기록) 출력 검사(knownNames)에 넣는다. not_names 는 의심에서 뺀다.
 *                 서버는 가린 뒤에도 답 없는 의심이 남으면 AI 를 부르지 않고 "확인 필요"(reason confirm)로 답한다 — 화면을 거치지 않은 요청도 새지 않게.
 *                 답 낱말은 기록(ai_runs)에 남기지 않는다(건수만 input_masked.name_answers).
 *
 * AI 에게 사실 값을 주지 않는다(계획서 1-B 4): 반 이름 · 학년 · 요일 · 시간 · 개강일 · 일시 · 장소 · 대상 · 정원은
 * 요청에 들어 있어도 읽지 않고 버린다. 과목 · 한 줄 설명(학급개설안내), 종류 · 다루는 내용(설명회 · 간담회)만 남긴다.
 * 글자 수는 보이지 않는 글자를 지우고 NFC 로 맞춘 뒤 센다. 넘으면 자르지 않고 input 으로 돌려준다.
 */
import { AI_INPUT_LIMITS, maskInput, termWordText, type AllowSource, type NameSuspect } from '../_shared/ai-guard.ts';
import { AI_TEMPLATES, type AiTemplate } from './config.ts';
import { LOOK_INPUT_MESSAGE, parseLookData, type LookData, type LookStep } from './look-request.ts';
import { NL_INPUT_MESSAGE, parseNewsletterData, type NewsletterData } from './newsletter-request.ts';

/** 학급개설안내 과목(src/lib/post-template.ts SUBJECTS 와 같은 값) */
export const SUBJECTS = ['수학', '과학'] as const;
export type Subject = (typeof SUBJECTS)[number];
/** 반 수 한도(post-template.ts MAX_CLASSES 와 같은 값 — request.test.mjs 가 맞댄다). 20 → 40(계획서 Mf8Qz3Lk6Rt2Wn9 P4) */
export const MAX_CLASSES = 40;
/** 한 줄 설명 글자 수(post-template.ts CLASS_FIELDS desc 와 같은 값) */
export const DESC_MAX = 60;

/** 설명회 · 간담회 종류(src/lib/post-event.ts EVENT_KINDS · EVENT_KIND_LABEL 과 같은 값) */
export const EVENT_KINDS = ['briefing', 'meeting', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_KIND_LABEL: Readonly<Record<EventKind, string>> = { briefing: '설명회', meeting: '간담회', other: '행사' };
/** 다루는 내용 수 · 글자 수(post-template.ts event_notice topics 와 같은 값) */
export const MAX_TOPICS = 10;
export const TOPIC_MAX = 60;

export const TEMPLATE_LABEL: Readonly<Record<AiTemplate, string>> = {
  class_open: '학급개설안내',
  event_notice: '설명회·간담회',
  admission_info: '입시정보',
  class_look: '수업 살펴보기',
  study_note: '학습노트 및 우수일기',
  general_notice: '일반 공지',
  center_misc: '센터 이모저모',
  newsletter: '소식지',
};

/** 입시정보 분류(src/lib/posts.ts ADMISSION_CATEGORIES 와 같은 값) */
export const ADMISSION_CATEGORIES = ['영재학교', '과학고', '영재교육원', '일반'] as const;
export type AdmissionCategory = (typeof ADMISSION_CATEGORIES)[number];
/** 입시정보 입력 칸 상한(입시정보 계획서 1-C · 1-G) */
export const ADMISSION_LIMITS = {
  /** 주제 한 줄 */
  topic: 60,
  /** 대상 학교 하나 */
  school: 40,
  /** 대상 학교 수 */
  schools: 10,
  /** 일정 줄 "무엇" */
  scheduleLabel: 40,
  /** 일정 줄 "덧붙임" */
  scheduleNote: 40,
  /** 일정 줄 수 */
  schedules: 10,
  /** 요점 하나 */
  point: 60,
  /** 요점 수 */
  points: 6,
  /** 참고 자료(붙여 넣은 글) */
  reference: 2500,
} as const;

export interface ClassItem {
  subject: Subject;
  desc: string;
}

/** 입시정보 일정 줄 — AI 에 보내는 것은 무엇(label) · 덧붙임(note)뿐. 날짜 · 시간은 이 모양에 칸이 없다 */
export interface ScheduleItem {
  label: string;
  note: string;
}

export interface AdmissionData {
  category: AdmissionCategory;
  topic: string;
  schools: string[];
  schedules: ScheduleItem[];
  points: string[];
  reference: string;
}

/** 일반 공지 자료: 칸 없음(메모만) */
export interface GeneralData {
  general: true;
}

export type AiData = { classes: ClassItem[] } | { kind: EventKind; topics: string[] } | AdmissionData | LookData | GeneralData | NewsletterData;
export type { LookData, LookStep };

export interface AiRequest {
  template: AiTemplate;
  center_id: string | null;
  post_id: number | null;
  data: AiData;
  memo: string;
  again_reason: string | null;
  /** 화면이 먼저 가린 곳 수(기록용) */
  screen_masked: number;
  /** 사람 이름 의심에 한 답(없으면 빈 목록) */
  name_answers: NameAnswers;
}

/** 사람 이름 의심 답: names = "이름입니다", not_names = "이름이 아닙니다" */
export interface NameAnswers {
  names: string[];
  not_names: string[];
}

/** 답 칸마다 낱말 수 · 낱말 글자 수 상한 */
export const ANSWER_MAX = 50;
export const ANSWER_WORD_MAX = 20;

/** 요청 검사 실패 코드 → 운영실 문구 */
export const INPUT_MESSAGE: Readonly<Record<string, string>> = {
  bad_body: '보낸 내용을 읽지 못했습니다.',
  bad_template: 'AI 글 만들기를 쓸 수 없는 틀입니다.',
  bad_center: '센터 값이 올바르지 않습니다.',
  bad_post: '글 번호가 올바르지 않습니다.',
  bad_memo: '메모는 글자로 보내야 합니다.',
  memo_too_long: `메모는 ${AI_INPUT_LIMITS.memo.toLocaleString('en-US')}자까지입니다.`,
  bad_again: '고치고 싶은 점은 글자로 보내야 합니다.',
  again_too_long: `고치고 싶은 점은 ${AI_INPUT_LIMITS.againReason}자까지입니다.`,
  bad_data: '틀 자료가 올바르지 않습니다.',
  no_classes: '반을 하나 이상 넣어 주세요.',
  too_many_classes: `반은 ${MAX_CLASSES}개까지입니다.`,
  bad_subject: '과목은 수학 · 과학 가운데 하나입니다.',
  desc_too_long: `한 줄 설명은 ${DESC_MAX}자까지입니다.`,
  bad_kind: '설명회 · 간담회 종류가 올바르지 않습니다.',
  too_many_topics: `다루는 내용은 ${MAX_TOPICS}개까지입니다.`,
  topic_too_long: `다루는 내용 하나는 ${TOPIC_MAX}자까지입니다.`,
  bad_answers: '사람 이름 확인 답이 올바르지 않습니다.',
  admission_hub_only: '입시정보는 통합 글에서만 AI 글을 만들 수 있습니다.',
  bad_category: '입시 분류는 영재학교 · 과학고 · 영재교육원 · 일반 가운데 하나입니다.',
  no_topic: '어떤 내용인지 한 줄로 적어 주세요.',
  admission_topic_too_long: `어떤 내용인지는 ${ADMISSION_LIMITS.topic}자까지입니다.`,
  too_many_schools: `대상 학교는 ${ADMISSION_LIMITS.schools}개까지입니다.`,
  school_too_long: `학교 이름 하나는 ${ADMISSION_LIMITS.school}자까지입니다.`,
  too_many_schedules: `일정은 ${ADMISSION_LIMITS.schedules}줄까지입니다.`,
  schedule_label_too_long: `일정의 "무엇"은 ${ADMISSION_LIMITS.scheduleLabel}자까지입니다.`,
  schedule_note_too_long: `일정의 덧붙임은 ${ADMISSION_LIMITS.scheduleNote}자까지입니다.`,
  too_many_points: `요점은 ${ADMISSION_LIMITS.points}개까지입니다.`,
  point_too_long: `요점 하나는 ${ADMISSION_LIMITS.point}자까지입니다.`,
  reference_too_long: `참고 자료는 ${ADMISSION_LIMITS.reference.toLocaleString('en-US')}자까지입니다.`,
  input_too_long: '보낸 내용이 너무 깁니다. 참고 자료나 메모를 줄여 주세요.',
  unknown_center: '없는 센터입니다.',
  unknown_post: '글을 찾지 못했습니다. 저장한 뒤 다시 해 주세요.',
  post_mismatch: '글의 센터나 틀이 요청과 다릅니다.',
  general_no_memo: '무엇을 · 언제 · 누구에게 알리는지 메모에 적어 주세요.',
  db_23514: '보낸 내용이 너무 깁니다.',
  db_23502: '보낸 내용에 빠진 값이 있습니다.',
  ...LOOK_INPUT_MESSAGE,
  ...NL_INPUT_MESSAGE,
};

export type ParseResult = { ok: true; value: AiRequest } | { ok: false; code: string };

/** 글자 수(코드 포인트). 보이지 않는 글자를 지우고 NFC 로 맞춘 뒤 센다(maskInput 과 같은 정리). */
const cleanLength = (s: string) => [...maskInput(s).text].length;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CENTER_RE = /^[a-z0-9_-]{1,40}$/;
/** 화면이 먼저 가린 곳 수 상한 — 넘거나 정수가 아니면 0(기록용 값이라 요청을 실패시키지 않는다) */
export const SCREEN_MASKED_MAX = 10000;
const screenMasked = (v: unknown): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= SCREEN_MASKED_MAX ? v : 0;

/** 답 낱말 정리: 보이지 않는 글자 · 빈칸을 지우고 NFC(의심 글자 suspects[].text 와 같은 꼴) */
const answerWord = (s: string) => s.normalize('NFC').replace(/[\s­ᅟᅠ᠎​-‏‪-‮⁠-⁯ㅤ﻿ﾠ]/gu, '');

/** name_answers 검사. 없으면 빈 목록, 모양이 틀리면 null */
function nameAnswers(v: unknown): NameAnswers | null {
  if (v === undefined || v === null) return { names: [], not_names: [] };
  if (!isRecord(v)) return null;
  const list = (x: unknown): string[] | null => {
    if (x === undefined || x === null) return [];
    if (!Array.isArray(x) || x.length > ANSWER_MAX) return null;
    const out: string[] = [];
    for (const w of x) {
      if (typeof w !== 'string') return null;
      const t = answerWord(w);
      if (t === '' || [...t].length > ANSWER_WORD_MAX) return null;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  };
  const names = list(v.names);
  const not_names = list(v.not_names);
  if (!names || !not_names) return null;
  // 같은 낱말에 두 답이 오면 "이름입니다"를 따른다(모르면 가림)
  return { names, not_names: not_names.filter((w) => !names.includes(w)) };
}

/**
 * 입시정보 자료 검사(입시정보 계획서 1-C). 글자 칸은 넘으면 자르지 않고 거절, 빈 칸 · "무엇"이 빈 일정 줄은 버린다.
 * 일정 줄은 label · note 만 읽는다 — date · end · time 같은 칸은 읽지 않으므로 AI · 기록에 들어갈 길이 없다.
 */
function parseAdmission(data: Record<string, unknown>): AdmissionData | { code: string } {
  const L = ADMISSION_LIMITS;
  if (typeof data.category !== 'string' || !(ADMISSION_CATEGORIES as readonly string[]).includes(data.category)) return { code: 'bad_category' };
  const topic = data.topic;
  if (typeof topic !== 'string') return { code: topic === undefined || topic === null ? 'no_topic' : 'bad_data' };
  if (topic.trim() === '' || cleanLength(topic) === 0) return { code: 'no_topic' };
  if (cleanLength(topic) > L.topic) return { code: 'admission_topic_too_long' };

  /** 글자 목록 칸(학교 · 요점): 없으면 빈 목록, 빈 칸은 버림 */
  const list = (v: unknown, max: number, each: number, many: string, long: string): string[] | { code: string } => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) return { code: 'bad_data' };
    if (v.length > max) return { code: many };
    const out: string[] = [];
    for (const x of v) {
      if (typeof x !== 'string') return { code: 'bad_data' };
      if (cleanLength(x) > each) return { code: long };
      if (x.trim() !== '') out.push(x);
    }
    return out;
  };
  const schools = list(data.schools, L.schools, L.school, 'too_many_schools', 'school_too_long');
  if (!Array.isArray(schools)) return schools;
  const points = list(data.points, L.points, L.point, 'too_many_points', 'point_too_long');
  if (!Array.isArray(points)) return points;

  const rawSchedules = data.schedules ?? [];
  if (!Array.isArray(rawSchedules)) return { code: 'bad_data' };
  if (rawSchedules.length > L.schedules) return { code: 'too_many_schedules' };
  const schedules: ScheduleItem[] = [];
  for (const row of rawSchedules) {
    if (!isRecord(row)) return { code: 'bad_data' };
    const label = row.label ?? '';
    const note = row.note ?? '';
    if (typeof label !== 'string' || typeof note !== 'string') return { code: 'bad_data' };
    if (cleanLength(label) > L.scheduleLabel) return { code: 'schedule_label_too_long' };
    if (cleanLength(note) > L.scheduleNote) return { code: 'schedule_note_too_long' };
    // "무엇"이 빈 줄은 빈 줄로 보고 버린다(1-C). 날짜 · 시간 칸은 읽지 않는다(1-C 질문 1 ①)
    if (label.trim() === '') continue;
    schedules.push({ label, note });
  }

  const reference = data.reference ?? '';
  if (typeof reference !== 'string') return { code: 'bad_data' };
  if (cleanLength(reference) > L.reference) return { code: 'reference_too_long' };

  return { category: data.category as AdmissionCategory, topic, schools, schedules, points, reference };
}

/** 요청 본문 검사. 모르는 칸은 버린다. */
export function parseRequest(body: unknown): ParseResult {
  if (!isRecord(body)) return { ok: false, code: 'bad_body' };
  const fail = (code: string): ParseResult => ({ ok: false, code });

  const template = body.template;
  if (typeof template !== 'string' || !(AI_TEMPLATES as readonly string[]).includes(template)) return fail('bad_template');

  let center_id: string | null = null;
  if (body.center_id !== null && body.center_id !== undefined) {
    if (typeof body.center_id !== 'string' || !CENTER_RE.test(body.center_id)) return fail('bad_center');
    center_id = body.center_id;
  }

  let post_id: number | null = null;
  if (body.post_id !== null && body.post_id !== undefined) {
    if (typeof body.post_id !== 'number' || !Number.isSafeInteger(body.post_id) || body.post_id <= 0) return fail('bad_post');
    post_id = body.post_id;
  }

  const memoRaw = body.memo ?? '';
  if (typeof memoRaw !== 'string') return fail('bad_memo');
  if (cleanLength(memoRaw) > AI_INPUT_LIMITS.memo) return fail('memo_too_long');

  let again_reason: string | null = null;
  if (body.again_reason !== null && body.again_reason !== undefined) {
    if (typeof body.again_reason !== 'string') return fail('bad_again');
    if (cleanLength(body.again_reason) > AI_INPUT_LIMITS.againReason) return fail('again_too_long');
    again_reason = body.again_reason.trim() === '' ? null : body.again_reason;
  }

  const screen_masked = screenMasked(body.screen_masked);
  const name_answers = nameAnswers(body.name_answers);
  if (!name_answers) return fail('bad_answers');

  const data = body.data;
  if (!isRecord(data)) return fail('bad_data');

  if (template === 'class_look' || template === 'study_note' || template === 'center_misc') {
    // 수업 살펴보기(계획서 Kc7Lq2Wx9Tn4Rb8 6-2) · 학습노트(관리자 점검 1220 (가) 1) · 센터 이모저모: 센터 글만, 저장한 글만(사진 가림 기록 · 글 1건 횟수가 글 번호에 묶인다). 걸음(step)은 look-request.ts
    if (center_id === null) return fail(template === 'study_note' ? 'note_center_only' : template === 'center_misc' ? 'misc_center_only' : 'look_center_only');
    if (post_id === null) return fail('look_post_required');
    const look = parseLookData(body.step, data, template);
    if (!look.ok) return fail(look.code);
    return { ok: true, value: { template, center_id, post_id, data: look.value, memo: memoRaw, again_reason, screen_masked, name_answers } };
  }

  if (template === 'newsletter') {
    // 소식지: 센터 글만(posts_newsletter_check — 소식지 달은 센터 글에만). 저장 전 글(post_id null)도 된다(사진 가림 기록이 없다). 걸음 · data 는 newsletter-request.ts
    if (center_id === null) return fail('nl_center_only');
    const nl = parseNewsletterData(body.step, data, memoRaw);
    if (!nl.ok) return fail(nl.code);
    return { ok: true, value: { template, center_id, post_id, data: nl.value, memo: memoRaw, again_reason, screen_masked, name_answers } };
  }

  if (template === 'admission_info') {
    // 통합 글만(posts_scope_check: admission 은 center_id null) — 센터 값이 오면 거절
    if (center_id !== null) return fail('admission_hub_only');
    const parsed = parseAdmission(data);
    if ('code' in parsed) return fail(parsed.code);
    return { ok: true, value: { template, center_id, post_id, data: parsed, memo: memoRaw, again_reason, screen_masked, name_answers } };
  }

  if (template === 'general_notice') {
    // 일반 공지: 메모 한 덩어리만 받는다(원장님 요구 2026-12-16 "가장 적게 넣어도"). 날짜 · 시간 · 장소 칸 값은 읽지 않는다(글 맨 위 알림 상자가 그린다)
    if (memoRaw.trim() === '' || cleanLength(memoRaw) === 0) return fail('general_no_memo');
    return { ok: true, value: { template, center_id, post_id, data: { general: true }, memo: memoRaw, again_reason, screen_masked, name_answers } };
  }

  if (template === 'class_open') {
    if (!Array.isArray(data.classes)) return fail('bad_data');
    if (data.classes.length === 0) return fail('no_classes');
    if (data.classes.length > MAX_CLASSES) return fail('too_many_classes');
    const classes: ClassItem[] = [];
    for (const c of data.classes) {
      if (!isRecord(c)) return fail('bad_data');
      if (typeof c.subject !== 'string' || !(SUBJECTS as readonly string[]).includes(c.subject)) return fail('bad_subject');
      const desc = c.desc ?? '';
      if (typeof desc !== 'string') return fail('bad_data');
      if (cleanLength(desc) > DESC_MAX) return fail('desc_too_long');
      // 반 이름 · 학년 · 요일 · 시간 · 개강일은 읽지 않는다(계획서 1-B 4)
      classes.push({ subject: c.subject as Subject, desc });
    }
    return { ok: true, value: { template, center_id, post_id, data: { classes }, memo: memoRaw, again_reason, screen_masked, name_answers } };
  }

  // event_notice: 일시 · 장소 · 대상 · 정원은 읽지 않는다
  if (typeof data.kind !== 'string' || !(EVENT_KINDS as readonly string[]).includes(data.kind)) return fail('bad_kind');
  const rawTopics = data.topics ?? [];
  if (!Array.isArray(rawTopics)) return fail('bad_data');
  if (rawTopics.length > MAX_TOPICS) return fail('too_many_topics');
  const topics: string[] = [];
  for (const t of rawTopics) {
    if (typeof t !== 'string') return fail('bad_data');
    if (cleanLength(t) > TOPIC_MAX) return fail('topic_too_long');
    if (t.trim() !== '') topics.push(t);
  }
  return {
    ok: true,
    value: { template: 'event_notice', center_id, post_id, data: { kind: data.kind as EventKind, topics }, memo: memoRaw, again_reason, screen_masked, name_answers },
  };
}

// ── 가리기 ──────────────────────────────────────────────

/** AI 에 넘기고 기록(ai_runs.input_masked)에 남기는 자료 — 가린 뒤. 메모 · 고칠 점은 따로(memo_masked · again_reason 칸) */
export type MaskedData =
  | { template: 'class_open'; center: string; classes: { subject: Subject; desc: string }[] }
  | { template: 'event_notice'; center: string; kind: EventKind; topics: string[] }
  | { template: 'general_notice'; center: string }
  | MaskedAdmission;

/**
 * 입시정보 자료(가린 뒤) — AI 에 보내고 ai_runs.input_masked 에 남긴다(입시정보 계획서 1-G).
 * 일정은 무엇 · 덧붙임만(날짜 · 시간 칸이 없다). 참고 자료는 가린 글. 메모는 따로(memo_masked).
 */
export interface MaskedAdmission {
  template: 'admission_info';
  center: string;
  category: AdmissionCategory;
  topic: string;
  schools: string[];
  schedules: ScheduleItem[];
  points: string[];
  reference: string;
}

export interface MaskedRequest {
  data: MaskedData;
  memo: string;
  again: string | null;
  /** 가린 곳 수(응답 · 기록 masked_count) — 서버가 가린 수 + 화면이 먼저 가린 수(screen_masked) */
  masked: number;
  /** "확실" 사람 이름 — 출력 검사(knownNames)에만 쓰고 기록 · 응답에 넣지 않는다(W1 약속) */
  names: string[];
  /** "이름입니다" 답 낱말 — 확실 이름과 같게 가렸고 출력 검사(knownNames)에 넣는다. 기록 · 응답에 넣지 않는다 */
  asked: string[];
  /** "이름이 아닙니다" 답 낱말 — 의심에서 뺀다(입력 · 출력 검사). 기록에는 건수만 */
  notNames: string[];
  /**
   * 답 없는 "의심" 사람 이름(가리지 않음). 하나라도 있으면 서버는 AI 를 부르지 않고 "확인 필요"로 답한다(handler.ts).
   * 응답 suspects 로 화면에 돌려준다(물을 낱말 · 자리). 기록에는 넣지 않는다
   */
  suspects: InputSuspect[];
}

/** 입력에서 본 사람 이름 의심. field = 어느 칸인지(desc · topic 은 몇 번째 칸인지 item), index · end = 그 칸의 가린 뒤 글(trim 뒤) 기준 */
export interface InputSuspect extends NameSuspect {
  /**
   * 입시정보 칸: admission_topic(주제) · school(대상 학교, item) · schedule_label · schedule_note(일정 줄, item = 버린 빈 줄을 뺀 차례)
   * · point(요점, item) · reference(참고 자료)
   */
  field: 'memo' | 'desc' | 'topic' | 'again' | 'admission_topic' | 'school' | 'schedule_label' | 'schedule_note' | 'point' | 'reference';
  item?: number;
}

/**
 * 메모 · 한 줄 설명 · 다루는 내용 · 고칠 점을 가린다(전화 · 이메일 · 주민번호 · 학생 이름(확실), ai-guard.ts maskInput).
 * 어느 칸에서든 확실로 찾은 이름(가린 이름 "노○비" 포함)은 모든 칸에서 가린다(호칭 없는 자리 "노가비가"도). 완전하지 않다: 어느 칸에도 호칭 · 조사 꼴로 나오지 않은 이름은 남는다(계획서 1-J).
 * 사람 이름 "의심"은 사람의 답(name_answers)을 따른다: "이름입니다"는 그 자리를 [이름] 으로 가리고, "이름이 아닙니다"는 그대로 둔다.
 * 답 없는 의심은 가리지 않고 suspects 로 모은다(handler 가 "확인 필요"로 멈춘다 — docs/07 "이름 검사 방침").
 */
export function maskRequest(req: AiRequest, centerName: string): MaskedRequest {
  let masked = 0;
  const names = new Set<string>();
  const suspects: InputSuspect[] = [];
  const asked = req.name_answers.names;
  const notNames = req.name_answers.not_names;
  /** maskInput 결과의 trim 뒤 글과 의심(index · end 를 trim 뒤 기준으로 옮김) */
  const take = (r: ReturnType<typeof maskInput>, field: InputSuspect['field'], item?: number) => {
    const lead = r.text.length - r.text.trimStart().length;
    for (const s of r.suspects) suspects.push({ ...s, index: s.index - lead, end: s.end - lead, field, ...(item === undefined ? {} : { item }) });
    return r.text.trim();
  };
  // 모든 칸(메모 · 한 줄 설명 · 다루는 내용 · 고칠 점)에서 확실 이름을 먼저 모은 뒤, 그 이름을 모든 칸에서 가린다(PR #89 5차 새 문제 2 —
  // 한 칸에서 잡힌 이름이 다른 칸에 호칭 없이 나와도 AI · 기록에 남지 않게. 화면이 이미 가려 보낸 칸이 있어도 서버는 남은 칸에서 다시 찾는다)
  const d0 = req.data;
  // 수업 살펴보기는 칸이 달라 look-request.ts maskLook 이 가린다(handler 가 그쪽으로 보낸다)
  if ('lesson' in d0) throw new Error('class_look 은 maskLook');
  if ('newsletter' in d0) throw new Error('newsletter 는 maskNewsletter');
  const dataTexts =
    'general' in d0
      ? []
      : 'classes' in d0
      ? d0.classes.map((c) => c.desc)
      : 'kind' in d0
        ? d0.topics
        : [d0.topic, ...d0.schools, ...d0.schedules.flatMap((s) => [s.label, s.note]), ...d0.points, d0.reference];
  const texts = [req.memo, req.again_reason ?? '', ...dataTexts];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked, notNames }).names))];
  const mask = (s: string, field: InputSuspect['field'], item?: number) => {
    const r = maskInput(s, { names: known, asked, notNames });
    masked += r.masked;
    for (const n of r.names) names.add(n);
    return take(r, field, item);
  };

  const memoText = mask(req.memo, 'memo');
  let data: MaskedData;
  if ('general' in d0) {
    data = { template: 'general_notice', center: centerName };
  } else if ('classes' in d0) {
    data = { template: 'class_open', center: centerName, classes: d0.classes.map((c, i) => ({ subject: c.subject, desc: mask(c.desc, 'desc', i) })) };
  } else if ('category' in d0) {
    const a = d0;
    data = {
      template: 'admission_info',
      center: centerName,
      category: a.category,
      topic: mask(a.topic, 'admission_topic'),
      schools: a.schools.map((s, i) => mask(s, 'school', i)).filter(Boolean),
      schedules: a.schedules
        .map((s, i) => ({ label: mask(s.label, 'schedule_label', i), note: mask(s.note, 'schedule_note', i) }))
        .filter((s) => s.label !== ''),
      points: a.points.map((p, i) => mask(p, 'point', i)).filter(Boolean),
      reference: mask(a.reference, 'reference'),
    };
  } else {
    data = { template: 'event_notice', center: centerName, kind: d0.kind, topics: d0.topics.map((t, i) => mask(t, 'topic', i)).filter(Boolean) };
  }
  const again = req.again_reason === null ? null : mask(req.again_reason, 'again') || null;
  return { data, memo: memoText, again, masked: masked + req.screen_masked, names: [...names], asked: [...asked], notNames: [...notNames], suspects };
}

// ── 입시정보 허용 낱말 묶음 ───────────────────────────────

/** 허용 출처 이름(입시정보 계획서 1-B ⑥ · 1-F — 확인 화면에 그대로 보인다) */
export const ALLOW_SOURCE = {
  category: '분류',
  topic: '주제',
  school: (i: number) => `대상 학교 ${i + 1}번째`,
  scheduleLabel: (i: number) => `일정 표 ${i + 1}줄`,
  scheduleNote: (i: number) => `일정 표 ${i + 1}줄 덧붙임`,
  point: (i: number) => `전형 요점 ${i + 1}번째`,
  memo: '메모',
  reference: '참고 자료',
} as const;

/**
 * aiTextCheck 의 allowTerms(입시정보 계획서 1-B ④ ⑥). 가린 뒤 글로 만든다 — 가린 값([전화번호] · [학생])은 허용 낱말이 되지 않는다.
 * 칸(분류 · 주제 · 대상 학교 · 일정 무엇 · 덧붙임 · 요점)과 메모는 fromReference false, 참고 자료는 true(여기서만 찾은 낱말은 노란 표시).
 * 고칠 점(again)은 사실 입력이 아니므로 넣지 않는다. 입시정보가 아니면 빈 목록.
 */
export function admissionAllowTerms(m: MaskedRequest): AllowSource[] {
  const d = m.data;
  if (d.template !== 'admission_info') return [];
  const out: AllowSource[] = [];
  const add = (source: string, text: string, fromReference = false) => {
    if (text.trim() !== '') out.push({ source, text, fromReference });
  };
  add(ALLOW_SOURCE.category, d.category);
  add(ALLOW_SOURCE.topic, d.topic);
  d.schools.forEach((s, i) => add(ALLOW_SOURCE.school(i), s));
  d.schedules.forEach((s, i) => {
    add(ALLOW_SOURCE.scheduleLabel(i), s.label);
    add(ALLOW_SOURCE.scheduleNote(i), s.note);
  });
  d.points.forEach((p, i) => add(ALLOW_SOURCE.point(i), p));
  add(ALLOW_SOURCE.memo, m.memo);
  add(ALLOW_SOURCE.reference, d.reference, true);
  return out;
}

/** 설명회 다루는 내용 출처 이름(확인 화면에 보인다) */
export const TOPIC_SOURCE = (i: number) => `다루는 내용 ${i + 1}번째`;

/**
 * 일반 공지 · 설명회 허용 묶음(실제 시험 12-23 G1 — 메모의 "겨울방학 동안"이 글에서 빠졌다): 메모 · 다루는 내용(가린 뒤)의
 * 학사 낱말(termWordText — 숫자 · 학년 · 학교는 그대로 막음)과, 때 말 맞대기에만 쓰는 원문(datesOnly — allowInputDates).
 * 일반 공지 · 설명회가 아니면 빈 목록.
 */
export function noticeAllowTerms(m: MaskedRequest): AllowSource[] {
  const d = m.data;
  if (d.template !== 'general_notice' && d.template !== 'event_notice') return [];
  const texts: [string, string][] = [[ALLOW_SOURCE.memo, m.memo], ...(d.template === 'event_notice' ? d.topics.map((t, i): [string, string] => [TOPIC_SOURCE(i), t]) : [])];
  const out: AllowSource[] = [];
  for (const [source, text] of texts) {
    const t = termWordText(text);
    if (t !== '') out.push({ source, text: t, fromReference: false });
  }
  for (const [source, text] of texts) if (text.trim() !== '') out.push({ source, text, fromReference: false, datesOnly: true });
  return out;
}

/** 학급개설안내 반 설명 출처 이름(확인 화면에 보인다) */
export const CLASS_DESC_SOURCE = (i: number) => `개설 반 ${i + 1}번째 설명`;

/**
 * 학급개설안내 허용 낱말 묶음(계획서 Mf8Qz3Lk6Rt2Wn9 C4 — 학사 낱말만). 메모 · 반 설명(가린 뒤)에서 학사 낱말이 든 낱말만 넣는다(ai-guard termWordText).
 * 숫자 · 학년 · 학교는 넣지 않으므로 지금처럼 막힌다. 학급개설안내가 아니면 빈 목록.
 */
export function classOpenAllowTerms(m: MaskedRequest): AllowSource[] {
  const d = m.data;
  if (d.template !== 'class_open') return [];
  const out: AllowSource[] = [];
  const add = (source: string, text: string) => {
    const t = termWordText(text);
    if (t !== '') out.push({ source, text: t, fromReference: false });
  };
  add(ALLOW_SOURCE.memo, m.memo);
  d.classes.forEach((c, i) => add(CLASS_DESC_SOURCE(i), c.desc));
  return out;
}
