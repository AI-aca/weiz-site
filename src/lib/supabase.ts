import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase 클라이언트는 이 파일에서만 만든다(AGENTS.md 2절, npm run check 가 강제).
 * 브라우저에는 anon key 만 들어간다. 보안은 DB의 RLS 가 담당한다.
 *
 * 환경변수가 없거나 형식이 틀리면 null 을 돌려준다.
 * 호출하는 쪽은 null 이면 조회를 건너뛰고 빈 상태(스켈레톤 → "—" 등)를 보여 준다.
 */

/**
 * 요청 종류마다 거는 시간 제한(timeoutFor). 응답 없는 프로젝트 때문에 빌드나 화면이 멈추지 않게 하는 바닥 제한이다.
 * 부르는 쪽이 signal 을 주면 둘 중 먼저 오는 쪽에서 끊는다 — 그래서 바닥 제한은 부르는 쪽 제한보다 길어야 한다.
 */
/** 조회 · 저장 · 로그인 · 빌드 때 조회(/rest/ · /auth/ · 보관함 지우기 · 목록) */
export const REQUEST_TIMEOUT_MS = 10_000;
/**
 * 서버 함수(/functions/v1/). AI 글 · 자료 읽기 · 그림은 한 번에 60~100초 걸린다(서버는 AI 를 110초에서 멈춤).
 * Supabase 는 서버 함수 요청을 150초에 끊으므로(요청 대기 상한) 그보다 10초 길게 — 부르는 쪽 제한
 * (ai-write AI_WAIT_MS 150초 · ai-image 130초 · 계정 30초 · 판 확인 8초)이 먼저 와서 "늦음" 안내를 보이고,
 * 제한을 안 건 호출도 영원히 매달리지 않는다. 2026-12-17: 10초 제한이 서버 함수에도 걸려 화면이 결과를 못 받던 것을 고침.
 */
export const FUNCTION_TIMEOUT_MS = 160_000;
/**
 * 보관함 올리기(/storage/v1/object/ 의 POST · PUT). 허용 최대 10MB(media.ts MAX_BYTES, 버킷 file_size_limit)를
 * 느린 휴대폰 망(올리기 약 1Mbps)으로 올리면 약 84초 — 넉넉히 120초.
 */
export const UPLOAD_TIMEOUT_MS = 120_000;

/** 보관함 요청 가운데 파일을 올리지 않는 것(목록 · 옮기기 · 복사 · 서명 주소 · 공개 읽기 · 정보) */
const STORAGE_NOT_UPLOAD = /^\/storage\/v1\/object\/(?:list|move|copy|sign|public|info|authenticated)(?:\/|$)/;

/** 주소 · 방법으로 이 요청에 걸 시간 제한(ms)을 고른다. */
export function timeoutFor(url: string, method = 'GET'): number {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return REQUEST_TIMEOUT_MS;
  }
  if (pathname.startsWith('/functions/v1/')) return FUNCTION_TIMEOUT_MS;
  const m = method.toUpperCase();
  if ((m === 'POST' || m === 'PUT') && pathname.startsWith('/storage/v1/object/') && !STORAGE_NOT_UPLOAD.test(pathname)) return UPLOAD_TIMEOUT_MS;
  return REQUEST_TIMEOUT_MS;
}

function readConfig(): { url: string; anonKey: string } | null {
  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  const anonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  } catch {
    return null;
  }
  return { url, anonKey };
}

/** 시간 제한 신호를 만드는 함수(시험은 가짜 시계를 넣는다) */
export type TimeoutSignal = (ms: number) => AbortSignal;

/** 요청마다 timeoutFor 의 제한을 건 fetch 를 만든다. */
export function makeFetchWithTimeout(timeout: TimeoutSignal = (ms) => AbortSignal.timeout(ms), base: typeof fetch = (i, o) => fetch(i, o)): typeof fetch {
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET');
    const limit = timeout(timeoutFor(url, method));
    const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
    return base(input, { ...init, signal });
  };
}

const fetchWithTimeout = makeFetchWithTimeout();

/** 보내지 않고 멈춘 요청의 오류 글자(로그인을 새로 받지 못함). 끊김으로 안내하되, 보낸 적이 없으므로 "저장됐는지 모름"이 아니다(admin/landed.ts isLostReply) */
export const NOT_SENT = 'Failed to fetch (not sent: login refresh)';
/**
 * 관리자 화면에서 로그인은 남아 있는데 만료된 토큰을 새로 받지 못하면(통신 끊김) supabase-js 는 방문자 열쇠로 요청을 보낸다 — 그러면 서버가
 * "권한 없음"이라 답해 끊김을 권한 문제로 잘못 알리고, 읽기는 빈 목록이 된다(나쁜 통신 걷기 2026-12-26). 그런 자료 · 보관함 요청은 보내지 않는다.
 * 로그아웃 · 만료로 로그인이 지워진 뒤에는 막지 않는다. 방문자 화면에는 걸지 않는다.
 */
export function stopAnonAsAdmin(url: string, headers: HeadersInit | undefined, anonKey: string, where: { path: string; hasLogin: () => boolean }): boolean {
  if (!where.path.startsWith('/admin') || !/^\/(?:rest|storage)\/v1\//.test(new URL(url).pathname)) return false;
  return new Headers(headers).get('authorization') === `Bearer ${anonKey}` && where.hasLogin();
}

/**
 * auth-js 는 토큰 새로 받기가 한 번 실패하면 60초 동안 통신 없이 그 실패를 돌려준다(REFRESH_FAILURE_COOLDOWN_MS) — 통신이 돌아온 뒤 [저장]을
 * 다시 눌러도 막힌다. 사람이 다시 누르거나 연결이 돌아오면 기억한 실패를 지워 정말로 다시 받게 한다(공개된 길이 없어 안쪽 칸을 비운다. 칸이 없어지면 하는 일이 없다).
 */
function retryLoginOnNextPress(auth: object): void {
  if (typeof document === 'undefined') return;
  const forget = () => {
    document.removeEventListener('click', forget, true);
    window.removeEventListener('online', forget);
    if ('lastRefreshFailure' in auth) auth.lastRefreshFailure = null;
  };
  document.addEventListener('click', forget, true);
  window.addEventListener('online', forget);
}

let client: SupabaseClient | null | undefined;

export function isSupabaseConfigured(): boolean {
  return readConfig() !== null;
}

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const config = readConfig();
  client = config
    ? createClient(config.url, config.anonKey, {
        global: {
          fetch: (input, init) => {
            const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            const hasLogin = () => {
              try {
                return !!localStorage.getItem(`sb-${new URL(config.url).hostname.split('.')[0]}-auth-token`);
              } catch {
                return false;
              }
            };
            const path = typeof location === 'undefined' ? '' : location.pathname;
            if (!stopAnonAsAdmin(url, init?.headers, config.anonKey, { path, hasLogin })) return fetchWithTimeout(input, init);
            if (client) retryLoginOnNextPress(client.auth);
            return Promise.reject(new TypeError(NOT_SENT));
          },
        },
      })
    : null;
  return client;
}
