/**
 * 공개 버튼 자동 검사(설계안 4-3절) — [공개] · [고쳐서 공개]를 누르면 저장 전에 돈다. 원장님이 고친 경우에도 같은 검사를 거친다.
 * 걸리면 공개하지 않고 어느 칸의 어느 문장이 왜 걸렸는지 보여 준다. 순수 함수(DOM·네트워크 없음) + 결과 목록을 그리는 함수.
 *
 * 막는 것(지금 있는 검사 규칙 범위 안에서):
 *   1) 금지 문구 — 배포 검사와 같은 목록(src/lib/content-rules.ts)
 *   2) 개인정보 모양 — 전화번호(센터 대표 전화는 허용) · 이메일 주소 · 주민번호
 *      (품질 채점 scripts/quality/post-score.mjs P2 · facts.mjs 의 전화번호 모양과 같은 정규식)
 *      1·2와 대괄호는 폭 없는 글자 등 보이지 않는 글자를 지운 글자로 찾는다(src/lib/text-guard.ts stripHidden, 2026-12-07 재채점 N6).
 *   3) 보이지 않는 글자 — 글자 방향 제어 문자, 보이지 않는 글자만 든 줄(src/lib/text-guard.ts, 틀 자료 검증과 같은 함수).
 *      걸릴 때만 목록에 줄이 생긴다(평소 목록은 1·2·대괄호 세 줄 그대로).
 * 확인 받는 것(막지 않음):
 *   3) 대괄호 글자 — 빌드 결과 자리표시 목록(scripts/placeholders.mjs)과 같은 대괄호 모양.
 *      [안내] · [모집] 같은 제목 머리말도 같은 모양이라, 걸리면 문장을 보여 주고 같은 버튼을 한 번 더 누르면 그대로 공개한다.
 *      글 본문 문법인 사진 자리([이미지 1])와 링크([글자](주소))는 처음부터 세지 않는다(src/lib/post-body.ts).
 *   1·2가 함께 걸렸으면 한 번 더 눌러도 막힌다.
 * 학생 이름 추정(post-score F4)은 이름 후보를 어림으로 뽑는 규칙이라 공개를 막는 데는 쓰지 않는다.
 * 내신 우수자 명단(본문의 접는 명단 블록, post-body.ts roster):
 *   요약 한 줄(rosterSummary · checkList 의 roster 칸) — "명단 240명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명".
 *   이름 칸이 가린 꼴(src/lib/roster-rules.ts — 서버 수신 함수와 같은 식)이 아니면 roster_name 으로 걸린다. 대괄호처럼 확인만 받는다:
 *   첫 누름에 걸린 줄을 보여 주고 공개하지 않으며, 같은 내용으로 한 번 더 누르면 공개한다(관리자가 고쳐 쓴 실명을 공개 단추 앞에서 보게).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { findBanned } from '../content-rules.ts';
import { isTemplateCode, templateTexts } from '../post-template.ts';
import { inlineText, parseBody } from '../post-body.ts';
import { isMaskedName } from '../roster-rules.ts';
import { emailPattern, phoneKey, phonePattern, rrnPattern } from '../privacy-patterns.ts';
import { hiddenTextHits, stripHidden } from '../text-guard.ts';
import { h } from './dom.ts';

export type CheckKind = 'banned' | 'privacy' | 'hidden' | 'placeholder' | 'roster_name';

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

export const CHECK_LABEL: Record<CheckKind, { ok: string; bad: (n: number) => string }> = {
  banned: { ok: '금지 문구 없음', bad: (n) => `금지 문구 ${n}건` },
  privacy: { ok: '전화번호 · 이메일 · 주민번호 없음', bad: (n) => `개인정보 모양 ${n}건` },
  hidden: { ok: '보이지 않는 글자 없음', bad: (n) => `보이지 않는 글자 ${n}건` },
  placeholder: { ok: '[자리표시] 없음', bad: (n) => `대괄호 글자 ${n}건 · 자리표시인지 확인` },
  roster_name: { ok: '명단 이름 모두 가린 꼴', bad: (n) => `명단에 가리지 않은 이름 ${n}건` },
};

/** 명단 이름 줄 이유 · 확인 문구 */
export const ROSTER_NAME_WHY = '가린 이름 꼴(예: 김O현)이 아닙니다. 실제 이름이면 가려야 합니다.';
export const ROSTER_NAME_NOTE = '명단 이름은 가운데를 O 로 가린 꼴(예: 김O현 · 이O)이어야 합니다. 실제 이름이 적혀 있으면 [고쳐서 공개]로 가리세요.';
export const ROSTER_CONFIRM_TEXT =
  '명단에 가리지 않은 이름이 있습니다. 실제 이름이면 [고쳐서 공개]로 가리세요. 이름이 아니면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.';

