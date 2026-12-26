/**
 * /admin/login/ 동작 — Google 계정 권한 승인(Item 149, 원장님 결정 2026-12-17).
 * 이메일 · 비밀번호 로그인과 비밀번호 재설정은 없앴다. [Google 계정으로 로그인] → Google → 이 화면으로 돌아와
 * 함수(invite-admin)의 claim 으로 권한을 확인한다:
 *   approved → 원래 가려던 화면(next), unregistered → 이름을 받아 권한 요청(request_access) 뒤 로그아웃,
 *   pending · rejected · disabled → 안내 뒤 바로 로그아웃.
 * 방문자 가입 화면은 만들지 않는다. 권한은 총괄 관리자가 승인한다(docs/08).
 */
import { afterFirstScreen, lazySupabase } from '../lazy-data';
import { notePurged, purgeExpired } from './editor/draft-store';
import { CLAIM_TEXT, type ClaimResult, callAccounts, oauthErrorText } from './accounts';
import { UNKNOWN_SAVE_TEXT } from './dom';
import { clearFieldErrors, revealBox, showFieldErrors } from './field-error';

/**
 * supabase-js(약 56KB gzip)는 정적 import 하지 않는다(src/lib/lazy-data.ts). 로그인 화면의 첫 화면은 정적 HTML 이라
 * 스크립트가 필요 없고, 느린 회선에서 글꼴·첫 화면보다 먼저 대역폭을 쓰지 않게 첫 화면 뒤에 받는다.
 * 로그인 단추는 그 전에 눌러도 동작한다(누르면 그때 받는다). Google 에서 돌아온 때는 기다리지 않고 바로 받는다.
 */

