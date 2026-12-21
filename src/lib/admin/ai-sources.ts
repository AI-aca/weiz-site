/**
 * AI 문장 기록(post_sources) · 걸린 문장 남음 검사 — 작은 순수 모듈(글 자동화 7단계 W4).
 *
 * 원장님 확인 화면(/admin/review/)과 글 만들기 화면이 함께 쓴다. 검사 모듈(../ai-guard.ts)을 import 하지 않는다 —
 * 확인 화면이 큰 검사 코드를 받지 않게(속도). 화면에 보일 규칙 이름은 저장할 때 글 만들기 화면이 붙여 둔다(label).
 *
 * 걸린 문장 남음 검사(leftoverHits, 총괄 결정 2026-12-08):
 *   AI 는 날짜 · 시간 · 숫자 · 요일 · 학년 · 학교 · 사람 이름을 쓰지 못한다(원칙 1). 사람이 직접 쓴 문장은 대상이 아니다.
 *   그래서 검사에 걸린 AI 초안을 [직접 고쳐 쓰기]로 넣은 글은, 걸렸던 문장이 초안 그대로 지금 글에 남아 있으면 확인 요청 · 공개를 막는다.
 *   비교: 걸린 문장(hit.sentence)과 지금 글(제목 · 요약 · 본문을 이은 것)을 squash(NFKC 뒤 글자 · 숫자만)로 바꿔, 지금 글이 그 문장을 품는지 본다.
 *     → 띄어쓰기 · 줄바꿈 · 문장부호 · 기호만 바꾸거나 보이지 않는 글자(결합 표시 · 한글 채움 · 점자 빈칸 등)를 끼우거나, 걸린 문장을 다른 칸으로 옮겨서는 빠져나갈 수 없다.
 *     글자 · 숫자를 하나라도 바꾸거나 지우면 "사람이 고친 문장"으로 본다.
 *   걸린 문장이 비어 있는 경우(제목 · 요약 · 본문 전체 길이 초과 등)는 어느 칸이든 그 초안 칸 글과 같은 칸이 있을 때만 남음으로 본다.
 *   한계: 걸린 낱말과 상관없는 글자(조사 하나 등)만 바꿔도 "고침"으로 본다. 사람이 고친 문장의 내용은 보지 않는다(사람 문장은 원칙 1 대상이 아님).
 *     80자보다 긴 문장은 걸린 곳 둘레 80자 조각으로 비교한다. NFKC 가 같게 만들지 않는 닮은 글자(다른 문자 체계의 닮은 글자 등)로 바꾸면 고친 것으로 본다.
 *     기호(~ 등) · 문장부호는 비교에서 빠지므로, 사람이 기호 · 문장부호만 고친 문장은 "그대로 남음"으로 본다(글자를 고쳐야 통과).
 *   사람 이름 자리: 기록(보관본 · post_sources)에는 이름 글자를 남기지 않으려고 걸린 문장의 이름 자리를 "[이름]" 으로 바꿔 둔다(ai-write.ts savedHits, PR #89 4차).
 *     비교할 때 "[이름]" 은 글자 · 숫자 1~12자 아무것으로 본다(이름을 다른 이름으로 바꿔도 남음 — 이름 자리를 지우거나 앞뒤 글자를 고쳐야 고침).
 *   학습노트 학생 정보(note_school · note_class · note_grade · note_score — ./note-rules.ts, PR #288 재채점 권고 3):
 *     문장 비교에 더해, 걸린 낱말 자체가 지금 글에 남아 있으면 남음으로 본다(다른 글자 하나만 고쳐 문장 비교를 비껴가도 막음).
 *     학교 이름은 낱말 글자(squash)가 글 어디에든 있으면, 반 · 등급 · 점수 · 등수는 같은 규칙으로 지금 글을 다시 찾아 같은 낱말이 나오면 남음.
 *     사람이 넣은 칸(좋은 점 · 단원 · 연습 — keep)에 같은 글자가 있으면 세지 않는다(AI 검사의 사람 입력 예외와 같음). 다른 규칙 · 다른 글 종류는 그대로.
 *   비교 위치: 글 만들기 화면(write.ts submit), 글 목록 편집기(posts.ts — 저장 · 상태만 공개, 확인 화면 [고쳐서 공개]가 여기로 온다),
 *   원장님 확인 화면(review.ts [공개]). 기록을 읽지 못하면 막는다(모르면 통과시키지 않음).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { noteRuleHits } from './note-rules.ts';

/**
 * 입시정보 AI 자료(입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-G, 서버 supabase/functions/ai-write/request.ts AdmissionData 와 같은 모양).
 * 일정은 무엇(label) · 덧붙임(note)만 — 날짜 · 시간은 이 모양에 칸이 없다(AI · 기록에 가지 않음). 글자는 가린 뒤 값.
 */
