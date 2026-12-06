/**
 * 공개 버튼 자동 검사(설계안 4-3절) — [공개] · [고쳐서 공개]를 누르면 저장 전에 돈다. 원장님이 고친 경우에도 같은 검사를 거친다.
 * 걸리면 공개하지 않고 어느 칸의 어느 문장이 왜 걸렸는지 보여 준다. 순수 함수(DOM·네트워크 없음) + 결과 목록을 그리는 함수.
 *
 * 막는 것(지금 있는 검사 규칙 범위 안에서):
 *   1) 금지 문구 — 배포 검사와 같은 목록(src/lib/content-rules.ts)
 *   2) 개인정보 모양 — 전화번호(센터 대표 전화는 허용) · 이메일 주소 · 주민번호
 *      (품질 채점 scripts/quality/post-score.mjs P2 · facts.mjs 의 전화번호 모양과 같은 정규식)
 *   3) 채우지 않은 [자리표시] — 빌드 결과 자리표시 목록(scripts/placeholders.mjs)과 같은 대괄호 모양.
 *      단, 글 본문 문법인 사진 자리([이미지 1])와 링크([글자](주소))는 자리표시가 아니다(src/lib/post-body.ts).
 * 학생 이름 추정(post-score F4)은 이름 후보를 어림으로 뽑는 규칙이라 공개를 막는 데는 쓰지 않는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { findBanned } from '../content-rules.ts';
import { h } from './dom.ts';

export type CheckKind = 'banned' | 'privacy' | 'placeholder';

export interface CheckField {
  /** 칸 이름(예: 제목 · 본문) */
  label: string;
  text: string | null | undefined;
}

export interface CheckHit {
  kind: CheckKind;
  field: string;
  /** 걸린 글자가 들어 있는 문장(길면 줄임) */
  sentence: string;
  /** 걸린 글자(주민번호는 앞부분만) */
  match: string;
  why: string;
}

export const CHECK_LABEL: Record<CheckKind, { ok: string; bad: string }> = {
  banned: { ok: '금지 문구 없음', bad: '금지 문구' },
  privacy: { ok: '전화번호 · 이메일 · 주민번호 없음', bad: '개인정보 모양' },
  placeholder: { ok: '[자리표시] 없음', bad: '채우지 않은 [자리표시]' },
};

export const BLOCKED_TEXT = '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.';

const PHONE_RE = /(?<!\d)(0\d{1,2})[-.\s]?(\d{3,4})[-.\s]?(\d{4})(?!\d)/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const RRN_RE = /\d{6}-[1-4]\d{6}/g;
const PLACEHOLDER_RE = /\[[^[\]\n]{1,200}\](?!\()/g;
const IMAGE_REF_RE = /^\[이미지 \d+\]$/;

/** 전화번호 비교 값(032-123-4567). 센터 대표 전화를 허용 목록으로 만들 때도 쓴다. */
export function phoneKeys(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...text.matchAll(PHONE_RE)].map((m) => `${m[1]}-${m[2]}-${m[3]}`);
}

/** 오류 문구의 첫 문장에서 괄호 속 근거 표기를 뺀 짧은 이유(관리자 화면용). */
function shortWhy(why: string): string {
  const first = why.split(/(?<=[.다])\s/)[0] ?? why;
  return first.replace(/\([^)]*\)/g, '').trim();
}

/** index 자리를 품은 문장(줄바꿈 · 마침표 · 물음표 · 느낌표 뒤 띄어쓰기로 나눔). 80자보다 길면 걸린 곳 둘레만 남긴다. */
export function sentenceAt(text: string, index: number, length: number): string {
  const endsAt = (i: number) => text[i] === '\n' || (/[.?!]/.test(text[i] ?? '') && /\s/.test(text[i + 1] ?? ' '));
  let start = index;
  while (start > 0 && !endsAt(start - 1)) start -= 1;
  let end = index + length;
  while (end < text.length && !endsAt(end)) end += 1;
  if (end < text.length && text[end] !== '\n') end += 1;
  const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (s.length <= 80) return s;
  const at = Math.max(0, index - start - 30);
  return `${at > 0 ? '…' : ''}${s.slice(at, at + 80)}…`;
}

export interface CheckOptions {
  /** 허용하는 전화번호(센터 대표 전화) — phoneKeys() 값 */
  allowPhones?: Iterable<string>;
}

