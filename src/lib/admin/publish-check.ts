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
 * 사람 이름으로 보이는 낱말(person_name — 최종 점검 2부 꼭 고칠 것 1): 글 만들기 AI 칸 · 자료로 만들기 메모와 같은 이름 찾기(./name-check.ts).
 *   글 화면(글 만들기 · 글쓰기 · 확인 대기)만 names 를 넘겨 돈다(nameHits — 검사 모듈을 늦게 받는다). 낱말마다 [이름입니다 · 고치러 가기] ·
 *   [이름이 아닙니다]. 이름이 남아 있거나 답하지 않은 낱말이 있으면 막는다(임시저장은 된다). "이름이 아닙니다" 답은 그 글에서 다시 묻지 않는다
 *   (NotNameStore — post_sources.score.name_check.not_names, 관리자만 읽는 표 · DB 변경 없음).
 * 학생 이름 추정(post-score F4)은 이름 후보를 어림으로 뽑는 규칙이라 공개를 막는 데는 쓰지 않는다.
 * 내신 우수자 명단(본문의 접는 명단 블록, post-body.ts roster):
 *   요약 한 줄(rosterSummary · checkList 의 roster 칸) — "명단 240명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명".
 *   원장님 규칙(2026-12-14): 내신 우수자는 "90점 이상자만", 이름은 "일부 가린 버전으로". 둘 다 금지 문구 · 개인정보와 같은 급으로 막는다
 *   (한 번 더 눌러도 막힘. 임시저장은 된다):
 *   - roster_name: 이름 칸이 가린 꼴(src/lib/roster-rules.ts — 서버 수신 함수와 같은 식)이 아님. 걸린 이름 글자는 문구 · 목록 · 기록에 적지 않는다
 *     (실명일 수 있음) — 어느 명단의 몇째 줄인지(where)만.
 *   - roster_score: 점수 칸("점수" 머리 칸)이 90점 미만이거나 0~100 숫자 꼴이 아님(빈 칸 · "90점" · "구십" — roster-rules.ts
 *     ROSTER_SCORE_MIN · scoreBelowMin · scoreNotNumber, 서버 수신 함수의 score_below_min · bad_score 와 같은 판정).
 *     문구에는 가린 이름 · 점수(이름이 가린 꼴이 아니면 줄 자리 · 점수). 숫자가 아닌 칸은 칸 글자를 옮겨 적지 않고 "점수 숫자 아님" · "점수 빈 칸"만.
 *     점수 칸이 없는 옛 3칸 명단은 세지 않는다.
 *   내신 우수자 글(분류 HONOR_CATEGORY)은 명단 블록 밖의 본문 표 · 줄도 같은 규칙으로 본다(honorHits — 관리자 점검 1219 X2):
 *   - 머리 칸이 "이름" · "성명" · "학생"인 표: 그 칸이 가린 꼴이 아니면 roster_name(막음). "점수" · "성적"이 든 머리 칸: roster_score(90점 미만 · 숫자 아님).
 *   - 표 첫 줄이 머리 칸 낱말(이름 · 학교 · 학년 · 점수 …)로만 되어 있지 않으면 첫 줄도 학생 줄로 본다(PR #266 채점 막는 문제 1). 그 표 · 나눔 줄 없는 | 줄은
 *     마지막 칸이 점수 꼴이면 그 칸을 점수로 본다.
 *   - 이름 머리 칸이 없는 표 줄 · 점수로 끝나는 줄("- 김민수 가짜중 수학 98")의 첫 낱말: 한글 2~4자이고 가린 꼴이 아니면 roster_name 으로 막는다
 *     (HONOR_FIRST_WHY — 묻지 않음: [이름이 아닙니다] 한 번으로 실명이 지나가거나 그 낱말이 post_sources 로 가지 않게, 권고 1). 과목 · 평균 같은 말(HONOR_NOT_NAME)은 빼고.
 *     그 줄의 점수가 90점 미만이면 roster_score.
 *   다른 분류의 글에는 걸지 않는다.
 *   글쓰기 화면 [확인 요청](screens/posts.ts)은 공개 검사를 모두 돌려 목록에 실제 결과를 그리고, 막는 것은 이름 줄(roster_name ·
 *   roster_score · person_name)만이다(docs/08 — 다른 검사는 [공개] 때 막는다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { findBanned } from '../content-rules.ts';
import { findBannedInBody } from '../exam-notes.ts';
import { conceptMode, isTemplateCode, templateTexts } from '../post-template.ts';
import { inlineText, isImageRef, parseBody } from '../post-body.ts';
import { ROSTER_SCORE_MIN, isMaskedName, rosterScoreColumn, scoreBelowMin, scoreNotNumber } from '../roster-rules.ts';
import { emailPattern, phoneKey, phonePattern, rrnPattern } from '../privacy-patterns.ts';
import { hiddenTextHits, stripHidden } from '../text-guard.ts';
import { formatEventAt, h } from './dom.ts';
import { CONSENT_LABEL } from '../posts.ts';
import { maskRosterName } from './editor/roster-input.ts';
import { knowable, nameKey, plainName } from './name-known.ts';

/**
 * 동의 체크 없이 확인 요청 · 공개 · 반영하려 할 때 글(관리자 점검 1220 나-3): "확인 요청 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요."
 * 예전 "확인 요청하려면 확인이 필요합니다: 본인·학부모 동의를 받았습니다."는 "확인"이 두 번 나오고 체크 칸 이름을 그대로 붙여 어색했다.
 */
export function consentNeededText(action: string): string {
  return `${action} 전에 [${CONSENT_LABEL.replace(/\.$/, '')}]에 체크해 주세요.`;
}

export type CheckKind = 'banned' | 'privacy' | 'hidden' | 'placeholder' | 'roster_name' | 'roster_score' | 'person_name' | 'past_event';

export interface CheckField {
  /** 칸 이름(예: 제목 · 본문) */
  label: string;
  text: string | null | undefined;
  /** 칸 종류: 'body' = 글 본문(소제목 줄이 있는 칸 — postCheckFields 가 붙인다). 보이는 이름(label)은 바뀔 수 있어 규칙은 이 표식으로 가른다 */
  kind?: 'body';
  /** 내신 우수자 글의 본문(postCheckFields 가 분류로 붙인다) — 명단 블록 밖의 표 · 줄에도 명단 규칙을 건다(honorHits · name-check.ts) */
  honor?: boolean;
}

export interface CheckHit {
  kind: CheckKind;
  field: string;
  /** 걸린 글자가 들어 있는 문장(길면 줄임) */
  sentence: string;
  /** 걸린 글자(주민번호는 앞부분만, 명단의 가리지 않은 이름은 빈 글자 — 실명일 수 있어 적지 않음) */
  match: string;
  why: string;
  /** 명단 줄 자리("중1 · 4명 2째 줄" — roster_name · roster_score) */
  where?: string;
}

export const CHECK_LABEL: Record<CheckKind, { ok: string; bad: (n: number) => string }> = {
  banned: { ok: '금지 문구 없음', bad: (n) => `금지 문구 ${n}건` },
  privacy: { ok: '전화번호 · 이메일 · 주민번호 없음', bad: (n) => `개인정보 모양 ${n}건` },
  hidden: { ok: '보이지 않는 글자 없음', bad: (n) => `보이지 않는 글자 ${n}건` },
  placeholder: { ok: '[자리표시] 없음', bad: (n) => `대괄호 글자 ${n}건 · 자리표시인지 확인` },
  roster_name: { ok: '명단 이름 모두 가린 꼴', bad: (n) => `명단에 가리지 않은 이름 ${n}건` },
  roster_score: { ok: `명단 점수 모두 ${ROSTER_SCORE_MIN}점 이상`, bad: (n) => `명단 점수 줄 ${n}개 고칠 것(${ROSTER_SCORE_MIN}점 미만 · 숫자 아님)` },
  person_name: { ok: '사람 이름으로 보이는 낱말 없음', bad: (n) => `사람 이름으로 보이는 낱말 ${n}건` },
  past_event: { ok: '일정 날짜가 아직 지나지 않음', bad: () => '일정 날짜가 이미 지남 · 날짜 확인' },
};

/** 명단 이름 줄 이유 · 목록 안내(고치는 법 — 동그라미 · 숫자 0 · 소문자 o 는 가린 꼴이 아님) */
export const ROSTER_NAME_WHY = '가린 이름 꼴이 아닙니다.';
export const ROSTER_NAME_FIX = '첫 글자와 끝 글자 말고는 모두 영문 대문자 O 로 바꿔 주세요(예: 김O현 · 이O · 남OO수).';
export const ROSTER_NAME_NOTE = `${ROSTER_NAME_FIX} 동그라미(○) · 숫자 0 · 소문자 o 는 가린 꼴로 보지 않습니다.`;
/** 내신 우수자 학생 줄 첫 낱말을 고치는 법(이름이면 가린 꼴, 이름이 아니면 옮기기 — 오류 줄 · 검사 목록에 그대로 보인다, PR #266 재채점 막는 문제 1) */
export const HONOR_FIRST_FIX = '학생 이름이면 가린 꼴(예: 김O현)로 고치고, 이름이 아니면 그 낱말을 줄 앞에서 옮기거나 문장으로 바꿔 주세요. 학교 이름이면 ○○중학교처럼 적어 주세요.';
/** 내신 우수자 글에서 학생 줄(점수로 끝나는 줄 · 이름 머리 칸 없는 표 줄)의 첫 낱말이 가린 꼴이 아닐 때(권고 1 — [이름이 아닙니다]로 지나가지 않게 막음) */
export const HONOR_FIRST_WHY = `내신 우수자 글에서 점수로 끝나는 줄 · 표 줄의 첫 낱말은 학생 이름으로 봅니다. ${HONOR_FIRST_FIX}`;
const isFirstHit = (x: CheckHit): boolean => x.kind === 'roster_name' && x.why === HONOR_FIRST_WHY;
const shownWhere = (rows: readonly CheckHit[]): string => `${rows.slice(0, 3).map((x) => x.where ?? x.sentence).join(', ')}${rows.length > 3 ? ` 외 ${rows.length - 3}줄` : ''}`;
/** 가린 꼴이 아닌 이름 줄(줄 자리만, 3줄까지). 학생 줄 첫 낱말(HONOR_FIRST_WHY)은 따로 한 문장 — 이름이 아닐 수 있으므로 "가리지 않은 이름"이라 하지 않는다 */
export function rosterNameText(hits: readonly CheckHit[]): string {
  const rows = hits.filter((x) => x.kind === 'roster_name' && !isFirstHit(x));
  const first = hits.filter(isFirstHit);
  return [
    rows.length ? `명단에 가리지 않은 이름이 ${rows.length}개 있습니다(${shownWhere(rows)}). ${ROSTER_NAME_FIX}` : '',
    first.length ? `학생 줄의 첫 낱말이 가린 이름 꼴이 아닙니다(${shownWhere(first)} 첫 낱말). ${HONOR_FIRST_FIX}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
/** 검사 목록의 명단 이름 줄 제목(학생 줄 첫 낱말만 걸렸으면 "가리지 않은 이름"이라 하지 않는다) */
export function rosterNameLabel(hits: readonly CheckHit[]): string {
  const first = hits.filter(isFirstHit).length;
  const rest = hits.filter((x) => x.kind === 'roster_name').length - first;
  return [rest ? CHECK_LABEL.roster_name.bad(rest) : '', first ? `학생 줄 첫 낱말 ${first}건 확인` : ''].filter(Boolean).join(' · ');
}
/** 명단 점수 줄 이유 */
export const ROSTER_SCORE_WHY = `내신 우수자 명단은 ${ROSTER_SCORE_MIN}점 이상만 싣습니다.`;
/** 점수 칸이 0~100 숫자 꼴이 아닌 줄의 이유 */
export const ROSTER_SCORE_BAD_WHY = '점수 칸에는 0~100 숫자만 적습니다(예: 95.5).';
const shownRows = (rows: readonly CheckHit[]): string => `${rows.slice(0, 3).map((x) => x.match).join(', ')}${rows.length > 3 ? ` 외 ${rows.length - 3}줄` : ''}`;
/** 명단 점수 줄만 막았을 때(어느 줄인지 — 가린 이름 · 점수, 3줄까지). 90점 미만 줄과 숫자가 아닌 줄은 따로 한 문장씩 */
export function rosterScoreText(hits: readonly CheckHit[]): string {
  const rows = hits.filter((x) => x.kind === 'roster_score');
  const bad = rows.filter((x) => x.why === ROSTER_SCORE_BAD_WHY);
  const below = rows.filter((x) => x.why !== ROSTER_SCORE_BAD_WHY);
  return [
    below.length ? `명단에 ${ROSTER_SCORE_MIN}점 미만 줄이 ${below.length}개 있습니다(${shownRows(below)}). 그 줄을 지우고 다시 눌러 주세요.` : '',
    bad.length ? `명단에 점수가 숫자가 아닌 줄이 ${bad.length}개 있습니다(${shownRows(bad)}). 점수 칸에는 0~100 숫자만 적어 주세요(예: 95.5).` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 본문의 명단 요약(명단 블록이 없으면 null) */
export interface RosterSummary {
  /** 명단 줄 수(사람 수) */
  people: number;
  /** 가린 꼴이 아닌 이름 수 */
  unmasked: number;
  /** 90점 미만 점수 수("점수" 머리 칸이 숫자 꼴일 때 — roster-rules.ts scoreBelowMin) */
  below: number;
  /** "점수" 머리 칸이 있는데 0~100 숫자 꼴이 아닌 점수 수(빈 칸 · "90점" · "구십" — roster-rules.ts scoreNotNumber) */
  badScore: number;
}

/** 요약에 고칠 것(가린 꼴 아닌 이름 · 90점 미만 · 숫자 아닌 점수)이 있는가 — 요약 줄 노란 표시 */
export const rosterNeedsFix = (s: RosterSummary | null): boolean => Boolean(s && (s.unmasked || s.below || s.badScore));

export { ROSTER_SCORE_MIN };

export function rosterSummary(body: string | null | undefined): RosterSummary | null {
  const rosters = parseBody(body ?? '').blocks.filter((b) => b.t === 'roster');
  if (!rosters.length) return null;
  let people = 0;
  let unmasked = 0;
  let below = 0;
  let badScore = 0;
  for (const b of rosters) {
    if (b.t !== 'roster') continue;
    const col = rosterScoreColumn(b.table.head.map((x) => inlineText(x)));
    for (const row of b.table.rows) {
      people += 1;
      if (!isMaskedName(inlineText(row[0] ?? []).trim())) unmasked += 1;
      if (col < 0) continue;
      const score = inlineText(row[col] ?? []);
      if (scoreNotNumber(score)) badScore += 1;
      else if (scoreBelowMin(score) !== null) below += 1;
    }
  }
  return { people, unmasked, below, badScore };
}

/** 요약 한 줄(쉬운 말) */
export function rosterSummaryLine(s: RosterSummary): string {
  return `명단 ${s.people}명 · 가린 이름 꼴 ${s.unmasked ? `안 맞음 ${s.unmasked}건` : '모두 맞음'} · ${ROSTER_SCORE_MIN}점 미만 ${s.below}명${s.badScore ? ` · 점수 숫자 아님 ${s.badScore}건` : ''}`;
}

export const BLOCKED_TEXT = '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.';
/** 사람 이름 줄만 막았을 때(다른 막는 검사는 통과) */
export const NAME_BLOCKED_TEXT = '사람 이름으로 보이는 낱말이 있어 공개하지 않았습니다. 자동 검사의 낱말마다 [이름입니다 · 고치러 가기]나 [이름이 아닙니다]를 누르세요.';
/**
 * 낱말에 모두 답한 뒤(다시 잰 hits 에 사람 이름 줄이 없음) 단추 위에 남은 "사람 이름으로 보이는 낱말이 있어 …하지 않았습니다" 줄을 지운다.
 * 다른 문구(다른 검사에 막힘 · 기록 실패 등)는 그대로 둔다. 지웠으면 true.
 */
export function clearNameBlocked(box: HTMLElement | null, hits: readonly CheckHit[]): boolean {
  if (!box || box.hidden || hits.some((x) => x.kind === 'person_name')) return false;
  if (!(box.textContent ?? '').startsWith(NAME_BLOCKED_TEXT.slice(0, NAME_BLOCKED_TEXT.indexOf('공개')))) return false;
  box.textContent = '';
  box.hidden = true;
  return true;
}
/** 사람 이름 줄 안내(제목 아래 한 번) */
export const NAME_NOTE = '이름이면 그 칸에서 지우거나 가린 뒤(예: 김O현) 다시 누르세요. 이름이 아니면 [이름이 아닙니다]를 누르세요. 이 글에서는 다시 묻지 않습니다.';
/** [이름입니다 · 고치러 가기]를 눌렀을 때 칸 아래에 보일 말 */
export const nameFixText = (word: string, where = ''): string =>
  where ? `"${word}" — ${where} 칸에 있는 낱말입니다. 사람 이름이면 그 칸에서 지우거나 가린 꼴(예: 김O현)로 바꾼 뒤 다시 누르세요.` : `"${word}" — 사람 이름이면 지우거나 가린 꼴(예: 김O현)로 바꾼 뒤 다시 누르세요.`;
export const NAME_TEXT = {
  yes: '이름입니다 · 고치러 가기',
  no: '이름이 아닙니다',
  answered: (words: string) => `이름이 아니라고 답한 낱말: ${words}`,
  undo: '답 바꾸기',
  loadFailed: '사람 이름 검사를 불러오지 못했습니다. 화면을 새로 고침한 뒤 다시 누르세요.',
  loadFailedTitle: '사람 이름 검사를 불러오지 못했습니다',
  saveFailed: (e: string) => `"이름이 아닙니다" 답을 저장하지 못했습니다. 이 화면에서는 다시 묻지 않지만, 다시 열면 또 묻습니다. ${e}`,
} as const;
export const CONFIRM_TEXT = '대괄호 글자가 있습니다. 채우지 않은 자리표시이면 고치세요. 일부러 쓴 대괄호이면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.';
/** 실제 동작이 저장인 길(공개 중인 줄을 고쳐 [저장]): 마지막 낱말만 "저장" */
export const CONFIRM_SAVE_TEXT = CONFIRM_TEXT.replace(/공개합니다.$/, '저장합니다.');

/** 대괄호 글자 이유(줄마다 같다). 결과 목록에서는 제목 아래 한 번만 보인다(checkList). */
export const PLACEHOLDER_WHY = '대괄호 글자입니다. 채우지 않은 자리표시이면 확인된 내용으로 바꾸세요.';
/** 결과 목록에서 대괄호 줄 아래 한 번 붙이는 안내 */
export const PLACEHOLDER_NOTE = '채우지 않은 자리표시이면 확인된 내용으로 바꿔 주세요. 일부러 쓴 대괄호이면 그대로 둡니다.';

/** 지난 일정 줄 이유 · 안내 */
export const PAST_WHY = '일정 날짜가 이미 지났습니다.';
export const PAST_TIME_WHY = '일정 시각이 이미 지났습니다.';
export const PAST_NOTE = '날짜 · 시각을 잘못 넣었으면 고쳐 주세요. 지난 일정이 맞으면 그대로 둡니다.';

/**
 * 일정이 지금보다 앞인가: 끝 시각(없으면 시작 시각)이 지났을 때만. 오늘(한국 날짜) 안에서 지났으면 'time', 지난 날이면 'day', 아직이면 null.
 * 일시 칸 아래 알림(./event-at-note.ts)과 공개할 때 묻기가 같이 쓴다.
 */
export function eventPast(start: string, end: string | null, now: number = Date.now()): 'day' | 'time' | null {
  const last = Math.max(Date.parse(start), Date.parse(end ?? '') || 0);
  if (Number.isNaN(last) || last >= now) return null;
  const day = (ms: number) => Math.floor((ms + 9 * 3_600_000) / 86_400_000);
  return day(last) === day(now) ? 'time' : 'day';
}

/**
 * 일정 날짜가 이미 지났는가(끝 시각, 없으면 시작 시각 — 설명회 목록의 "지난 일정" 꼬리표와 같은 판정). 연도를 잘못 고른 채 공개하는 실수를 잡는다.
 * 지난 행사를 일부러 남기는 글도 있어 막지 않고 확인만 받는다. before(공개 중인 일정)와 날짜 · 시각이 같으면 이미 확인한 것이라 다시 묻지 않는다.
 */
export function pastEventHits(ev: Readonly<Record<string, unknown>> | null | undefined, before: Readonly<Record<string, unknown>> | null = null, now: number = Date.now()): CheckHit[] {
  const ms = (v: unknown): number => (typeof v === 'string' && v ? Date.parse(v) : NaN);
  const at = ms(ev?.event_at);
  if (Number.isNaN(at)) return [];
  const past = eventPast(String(ev?.event_at), typeof ev?.ends_at === 'string' ? ev.ends_at : null, now);
  if (!past) return [];
  if (before && at === ms(before.event_at)) return [];
  const text = formatEventAt(String(ev?.event_at));
  return [{ kind: 'past_event', field: '일시', sentence: text, match: text, why: past === 'time' ? PAST_TIME_WHY : PAST_WHY }];
}

/** 공개를 막는 종류(금지 문구 · 개인정보 · 보이지 않는 글자 · 사람 이름 · 명단 이름 · 명단 점수). 대괄호 글자 · 지난 일정은 확인만 받는다. */
export function blocks(hit: CheckHit): boolean {
  return hit.kind !== 'placeholder' && hit.kind !== 'past_event';
}

/** 확인만 받는 줄의 문구(한 번 더 누르면 진행) */
function confirmText(hits: readonly CheckHit[]): string {
  const past = hits.find((x) => x.kind === 'past_event');
  if (!past) return CONFIRM_TEXT;
  const what = past.why === PAST_TIME_WHY ? '일정 시각이' : '일정 날짜가';
  if (hits.some((x) => x.kind === 'placeholder')) {
    return `${what} 이미 지났고(${past.sentence}) 대괄호 글자도 있습니다. 잘못 넣은 것이면 고치세요. 둘 다 맞으면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.`;
  }
  return `${what} 이미 지났습니다(${past.sentence}). ${past.why === PAST_TIME_WHY ? '시각을' : '연도 · 날짜를'} 잘못 넣었으면 고치세요. 지난 일정이 맞으면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.`;
}

/** ok: 통과 · blocked: 막음 · confirm: 대괄호 글자 · 지난 일정만 걸림(한 번 더 누르면 공개) */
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
  if (v === 'blocked' && hits.some((x) => x.kind === 'person_name' && !x.match)) return NAME_TEXT.loadFailed;
  if (v === 'blocked' && hits.filter(blocks).every((x) => x.kind === 'person_name')) {
    return action === 'save' ? NAME_BLOCKED_TEXT.replace('공개하지 않았습니다', '저장하지 않았습니다') : NAME_BLOCKED_TEXT;
  }
  // 명단 줄만 막았으면 어느 줄인지(이름 꼴 · 점수 — 둘 다면 두 문장)
  if (v === 'blocked' && hits.filter(blocks).every((x) => x.kind === 'roster_name' || x.kind === 'roster_score')) {
    return [hits.some((x) => x.kind === 'roster_name') ? rosterNameText(hits) : '', hits.some((x) => x.kind === 'roster_score') ? rosterScoreText(hits) : ''].filter(Boolean).join(' ');
  }
  return v === 'blocked' ? BLOCKED_TEXT : v === 'confirm' ? (action === 'save' ? confirmText(hits).replace(/공개합니다.$/, '저장합니다.') : confirmText(hits)) : '';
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
/**
 * 소제목 머리의 [참고](본문 [참고] 상자 표시 — 방문자 화면에서 [참고] 상자로 옮겨지고 대괄호 글자로 남지 않는다, post-concept.ts CONCEPT_HEAD).
 * 줄 처음부터 [참고] 앞까지가 정확히 "#" 1~3개 + 빈칸일 때만(post-body.ts HEADING). 줄 가운데 "앞글 ### [참고]"는 소제목이 아니다.
 */
const CONCEPT_HEAD_PREFIX_RE = /^#{1,3}[ \t]+$/;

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
  /**
   * 본문 소제목 머리 "## [참고]"를 대괄호 확인에서 뺀다. [참고]를 상자로 그리는 글(수업 살펴보기 — conceptPost)에서만 켠다.
   * 다른 글(공지 · 입시정보 · 센터 이모저모 …)은 방문자 화면에 "[참고]" 글자가 그대로 남으므로 걸린다.
   */
  allowConceptHeading?: boolean;
}

/** [참고] 상자를 그리는 글인가(post-template.ts conceptMode) — publishCheck allowConceptHeading 값 */
export function conceptPost(p: { type?: unknown; template?: unknown; category?: unknown }): boolean {
  return conceptMode({ type: p.type, template: p.template, category: typeof p.category === 'string' ? p.category : null } as Parameters<typeof conceptMode>[0]);
}

export function publishCheck(fields: CheckField[], options: CheckOptions = {}): CheckHit[] {
  const allow = new Set(options.allowPhones ?? []);
  const hits: CheckHit[] = [];
  for (const { label, text: raw, kind, honor } of fields) {
    if (!raw) continue;
    const conceptHeads = Boolean(options.allowConceptHeading) && kind === 'body';
    // 금지 문구 · 개인정보 모양 · 대괄호는 보이지 않는 글자(폭 없는 글자 등)를 지운 글자로 찾는다 — 010(U+200B)-1234-5678 이
    // 빠져나가지 않게(2026-12-07 재채점 N6, 지우는 규칙은 text-guard.ts stripHidden). 보이지 않는 글자 자체는 원래 글자로 본다.
    const text = stripHidden(raw);
    const add = (kind: CheckKind, index: number, len: string, match: string, why: string, from = text) =>
      hits.push({ kind, field: label, sentence: sentenceAt(from, index, len.length), match, why });

    // 문항 메모 안의 교재 단계 이름 한 낱말만 예외(exam-notes.ts — 빌드 결과 검사와 같은 함수)
    for (const b of (kind === 'body' || label === '본문' ? findBannedInBody : findBanned)(text)) add('banned', b.index, b.match, b.match, shortWhy(b.why));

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
      // 사진 자리(한 장 · 묶음 [이미지 1 2]) — 글 화면과 같은 규칙(post-body.ts isImageRef). [자리표시] · [이미지] 같은 꼴은 그대로 묻는다
      if (isImageRef(m[0])) continue;
      if (conceptHeads && m[0] === '[참고]' && CONCEPT_HEAD_PREFIX_RE.test(text.slice(text.lastIndexOf('\n', m.index - 1) + 1, m.index))) continue;
      add('placeholder', m.index, m[0], m[0], PLACEHOLDER_WHY);
    }

    // 명단 블록(본문): 가린 꼴이 아닌 이름 · 90점 미만 줄은 막는다(rosterHits)
    if (label === '본문') hits.push(...rosterHits([{ label, text: raw }]));
    // 내신 우수자 글: 명단 블록 밖의 표 · 줄도(honorHits)
    if (label === '본문' && honor) hits.push(...honorHits(label, raw));
  }
  return hits;
}

/**
 * 명단 줄 검사(막음) — 본문 칸만 본다. 이름 꼴 줄(roster_name, 이름 글자는 적지 않음)을 먼저, 그다음 점수 줄(roster_score — "점수" 머리 칸이
 * 90점 미만이거나 0~100 숫자 꼴이 아님 · roster-rules.ts. 점수 칸이 없는 옛 3칸 명단은 세지 않음). publishCheck 가 부르고, 공개 검사로 막지 않는 확인 요청 길(글쓰기 화면)도 따로 부른다.
 */
export function rosterHits(fields: readonly CheckField[]): CheckHit[] {
  const names: CheckHit[] = [];
  const scores: CheckHit[] = [];
  for (const { label, text } of fields) {
    if (label !== '본문' || !text) continue;
    for (const b of parseBody(stripHidden(text)).blocks) {
      if (b.t !== 'roster') continue;
      const col = rosterScoreColumn(b.table.head.map((x) => inlineText(x)));
      const title = inlineText(b.title);
      b.table.rows.forEach((row, j) => {
        const where = `${title} ${j + 1}째 줄`;
        const sentence = `명단 "${title}" ${j + 1}째 줄`;
        const name = inlineText(row[0] ?? []).trim();
        const masked = isMaskedName(name);
        if (!masked) names.push({ kind: 'roster_name', field: label, sentence, match: '', why: ROSTER_NAME_WHY, where });
        if (col < 0) return;
        const score = inlineText(row[col] ?? []).trim();
        const who = masked ? name : where;
        // 숫자가 아닌 칸은 칸 글자를 옮겨 적지 않는다(이름 칸과 자리가 어긋난 표일 수 있음)
        if (scoreNotNumber(score)) scores.push({ kind: 'roster_score', field: label, sentence, match: `${who} ${score ? '점수 숫자 아님' : '점수 빈 칸'}`, why: ROSTER_SCORE_BAD_WHY, where });
        else if (scoreBelowMin(score) !== null) scores.push({ kind: 'roster_score', field: label, sentence, match: `${who} ${score}점`, why: ROSTER_SCORE_WHY, where });
      });
    }
  }
  return [...names, ...scores];
}

/** 내신 우수자 분류(posts.ts CONSENT_CATEGORIES · DB posts_consent_check 와 같은 이름) */
export const HONOR_CATEGORY = '내신 우수자';
/** 표 머리 칸이 이름 칸인가("이름" · "성명" · "성함" · "학생" · "학생 이름" · "학생명") */
const NAME_HEAD_RE = /^(?:학생\s*)?(?:이름|성명|성함)$|^학생명?$/;
/** 이름으로 볼 낱말: 한글만 2~4자 */
export const HONOR_WORD_RE = /^[가-힣]{2,4}$/;
/** 점수 머리 칸(붙여넣기 editor/roster-input.ts 와 같은 말 — "점수" · "성적". "등급"은 점수로 보지 않음) */
const SCORE_HEAD_RE = /점수|성적/;
/** 머리 칸 낱말(이 낱말로만 된 표 첫 줄은 머리 줄 — 아니면 첫 줄도 학생 줄로 본다, PR #266 채점 막는 문제 1) */
const HEAD_WORD_RE = /^(?:학생\s*)?(?:이름|성명|성함)$|^학생명?$|^(?:학교|학교명|학년|반|학급|순번|연번|과목|점수|성적|등급|순위|번호|비고|구분|과정|시험|내신|학기|합계|평균|총점|인원|명|No\.?|#)$/i;
/** 표 첫 머리 칸이 이 말이면 첫 칸은 이름 칸이 아니다 */
const FIRST_NOT_NAME_HEAD_RE = /^(?:학교|학교명|학년|반|학급|과목|점수|성적|등급|순위|번호|순번|연번|시험|학기|과정|인원|합계|평균|총점)$/;
/** 첫 낱말이 이 말이면 학생 이름으로 보지 않는다(점수로 끝나는 줄 "수학 평균 95점" · "평균 95점" 등) */
/** 최상급 낱말로 시작하는가(저장소 금지 문구 규칙 — 글자를 코드에 적지 않고 글자 번호로 본다. 묶음 도구가 글자를 합쳐 넣지 않게) */
const topStart = (w: string): boolean => w.charCodeAt(0) === 0xcd5c && w.charCodeAt(1) === 0xace0;
/**
 * 묶음 낱말(관리자 고침 3차 1 · 5차): 점수로 끝나는 줄에 이 말이 있으면 여러 학생을 묶어 말하는 설명 문장으로 보아 학생 줄에서 뺀다
 * (평균 · 최상급 낱말(topStart) · 최저 · 합계 · 총 · 총점 · 전체 · n명 · 이상 · 이하 · 비율 · %). main(c32b1d2)과 다른 곳은 이것 하나 —
 * 묶음 낱말이 없는 줄은 main 과 판정이 같다(honor-main-same.test.ts 가 고정). 첫 낱말이 가린 이름 · 성 + 이름 꼴이면 빼지 않는다(main 처럼 막음).
 */
const HONOR_GROUP_WORD_RE = /^(?:평균|최저|합계|총|총점|전체|이상|이하|비율|\d+명)|%/;
/** 성(한 글자 · 두 글자) — ai-guard.ts SURNAMES_1 · SURNAMES_2 와 같은 목록(공개 검사 묶음을 가볍게 두려고 옮겨 둠) */
const SURNAME_2 = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문'];
const SURNAME_1 = new Set(
  (
    '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 진 지 엄 채 원 천 방 공 ' +
    '현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 경 봉 사 부 가 피 감 태 계 빈 견 묵 범 좌 팽 승 간 복 탄'
  ).split(' '),
);
/** 사람 성 + 이름 꼴(한글 2~4자, 성으로 시작) — 이 꼴로 시작하는 줄은 설명 낱말이 들어 있어도 학생 줄로 본다 */
const surnameWord = (w: string): boolean => HONOR_WORD_RE.test(w) && (SURNAME_2.some((x) => w.startsWith(x)) || SURNAME_1.has(w[0]));
/** 성으로 시작하지만 사람 이름이 아닌 설명 첫 낱말(우리 · 이번 · 전체 · 지난 …) — 묶음 설명 문장("우리 센터 평균 93점" · "전체 평균 93점")을 이름으로 보지 않게 */
const LEAD_NOT_NAME = new Set(['우리', '이번', '이번에', '이전', '전체', '지난', '지난해', '지난번', '저희', '금년', '작년', '올해', '학교', '학원', '센터', '본원', '반', '학급']);
/** 점수로 끝나는 줄이 묶음 설명 문장인가(학생 줄이 아님): 묶음 낱말이 있고, 첫 낱말이 가린 이름 · 성 + 이름 꼴(설명 첫 낱말 빼고)이 아니면 */
const groupLine = (words: readonly string[]): boolean => {
  const first = words[0] ?? '';
  if (isMaskedName(first) || (surnameWord(first) && !LEAD_NOT_NAME.has(first) && !(first.length === 2 && topStart(first)))) return false;
  return words.some((w) => HONOR_GROUP_WORD_RE.test(w) || topStart(w));
};
const HONOR_NOT_NAME = new Set(['수학', '과학', '국어', '영어', '사회', '역사', '물리', '화학', '생물', '지구과학', '평균', '합계', '총점', '전체', '이름', '성명', '학생', '학교', '학년', '과목', '점수', '성적', '등급', '순위', '구분', '비고']);
/** 머리 줄이 없는 표 줄의 점수: 마지막 칸이 점수 꼴(98 · 95.5 · 98점)이면 */
const CELL_SCORE_RE = /^(\d{1,3}(?:\.\d{1,2})?)\s*점?$/;
/** 표 나눔 줄(| --- | :---: |) */
const TABLE_SEP_RE = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
/**
 * 학생 줄 첫 낱말을 학교 이름으로 보는 꼴: "…학교 · …여중 · …여고"로 끝나거나, 초 · 중 · 고로 끝나는 4글자 이상(가짜중학교 · 신송여중 · 가짜초등학교 · 송도신도중).
 * 세 글자(가짜중 · 김현중 · 최성고)는 이름일 수 있어 학교로 보지 않는다(학생 줄 첫 낱말 검사 그대로 — 막히면 "○○중학교처럼" 안내).
 */
const SCHOOL_FIRST_RE = /^(?:[가-힣]+(?:학교|여중|여고)|[가-힣]{3,}[초중고])$/;
/** 같은 줄 뒤쪽의 학교 이름 꼴 낱말(신송중 · A중 · 가짜중학교) — 있으면 첫 낱말은 학교가 아니라 이름으로 본다("남궁현중 신송중 2 95") */
const SCHOOL_ANY_RE = /^[가-힣A-Za-z]+(?:초|중|고|학교)$/;
/** 첫 낱말이 학교 이름이라 학생 줄 첫 낱말 검사(이름 · 줄 끝 점수)에서 빼는가 */
const schoolFirst = (words: readonly string[]): boolean => SCHOOL_FIRST_RE.test(words[0] ?? '') && !words.slice(1).some((w) => SCHOOL_ANY_RE.test(w));

const splitCells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isHeadRow = (cells: readonly string[]): boolean => cells.some(Boolean) && cells.every((c) => !c || HEAD_WORD_RE.test(c) || SCORE_HEAD_RE.test(c) || NAME_HEAD_RE.test(c));
/** 머리 줄 없이 학생 줄만 쓴 줄(표 첫 줄 · 나눔 줄 없는 | 줄)의 점수: 마지막 칸이 점수 꼴이면 그 칸 */
const tailScore = (cells: readonly string[]): string | null => {
  const last = [...cells].reverse().find(Boolean) ?? '';
  const m = CELL_SCORE_RE.exec(last);
  return m ? last : null;
};
/** 점수로 끝나는 줄의 점수(98 · 95.5 · 98점) */
const LINE_SCORE_RE = /(?:^|\s)(\d{1,3}(?:\.\d{1,2})?)\s*점?\s*$/;
const LIST_MARK_RE = /^\s*(?:[-*•·]|\d{1,3}[.)])\s+/;

/** 내신 우수자 본문의 명단 같은 줄(명단 블록 밖) — 표 줄 · 점수로 끝나는 줄 */
export interface HonorRow {
  /** 줄 자리("본문 1번째 표 2째 줄" · "본문 5째 줄") */
  where: string;
  /** 줄 글자(표는 칸을 " · "로 이음) */
  sentence: string;
  /** 이름 칸(머리 칸이 이름인 표) 또는 첫 칸 · 첫 낱말 */
  name: string;
  /** 머리 칸이 이름이라 이름 칸임이 확실한가 */
  named: boolean;
  /** 점수 글자(점수 머리 칸 · 줄 끝 점수). 없으면 null */
  score: string | null;
  /** 첫 낱말 · 첫 칸이 학교 이름 꼴(schoolFirst)이라 이름으로 보지 않는가 */
  school?: boolean;
  /** 표 밖 줄(점수로 끝나는 줄 · 나눔 줄 없는 | 줄)의 줄 번호(0부터). 본문 표 줄에는 없다 */
  line?: number;
  /** 표 줄 · 나눔 줄 없는 | 줄의 칸(보관본 가리기가 쓴다 — 판정에는 쓰지 않음) */
  cells?: string[];
}

/** 내신 우수자 본문에서 명단 블록 밖의 표 줄 · 점수로 끝나는 줄. 이름 꼴 · 점수 판정은 부르는 쪽이 한다 */
export function honorRows(text: string): HonorRow[] {
  const clean = stripHidden(text);
  const out: HonorRow[] = [];
  let t = 0;
  for (const b of parseBody(clean).blocks) {
    if (b.t !== 'table') continue;
    t += 1;
    const head = b.head.map((x) => inlineText(x).trim());
    // 첫 줄이 머리 칸 낱말로만 되어 있지 않으면 학생 줄이다(본문 문법은 표 첫 줄을 늘 머리 줄로 그리지만, 학생을 적었을 수 있다)
    const headIsRow = !isHeadRow(head);
    const nameCol = headIsRow ? -1 : head.findIndex((x) => NAME_HEAD_RE.test(x));
    const scoreCol = headIsRow ? -1 : head.findIndex((x) => SCORE_HEAD_RE.test(x));
    // 첫 머리 칸이 이름이 아닌 것이 분명한 말(학교 · 학년 · 과목 …)이면 첫 칸을 이름으로 보지 않는다("구분" 처럼 무엇이든 올 수 있는 말은 이름으로 본다)
    const firstNotName = !headIsRow && nameCol < 0 && FIRST_NOT_NAME_HEAD_RE.test(head[0] ?? '');
    const rows = [...(headIsRow ? [head] : []), ...b.rows.map((row) => row.map((c) => inlineText(c).trim()))];
    rows.forEach((cells, j) => {
      out.push({
        where: `본문 ${t}번째 표 ${j + 1}째 줄`,
        sentence: cells.join(' · '),
        name: firstNotName ? '' : (cells[nameCol >= 0 ? nameCol : 0] ?? ''),
        named: nameCol >= 0,
        school: nameCol < 0 && schoolFirst(cells),
        score: scoreCol >= 0 ? (cells[scoreCol] ?? '') : headIsRow ? tailScore(cells) : null,
        cells,
      });
    });
  }
  // 나눔 줄 없는 | 줄(표가 아니라 글자로 보임): 칸으로 나눠 머리 줄 없는 표 줄과 같이 본다. 나눔 줄이 있는 묶음은 위 표(또는 명단 블록)가 본다
  const lines = clean.split('\n');
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim().startsWith('|')) {
      i += 1;
      continue;
    }
    let k = i;
    while (k < lines.length && lines[k].trim().startsWith('|')) k += 1;
    const run = lines.slice(i, k);
    if (!run.some((l) => TABLE_SEP_RE.test(l.trim()))) {
      run.forEach((l, n) => {
        const cells = splitCells(l);
        if (isHeadRow(cells)) return;
        out.push({ where: `본문 ${i + n + 1}째 줄`, sentence: cells.join(' · '), name: cells[0] ?? '', named: false, score: tailScore(cells), school: schoolFirst(cells), line: i + n, cells });
      });
    }
    i = k;
  }
  lines.forEach((line, i) => {
    const s = line.trim();
    if (!s || s.startsWith('|') || s.startsWith(':::') || s.startsWith('#')) return;
    const m = LINE_SCORE_RE.exec(s);
    if (!m) return;
    const words = s.replace(LIST_MARK_RE, '').split(/[\s,·/]+/);
    const first = words[0] ?? '';
    // 학교 이름으로 시작하는 줄("가짜중학교 수학 평균 82점")은 학생 줄이 아니다(이름 · 점수 모두 보지 않음). 세 글자 "…중"이나 뒤에 학교가 또 있으면 학생 줄
    // 묶음 설명 문장("올해 수학 평균 96점" · "총 12명이 90점 이상")도 학생 줄이 아니다(관리자 고침 5차 — main 과 다른 유일한 곳). 앞 낱말("올해 김민수 95점")은 main 처럼 첫 낱말 검사로 막는다
    if (!(isMaskedName(first) || HONOR_WORD_RE.test(first)) || schoolFirst(words) || groupLine(words)) return;
    out.push({ where: `본문 ${i + 1}째 줄`, sentence: s, name: first, named: false, score: m[1], line: i });
  });
  return out;
}

/** 보관본 가리기 결과: 바꾼 본문 · 가린 곳 수 · 가린 줄 번호(1부터) */
export interface HonorKeep {
  body: string;
  masked: number;
  lines: number[];
}

/**
 * 보관본 가리기에서 이름으로 보지 않는 첫 낱말(채점 271 권고 1): 성 글자로 시작하는 설명 낱말(LEAD_NOT_NAME) · 시기 · 과정 낱말 ·
 * 두 글자 최상급 낱말 · 학교 이름 꼴(…초 · …중 · …고 · …학교, 같은 줄 뒤쪽에 학교 이름이 또 있으면 이름으로 봄 — "김현중 신송중 2 85").
 * 공개 판정(honorHits)에는 쓰지 않는다 — 보관본에서 어느 낱말을 가릴지만 정한다.
 */
const KEEP_LEAD = new Set(['올', '초등부', '중등부', '고등부', '초등', '중등', '고등', '학기', '중간고사', '기말고사', '중간', '기말']);
const keepNotName = (w: string, rest: readonly string[]): boolean =>
  LEAD_NOT_NAME.has(w) || KEEP_LEAD.has(w) || HONOR_NOT_NAME.has(w) || (w.length === 2 && topStart(w)) || (SCHOOL_ANY_RE.test(w) && !rest.some((x) => SCHOOL_ANY_RE.test(x)));
/**
 * 막힌 줄에서 보관본에 가릴 낱말: 첫 낱말이 이름 꼴이면 첫 낱말, 아니면("올해 김민수 95점" · "송도중 수학 95점") 그 줄의 성 + 이름 꼴 낱말
 * (가린 꼴 · 설명 낱말 · 학교 이름 꼴 빼고). 없으면 빈 목록(그 줄은 바꾸지 않는다).
 */
function keepTargets(words: readonly string[]): string[] {
  const parts = words.map((w) => w.trim()).filter(Boolean);
  const first = parts[0] ?? '';
  if (!keepNotName(first, parts.slice(1))) return [first];
  return [...new Set(parts.slice(1).filter((w, k, all) => surnameWord(w) && !isMaskedName(w) && !keepNotName(w, all.slice(k + 1))))];
}

/**
 * 보관본에 넣을 본문(관리자 고침 3차 3 · 4차 가 · 채점 271 권고 1): 검사에 걸린 그 이름 자리만 가린 꼴(김O수)로 바꾼다 — rosterHits · honorHits 와 같은 판정.
 *   - 표 줄(| 로 시작 — 명단 블록 · 본문 표 · 나눔 줄 없는 | 줄): 걸린 이름과 글자가 같은 칸만
 *   - 점수로 끝나는 학생 줄: 그 줄의 첫 낱말 자리만
 *   - 이름 머리 칸 없는 막힌 줄의 첫 낱말 · 첫 칸이 이름 꼴이 아니면(keepTargets — "올해 김민수 95점"): 첫 낱말 대신 그 줄의 성 + 이름 꼴 낱말 · 칸
 * 학교 · 반 이름이나 다른 낱말 속 같은 글자(송도중학교 · "김민수 학생이 1등입니다" 같은 문장)는 바꾸지 않는다.
 */
export function honorKeepBody(text: string): HonorKeep {
  const lines = text.split('\n');
  const ok = (raw: string) => {
    const n = raw.trim();
    return n.length >= 2 && n.length <= 20 && /[가-힣A-Za-z]/.test(n) && !isMaskedName(n);
  };
  const cellNames = new Set<string>();
  const lineNames = new Map<number, string[]>();
  for (const bl of parseBody(stripHidden(text)).blocks) if (bl.t === 'roster') for (const row of bl.table.rows) {
    const n = inlineText(row[0] ?? []).trim();
    if (ok(n)) cellNames.add(n);
  }
  for (const r of honorRows(text)) {
    if (isMaskedName(r.name)) continue;
    const hit = r.named ? ok(r.name) : HONOR_WORD_RE.test(r.name) && !HONOR_NOT_NAME.has(r.name) && !r.school;
    if (!hit) continue;
    const isLine = r.line !== undefined && !(lines[r.line] ?? '').trim().startsWith('|');
    if (r.named) {
      cellNames.add(r.name.trim());
      continue;
    }
    const words = isLine ? stripHidden(lines[r.line as number]).trim().replace(LIST_MARK_RE, '').split(/[\s,·/]+/) : (r.cells ?? [r.name]);
    const targets = keepTargets(words);
    if (isLine) {
      if (targets.length) lineNames.set(r.line as number, targets);
    } else for (const w of targets) cellNames.add(w);
  }
  const at = new Set<number>();
  let masked = 0;
  const out = lines.map((line, i) => {
    const names = lineNames.get(i);
    if (names) {
      // 낱말 자리: 앞뒤가 줄 끝 · 빈칸 · 쉼표 · 가운뎃점 · 빗금인 첫 자리. 숨은 글자가 끼어 있으면 숨은 글자를 지운 줄에서 찾는다
      let src = line;
      let n = 0;
      for (const name of names) {
        const re = new RegExp(`(^|[\\s,·/]|^\\s*(?:[-*•·]|\\d{1,3}[.)])\\s+)${name}(?=$|[\\s,·/])`);
        if (!re.test(src)) src = stripHidden(src);
        if (!re.test(src)) continue;
        src = src.replace(re, (_m, p: string) => p + (maskRosterName(name) || 'O'));
        n += 1;
      }
      if (!n) return line;
      masked += n;
      at.add(i + 1);
      return src;
    }
    if (!cellNames.size || !line.trim().startsWith('|')) return line;
    let n = 0;
    const parts = line.split(/(?<!\\)\|/).map((part) => {
      const plain = stripHidden(part.replace(/\*\*/g, '')).trim();
      if (!cellNames.has(plain)) return part;
      n += 1;
      const mask = maskRosterName(plain) || 'O';
      return part.includes(plain) ? part.replace(plain, mask) : ` ${mask} `;
    });
    if (!n) return line;
    masked += n;
    at.add(i + 1);
    return parts.join('|');
  });
  return { body: out.join('\n'), masked, lines: [...at] };
}

/** 이름 때문에 막는 줄인가: 이름 머리 칸의 가리지 않은 이름 · 이름 머리 칸이 없는 학생 줄의 첫 낱말 */
const honorNamed = (r: HonorRow): boolean => r.named && !isMaskedName(r.name);
const honorFirst = (r: HonorRow): boolean => !r.named && !isMaskedName(r.name) && HONOR_WORD_RE.test(r.name) && !HONOR_NOT_NAME.has(r.name) && !r.school;
/** honorHits 가 이름으로 이미 막은 줄의 글자 — 이름 물음(name-check.ts)이 같은 줄의 낱말을 다시 적지 않게 */
export const honorBlockedRows = (text: string): string[] => honorRows(text).filter((r) => honorNamed(r) || honorFirst(r)).map((r) => r.sentence);

/**
 * 내신 우수자 본문의 명단 블록 밖 표 · 줄 검사(막음): 이름 머리 칸의 가리지 않은 이름(roster_name — 이름 글자는 적지 않음) ·
 * 90점 미만 · 숫자가 아닌 점수(roster_score). 이름 머리 칸이 없는 줄의 이름 같은 낱말은 name-check.ts 가 묻는다.
 */
export function honorHits(label: string, text: string): CheckHit[] {
  const names: CheckHit[] = [];
  const scores: CheckHit[] = [];
  for (const r of honorRows(text)) {
    const masked = isMaskedName(r.name);
    if (honorNamed(r)) names.push({ kind: 'roster_name', field: label, sentence: r.where, match: '', why: ROSTER_NAME_WHY, where: r.where });
    // 이름 머리 칸이 없는 학생 줄: 첫 낱말이 이름 같은 한글(2~4자)인데 가린 꼴이 아니면 막는다(묻지 않음 — [이름이 아닙니다] 한 번으로 실명이 지나가지 않게, 권고 1)
    else if (honorFirst(r)) names.push({ kind: 'roster_name', field: label, sentence: r.where, match: '', why: HONOR_FIRST_WHY, where: r.where });
    if (r.score === null) continue;
    const who = masked ? r.name : r.where;
    if (scoreNotNumber(r.score)) scores.push({ kind: 'roster_score', field: label, sentence: r.where, match: `${who} ${r.score ? '점수 숫자 아님' : '점수 빈 칸'}`, why: ROSTER_SCORE_BAD_WHY, where: r.where });
    else if (scoreBelowMin(r.score) !== null) scores.push({ kind: 'roster_score', field: label, sentence: r.where, match: `${who} ${r.score}점`, why: ROSTER_SCORE_WHY, where: r.where });
  }
  return [...names, ...scores];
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
  category?: unknown;
}): CheckField[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const template = isTemplateCode(p.template) ? p.template : null;
  return [
    { label: '제목', text: str(p.title) },
    { label: '요약', text: str(p.summary) },
    { label: '본문', text: str(p.body), kind: 'body', ...(p.category === HONOR_CATEGORY ? { honor: true } : {}) },
    { label: '사진 설명', text: (p.images ?? []).map((i) => i.alt ?? '').filter(Boolean).join('\n') },
    { label: '첨부 이름', text: (p.attachments ?? []).map((f) => f.name ?? '').filter(Boolean).join('\n') },
    ...templateTexts({ template, template_data: p.template_data ?? null }),
  ];
}

/** 걸린 목록 한 줄: 칸 · "문장" · 걸린 글자 — 이유 */
export function hitLine(hit: CheckHit): string {
  if (hit.kind === 'past_event') return `${hit.field}: ${hit.sentence} — ${hit.why}`;
  return `${hit.field}: "${hit.sentence}" — ${hit.match} · ${hit.why}`;
}

/**
 * 결과 목록의 명단 줄: 묶음 · 몇째 줄(이름 꼴 줄은 이름 글자 없이 — 이유는 제목 아래 한 번, ROSTER_NAME_NOTE), 점수 줄은 가린 이름 · 점수.
 * 이름이 가린 꼴이 아닌 점수 줄은 match 가 줄 자리로 시작하므로 앞 자리를 떼어 두 번 적지 않는다(명단 "중1 · 4명" 4째 줄: 85점).
 */
export function rosterNameLine(hit: CheckHit): string {
  if (isFirstHit(hit)) return `${hit.sentence} 첫 낱말`;
  if (!hit.match) return hit.sentence;
  const rest = hit.where && hit.match.startsWith(`${hit.where} `) ? hit.match.slice(hit.where.length + 1) : hit.match;
  return `${hit.sentence}: ${rest}`;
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
export function checkList(hits: CheckHit[], options: { roster?: RosterSummary | null; names?: NameUi | null; namesNone?: boolean } = {}): HTMLElement {
  const roster = options.roster ?? null;
  const names = options.names ?? null;
  // 명단 요약 한 줄(명단 글일 때만, 맨 위): 가린 꼴이 아닌 이름 · 90점 미만 · 숫자 아닌 점수가 있으면 노란 확인 표시
  const rosterItem = roster
    ? h(
        'li',
        { 'data-state': rosterNeedsFix(roster) ? 'warn' : 'done', 'data-check-kind': 'roster-summary' },
        h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, rosterNeedsFix(roster) ? '?' : '✓'),
        h('div', {}, h('p', { class: 'adm-progress__t', 'data-roster-summary': '' }, rosterSummaryLine(roster))),
      )
    : null;
  return h(
    'ul',
    { class: 'adm-progress', 'data-publish-check': verdict(hits) },
    rosterItem,
    (Object.keys(CHECK_LABEL) as CheckKind[]).map((kind) => {
      const mine = hits.filter((x) => x.kind === kind);
      if ((kind === 'hidden' || kind === 'roster_name' || kind === 'roster_score' || kind === 'past_event') && !mine.length) return null; // 걸릴 때만 보인다
      // 사람 이름 줄은 걸렸거나 "이름이 아닙니다"로 답한 낱말이 있을 때 보인다(숨은 글자 · 명단 이름 줄과 같게).
      // namesNone(확인 대기 — 이름 검사를 돈 글)이면 걸린 것이 없어도 "사람 이름으로 보이는 낱말 없음" ✓ 한 줄(검사를 돌았는지 보이게)
      if (kind === 'person_name') return mine.length || names?.answered().length || options.namesNone ? nameItem(mine, names) : null;
      const state = !mine.length ? 'done' : kind === 'placeholder' || kind === 'past_event' ? 'warn' : 'bad';
      return h(
        'li',
        { 'data-state': state, 'data-check-kind': kind },
        h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, state === 'done' ? '✓' : state === 'warn' ? '?' : '!'),
        h(
          'div',
          {},
          h('p', { class: 'adm-progress__t' }, !mine.length ? CHECK_LABEL[kind].ok : kind === 'roster_name' ? rosterNameLabel(mine) : CHECK_LABEL[kind].bad(mine.length)),
          mine.length && kind === 'placeholder' ? h('p', { class: 'adm-help', 'data-check-note': '' }, PLACEHOLDER_NOTE) : null,
          mine.length && kind === 'past_event' ? h('p', { class: 'adm-help', 'data-check-note': 'past-event' }, PAST_NOTE) : null,
          mine.some((x) => kind === 'roster_name' && !isFirstHit(x)) ? h('p', { class: 'adm-help', 'data-check-note': '' }, ROSTER_NAME_NOTE) : null,
          mine.some(isFirstHit) ? h('p', { class: 'adm-help', 'data-check-note': 'honor-first' }, HONOR_FIRST_FIX) : null,
          mine.length
            ? h('ul', { class: 'adm-check-hits' }, mine.map((x) => h('li', { 'data-check-hit': '' }, kind === 'placeholder' ? placeholderLine(x) : kind === 'past_event' ? `${x.field}: ${x.sentence}` : kind === 'roster_name' || kind === 'roster_score' ? rosterNameLine(x) : hitLine(x))))
            : null,
        ),
      );
    }),
  );
}

/**
 * 사람 이름 줄(data-check-kind person_name): 낱말마다 "낱말" — 칸 · 문장(낱말에 표시) · [이름입니다 · 고치러 가기] [이름이 아닙니다].
 * 모양은 AI 칸 이름 물음 상자(../ai-ask.ts)와 같은 클래스(adm-ask__*). 단추는 names(NameUi)를 넘긴 화면에서만 보인다.
 * "이름이 아닙니다"로 답한 낱말은 아래에 한 줄씩 [답 바꾸기]와 함께 보인다(잘못 누른 답을 되돌리게).
 */
function nameItem(mine: CheckHit[], names: NameUi | null): HTMLElement {
  const answered = names?.answered() ?? [];
  const btn = (label: string, action: string, key: string, onclick: () => void, primary = false) =>
    h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, 'data-action': action, 'aria-describedby': `adm-name-${key}`, onclick }, label);
  const row = (x: CheckHit) => {
    if (!x.match) return h('li', { class: 'adm-ask__item', 'data-check-hit': '', 'data-name-failed': '' }, h('p', { class: 'adm-ask__word' }, x.why));
    const m = x.sentence ? nameIn(x.sentence, x.match) : null;
    return h(
      'li',
      { class: 'adm-ask__item', 'data-check-hit': '', 'data-name-hit': x.match },
      h(
        'div',
        { id: `adm-name-${x.match}` },
        h('p', { class: 'adm-ask__word' }, h('strong', {}, `"${x.match}"`), ` — ${x.field}`),
        x.sentence ? h('p', { class: 'adm-ask__ctx' }, m ? [x.sentence.slice(0, m.index), h('mark', {}, m.text), x.sentence.slice(m.index + m.text.length)] : x.sentence) : null,
      ),
      names
        ? h(
            'div',
            { class: 'adm-ask__btns' },
            btn(NAME_TEXT.yes, 'name-yes', x.match, () => names.onFix(x), true),
            btn(NAME_TEXT.no, 'name-no', x.match, () => names.onNo(x.match)),
          )
        : null,
    );
  };
  const state = mine.length ? 'bad' : 'done';
  return h(
    'li',
    { 'data-state': state, 'data-check-kind': 'person_name' },
    h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, state === 'done' ? '✓' : '!'),
    h(
      'div',
      {},
      h('p', { class: 'adm-progress__t' }, nameTitle(mine)),
      mine.some((x) => x.match) ? h('p', { class: 'adm-help', 'data-check-note': '' }, NAME_NOTE) : null,
      mine.length ? h('ul', { class: 'adm-ask__list' }, mine.map(row)) : null,
      answered.length && names
        ? h(
            'ul',
            { class: 'adm-ask__list', 'data-name-answered': '' },
            answered.map((w) =>
              h('li', { class: 'adm-ask__item', 'data-name-no': w }, h('p', { class: 'adm-ask__ans', id: `adm-name-${w}` }, NAME_TEXT.answered(w)), h('div', { class: 'adm-ask__btns' }, btn(NAME_TEXT.undo, 'name-undo', w, () => names.onUndo(w)))),
            ),
          )
        : null,
    ),
  );
}

/** 사람 이름 줄 제목: 낱말 n건 · 없음 · 검사를 불러오지 못함(낱말 없는 줄만이면 "낱말 1건"으로 보이지 않게) */
export function nameTitle(mine: readonly CheckHit[]): string {
  if (mine.some((x) => !x.match)) return NAME_TEXT.loadFailedTitle;
  return mine.length ? CHECK_LABEL.person_name.bad(mine.length) : CHECK_LABEL.person_name.ok;
}

/** 문장 안의 낱말 자리(글자 사이 빈칸 하나까지) */
function nameIn(sentence: string, key: string): { index: number; text: string } | null {
  const m = new RegExp([...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s?'), 'u').exec(sentence);
  return m ? { index: m.index, text: m[0] } : null;
}

// ── 사람 이름 줄: 답 보관 · 화면 연결 ─────────────────────────────

/** 검사 결과 목록의 사람 이름 단추가 부르는 것(화면이 만든다 — nameUi) */
export interface NameUi {
  answered(): string[];
  onFix(hit: CheckHit): void;
  onNo(key: string): void;
  onUndo(key: string): void;
}

/**
 * "이름이 아닙니다" 답 보관: 화면 메모리 + 글 번호가 있으면 post_sources.score.name_check.not_names(관리자만 읽는 표 — DB 변경 없음).
 * 운영실은 임시저장 글에만 post_sources 를 쓸 수 있다(정책 post_sources_write) — 그래서 글 만들기 화면은 확인 요청 전에 임시저장 · 기록 순서로 둔다.
 * 다른 칸(input · memo · ai_output)은 건드리지 않는다(upsert 는 넘긴 칸만 고친다). score 의 다른 값은 읽어서 그대로 둔다.
 */
export interface NotNameStore {
  list(): string[];
  /** 글 번호가 바뀌었을 때만 한 번 읽는다(못 읽으면 메모리 답만) */
  load(postId: number | string | null | undefined): Promise<void>;
  set(key: string, notName: boolean): void;
  /** 이름으로 정해진 낱말: 이 글 어디에 어떤 꼴로 남아 있어도 막는다(./name-known.ts). "이름이 아닙니다"로 답하면 풀린다 */
  confirm(words: readonly string[]): void;
  /** 보관본 · 기록에서 읽은 맞춰 보기용 값(이름 글자가 아님) */
  addKeys(keys: readonly string[]): void;
  keys(): string[];
  known(): { words: string[]; keys: string[] };
  /** 메모리 답을 그 글 기록에 쓴다(바뀐 것이 없으면 쓰지 않음). 실패하면 오류 글자 */
  save(postId: number | string | null | undefined): Promise<string | null>;
  dirty(): boolean;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** post_sources.score 에서 "이름 아님" 답(모양이 다르면 빈 목록) */
export function readNotNames(score: unknown): string[] {
  const list = obj(obj(score).name_check).not_names;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, 200) : [];
}

/** 이름으로 정해진 낱말의 맞춰 보기용 값(이름 글자는 기록하지 않는다) */
export function readNameKeys(score: unknown): string[] {
  const list = obj(obj(score).name_check).name_keys;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && /^[0-9a-z]{1,12}$/.test(x)).slice(0, 400) : [];
}

export function notNameStore(supabase: SupabaseClient): NotNameStore {
  let list: string[] = [];
  let words: string[] = [];
  let keys: string[] = [];
  const addKeys = (more: readonly string[]) => {
    const no = new Set(list.map(nameKey));
    keys = [...new Set([...keys, ...more])].filter((k) => !no.has(k)).slice(0, 400);
  };
  let loadedFor: string | null = null;
  let changed = false;
  const readScore = async (id: number | string) => {
    const { data, error } = await supabase.from('post_sources').select('score').eq('post_id', id).maybeSingle();
    return { score: error ? null : obj(data).score ?? null, error };
  };
  return {
    list: () => [...list],
    dirty: () => changed,
    async load(postId) {
      if (postId === null || postId === undefined || loadedFor === String(postId)) return;
      loadedFor = String(postId);
      const { score } = await readScore(postId);
      // 이 화면에서 이름으로 정한 낱말이 먼저다
      list = [...new Set([...list, ...readNotNames(score).filter((w) => !words.includes(plainName(w)))])];
      addKeys(readNameKeys(score));
    },
    keys: () => [...keys],
    known: () => ({ words: [...words], keys: [...keys] }),
    addKeys(more) {
      const n = keys.length;
      addKeys(more);
      if (keys.length !== n) changed = true;
    },
    confirm(more) {
      for (const w of more.map(plainName).filter(knowable)) {
        if (words.includes(w)) continue;
        words = [...words, w];
        list = list.filter((x) => plainName(x) !== w);
        addKeys([nameKey(w)]);
        changed = true;
      }
    },
    set(key, notName) {
      if (notName) {
        const w = plainName(key);
        const k = nameKey(w);
        if (words.includes(w) || keys.includes(k)) changed = true;
        words = words.filter((x) => x !== w);
        keys = keys.filter((x) => x !== k);
      }
      if (list.includes(key) === notName) return;
      list = notName ? [...list, key] : list.filter((x) => x !== key);
      changed = true;
    },
    async save(postId) {
      if (!changed || postId === null || postId === undefined) return null;
      const { score, error: readError } = await readScore(postId);
      if (readError) return readError.message ?? '읽기 오류';
      const next = { ...obj(score), name_check: { not_names: list, ...(keys.length ? { name_keys: keys } : {}) } };
      const { error } = await supabase.from('post_sources').upsert({ post_id: postId, score: next }, { onConflict: 'post_id' });
      if (error) return error.message ?? '저장 오류';
      changed = false;
      loadedFor = String(postId);
      return null;
    },
  };
}

/**
 * 글 화면용 연결: 답하면 기억하고(글 번호가 있으면 바로 기록) redraw() 로 검사를 다시 돌린다. fix(hit) = 그 칸으로 초점.
 * failed(e) = 기록 실패 알림(답은 이 화면 메모리에 남는다).
 */
export function nameUi(store: NotNameStore, o: { postId: () => number | string | null | undefined; redraw: () => void; fix: (hit: CheckHit) => void; failed?: (text: string) => void }): NameUi {
  const answer = (key: string, notName: boolean) => {
    store.set(key, notName);
    o.redraw();
    void store.save(o.postId()).then((e) => {
      if (e) o.failed?.(NAME_TEXT.saveFailed(e));
    });
  };
  return {
    answered: () => store.list(),
    onFix: (hit) => {
      if (hit.match) store.confirm([hit.match]);
      o.fix(hit);
    },
    onNo: (key) => answer(key, true),
    onUndo: (key) => answer(key, false),
  };
}

/** 사람 이름 줄 검사(검사 모듈을 늦게 받는다). store 가 있으면 그 글의 답을 먼저 읽는다 */
/** 이름 찾기 모듈 받기(시험이 실패하는 받기를 넣어 닫힌 실패를 본다) */
export type NameLoader = () => Promise<Pick<typeof import('./name-check.ts'), 'personNameHits'>>;
const loadNameCheck: NameLoader = () => import('./name-check.ts');

export async function nameHits(fields: CheckField[], store: NotNameStore | null, postId?: number | string | null, load: NameLoader = loadNameCheck): Promise<CheckHit[]> {
  await store?.load(postId);
  try {
    const m = await load();
    return m.personNameHits(fields, store?.list() ?? [], store?.known());
  } catch {
    // 검사 모듈을 받지 못하면 막는다(이름이 그대로 나가지 않게) — 낱말 없는 한 줄(match '')
    return [{ kind: 'person_name', field: '', sentence: '', match: '', why: NAME_TEXT.loadFailed }];
  }
}

/**
 * 확인 대기 화면 [이름입니다 · 고치러 가기] → 편집 화면 주소에 붙이는 낱말 · 칸(name_fix · name_field). 편집 화면은 열자마자
 * 그 칸으로 초점 + 칸 아래 nameFixText(글 만들기 화면과 같은 모양 · 문구)를 보인다(readNameFix).
 */
export const nameFixQuery = (hit: Pick<CheckHit, 'match' | 'field'>): string => new URLSearchParams({ name_fix: hit.match, name_field: hit.field }).toString();
export function readNameFix(search: string): { word: string; field: string } | null {
  const q = new URLSearchParams(search);
  const word = q.get('name_fix')?.trim() ?? '';
  return word ? { word, field: q.get('name_field') ?? '' } : null;
}

/** 칸 이름 → 글 만들기 · 글쓰기 화면의 칸(data-field). 틀 칸 · 사진 설명은 null(그 걸음으로만 간다) */
export function nameField(label: string): 'title' | 'summary' | 'body' | null {
  return label === '제목' ? 'title' : label === '요약' ? 'summary' : label === '본문' ? 'body' : null;
}

/**
 * [이름입니다 · 고치러 가기]가 갈 칸: 제목 · 요약 · 본문은 그 칸, 그 밖의 칸(사진 설명 · 반 한 줄 설명 · 틀 칸 · 소식지 칸 …)은
 * 화면에서 그 낱말이 실제로 든 입력 칸(사진 설명은 사진 설명 칸 가운데에서). 못 찾으면 null(부르는 쪽이 본문 칸 + 칸 이름 안내).
 * 낱말 비교는 빈칸을 뺀 글자로 한다(이름 검사가 "박 서연"도 잡는다).
 */
export function nameTarget(scope: ParentNode, label: string, word: string): HTMLElement | null {
  const direct = nameField(label);
  if (direct) return scope.querySelector<HTMLElement>(`[data-field="${direct}"]`);
  const key = word.replace(/\s+/g, '');
  if (!key) return null;
  const skip = new Set(['title', 'summary', 'body', 'fill_memo', 'memo']);
  const list = [...scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(label === '사진 설명' ? 'input[data-alt]' : 'input:not([type]), input[type="text"], textarea')];
  return list.find((el) => !skip.has(el.dataset.field ?? '') && el.value.replace(/\s+/g, '').includes(key)) ?? null;
}

/** 센터 대표 전화(허용 목록). 못 읽으면 빈 목록(모든 전화번호를 막는다). */
export async function centerPhones(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from('centers').select('phone');
  if (error || !Array.isArray(data)) return [];
  return data.flatMap((r: { phone?: unknown }) => phoneKeys(typeof r.phone === 'string' ? r.phone : null));
}