export interface AdmissionAiData {
  category: string;
  topic: string;
  schools: string[];
  schedules: { label: string; note: string }[];
  points: string[];
  reference: string;
}

/** 일반 공지(general_notice)는 칸 없이 메모만 보낸다(빈 자료 {}) */
export type AiData = { classes: { subject: string; desc: string }[] } | { kind: string; topics: string[] } | AdmissionAiData | Record<string, never>;

/** AI 를 부르는 틀(서버 config.ts AI_TEMPLATES 와 같은 값 — 사진을 읽는 틀은 ./ai-look.ts) */
export type AiRequestTemplate = 'class_open' | 'event_notice' | 'admission_info' | 'general_notice';

/**
 * 입력과 맞대어 허용한 낱말 한 건(../ai-guard.ts AllowedHit 와 같은 모양 — 이 모듈은 검사 모듈을 import 하지 않아 모양만 같이 둔다).
 * source = 찾은 입력 이름("대상 학교 1번째" · "참고 자료" · "일반어"), fromReference = 참고 자료에서만 찾음(노란 표시).
 */
export interface AllowedItem {
  field: string;
  match: string;
  token: string;
  source: string;
  fromReference: boolean;
}

export interface AiRequest {
  template: AiRequestTemplate;
  center_id: string | null;
  post_id: number | null;
  data: AiData;
  memo: string;
  again_reason?: string;
  /** 화면이 보내기 전에 가린 곳 수(서버가 다시 센 수와 더해 ai_runs.masked_count 에 적는다 — 서버 함수 2026-12-09 고침) */
  screen_masked?: number;
  /**
   * 사람 이름 의심에 사람이 한 답(PR #89 4차). names = "이름입니다"(화면이 이미 [이름] 으로 가렸고, 서버는 출력 검사에 쓴다), not_names = "이름이 아닙니다".
   * 서버로만 간다 — post_sources(sourcesRow) · 기기 보관본에는 넣지 않는다.
   */
  name_answers?: { names: string[]; not_names: string[] };
}

/** 기록에 남기는 걸린 곳 한 건(label = 화면에 보일 한 줄 "본문 · 요일 · 때: "토요일" — 이유") */
export interface SavedHit {
  rule: string;
  field: string;
  sentence: string;
  match: string;
  label: string;
  /** 'warn' = 사람 이름 의심(막지 않음). 없으면 막는 걸림 */
  level?: string;
}