/** 본문의 명단 요약(명단 블록이 없으면 null) */
export interface RosterSummary {
  /** 명단 줄 수(사람 수) */
  people: number;
  /** 가린 꼴이 아닌 이름 수 */
  unmasked: number;
  /** 90점 미만 점수 수(점수 칸 = 마지막 칸이 숫자일 때만 센다) */
  below: number;
}

export const ROSTER_SCORE_MIN = 90;

export function rosterSummary(body: string | null | undefined): RosterSummary | null {
  const rosters = parseBody(body ?? '').blocks.filter((b) => b.t === 'roster');
  if (!rosters.length) return null;
  let people = 0;
  let unmasked = 0;
  let below = 0;
  for (const b of rosters) {
    if (b.t !== 'roster') continue;
    for (const row of b.table.rows) {
      people += 1;
      if (!isMaskedName(inlineText(row[0] ?? []).trim())) unmasked += 1;
      const score = inlineText(row[row.length - 1] ?? []).trim();
      if (score !== '' && Number.isFinite(Number(score)) && Number(score) < ROSTER_SCORE_MIN) below += 1;
    }
  }
  return { people, unmasked, below };
}

/** 요약 한 줄(쉬운 말) */
export function rosterSummaryLine(s: RosterSummary): string {
  return `명단 ${s.people}명 · 가린 이름 꼴 ${s.unmasked ? `안 맞음 ${s.unmasked}건` : '모두 맞음'} · ${ROSTER_SCORE_MIN}점 미만 ${s.below}명`;
}

export const BLOCKED_TEXT = '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.';
export const CONFIRM_TEXT = '대괄호 글자가 있습니다. 채우지 않은 자리표시이면 고치세요. 일부러 쓴 대괄호이면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.';
/** 실제 동작이 저장인 길(공개 중인 줄을 고쳐 [저장]): 마지막 낱말만 "저장" */
export const CONFIRM_SAVE_TEXT = CONFIRM_TEXT.replace(/공개합니다.$/, '저장합니다.');

/** 대괄호 글자 이유(줄마다 같다). 결과 목록에서는 제목 아래 한 번만 보인다(checkList). */
export const PLACEHOLDER_WHY = '대괄호 글자입니다. 채우지 않은 자리표시이면 확인된 내용으로 바꾸세요.';
/** 결과 목록에서 대괄호 줄 아래 한 번 붙이는 안내 */
export const PLACEHOLDER_NOTE = '채우지 않은 자리표시이면 확인된 내용으로 바꿔 주세요. 일부러 쓴 대괄호이면 그대로 둡니다.';

/** 공개를 막는 종류(금지 문구 · 개인정보 · 보이지 않는 글자). 대괄호 글자 · 명단의 가리지 않은 이름은 확인만 받는다. */
export function blocks(hit: CheckHit): boolean {
  return hit.kind !== 'placeholder' && hit.kind !== 'roster_name';
}

/** ok: 통과 · blocked: 막음 · confirm: 대괄호 글자만 걸림(한 번 더 누르면 공개) */
export type CheckVerdict = 'ok' | 'blocked' | 'confirm';

export function verdict(hits: CheckHit[]): CheckVerdict {
  if (hits.some(blocks)) return 'blocked';
  return hits.length ? 'confirm' : 'ok';
}

/**
 * 막히거나 확인을 받을 때 보일 문구(통과면 빈 글자).
 * action 'save': 공개 중인 줄을 고쳐 [저장]하는 길 — 확인 문구의 "그대로 공개합니다"를 "그대로 저장합니다"로.
 */
export function verdictText(hits: CheckHit[], action: 'publish' | 'save' = 'publish'): string {
  const v = verdict(hits);
  if (v === 'confirm' && hits.some((x) => x.kind === 'roster_name')) {
    return action === 'save' ? ROSTER_CONFIRM_TEXT.replace(/공개합니다.$/, '저장합니다.') : ROSTER_CONFIRM_TEXT;
  }
  return v === 'blocked' ? BLOCKED_TEXT : v === 'confirm' ? (action === 'save' ? CONFIRM_SAVE_TEXT : CONFIRM_TEXT) : '';
}

