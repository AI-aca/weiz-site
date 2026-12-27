/**
 * 쓰는 중인 글을 이 기기(브라우저 localStorage)에 자동으로 보관한다 — docs/08 "임시저장".
 *
 * 정한 방법과 근거
 *   - 자동 보관은 기기 안에만 한다. 고칠 때마다(0.6초 쉬면) · 화면이 가려질 때(전화·앱 전환 visibilitychange) ·
 *     창을 닫을 때(pagehide) 저장한다. 인터넷이 끊겨도 되고, 서버에 빈 글이나 쓰다 만 글이 쌓이지 않는다.
 *   - 서버(posts 의 status = 'draft')에는 [임시저장] 버튼을 누를 때만 저장한다. 자동으로 서버에 쓰지 않는 이유:
 *     공개 중인 글을 고칠 때 자동 저장하면 쓰다 만 내용이 바로 방문자에게 보이고(글 하나 = 행 하나, 따로 고치는 사본이 없다),
 *     새 글은 열 때마다 빈 행이 생긴다.
 *   - 다시 열면 보관본이 서버 글과 다를 때만 [이어 쓰기]/[버리기]를 묻는다. 서버에 저장·삭제하면 보관본을 지운다.
 *   - 열쇠는 관리자 · 글 종류 · 글 번호(새 글은 new)마다 따로. 같은 기기를 다른 관리자가 써도 섞이지 않는다.
 *   - 사생활 보호 모드 등 저장소를 못 쓰면 조용히 건너뛴다(글쓰기는 그대로 된다).
 *   - 공용 PC(2026-12-07): 보관본은 평문이라 [로그아웃]하면 그 관리자의 보관본을 모두 지운다(forgetAccount, 지우기 전에 건수를 묻는다).
 *     로그아웃 없이 창을 닫거나 로그인이 끊기면 남는다(같은 계정으로 다시 로그인하면 이어 쓴다. 다른 계정에는 열쇠가 달라 보이지 않는다).
 *     그렇게 남은 보관본은 마지막 자동 보관에서 KEEP_DAYS 일이 지나면 이 브라우저에서 관리자 화면(로그인 화면 포함)을 열 때 지운다(purgeExpired).
 *   - 재채점(2026-12-07) N4 · N5: 다른 탭에서 로그아웃하면 이 탭도 보관을 멈춘다(watchOtherTabLogout). 기한이 지나 지우면 건수를 알리고(purgedText),
 *     자동 보관 줄에 기한 규칙(KEEP_NOTE)을 적는다. 열기만 하거나 걸음만 옮기면 보관 시각을 바꾸지 않는다(saveDraft — 기한이 늘지 않게).
 */
import { tabId } from '../landed.ts';
import { HONOR_CATEGORY, honorKeepBody } from '../publish-check.ts';
import { draftsStopped, loadDraft, stableJson, type Draft } from './draft-store.ts';

export * from './draft-store.ts';

/** 보관 시각 · 걸음을 뺀 내용이 같은가(열기 · 걸음 옮기기만으로 기한이 늘지 않게) */
function sameContent(a: Draft, b: Draft): boolean {
  const body = (d: Draft) => stableJson({ ...d, savedAt: 0, step: null, tab: null });
  return body(a) === body(b);
}

/**
 * 보관본에 넣을 꼴(관리자 고침 3차 3 — 권고 3): 내신 우수자 글이면 본문에서 검사에 걸리는 가리지 않은 이름을 가린 꼴로 바꿔 넣는다
 * (서버에는 쓰지 않으므로 칸의 글자는 그대로 — 이 기기에 실명이 남지 않게만). masked = 바꾼 이름 수(자동 보관 줄 안내)
 */
export function keepSafe(draft: Draft): { draft: Draft; masked: number; lines: number[] } {
  if (draft.fields.category !== HONOR_CATEGORY || !draft.fields.body) return { draft, masked: 0, lines: [] };
  const { body, masked, lines } = honorKeepBody(draft.fields.body);
  return masked ? { draft: { ...draft, fields: { ...draft.fields, body }, masked: { count: masked, lines } }, masked, lines } : { draft, masked: 0, lines: [] };
}

/**
 * 보관한다. 이미 있는 보관본과 내용이 같으면(열기만 했거나 걸음만 옮김) 보관 시각을 그대로 둔다 — draft.savedAt 도 그 값으로 바꾼다(N5).
 */
export function saveDraft(key: string, original: Draft): boolean {
  if (draftsStopped()) return false;
  const draft = { ...keepSafe(original).draft, tab: tabId() };
  const prev = loadDraft(key);
  if (prev && typeof prev.savedAt === 'number' && sameContent(prev, draft)) draft.savedAt = prev.savedAt;
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
    original.savedAt = draft.savedAt;
    return true;
  } catch {
    return false;
  }
}
