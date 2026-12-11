/**
 * ai-write 요청 검사 · 가리기(계획서 1-B 요청 모양 · 3 · 4, 1-C "입력 가리기"). 순수 모듈.
 *
 * 요청 { template, center_id, post_id, data, memo, again_reason? }
 *   template      'class_open' | 'event_notice'
 *   center_id     센터 코드 | null(통합 — 원장님만)
 *   post_id       저장된 글 번호 | null(저장 전)
 *   data          학급개설안내 { classes: [{ subject, desc }] } / 설명회 · 간담회 { kind, topics[] }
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
import { AI_INPUT_LIMITS, maskInput, type NameSuspect } from '../_shared/ai-guard.ts';
import { AI_TEMPLATES, type AiTemplate } from './config.ts';

/** 학급개설안내 과목(src/lib/post-template.ts SUBJECTS 와 같은 값) */
export const SUBJECTS = ['수학', '과학'] as const;
export type Subject = (typeof SUBJECTS)[number];
/** 반 수 한도(post-template.ts MAX_CLASSES 와 같은 값) */
export const MAX_CLASSES = 20;
/** 한 줄 설명 글자 수(post-template.ts CLASS_FIELDS desc 와 같은 값) */
export const DESC_MAX = 60;

/** 설명회 · 간담회 종류(src/lib/post-event.ts EVENT_KINDS · EVENT_KIND_LABEL 과 같은 값) */
export const EVENT_KINDS = ['briefing', 'meeting', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_KIND_LABEL: Readonly<Record<EventKind, string>> = { briefing: '설명회', meeting: '간담회', other: '행사' };
/** 다루는 내용 수 · 글자 수(post-template.ts event_notice topics 와 같은 값) */
export const MAX_TOPICS = 10;
export const TOPIC_MAX = 60;

export const TEMPLATE_LABEL: Readonly<Record<AiTemplate, string>> = { class_open: '학급개설안내', event_notice: '설명회·간담회' };

export interface ClassItem {
  subject: Subject;
  desc: string;
}

export type AiData = { classes: ClassItem[] } | { kind: EventKind; topics: string[] };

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
  bad_template: 'AI 문장 만들기를 쓸 수 없는 틀입니다.',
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
  unknown_center: '없는 센터입니다.',
  unknown_post: '글을 찾지 못했습니다. 저장한 뒤 다시 해 주세요.',
  post_mismatch: '글의 센터나 틀이 요청과 다릅니다.',
  db_23514: '보낸 내용이 너무 깁니다.',
  db_23502: '보낸 내용에 빠진 값이 있습니다.',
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
  | { template: 'event_notice'; center: string; kind: EventKind; topics: string[] };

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
  field: 'memo' | 'desc' | 'topic' | 'again';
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
  const texts = [req.memo, req.again_reason ?? '', ...('classes' in req.data ? req.data.classes.map((c) => c.desc) : req.data.topics)];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked, notNames }).names))];
  const mask = (s: string, field: InputSuspect['field'], item?: number) => {
    const r = maskInput(s, { names: known, asked, notNames });
    masked += r.masked;
    for (const n of r.names) names.add(n);
    return take(r, field, item);
  };

  const memoText = mask(req.memo, 'memo');
  let data: MaskedData;
  if ('classes' in req.data) {
    data = { template: 'class_open', center: centerName, classes: req.data.classes.map((c, i) => ({ subject: c.subject, desc: mask(c.desc, 'desc', i) })) };
  } else {
    data = { template: 'event_notice', center: centerName, kind: req.data.kind, topics: req.data.topics.map((t, i) => mask(t, 'topic', i)).filter(Boolean) };
  }
  const again = req.again_reason === null ? null : mask(req.again_reason, 'again') || null;
  return { data, memo: memoText, again, masked: masked + req.screen_masked, names: [...names], asked: [...asked], notNames: [...notNames], suspects };
}