/**
 * "한 번 더 누르면 공개" 문지기. pass() 가 true 면 공개해도 된다.
 * 대괄호 글자만 걸렸을 때 첫 누름은 false(문장을 보여 줌), 같은 내용으로 다시 누르면 true.
 * 사이에 글을 고쳐 걸린 문장이 바뀌었으면 다시 확인 받는다. scope 는 같은 화면에서 줄을 구분할 때 쓴다.
 */
export function confirmGate(): { pass(hits: CheckHit[], scope?: string): boolean } {
  let last: string | null = null;
  return {
    pass(hits, scope = '') {
      const v = verdict(hits);
      if (v !== 'confirm') {
        last = null;
        return v === 'ok';
      }
      const key = `${scope}\n${hits.map(hitLine).join('\n')}`;
      if (last === key) return true;
      last = key;
      return false;
    },
  };
}

// 개인정보 모양(전화번호 · 이메일 · 주민번호)은 품질 채점과 같은 공용 모듈(src/lib/privacy-patterns.ts)에서 가져온다.
const PLACEHOLDER_RE = /\[[^[\]\n]{1,200}\](?!\()/g;
const IMAGE_REF_RE = /^\[이미지 \d+\]$/;

/** 전화번호 비교 값(032-123-4567). 센터 대표 전화를 허용 목록으로 만들 때도 쓴다. */
export function phoneKeys(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...text.matchAll(phonePattern())].map(phoneKey);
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
  for (const { label, text: raw } of fields) {
    if (!raw) continue;
    // 금지 문구 · 개인정보 모양 · 대괄호는 보이지 않는 글자(폭 없는 글자 등)를 지운 글자로 찾는다 — 010(U+200B)-1234-5678 이
    // 빠져나가지 않게(2026-12-07 재채점 N6, 지우는 규칙은 text-guard.ts stripHidden). 보이지 않는 글자 자체는 원래 글자로 본다.
    const text = stripHidden(raw);
    const add = (kind: CheckKind, index: number, len: string, match: string, why: string, from = text) =>
      hits.push({ kind, field: label, sentence: sentenceAt(from, index, len.length), match, why });

    for (const b of findBanned(text)) add('banned', b.index, b.match, b.match, shortWhy(b.why));

    // 주민번호를 먼저 지워 같은 숫자가 전화번호로 다시 잡히지 않게 한다.
    let rest = text;
    for (const m of text.matchAll(rrnPattern())) {
      add('privacy', m.index, m[0], `${m[0].slice(0, 8)}…`, '주민번호 모양입니다. 공개하는 글에 넣지 않습니다.');
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
    for (const m of rest.matchAll(emailPattern())) {
      add('privacy', m.index, m[0], m[0], '이메일 주소 모양입니다. 공개하는 글에 개인 연락처를 넣지 않습니다.');
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
    for (const m of rest.matchAll(phonePattern())) {
      if (allow.has(phoneKey(m))) continue;
      add('privacy', m.index, m[0], m[0], '전화번호 모양입니다. 센터 대표 전화 밖의 번호는 공개하지 않습니다.');
    }

    for (const x of hiddenTextHits(raw)) add('hidden', x.index, ' ', x.match, x.why, raw);

    for (const m of text.matchAll(PLACEHOLDER_RE)) {
      if (IMAGE_REF_RE.test(m[0])) continue;
      add('placeholder', m.index, m[0], m[0], PLACEHOLDER_WHY);
    }

    // 명단 블록(본문): 이름 칸이 가린 꼴이 아니면 확인을 받는다(줄 자리 — 묶음 제목 · 몇째 줄)
    if (label === '본문') {
      for (const b of parseBody(text).blocks) {
        if (b.t !== 'roster') continue;
        const title = inlineText(b.title);
        b.table.rows.forEach((row, j) => {
          const name = inlineText(row[0] ?? []).trim();
          if (isMaskedName(name)) return;
          hits.push({ kind: 'roster_name', field: label, sentence: `명단 "${title}" ${j + 1}째 줄`, match: name, why: ROSTER_NAME_WHY });
        });
      }
    }
  }
  return hits;
}

/**
 * 글(posts)에서 방문자에게 보이는 글자 칸: 제목 · 요약 · 본문 · 사진 설명 · 첨부 이름 + 틀 자료 안의 글자
 * (학급개설안내의 반 이름 · 한 줄 설명 · 과목 · 학년, 소식지의 일정 내용 · 공휴일 이름 · 납부 문구 · 소식 카드 · 카드 표,
 * src/lib/post-template.ts templateTexts).
 */
export function postCheckFields(p: {
  title?: unknown;
  summary?: unknown;
  body?: unknown;
  images?: readonly { alt?: string }[];
  attachments?: readonly { name?: string }[];
  template?: unknown;
  template_data?: unknown;
}): CheckField[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const template = isTemplateCode(p.template) ? p.template : null;
  return [
    { label: '제목', text: str(p.title) },
    { label: '요약', text: str(p.summary) },
    { label: '본문', text: str(p.body) },
    { label: '사진 설명', text: (p.images ?? []).map((i) => i.alt ?? '').filter(Boolean).join('\n') },
    { label: '첨부 이름', text: (p.attachments ?? []).map((f) => f.name ?? '').filter(Boolean).join('\n') },
    ...templateTexts({ template, template_data: p.template_data ?? null }),
  ];
}

/** 걸린 목록 한 줄: 칸 · "문장" · 걸린 글자 — 이유 */
export function hitLine(hit: CheckHit): string {
  return `${hit.field}: "${hit.sentence}" — ${hit.match} · ${hit.why}`;
}

/** 결과 목록의 명단 이름 줄: 묶음 · 몇째 줄 · 적힌 이름(이유는 제목 아래 한 번, ROSTER_NAME_NOTE) */
export function rosterNameLine(hit: CheckHit): string {
  return `${hit.sentence}: ${hit.match}`;
}

/** 결과 목록의 대괄호 줄: 칸 · 걸린 글자만(이유는 제목 아래 한 번, PLACEHOLDER_NOTE) */
export function placeholderLine(hit: CheckHit): string {
  // 물음 꼴 칸 이름("어떤 수업이었나요?")에는 쌍점을 붙이지 않는다
  return `${hit.field}${hit.field.endsWith('?') ? '' : ':'} ${hit.match}`;
}

/**
 * 검사 결과 목록(종류마다 통과 ✓ / 막힘 ! / 확인 ? + 걸린 문장). data-publish-check(ok · blocked · confirm) ·
 * data-check-kind · data-state(done · bad · warn) 로 시험한다.
 */
export function checkList(hits: CheckHit[], options: { roster?: RosterSummary | null } = {}): HTMLElement {
  const roster = options.roster ?? null;
  // 명단 요약 한 줄(명단 글일 때만, 맨 위): 가린 꼴이 아닌 이름 · 90점 미만이 있으면 노란 확인 표시
  const rosterItem = roster
    ? h(
        'li',
        { 'data-state': roster.unmasked || roster.below ? 'warn' : 'done', 'data-check-kind': 'roster-summary' },
        h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, roster.unmasked || roster.below ? '?' : '✓'),
        h('div', {}, h('p', { class: 'adm-progress__t', 'data-roster-summary': '' }, rosterSummaryLine(roster))),
      )
    : null;
  return h(
    'ul',
    { class: 'adm-progress', 'data-publish-check': verdict(hits) },
    rosterItem,
    (Object.keys(CHECK_LABEL) as CheckKind[]).map((kind) => {
      const mine = hits.filter((x) => x.kind === kind);
      if ((kind === 'hidden' || kind === 'roster_name') && !mine.length) return null; // 걸릴 때만 보인다
      const state = !mine.length ? 'done' : kind === 'placeholder' || kind === 'roster_name' ? 'warn' : 'bad';
      return h(
        'li',
        { 'data-state': state, 'data-check-kind': kind },
        h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, state === 'done' ? '✓' : state === 'warn' ? '?' : '!'),
        h(
          'div',
          {},
          h('p', { class: 'adm-progress__t' }, mine.length ? CHECK_LABEL[kind].bad(mine.length) : CHECK_LABEL[kind].ok),
          mine.length && kind === 'placeholder' ? h('p', { class: 'adm-help', 'data-check-note': '' }, PLACEHOLDER_NOTE) : null,
          mine.length && kind === 'roster_name' ? h('p', { class: 'adm-help', 'data-check-note': '' }, ROSTER_NAME_NOTE) : null,
          mine.length
            ? h('ul', { class: 'adm-check-hits' }, mine.map((x) => h('li', { 'data-check-hit': '' }, kind === 'placeholder' ? placeholderLine(x) : kind === 'roster_name' ? rosterNameLine(x) : hitLine(x))))
            : null,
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
