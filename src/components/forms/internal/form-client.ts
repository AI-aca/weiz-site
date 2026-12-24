/**
 * 예약·수강신청 양식이 같이 쓰는 브라우저 동작: 오류 표시, 첫 오류 칸 포커스, 전송 중 버튼, 결과 화면 전환.
 * forms 내부용.
 */
import { lockCenter, type FieldErrors } from '../../../lib/booking';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isControl(el: EventTarget | null): el is Control {
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

/** name 으로 입력칸 하나(라디오 묶음이면 첫 칸)를 찾는다. */
export function control(form: HTMLFormElement, name: string): Control | null {
  const el = form.querySelector(`[name="${name}"]`);
  return isControl(el) ? el : null;
}

export function value(form: HTMLFormElement, name: string): string {
  return control(form, name)?.value ?? '';
}

export function checked(form: HTMLFormElement, name: string): boolean {
  const el = control(form, name);
  return el instanceof HTMLInputElement && el.checked;
}

function errorBox(form: HTMLFormElement, name: string): HTMLElement | null {
  return form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
}

/** 오류 상자를 숨기고 글자도 비운다 — 칸의 aria-describedby 가 가리키는 상자는 hidden 이어도 글자가 칸 설명에 들어가, 고친 칸에서 지난 오류를 화면 읽기가 계속 읽는다(PR #258 채점 고칠 것 1) */
export function clearError(form: HTMLFormElement, name: string): void {
  const box = errorBox(form, name);
  if (box) {
    box.hidden = true;
    box.querySelector('[data-error-text]')?.replaceChildren();
  }
  control(form, name)?.removeAttribute('aria-invalid');
}

/**
 * 오류를 칸 아래에 보이고, 화면 순서상 첫 오류 칸으로 스크롤·포커스한다.
 * 오류가 없으면 false.
 */
export function showErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  for (const box of form.querySelectorAll<HTMLElement>('[data-error-for]')) {
    clearError(form, box.dataset.errorFor ?? '');
  }
  const names = Object.keys(errors);
  if (names.length === 0) return false;

  for (const name of names) {
    const box = errorBox(form, name);
    const text = box?.querySelector('[data-error-text]');
    if (box && text) {
      text.textContent = errors[name];
      box.hidden = false;
    }
    control(form, name)?.setAttribute('aria-invalid', 'true');
  }

  const first = [...form.querySelectorAll('input, select, textarea')].find(
    (el): el is Control => isControl(el) && names.includes(el.name),
  );
  if (first) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    first.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    first.focus({ preventScroll: true });
  }
  return true;
}

/** 칸을 고치면 그 칸의 오류를 지운다. */
export function clearOnEdit(form: HTMLFormElement): void {
  const handler = (event: Event) => {
    const target = event.target;
    if (isControl(target) && target.name) clearError(form, target.name);
  };
  form.addEventListener('input', handler);
  form.addEventListener('change', handler);
}

/** 전송 중: 버튼 비활성 + 글자 교체. */
export function setSending(button: HTMLButtonElement, sending: boolean, sendingLabel: string): void {
  button.dataset.label ??= button.textContent?.trim() ?? '';
  button.disabled = sending;
  lockCenter(button.form, sending);
  button.setAttribute('aria-busy', String(sending));
  button.textContent = sending ? sendingLabel : (button.dataset.label ?? '');
}

/** 양식 위 안내 한 줄(스팸 차단 안내 등). 빈 문자열이면 숨긴다. */
export function setNotice(box: HTMLElement | null, message: string): void {
  if (!box) return;
  box.textContent = message;
  box.hidden = message === '';
}

/** 양식을 접수 완료 화면으로 바꾸고 그 화면에 포커스한다. */
export function showResult(form: HTMLFormElement, result: HTMLElement | null): void {
  if (!result) return;
  form.hidden = true;
  result.hidden = false;
  result.focus();
}

/** 브라우저 저장소(막혀 있으면 null). */
export function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
