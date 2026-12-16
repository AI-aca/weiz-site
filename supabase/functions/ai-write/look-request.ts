/**
 * 수업 살펴보기(class_look) 요청 검사 · 가리기 · 근거 줄(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 4 · 5-3 · 6-2). 순수 모듈.
 * 요청 · 응답 약속 표는 handler.ts 머리말 "수업 살펴보기" 절.
 *
 * 걸음(step)
 *   first    호출 1 — 사진(가린 것, 이미 올라간 것) + 메모 → 자료표 · 사진 묶음 제안 · 글 또는 물음(최대 3)
 *   answers  호출 2 — 글자만: 되묻기 답 + 자료표(호출 1 응답을 화면이 돌려보냄) → 글. 사진은 다시 읽지 않는다
 *   again    다시 만들기 — 글자만: 자료표(+ 답) + 고칠 점 → 글
 *
 * 근거 번호(evidence id): 글의 문장마다 AI 가 붙인다(from). 서버가 아는 번호만 허용한다.
 *   m1 = 어떤 수업(lesson), m2… = 한 일 줄(activities) 다음 메모 줄(빈 줄 뺌) — 선생님이 쓴 글
 *   p{n} = 자료표의 사진 n 줄(호출 1 은 같은 응답의 자료표, 호출 2 · 다시 만들기는 요청의 facts — 선생님이 지운 줄은 없음)
 *   a{k} = 물음 q{k} 의 답(건너뛴 물음은 번호가 없다)
 */
import { CLASS_LOOK_LIMITS as LL, maskInput, type AllowSource, type NameSuspect } from '../_shared/ai-guard.ts';
import type { NameAnswers } from './request.ts';

export const LOOK_STEPS = ['first', 'answers', 'again'] as const;
export type LookStep = (typeof LOOK_STEPS)[number];

/** 과목(post-template.ts SUBJECTS 와 같은 값). 빈 글 = 고르지 않음 */
export const LOOK_SUBJECTS = ['수학', '과학'] as const;

/** 입력 칸 상한(post-template.ts CLASS_LOOK_FIELDS · FACT_LINE_MAX 와 같은 값 + 자료표 · 답) */
export const LOOK_INPUT = {
  /** 어떤 수업 한 줄 · 한 일 한 줄(FACT_LINE_MAX) */
  line: 60,
  /** 한 일 줄 수 */
  activities: 6,
  /** 학년 글("초5", "초5~초6") */
  grade: 20,
  /** 사진 주소 하나 */
  url: 500,
  /** 메모 줄 수(근거 번호가 너무 많아지지 않게 — 넘는 줄은 마지막 줄에 이어 붙인다) */
  memoLines: 20,
  /** 자료표 칸 */
  factScene: 120,
  factTool: 30,
  factTools: 6,
  factPrinted: 200,
  factHandwriting: 120,
} as const;

/** 자료표 한 줄(사진 하나에서 읽은 것). 호출 1 응답 facts 와 같은 모양 */
export interface LookFact {
  /** 사진 번호(1부터, 요청 photos 차례) */
  photo: number;
  /** 장면(모둠 실험 · 발표 · 필기 …) */
  scene: string;
  /** 도구 · 재료 */
  tools: string[];
  /** 교재 · 학습지 인쇄 글자 */
  printed: string;
  /** 손글씨 답 후보(선생님 확인 전 — 근거로 쓰면 확인 표시) */
  handwriting: string;
}

/** 되묻기 답. answer null = 모름 · 건너뛰기 */
export interface LookAnswer {
  /** q1 · q2 · q3 */
  id: string;
  question: string;
  answer: string | null;
}

export interface LookData {
  step: LookStep;
  lesson: string;
  subject: string;
  grade: string;
  activities: string[];
  /** 사진 공개 주소(본문 사진 차례 그대로 — [이미지 n] 의 n 은 이 차례의 1부터) */
  photos: string[];
  facts: LookFact[];
  answers: LookAnswer[];
}