/** 화면이 글을 저장할 때 post_sources 에 함께 쓰는 AI 문장(계획서 1-E 7C 끝 줄) */
export interface AiUsed {
  run_id: number | null;
  run_ids: (number | null)[];
  title: string;
  summary: string;
  body: string;
  /** 자동 검사를 통과한 문장인가([직접 고쳐 쓰기]로 넣은 걸린 초안은 false) */
  passed: boolean;
  /** 걸린 초안이면 그 걸린 곳(통과한 문장은 빈 목록) */
  hits: SavedHit[];
  /** 새로 고침으로 운영실 메모를 잃었고 AI 기록(ai_runs)에서도 읽지 못했다 — 확인 화면이 까닭을 보인다 */
  memo_lost?: boolean;
  /** 입시정보: AI 가 입력에서 가져다 쓴 이름 · 값(화면 재검사 결과, 입시정보 계획서 1-F). 다른 틀은 없음 */
  allowed?: AllowedItem[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** 허용 낱말 목록 읽기(모양이 틀린 줄은 버린다). 목록이 아니면 null */
export function readAllowed(v: unknown): AllowedItem[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .map(obj)
    .filter((a) => typeof a.token === 'string' && a.token !== '' && typeof a.source === 'string')
    .map((a) => ({ field: str(a.field), match: str(a.match) || str(a.token), token: str(a.token), source: str(a.source), fromReference: a.fromReference === true }));
}
export const runId = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);

/** "기록 번호 101 · 102" */
export const runIdsText = (ids: (number | null)[]): string => `기록 번호 ${ids.map((x) => (x === null ? '없음' : String(x))).join(' · ')}`;

/** post_sources 한 줄: 입력 · 메모는 가린 값(AI 에 보낸 것과 같은 값) */
export function sourcesRow(postId: number, request: AiRequest, used: AiUsed): Record<string, unknown> {
  return {
    post_id: postId,
    input: { template: request.template, data: request.data },
    memo: request.memo || null,
    ai_output: {
      run_id: used.run_id,
      run_ids: used.run_ids,
      title: used.title,
      summary: used.summary,
      body: used.body,
      passed: used.passed,
      hits: used.hits,
      ...(used.memo_lost ? { memo_lost: true } : {}),
      // 입시정보: 허용 낱말 · 출처(post_sources.ai_output 은 jsonb — DB 변경 없음, 계획서 1-F 끝 줄)
      ...(used.allowed ? { allowed: used.allowed } : {}),
    },
  };
}

/** post_sources.ai_output 읽기(모양이 다르면 null) */
export function readAiOutput(v: unknown): AiUsed | null {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  const hits = (Array.isArray(o.hits) ? o.hits : []).map((x) => {
    const h = obj(x);
    return { rule: str(h.rule), field: str(h.field), sentence: str(h.sentence), match: str(h.match), label: str(h.label), ...(h.level === 'warn' ? { level: 'warn' } : {}) };
  });
  const allowed = readAllowed(o.allowed);
  return {
    run_id: runId(o.run_id),
    run_ids: Array.isArray(o.run_ids) ? o.run_ids.map(runId) : [],
    title: o.title,
    summary: str(o.summary),
    body: o.body,
    passed: o.passed === true,
    hits,
    ...(o.memo_lost === true ? { memo_lost: true } : {}),
    ...(allowed ? { allowed } : {}),
  };
}

/**
 * 비교용 글자열: NFKC 로 맞춘 뒤 글자(유니코드 L) · 숫자(N)만 남긴다(허용 글자만 남기는 방식 — 막을 글자 목록을 두지 않는다).
 * 띄어쓰기 · 줄바꿈 · 문장부호 · 기호 · 결합 표시(U+034F · U+FE0F 등) · 점자 빈칸(U+2800) · 보이지 않는 서식 글자는 모두 빠진다.
 * 한글 채움 글자(U+115F · U+1160 · U+3164 · U+FFA0)는 L 갈래라 따로 뺀다. NFKC 로 전각 숫자 · 영문(３ → 3)도 같은 글자가 된다.
 */
export function squash(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/[\u115F\u1160\u3164\uFFA0]/gu, '');
}

/** 기록에 남긴 걸린 문장 안의 가린 이름 자리 */
export const NAME_SLOT = '[이름]';
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 걸린 문장이 지금 글에 그대로 있나 — "[이름]" 자리는 글자 · 숫자 1~12자 아무것 */
function sentenceLeft(whole: string, sentence: string): boolean {
  if (!sentence.includes(NAME_SLOT)) return whole.includes(squash(sentence));
  const pieces = sentence.split(NAME_SLOT).map(squash);
  return new RegExp(pieces.map(reEscape).join('[\\p{L}\\p{N}]{1,12}'), 'u').test(whole);
}

const FIELDS = ['title', 'summary', 'body'] as const;
type Field = (typeof FIELDS)[number];
const isField = (f: string): f is Field => (FIELDS as readonly string[]).includes(f);
/**
 * 걸림 칸 → 비교할 초안 칸. 입시정보 소제목(heading — PR #111 sections)은 본문에 "## 소제목" 으로 들어가므로 본문과 맞댄다
 * (PR #124 채점 막음 1: heading 걸림을 빼면 소제목을 고치지 않아도 공개가 통과했다). 모르는 칸은 null(세지 않음 — 지금과 같음).
 */
const draftField = (f: string): Field | null => (isField(f) ? f : f === 'heading' ? 'body' : null);

/** 학습노트 학생 정보 걸림인가(./note-rules.ts 규칙 이름) */
const isNoteRule = (rule: string): boolean => rule === 'note_school' || rule === 'note_class' || rule === 'note_grade' || rule === 'note_score';
/** 걸린 학생 정보 낱말이 지금 글에 남았나(위 머리말 — 학습노트만). keep = 사람이 넣은 칸 글(예외) */
function noteWordLeft(hit: SavedHit, text: string, keep: string): boolean {
  const word = squash(hit.match);
  if (!word || squash(keep).includes(word)) return false;
  if (hit.rule === 'note_school') return squash(text).includes(word);
  return noteRuleHits(text, keep).some((x) => x.rule === hit.rule && squash(x.match) === word);
}

