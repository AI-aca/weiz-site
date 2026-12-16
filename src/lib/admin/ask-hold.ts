/**
 * 진한 단추 한 종류 규칙(flow-fix-c · flow-fix-d): 물음이 답을 기다리는 동안 화면의 진한 단추는 그 물음에 답하는 단추 한 종류뿐이다.
 *
 * - 사람 이름 물음 상자(./ai-ask.ts askBox — data-ai-ask)에 답하지 않은 줄(data-ai-ask-answer="")이 있으면:
 *   평소 진한 "보내기 · 쓰기" 단추(data-hold-primary — [AI 로 글 만들기] · [이 답으로 글 만들기] · [이 글 쓰기] · [읽기] · [노란 칸 n곳 모두 맞음])는 옅게
 *   (누를 수는 있다 — 누르면 "먼저 답해 주세요" 안내 + 첫 물음으로 초점, 원래 동작 그대로).
 * - 아래 고정 줄 [다음]은 옅게 · 막고(disabled) 까닭을 aria-describedby 로 물음 상자 안내 글에 잇는다(자료로 만들기 [읽기]가 되묻기 동안 하는 방식).
 * - 수업 살펴보기 되묻기 상자(./ai-question.ts)가 열린 동안도 [다음]은 같게 막는다(그 상자의 [이 답으로 글 만들기]는 진한 채 — 답 단추와 한 묶음).
 * - 모두 답하면 원래대로. 부르는 쪽이 그릴 때 · 답할 때(askBox onDrawn) · 바쁨이 끝날 때 applyHold 를 다시 부른다.
 */

/** 평소 진한데 물음을 기다리는 동안 옅게 할 단추 표시 */
export const HOLD_PRIMARY = 'data-hold-primary';
/** 막힌 [다음] 표시(시험 · 바쁨이 끝날 때 다시 막기) */
export const ASK_HOLD = 'data-ask-hold';

export interface HoldState {
  /** data-hold-primary 단추를 옅게 */
  dim: boolean;
  /** [다음]을 막는 까닭 글 id(null = 막지 않음) */
  reason: string | null;
}

/** 답을 기다리는 이름 물음의 안내 글 id · 그 밖의 물음(되묻기) 안내 글 id → 단추 모양. 이름 물음이 먼저다 */
export function holdOf(nameHelp: string | null, otherHelp: string | null = null): HoldState {
  return { dim: nameHelp !== null, reason: nameHelp ?? otherHelp };
}

/** scope 안에서 답을 기다리는 이름 물음 상자의 안내 글 id(없으면 null) */
export function waitingAsk(scope: ParentNode): string | null {
  for (const box of scope.querySelectorAll<HTMLElement>('[data-ai-ask]')) {
    if (box.querySelector('[data-ai-ask-answer=""]')) return box.querySelector<HTMLElement>('[data-ai-ask-help]')?.id ?? '';
  }
  return null;
}

/** 단추에 상태를 입힌다. next 는 아래 고정 줄 [다음](없으면 진한 단추만) */
export function applyHold(scope: ParentNode, s: HoldState, next: HTMLButtonElement | null): void {
  for (const b of scope.querySelectorAll<HTMLElement>(`[${HOLD_PRIMARY}]`)) b.classList.toggle('adm-btn--primary', !s.dim);
  if (!next) return;
  const held = s.reason !== null;
  next.classList.toggle('adm-btn--primary', !held);
  next.disabled = held;
  if (held) {
    if (s.reason) next.setAttribute('aria-describedby', s.reason);
    next.setAttribute(ASK_HOLD, '');
  } else {
    next.removeAttribute('aria-describedby');
    next.removeAttribute(ASK_HOLD);
  }
}