export const LOOK_INPUT_MESSAGE: Readonly<Record<string, string>> = {
  look_center_only: '수업 살펴보기는 센터 글에서만 AI 로 만들 수 있습니다.',
  look_post_required: '글을 한 번 저장한 뒤 AI 로 만들 수 있습니다. 사진 가림 기록도 저장할 때 함께 남습니다.',
  look_bad_step: 'AI 만들기 걸음 값이 올바르지 않습니다.',
  look_no_lesson: '어떤 수업이었는지 한 줄로 적어 주세요.',
  look_lesson_too_long: `어떤 수업이었는지는 ${LOOK_INPUT.line}자까지입니다.`,
  look_bad_subject: '과목은 수학 · 과학 가운데 하나입니다.',
  look_grade_too_long: `학년은 ${LOOK_INPUT.grade}자까지입니다.`,
  look_too_many_activities: `수업에서 한 일은 ${LOOK_INPUT.activities}줄까지입니다.`,
  look_activity_too_long: `한 일 한 줄은 ${LOOK_INPUT.line}자까지입니다.`,
  look_no_photos: '수업 사진을 한 장 이상 올려 주세요.',
  look_too_many_photos: `사진은 ${LL.photosMax}장까지 AI 에 보냅니다. 글에 쓸 사진을 골라 주세요.`,
  look_bad_photo: '사진 주소가 올바르지 않습니다.',
  look_photo_twice: '같은 사진이 두 번 들어 있습니다.',
  look_photo_url: '이 사이트 저장소에 올린 이 센터 사진만 AI 에 보낼 수 있습니다.',
  look_photo_unchecked: '얼굴 · 이름 가리기를 거쳐 저장한 사진만 AI 에 보낼 수 있습니다. 가리기를 거치지 않은 사진을 빼거나 다시 올린 뒤 글을 저장해 주세요.',
  look_photo_read: '사진을 읽지 못했습니다. 잠시 뒤 다시 해 주세요.',
  look_no_reader: '지금은 서버가 사진을 읽을 수 없습니다. 잠시 뒤 다시 해 주세요.',
  look_photo_big: '사진 용량이 너무 큽니다. 사진을 다시 올려 주세요.',
  look_photo_type: '사진 형식(WebP · JPEG)이 아닌 파일이 있습니다.',
  look_bad_facts: '자료표가 올바르지 않습니다. AI 만들기를 처음부터 다시 해 주세요.',
  look_no_facts: '자료표가 없습니다. AI 만들기를 처음부터 다시 해 주세요.',
  look_bad_answers: '물음 답이 올바르지 않습니다.',
  look_no_answers: '물음 답이 없습니다.',
  look_answer_too_long: `물음 답은 ${LL.answer}자까지입니다.`,
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 글자 수(보이지 않는 글자를 지우고 NFC 로 맞춘 뒤, request.ts cleanLength 와 같음) */
const clean = (s: string) => [...maskInput(s).text].length;

/** 자료표 줄 검사(요청 facts · AI 응답 facts 가 같이 쓴다). 넘는 글은 자르지 않고 null */
export function readFact(v: unknown, photoCount: number): LookFact | null {
  if (!isRecord(v)) return null;
  const photo = v.photo;
  if (typeof photo !== 'number' || !Number.isSafeInteger(photo) || photo < 1 || photo > photoCount) return null;
  const str = (x: unknown, max: number): string | null => {
    if (x === undefined || x === null) return '';
    if (typeof x !== 'string' || clean(x) > max) return null;
    return x.trim();
  };
  const scene = str(v.scene, LOOK_INPUT.factScene);
  const printed = str(v.printed, LOOK_INPUT.factPrinted);
  const handwriting = str(v.handwriting, LOOK_INPUT.factHandwriting);
  if (scene === null || printed === null || handwriting === null) return null;
  const rawTools = v.tools ?? [];
  if (!Array.isArray(rawTools) || rawTools.length > LOOK_INPUT.factTools) return null;
  const tools: string[] = [];
  for (const t of rawTools) {
    const s = str(t, LOOK_INPUT.factTool);
    if (s === null) return null;
    if (s) tools.push(s);
  }
  return { photo, scene, tools, printed, handwriting };
}

/** 요청 data 검사(class_look). center_id · post_id 는 parseRequest 가 이미 읽었다 */
export function parseLookData(step: unknown, data: Record<string, unknown>): { ok: true; value: LookData } | { ok: false; code: string } {
  const fail = (code: string) => ({ ok: false as const, code });
  if (typeof step !== 'string' || !(LOOK_STEPS as readonly string[]).includes(step)) return fail('look_bad_step');
  const s = step as LookStep;

  const lesson = data.lesson;
  if (typeof lesson !== 'string' || lesson.trim() === '' || clean(lesson) === 0) return fail(lesson === undefined || typeof lesson === 'string' ? 'look_no_lesson' : 'bad_data');
  if (clean(lesson) > LOOK_INPUT.line) return fail('look_lesson_too_long');

  const subject = data.subject ?? '';
  if (typeof subject !== 'string' || (subject !== '' && !(LOOK_SUBJECTS as readonly string[]).includes(subject))) return fail('look_bad_subject');
  const grade = data.grade ?? '';
  if (typeof grade !== 'string') return fail('bad_data');
  if (clean(grade) > LOOK_INPUT.grade) return fail('look_grade_too_long');

  const rawActs = data.activities ?? [];
  if (!Array.isArray(rawActs)) return fail('bad_data');
  if (rawActs.length > LOOK_INPUT.activities) return fail('look_too_many_activities');
  const activities: string[] = [];
  for (const a of rawActs) {
    if (typeof a !== 'string') return fail('bad_data');
    if (clean(a) > LOOK_INPUT.line) return fail('look_activity_too_long');
    // 빈 줄도 남긴다 — 이름 물음 item 번호가 화면 칸 번호(0부터)와 같게(재작업 E). 근거 번호(m)는 maskLook 이 빈 줄을 뺀 뒤 매긴다
    activities.push(a);
  }

  const rawPhotos = data.photos;
  if (rawPhotos === undefined || rawPhotos === null || (Array.isArray(rawPhotos) && rawPhotos.length === 0)) return fail('look_no_photos');
  if (!Array.isArray(rawPhotos)) return fail('bad_data');
  if (rawPhotos.length > LL.photosMax) return fail('look_too_many_photos');
  const photos: string[] = [];
  for (const p of rawPhotos) {
    if (typeof p !== 'string' || p.length === 0 || p.length > LOOK_INPUT.url) return fail('look_bad_photo');
    if (photos.includes(p)) return fail('look_photo_twice');
    photos.push(p);
  }

  // 자료표 · 답: 호출 1 에는 없어야 한다(사진에서 처음 읽는다). 호출 2 · 다시 만들기는 자료표가 있어야 한다
  const rawFacts = data.facts ?? [];
  const rawAnswers = data.answers ?? [];
  if (!Array.isArray(rawFacts)) return fail('look_bad_facts');
  if (!Array.isArray(rawAnswers)) return fail('look_bad_answers');
  if (s === 'first' && (rawFacts.length > 0 || rawAnswers.length > 0)) return fail('look_bad_step');
  if (rawFacts.length > photos.length) return fail('look_bad_facts');
  const facts: LookFact[] = [];
  for (const f of rawFacts) {
    const r = readFact(f, photos.length);
    if (!r || facts.some((x) => x.photo === r.photo)) return fail('look_bad_facts');
    facts.push(r);
  }
  // 선생님이 자료표 줄을 모두 지울 수는 있다(메모만으로 쓰기). 다만 다시 만들기 · 답 걸음에 자료표 칸 자체가 없으면 처음부터
  if (s !== 'first' && data.facts === undefined) return fail('look_no_facts');

  if (rawAnswers.length > LL.questions) return fail('look_bad_answers');
  const answers: LookAnswer[] = [];
  for (const a of rawAnswers) {
    if (!isRecord(a) || typeof a.id !== 'string' || !/^q[1-3]$/.test(a.id) || answers.some((x) => x.id === a.id)) return fail('look_bad_answers');
    if (typeof a.question !== 'string' || clean(a.question) > LL.question) return fail('look_bad_answers');
    let answer: string | null = null;
    if (a.answer !== null && a.answer !== undefined) {
      if (typeof a.answer !== 'string') return fail('look_bad_answers');
      if (clean(a.answer) > LL.answer) return fail('look_answer_too_long');
      answer = a.answer.trim() === '' ? null : a.answer;
    }
    answers.push({ id: a.id, question: a.question, answer });
  }
  if (s === 'answers' && answers.length === 0) return fail('look_no_answers');

  return { ok: true, value: { step: s, lesson, subject, grade, activities, photos, facts, answers } };
}

// ── 가리기 ──────────────────────────────────────────────

/** 근거 줄 하나(AI 에 보내는 자료 · 검사 · 응답 evidence 에 같이 쓴다) */
export interface LookSource {
  /** m1 · p3 · a1 */
  id: string;
  /** 선생님 글(m · a)인가 — 반응 · 칭찬 · 다음 시간 낱말은 선생님 글에 있어야 한다 */
  teacher: boolean;
  /** 가린 뒤 글 */
  text: string;
}

export interface MaskedLook {
  template: 'class_look';
  center: string;
  step: LookStep;
  lesson: string;
  subject: string;
  grade: string;
  activities: string[];
  /** 메모 줄(가린 뒤, 빈 줄 뺌) */
  memoLines: string[];
  /** 사진 수(주소는 AI · 기록에 넣지 않는다) */
  photoCount: number;
  facts: LookFact[];
  answers: LookAnswer[];
}

export interface LookSuspect extends NameSuspect {
  field: 'lesson' | 'activity' | 'memo' | 'again' | 'fact' | 'answer';
  item?: number;
}

export interface MaskedLookRequest {
  data: MaskedLook;
  /** 가린 메모 전체(기록 memo_masked) */
  memo: string;
  again: string | null;
  masked: number;
  names: string[];
  asked: string[];
  notNames: string[];
  suspects: LookSuspect[];
}

/** 메모 → 줄(빈 줄 뺌). LOOK_INPUT.memoLines 를 넘는 줄은 마지막 줄에 이어 붙인다 */
export function memoLines(memo: string): string[] {
  const lines = memo
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length <= LOOK_INPUT.memoLines) return lines;
  return [...lines.slice(0, LOOK_INPUT.memoLines - 1), lines.slice(LOOK_INPUT.memoLines - 1).join(' ')];
}