/** 학습노트 사람이 넣은 칸 글(좋은 점 · 단원 · 연습 — template_data). 다른 글 종류 · 모양이 다르면 빈 글. */
export function noteKeepText(templateData: unknown): string {
  const d = obj(templateData);
  const practice = Array.isArray(d.practice) ? d.practice.map(str) : [];
  return [str(d.strength), str(d.unit), ...practice].join('\n');
}

/** 걸렸던 문장 가운데 지금 글에 초안 그대로 남은 것(위 머리말의 비교). keep = 사람이 넣은 칸 글(학습노트 학생 정보 낱말 예외 — noteKeepText) */
export function leftoverHits(used: AiUsed | null, now: { title: string; summary: string; body: string }, keep = ''): SavedHit[] {
  if (!used || used.passed || !used.hits.length) return [];
  // 의심(사람 이름일 수 있음, level 'warn')은 막지 않는다 — 옛 기록에 섞여 있어도 세지 않는다(PR #89 3차 새 문제 1)
  const blocking = used.hits.filter((hit) => hit.level !== 'warn' && hit.rule !== 'person_name_suspect');
  // 걸린 문장은 세 칸을 이은 글 전체에서 찾는다(다른 칸으로 옮겨도 남음). 칸 사이는 비교 글자열에 없는 줄바꿈으로 이어 경계를 넘는 우연한 일치는 그대로 둔다.
  const text = `${now.title}\n${now.summary}\n${now.body}`;
  const whole = squash(text);
  return blocking.filter((hit) => {
    if (isNoteRule(hit.rule) && noteWordLeft(hit, text, keep)) return true;
    const field = draftField(hit.field);
    if (!field) return false;
    const key = squash(hit.sentence);
    if (!key) {
      // 칸 전체 걸림(길이 등): 그 칸 글이 초안 칸 글과 같으면 — 어느 칸에 있든 — 남음
      const draft = squash(used[field]);
      return draft !== '' && FIELDS.some((f) => squash(now[f] ?? '') === draft);
    }
    return sentenceLeft(whole, hit.sentence);
  });
}

/** post_sources 한 줄 읽기(글 1건). 없으면 used = null. 읽기 오류는 error 로 돌려준다(화면이 막는다). */
export async function loadAiSources(
  supabase: SupabaseClient,
  postId: number | string,
): Promise<{ used: AiUsed | null; input: unknown; memo: string; error: { message?: string; code?: string } | null }> {
  const { data, error } = await supabase.from('post_sources').select('input,memo,ai_output').eq('post_id', postId).maybeSingle();
  if (error) return { used: null, input: null, memo: '', error };
  const d = obj(data);
  return { used: readAiOutput(d.ai_output), input: d.input ?? null, memo: str(d.memo), error: null };
}

/** 걸린 문장 남음 검사 문구(글 만들기 · 글 목록 편집기). act = 누른 버튼 이름(확인 요청 · 공개 · 고쳐서 공개 · 저장). */
export const LEFT_TEXT = {
  // 남은 문장 목록은 이 문구보다 위에 있다(글 만들기: 확인 칸 · 글 목록 편집기: 알림 칸 위 — PR #288 재채점 권고 1)
  blocked: (act: string) => `AI 초안에서 자동 검사에 걸린 문장이 고치지 않은 채 남아 있어 ${act}하지 않았습니다. 위 "AI 초안에서 걸렸던 문장" 목록의 문장을 고치거나 지운 뒤 다시 누르세요.`,
  listTitle: 'AI 초안에서 걸렸던 문장 — 그대로 남은 곳',
  ok: 'AI 초안에서 걸렸던 문장 모두 고침',
  bad: (n: number) => `AI 초안에서 걸렸던 문장 ${n}곳이 그대로 남음`,
  loadFailed: (act: string, e: string) => `AI 글 기록을 읽지 못해 ${act}하지 않았습니다. 다시 누르세요. ${e}`,
} as const;

/** 원장님 확인 화면의 "AI 가 쓴 글" 칸 문구 */
export const REVIEW_TEXT = {
  title: 'AI 가 쓴 글',
  memoLost: '메모 기록 없음 — 센터 관리자가 저장하기 전에 화면을 새로 고쳐 메모가 사라졌습니다(메모는 기기에 보관하지 않습니다).',
  passed: '자동 검사를 통과한 AI 글입니다.',
  notPassed: '자동 검사에 걸린 AI 초안을 넣은 글입니다.',
  allSame: '지금 글은 AI 글과 같습니다.',
  someChanged: '지금 글은 AI 글에서 고친 곳이 있습니다.',
  same: '지금 글과 같음',
  changed: '고침',
  now: '지금 글',
  hitsTitle: 'AI 초안이 걸렸던 규칙',
  leftNone: '지금 글에 초안 그대로 남은 걸린 문장: 없음',
  leftSome: (n: number) => `지금 글에 초안 그대로 남은 걸린 문장: ${n}곳`,
  publishBlocked: 'AI 초안에서 검사에 걸린 문장이 고치지 않은 채 남아 있어 공개하지 않았습니다. [고쳐서 공개]로 그 문장을 고치거나 지우세요.',
  sourceFailed: 'AI 글 기록을 읽지 못해 공개하지 않았습니다. 화면을 새로 고친 뒤 다시 누르세요.',
} as const;

