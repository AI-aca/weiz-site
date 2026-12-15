/**
 * /admin/login/ (이메일 + 비밀번호, 재설정 메일 요청)과 /admin/reset/ (새 비밀번호 정하기) 동작.
 * 방문자 가입 화면은 만들지 않는다. 계정은 통합 관리자가 초대한다(docs/08).
 */
import { afterFirstScreen, lazySupabase } from '../lazy-data';
import { notePurged, purgeExpired } from './editor/draft';
import { plainServerText } from './dom';
import { clearFieldErrors, revealBox, showFieldErrors } from './field-error';

/**
 * supabase-js(약 56KB gzip)는 정적 import 하지 않는다(src/lib/lazy-data.ts). 로그인 화면의 첫 화면은 정적 HTML 이라
 * 스크립트가 필요 없고, 느린 회선에서 글꼴·첫 화면보다 먼저 대역폭을 쓰지 않게 첫 화면 뒤에 받는다.
 * 제출 단추는 그 전에 눌러도 동작한다(제출 처리를 먼저 붙이고, 누르면 그때 받는다).
 */

/** 로그인 후 돌아갈 주소. /admin/ 아래 경로만 허용한다(외부 주소로 보내는 열린 이동 방지). */
export function safeNext(raw: string | null): string {
  if (raw && raw.startsWith('/admin/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  return '/admin/';
}

const NO_CONFIG = 'Supabase 접속 정보 없이 빌드된 사이트라 로그인할 수 없습니다. 사이트 관리 담당자에게 문의하세요.';

/** Auth 설정의 최소 길이와 같게 둔다(docs/07 보안 체크: 비밀번호 최소 10자). */
export const MIN_PASSWORD = 10;

/** 지금 쓰는 비밀번호로 다시 바꾸려 할 때(Supabase same_password) — 새 비밀번호 칸 바로 아래에(PR #150 채점 참고 줄, 총괄 결정) */
export const SAME_PASSWORD_TEXT = '지금 쓰는 비밀번호와 다른 비밀번호를 정하세요.';
export const isSamePassword = (error: { message?: string; code?: string }): boolean =>
  error.code === 'same_password' || /different from the old password/i.test(error.message ?? '');

/**
 * 새 비밀번호 저장 거절 글(Supabase Auth 영어 원문 → 쉬운 한국어, PR #149 후속).
 * 쉬운 비밀번호(weak_password · "Password is known to be weak")는 따로, 짧은 비밀번호는 칸 검사와 같은 글, 연결 실패는 errorText 와 같은 글,
 * 그 밖은 원문을 콘솔에만 남기고 "저장하지 못했습니다. 잠시 뒤 다시 해 보세요."
 */
export function passwordErrorText(error: { message?: string; code?: string }): string {
  const msg = error.message ?? '';
  if (isSamePassword(error)) return SAME_PASSWORD_TEXT;
  if (error.code === 'weak_password' || /weak|pwned|known to be/i.test(msg)) {
    if (/at least|characters/i.test(msg)) return `비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.`;
    return '비밀번호를 바꾸지 못했습니다. 너무 쉬운 비밀번호입니다. 다른 비밀번호를 정하세요.';
  }
  if (/at least \d+ characters/i.test(msg)) return `비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.`;
  if (/Failed to fetch|NetworkError|aborted|timeout/i.test(msg)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  return plainServerText(msg);
}

function el<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`화면 요소를 찾지 못했습니다: ${selector}`);
  return found;
}

function say(box: HTMLElement, text: string): void {
  box.textContent = text;
  box.hidden = false;
  // 칸과 상관없는 오류(서버 거절 등)는 단추 바로 위 상자 — 화면 밖이면 들인다(./field-error.ts)
  revealBox(box);
}

export async function initLogin(): Promise<void> {
  // 로그아웃 없이 남은 기기 보관본 가운데 기한(editor/draft.ts KEEP_DAYS)이 지난 것을 지운다(공용 PC).
  // 지운 건수는 로그인 뒤 첫 관리자 화면이 알린다(boot.ts, N5).
  notePurged(purgeExpired());
  const form = el<HTMLFormElement>('[data-login-form]');
  const message = el<HTMLElement>('[data-login-message]');
  const submit = el<HTMLButtonElement>('[data-login-submit]');
  const resetForm = el<HTMLFormElement>('[data-reset-form]');
  const resetMessage = el<HTMLElement>('[data-reset-message]');
  const already = el<HTMLElement>('[data-login-already]');

  const next = safeNext(new URLSearchParams(location.search).get('next'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    message.hidden = true;
    clearFieldErrors(form);
    const fd = new FormData(form);
    const email = String(fd.get('email') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    if (!email || !password) {
      say(message, '이메일과 비밀번호를 입력하세요.');
      // 빈 칸마다 바로 아래 글, 첫 빈 칸으로 초점(총괄 결정 2026-12-15).
      // 상자는 둘 다 비었을 때만 — 하나만 비었거나 하나를 채우면 칸 글만 남긴다(같은 글 두 번 보이지 않게, PR #149 후속)
      showFieldErrors(
        [
          [email ? null : el<HTMLInputElement>('#login-email'), '이메일을 입력하세요.'],
          [password ? null : el<HTMLInputElement>('#login-password'), '비밀번호를 입력하세요.'],
        ],
        { box: message, summary: (left) => (left.length > 1 ? '이메일과 비밀번호를 입력하세요.' : left.join(' ')) },
      );
      return;
    }

    submit.disabled = true;
    submit.textContent = '확인 중…';
    const reset = () => {
      submit.disabled = false;
      submit.textContent = '로그인';
    };

    const supabase = await lazySupabase().catch(() => null);
    if (!supabase) {
      reset();
      return say(message, NO_CONFIG);
    }
    const { data: signIn, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !signIn.user) {
      reset();
      const banned = /banned/i.test(error?.message ?? '');
      return say(message, banned ? '비활성화된 계정입니다. 통합 관리자에게 문의하세요.' : '이메일 또는 비밀번호가 맞지 않습니다.');
    }

    const { data: admin, error: adminError } = await supabase.from('admins').select('id').eq('id', signIn.user.id).maybeSingle();
    if (adminError || !admin) {
      await supabase.auth.signOut();
      reset();
      return say(message, adminError ? '관리자 정보를 확인하지 못했습니다. 잠시 후 다시 시도하세요.' : '권한이 없습니다. 관리자로 등록된 계정이 아닙니다.');
    }
    location.assign(next);
  });

  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = String(new FormData(resetForm).get('email') ?? '').trim();
    clearFieldErrors(resetForm);
    if (!email) {
      say(resetMessage, '이메일을 입력하세요.');
      showFieldErrors([[el<HTMLInputElement>('#reset-email'), '이메일을 입력하세요.']], { box: resetMessage });
      return;
    }
    const button = resetForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button) button.disabled = true;
    const supabase = await lazySupabase().catch(() => null);
    if (!supabase) {
      if (button) button.disabled = false;
      return say(resetMessage, NO_CONFIG);
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin/reset/` });
    if (button) button.disabled = false;
    // 가입 여부를 알려 주지 않도록 성공·실패 문구를 같게 둔다. 요청 횟수 제한만 따로 알린다.
    if (error && /rate|too many/i.test(error.message)) {
      return say(resetMessage, '요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
    }
    say(resetMessage, '등록된 주소라면 비밀번호 재설정 메일을 보냈습니다. 메일의 링크를 열어 새 비밀번호를 정하세요.');
  });

  // 첫 화면 뒤: 접속 정보 확인(없으면 단추를 끈다)과 이미 로그인된 상태 안내.
  await afterFirstScreen();
  const supabase = await lazySupabase().catch(() => null);
  if (!supabase) {
    say(message, NO_CONFIG);
    submit.disabled = true;
    return;
  }
  const { data } = await supabase.auth.getSession();
  if (data.session) already.hidden = false;
}

export async function initReset(): Promise<void> {
  const form = el<HTMLFormElement>('[data-newpw-form]');
  const message = el<HTMLElement>('[data-newpw-message]');
  const invalid = el<HTMLElement>('[data-newpw-invalid]');

  // 재설정 화면은 세션 확인 결과가 곧 첫 화면이라 기다리지 않고 받는다.
  const supabase = await lazySupabase().catch(() => null);
  if (!supabase) {
    invalid.hidden = false;
    return;
  }

  const hashError = new URLSearchParams(location.hash.slice(1)).get('error_description');
  const { data } = await supabase.auth.getSession();
  if (hashError || !data.session) {
    invalid.hidden = false;
    return;
  }
  form.hidden = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const pw = String(fd.get('password') ?? '');
    const pw2 = String(fd.get('password2') ?? '');
    message.hidden = true;
    clearFieldErrors(form);
    // 칸 오류는 한 번에 모두 — 칸 바로 아래 글, 첫 칸으로 초점. 단추 위 상자에도 같은 글
    const bad: [HTMLElement, string][] = [];
    if (pw.length < MIN_PASSWORD) bad.push([el<HTMLInputElement>('#newpw'), `비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.`]);
    if (pw !== pw2) bad.push([el<HTMLInputElement>('#newpw2'), '두 비밀번호가 같지 않습니다.']);
    if (bad.length) {
      say(message, bad.map(([, m]) => m).join(' '));
      showFieldErrors(bad, { box: message });
      return;
    }
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button) button.disabled = true;
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (button) button.disabled = false;
    // 서버 영어 원문은 보이지 않는다(PR #149 후속) — 쉬운 비밀번호만 따로, 그 밖은 콘솔에만 원문
    if (error && isSamePassword(error)) {
      // 칸 탓 거절: 새 비밀번호 칸 바로 아래 글 · 초점(상자는 같은 글이라 띄우지 않는다)
      say(message, SAME_PASSWORD_TEXT);
      showFieldErrors([[el<HTMLInputElement>('#newpw'), SAME_PASSWORD_TEXT]], { box: message });
      return;
    }
    if (error) return say(message, passwordErrorText(error));
    location.assign('/admin/');
  });
}