/**
 * 모든 글 칸(어떤 수업 · 한 일 · 메모 · 고칠 점 · 자료표 · 물음 답)을 가린다(request.ts maskRequest 와 같은 방식).
 * 확실 이름은 모든 칸에서 모은 뒤 모든 칸에서 가린다. 답 없는 의심은 suspects 로(handler 가 "확인 필요"로 멈춘다).
 * 학년 · 과목은 짧은 고르는 값이라 가리지 않는다.
 */
export function maskLook(
  data: LookData,
  memo: string,
  again: string | null,
  answersFor: NameAnswers,
  screenMasked: number,
  centerName: string,
): MaskedLookRequest {
  let masked = 0;
  const names = new Set<string>();
  const suspects: LookSuspect[] = [];
  const asked = answersFor.names;
  const notNames = answersFor.not_names;
  const factTexts = data.facts.flatMap((f) => [f.scene, ...f.tools, f.printed, f.handwriting]);
  const answerTexts = data.answers.flatMap((a) => [a.question, a.answer ?? '']);
  const texts = [data.lesson, ...data.activities, memo, again ?? '', ...factTexts, ...answerTexts];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked, notNames }).names))];
  // aiText: 호출 1 에서 AI 가 만든 자료 줄 · 물음 글은 AI 글 규칙으로 본다(2판 F5-2 가 답 걸음에서 이 글로 멈춤). 선생님이 넣은 칸 · 답은 입력 규칙
  const mask = (s: string, field: LookSuspect['field'], item?: number, aiText?: 'prose' | 'copy') => {
    const r = maskInput(s, { names: known, asked, notNames, ...(aiText ? { aiText } : {}) });
    masked += r.masked;
    for (const n of r.names) names.add(n);
    const lead = r.text.length - r.text.trimStart().length;
    for (const x of r.suspects) suspects.push({ ...x, index: x.index - lead, end: x.end - lead, field, ...(item === undefined ? {} : { item }) });
    return r.text.trim();
  };
  const lesson = mask(data.lesson, 'lesson');
  const activities = data.activities.map((a, i) => mask(a, 'activity', i)).filter(Boolean);
  const memoText = mask(memo, 'memo');
  const facts = data.facts.map((f, i) => ({
    photo: f.photo,
    scene: mask(f.scene, 'fact', i, 'prose'),
    tools: f.tools.map((t) => mask(t, 'fact', i, 'prose')).filter(Boolean),
    printed: mask(f.printed, 'fact', i, 'copy'),
    handwriting: mask(f.handwriting, 'fact', i, 'copy'),
  }));
  const answers = data.answers.map((a, i) => ({
    id: a.id,
    question: mask(a.question, 'answer', i, 'prose'),
    answer: a.answer === null ? null : mask(a.answer, 'answer', i) || null,
  }));
  const againText = again === null ? null : mask(again, 'again') || null;
  return {
    data: {
      template: 'class_look',
      center: centerName,
      step: data.step,
      lesson,
      subject: data.subject,
      grade: data.grade.trim(),
      activities,
      memoLines: memoLines(memoText),
      photoCount: data.photos.length,
      facts,
      answers,
    },
    memo: memoText,
    again: againText,
    masked: masked + screenMasked,
    names: [...names],
    asked: [...asked],
    notNames: [...notNames],
    suspects,
  };
}

