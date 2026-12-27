/**
 * 이 브라우저에 로그인이 남아 있는가 — supabase-js 가 로그인을 두는 칸(sb-{ref}-auth-token)이 있는지만 본다. 값은 읽어 쓰지 않는다.
 * 만료됐는지는 모른다. 권한은 서버(RLS)가 정한다. supabase-js 를 불러오지 않는다(관리자 첫 화면 — admin/start.ts).
 */
export function hasStoredLogin(url: string): boolean {
  try {
    return !!localStorage.getItem(`sb-${new URL(url).hostname.split('.')[0]}-auth-token`);
  } catch {
    return false;
  }
}