/** 로그인 후 돌아갈 주소. /admin/ 아래 경로만 허용한다(외부 주소로 보내는 열린 이동 방지). */
export function safeNext(raw: string | null): string {
  if (raw && raw.startsWith('/admin/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  return '/admin/';
}

/** Google 왕복 동안 next 와 "로그인 단추를 눌렀음"을 남겨 두는 곳(탭마다 따로 — sessionStorage) */
export const NEXT_KEY = 'weiz.admin.next';
export const OAUTH_KEY = 'weiz.admin.oauth';
/** 권한 요청 칸을 보여 준 탭 — 요청 · 로그아웃 없이 새로고침하면 "이미 로그인됨" 대신 로그아웃하고 첫 화면으로 */
export const REQUEST_KEY = 'weiz.admin.request';

const NO_CONFIG = '서버에 연결하는 설정이 빠져 있어 로그인할 수 없습니다. 사이트 관리 담당자에게 문의하세요.';
const CLAIM_FAIL = '권한을 확인하지 못했습니다. 잠시 뒤 다시 로그인하세요.';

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

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export async function initLogin(): Promise<void> {
  // 로그아웃 없이 남은 기기 보관본 가운데 기한(editor/draft.ts KEEP_DAYS)이 지난 것을 지운다(공용 PC).
  // 지운 건수는 로그인 뒤 첫 관리자 화면이 알린다(boot.ts, N5).
  notePurged(purgeExpired());
  const start = el<HTMLElement>('[data-login-start]');
  const google = el<HTMLButtonElement>('[data-login-google]');
  const message = el<HTMLElement>('[data-login-message]');
  const already = el<HTMLElement>('[data-login-already]');
  const checking = el<HTMLElement>('[data-login-checking]');
  const requestBox = el<HTMLElement>('[data-login-request]');
  const requestForm = el<HTMLFormElement>('[data-request-form]');
  const requestEmail = el<HTMLElement>('[data-request-email]');
  const requestName = el<HTMLInputElement>('#request-name');
  const requestSubmit = el<HTMLButtonElement>('[data-request-submit]');
  const requestMessage = el<HTMLElement>('[data-request-message]');
  const otherAccount = el<HTMLButtonElement>('[data-login-other]');
  const done = el<HTMLElement>('[data-login-done]');

  const ss = store();
  // 주소의 next 는 단추를 누를 때 남긴다(Google 에서 돌아오면 주소에 next 가 없다)
  const next = safeNext(new URLSearchParams(location.search).get('next'));

  // Google 에서 돌아온 주소인가: 해시의 access_token(implicit) · 주소의 code(PKCE) · 오류, 또는 단추를 누르고 온 탭
  const hash = location.hash;
  const fromUrl = /(?:^#|&)(?:access_token|error)=/.test(hash) || /[?&](?:code|error)=/.test(location.search);
  const callback = fromUrl || ss?.getItem(OAUTH_KEY) === '1';
  const oauthError = oauthErrorText(location.search, hash);
  if (oauthError) console.warn('Google 로그인 오류:', new URLSearchParams(hash.slice(1)).get('error_description') ?? location.search);
  ss?.removeItem(OAUTH_KEY);

  /** 첫 화면(로그인 단추)으로 — 오류 글은 남긴다 */
  const showStart = () => {
    start.hidden = false;
    checking.hidden = true;
    requestBox.hidden = true;
  };
  /** 결과 안내(로그인 단추는 다시 보인다 — 다른 계정으로 다시 할 수 있게) */
  const finish = (text: string, tone: 'ok' | 'error') => {
    showStart();
    if (tone === 'ok') {
      message.hidden = true;
      say(done, text);
    } else {
      done.hidden = true;
      say(message, text);
    }
  };

  google.addEventListener('click', async () => {
    message.hidden = true;
    done.hidden = true;
    google.disabled = true;
    const supabase = await lazySupabase().catch(() => null);
    if (!supabase) {
      google.disabled = false;
      return say(message, NO_CONFIG);
    }
    ss?.setItem(NEXT_KEY, next);
    ss?.setItem(OAUTH_KEY, '1');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      // 학원 공용 PC 에서 다른 직원의 Google 계정으로 저절로 들어가지 않게 계정 고르기를 늘 띄운다
      options: { redirectTo: `${location.origin}/admin/login/`, queryParams: { prompt: 'select_account' } },
    });
    if (error) {
      console.warn('Google 로그인 시작 실패:', error.message);
      ss?.removeItem(OAUTH_KEY);
      google.disabled = false;
      say(message, 'Google 로그인을 시작하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    }
  });

  if (oauthError) say(message, oauthError);

  if (!callback || oauthError) {
    // 첫 화면 뒤: 접속 정보 확인(없으면 단추를 끈다)과 이미 로그인된 상태 안내.
    await afterFirstScreen();
    const supabase = await lazySupabase().catch(() => null);
    if (!supabase) {
      say(message, NO_CONFIG);
      google.disabled = true;
      return;
    }
    const { data } = await supabase.auth.getSession();
    if (data.session && ss?.getItem(REQUEST_KEY) === '1') {
      // 승인 전 계정(권한 요청 칸에서 새로고침): 관리자 화면으로 가는 안내를 띄우지 않고 로그아웃
      ss?.removeItem(REQUEST_KEY);
      await supabase.auth.signOut().catch(() => undefined);
      return;
    }
    ss?.removeItem(REQUEST_KEY);
    if (data.session) already.hidden = false;
    return;
  }

  // ── Google 에서 돌아옴: 세션을 받고(supabase-js 가 주소에서 읽음) 권한 확인 ──
  start.hidden = true;
  checking.hidden = false;
  const supabase = await lazySupabase().catch(() => null);
  if (!supabase) return finish(NO_CONFIG, 'error');
  const { data: sessionData } = await supabase.auth.getSession();
  // 주소의 토큰은 세션으로 옮겼으니 지운다(뒤로 가기 · 주소 복사로 새지 않게)
  if (location.hash || /[?&]code=/.test(location.search)) history.replaceState(null, '', location.pathname);
  if (!sessionData.session) {
    // 단추만 누르고 Google 화면에서 뒤로 온 경우(주소에 토큰 없음)는 조용히 첫 화면으로
    if (!fromUrl) return showStart();
    return finish('Google 로그인을 마치지 못했습니다. 다시 로그인하세요.', 'error');
  }

  const signOut = () => {
    ss?.removeItem(REQUEST_KEY);
    return supabase.auth.signOut().catch(() => undefined);
  };
  // 새 Google 왕복: 앞 요청 칸 흔적은 지운다(권한 요청 칸을 다시 띄울 때 새로 남긴다)
  ss?.removeItem(REQUEST_KEY);

  let claim: ClaimResult;
  try {
    claim = await callAccounts<ClaimResult>(supabase, { action: 'claim' });
  } catch (err) {
    await signOut();
    // 까닭 모를 서버 오류의 기본 글은 "저장하지 못했습니다" — 로그인 화면에서는 저장한 것이 없다(하루 따라가기 2026-12-25)
    const why = err instanceof Error ? err.message : '';
    return finish(why && why !== UNKNOWN_SAVE_TEXT ? why : CLAIM_FAIL, 'error');
  }

  if (claim.status === 'approved') {
    const to = safeNext(ss?.getItem(NEXT_KEY) ?? null);
    ss?.removeItem(NEXT_KEY);
    location.assign(to);
    return;
  }
  if (claim.status === 'pending' || claim.status === 'rejected' || claim.status === 'disabled') {
    await signOut();
    return finish(CLAIM_TEXT[claim.status], claim.status === 'pending' ? 'ok' : 'error');
  }
  if (claim.status !== 'unregistered') {
    await signOut();
    return finish(CLAIM_FAIL, 'error');
  }

  // 처음 온 Google 계정: 이름을 받아 권한 요청. 보내거나 다른 계정을 고르면 로그아웃한다.
  checking.hidden = true;
  requestBox.hidden = false;
  ss?.setItem(REQUEST_KEY, '1');
  requestEmail.textContent = claim.email;
  requestName.value = claim.suggested_name ?? '';

  otherAccount.addEventListener('click', async () => {
    otherAccount.disabled = true;
    await signOut();
    otherAccount.disabled = false;
    message.hidden = true;
    done.hidden = true;
    showStart();
    google.focus();
  });

  requestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    requestMessage.hidden = true;
    clearFieldErrors(requestForm);
    const name = requestName.value.trim();
    if (!name) {
      say(requestMessage, '이름을 적으세요.');
      showFieldErrors([[requestName, '이름을 적으세요.']], { box: requestMessage });
      return;
    }
    requestSubmit.disabled = true;
    try {
      const res = await callAccounts<ClaimResult>(supabase, { action: 'request_access', name });
      if (res.status === 'approved') {
        // 그 사이 총괄 관리자가 사전 등록해 바로 관리자가 됨
        const to = safeNext(ss?.getItem(NEXT_KEY) ?? null);
        ss?.removeItem(NEXT_KEY);
        ss?.removeItem(REQUEST_KEY);
        location.assign(to);
        return;
      }
      await signOut();
      finish(CLAIM_TEXT.requested, 'ok');
    } catch (err) {
      requestSubmit.disabled = false;
      say(requestMessage, err instanceof Error && err.message ? err.message : '요청을 보내지 못했습니다. 잠시 뒤 다시 시도하세요.');
    }
  });
  requestName.focus();
}