// ── 근거 줄 · 허용 낱말 ──────────────────────────────────

/** 자료표 줄 → 한 줄 글(근거 · 허용 낱말 · 프롬프트) */
export const factText = (f: LookFact) =>
  [f.scene, f.tools.length ? `도구: ${f.tools.join(', ')}` : '', f.printed ? `교재 글자: ${f.printed}` : '', f.handwriting ? `손글씨(확인 전): ${f.handwriting}` : '']
    .filter(Boolean)
    .join(' / ');

/** 선생님 글 근거 줄(m · a). 자료표(p)는 facts 를 따로 받는다(호출 1 은 응답의 자료표) */
export function teacherSources(d: MaskedLook): LookSource[] {
  const m = [d.lesson, ...d.activities, ...d.memoLines].map((text, i) => ({ id: `m${i + 1}`, teacher: true, text }));
  const a = d.answers
    .map((x) => ({ x, k: Number(x.id.slice(1)) }))
    .filter(({ x }) => x.answer !== null)
    .map(({ x, k }) => ({ id: `a${k}`, teacher: true, text: `${x.question} — ${x.answer}` }));
  return [...m, ...a];
}

export const factSources = (facts: readonly LookFact[]): LookSource[] => facts.map((f) => ({ id: `p${f.photo}`, teacher: false, text: factText(f) }));