export function publishCheck(fields: CheckField[], options: CheckOptions = {}): CheckHit[] {
  const allow = new Set(options.allowPhones ?? []);
  const hits: CheckHit[] = [];
  for (const { label, text } of fields) {
    if (!text) continue;
    const add = (kind: CheckKind, index: number, raw: string, match: string, why: string) =>
      hits.push({ kind, field: label, sentence: sentenceAt(text, index, raw.length), match, why });

    for (const b of findBanned(text)) add('banned', b.index, b.match, b.match, shortWhy(b.why));

    // 주민번호를 먼저 지워 같은 숫자가 전화번호로 다시 잡히지 않게 한다.
    let rest = text;
    for (const m of text.matchAll(RRN_RE)) {
      add('privacy', m.index, m[0], `${m[0].slice(0, 8)}…`, '주민번호 모양입니다. 공개하는 글에 넣지 않습니다.');
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
    for (const m of rest.matchAll(EMAIL_RE)) {
      add('privacy', m.index, m[0], m[0], '이메일 주소 모양입니다. 공개하는 글에 개인 연락처를 넣지 않습니다.');
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
    for (const m of rest.matchAll(PHONE_RE)) {
      if (allow.has(`${m[1]}-${m[2]}-${m[3]}`)) continue;
      add('privacy', m.index, m[0], m[0], '전화번호 모양입니다. 센터 대표 전화 밖의 번호는 공개하지 않습니다.');
    }

    for (const m of text.matchAll(PLACEHOLDER_RE)) {
      if (IMAGE_REF_RE.test(m[0])) continue;
      add('placeholder', m.index, m[0], m[0], '채우지 않은 자리표시입니다. 확인된 내용으로 바꾸세요.');
    }
  }
  return hits;
}

/** 글(posts)에서 방문자에게 보이는 글자 칸: 제목 · 요약 · 본문 · 사진 설명 · 첨부 이름 */
export function postCheckFields(p: {
  title?: unknown;
  summary?: unknown;
  body?: unknown;
  images?: readonly { alt?: string }[];
  attachments?: readonly { name?: string }[];
}): CheckField[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return [
    { label: '제목', text: str(p.title) },
    { label: '요약', text: str(p.summary) },
    { label: '본문', text: str(p.body) },
    { label: '사진 설명', text: (p.images ?? []).map((i) => i.alt ?? '').filter(Boolean).join('\n') },
    { label: '첨부 이름', text: (p.attachments ?? []).map((f) => f.name ?? '').filter(Boolean).join('\n') },
  ];
}

/** 걸린 목록 한 줄: 칸 · "문장" · 걸린 글자 — 이유 */
export function hitLine(hit: CheckHit): string {
  return `${hit.field}: "${hit.sentence}" — ${hit.match} · ${hit.why}`;
}

/** 검사 결과 목록(종류마다 통과 ✓ / 걸림 ! + 걸린 문장). data-check-kind · data-state 로 시험한다. */
export function checkList(hits: CheckHit[]): HTMLElement {
  return h(
    'ul',
    { class: 'adm-progress', 'data-publish-check': hits.length ? 'blocked' : 'ok' },
    (Object.keys(CHECK_LABEL) as CheckKind[]).map((kind) => {
      const mine = hits.filter((x) => x.kind === kind);
      return h(
        'li',
        { 'data-state': mine.length ? 'bad' : 'done', 'data-check-kind': kind },
        h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, mine.length ? '!' : '✓'),
        h(
          'div',
          {},
          h('p', { class: 'adm-progress__t' }, mine.length ? `${CHECK_LABEL[kind].bad} ${mine.length}건` : CHECK_LABEL[kind].ok),
          mine.length ? h('ul', { class: 'adm-check-hits' }, mine.map((x) => h('li', { 'data-check-hit': '' }, hitLine(x)))) : null,
        ),
      );
    }),
  );
}

/** 센터 대표 전화(허용 목록). 못 읽으면 빈 목록(모든 전화번호를 막는다). */
export async function centerPhones(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from('centers').select('phone');
  if (error || !Array.isArray(data)) return [];
  return data.flatMap((r: { phone?: unknown }) => phoneKeys(typeof r.phone === 'string' ? r.phone : null));
}
