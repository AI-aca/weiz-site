import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase 클라이언트는 이 파일에서만 만든다(AGENTS.md 2절, npm run check 가 강제).
 * 브라우저에는 anon key 만 들어간다. 보안은 DB의 RLS 가 담당한다.
 *
 * 환경변수가 없거나 형식이 틀리면 null 을 돌려준다.
 * 호출하는 쪽은 null 이면 조회를 건너뛰고 빈 상태(스켈레톤 → "—" 등)를 보여 준다.
 */

const REQUEST_TIMEOUT_MS = 10_000;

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

/** 응답이 없는 프로젝트 때문에 빌드나 화면이 멈추지 않도록 요청마다 시간 제한을 건다. */
const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
};

let client: SupabaseClient | null | undefined;

export function isSupabaseConfigured(): boolean {
  return readConfig() !== null;
}

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const config = readConfig();
  client = config
    ? createClient(config.url, config.anonKey, { global: { fetch: fetchWithTimeout } })
    : null;
  return client;
}