/**
 * aiTextCheck 의 allowTerms(숫자 · 학년 낱말은 근거에 같은 글자가 있을 때만 — 계획서 5-3, 입시정보와 같은 방식).
 * 선생님 글(어떤 수업 · 과목 · 학년 · 한 일 · 메모 · 답)은 fromReference false, 자료표(사진에서 읽은 것)는 true(확인 화면 노란 표시).
 * 날짜 · 시간 · 수량 모양("2개" · "3번")은 여기 있어도 막는다(ai-guard.ts DATE_SHAPE_RE — 그대로 둔다).
 */
export function lookAllowTerms(d: MaskedLook, facts: readonly LookFact[]): AllowSource[] {
  const out: AllowSource[] = [];
  const add = (source: string, text: string, fromReference = false) => {
    if (text.trim() !== '') out.push({ source, text, fromReference });
  };
  add('어떤 수업', d.lesson);
  add('과목', d.subject);
  add('학년', d.grade);
  d.activities.forEach((a, i) => add(`한 일 ${i + 1}줄`, a));
  d.memoLines.forEach((l, i) => add(`메모 ${i + 1}줄`, l));
  d.answers.forEach((a) => {
    if (a.answer !== null) add(`물음 ${a.id.slice(1)} 답`, a.answer);
  });
  facts.forEach((f) => add(`사진 ${f.photo} 자료표`, factText(f), true));
  return out;
}