/** 남은 곳 한 줄: 저장된 label + 문장 */
export const leftLine = (hit: SavedHit): string => `${plainWhy(hit.label || hit.match)}${hit.sentence ? ` 문장: "${hit.sentence}"` : ''}`;

/**
 * 남은 곳을 문장별로 모은 줄(PR #288 재채점 권고 1): 한 문장에 여러 곳이 걸리면(학교 · 반 · 등급 …) 문장을 한 번만 보인다.
 * 걸린 곳 하나뿐인 문장 · 문장이 빈 걸림(칸 전체)은 leftLine 그대로. rules = 그 줄의 규칙 이름(겹침 없이).
 */
export function leftGroups(hits: SavedHit[]): { rules: string[]; line: string }[] {
  const groups: { sentence: string; hits: SavedHit[] }[] = [];
  for (const hit of hits) {
    const same = hit.sentence ? groups.find((g) => g.sentence === hit.sentence) : undefined;
    if (same) same.hits.push(hit);
    else groups.push({ sentence: hit.sentence, hits: [hit] });
  }
  return groups.map((g) => ({
    rules: [...new Set(g.hits.map((x) => x.rule))],
    line: g.hits.length === 1 ? leftLine(g.hits[0]) : `${[...new Set(g.hits.map((x) => plainWhy(x.label || x.match)))].join(' / ')} 문장: "${g.sentence}"`,
  }));
}

/**
 * 화면에 보일 이유 글에서 내부 용어("원칙 1:")를 뺀다(2026-12-09). 검사 모듈 원본은 이미 쉬운 말만 쓰지만,
 * 다시 올리기 전 서버 함수의 응답 · 이미 저장된 기록(label)에는 남아 있을 수 있어 화면에서 한 번 더 걷어낸다.
 */
export const plainWhy = (text: string): string => text.replace(/원칙\s*\d+\s*[:：]\s*/gu, '');

/** post_sources.input 을 확인 화면에 보일 줄로(AI 에 보낸 가린 자료). 모양이 다르면 null — 그때는 칸 이름 그대로 보인다. */
export function inputLines(input: unknown): { label: string; value: string }[] | null {
  const o = obj(input);
  if (o.template !== 'class_open' && o.template !== 'event_notice' && o.template !== 'admission_info') return null;
  const d = obj(o.data);
  if (o.template === 'admission_info') {
    // 입시정보: 분류 · 주제 · 대상 학교 · 일정(무엇 · 덧붙임 — 날짜 · 시간은 보내지 않음) · 요점 · 참고 자료(글자 수만)
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x) => x.trim() !== '') : []);
    const schedules = (Array.isArray(d.schedules) ? d.schedules : [])
      .map(obj)
      .map((s) => [str(s.label), str(s.note)].filter(Boolean).join(' · '))
      .filter(Boolean);
    const reference = str(d.reference);
    return [
      { label: '분류', value: str(d.category) || '—' },
      { label: '주제', value: str(d.topic) || '—' },
      { label: '대상 학교', value: list(d.schools).join('\n') || '—' },
      { label: '일정(무엇 · 덧붙임)', value: schedules.join('\n') || '—' },
      { label: '전형 요점', value: list(d.points).join('\n') || '—' },
      { label: '참고 자료', value: reference ? `${[...reference].length.toLocaleString('en-US')}자(가린 뒤)` : '—' },
    ];
  }
  if (o.template === 'class_open') {
    const list = Array.isArray(d.classes) ? d.classes : [];
    return [{ label: 'AI 에 보낸 반 자료', value: list.map((c) => [str(obj(c).subject), str(obj(c).desc)].filter(Boolean).join(' · ')).join('\n') || '—' }];
  }
  const topics = Array.isArray(d.topics) ? d.topics.map(str) : [];
  return [{ label: 'AI 에 보낸 자료', value: [str(d.kind), ...topics].filter(Boolean).join('\n') || '—' }];
}
