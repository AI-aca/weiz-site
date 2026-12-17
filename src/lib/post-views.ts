/**
 * 방문자 글 열람 집계(Item 156, 원장님 승인 2026-12-17 — 계획서 p7v4k9m2q8x3n5r 2절).
 *
 * - 방문자가 글을 열면 DB 함수 increment_post_view(supabase/post-views.sql 묶음 PV)를 한 번 부른다. 돌려받는 값이 없고(void),
 *   방문자 화면은 조회수를 읽지도 보이지도 않는다(표 post_views 는 방문자 권한이 없다 — npm run check 의 post-views-visitor 규칙).
 *   조회수는 관리자 글 목록 · 대시보드에서만 본다.
 * - 부르는 곳 세 길: 정적 글 화면 · 대체 주소(…/view/?no=) — PostArticle.astro, 목록 카드 바로 보기 창 — modal.ts showView.
 *   미리 받기(PostModal prefetch)는 HTML 만 받으므로 세지 않는다.
 * - 남용 · 오염 막기(다섯 겹):
 *   1. 글 번호는 1 이상의 안전한 정수만.
 *   2. 관리자 미리보기(iframe 안 ?preview=1)와 로그인한 관리자 본인 열람은 세지 않는다. 관리자 로그인 세션
 *      (localStorage sb-…-auth-token)이 있으면 부르지 않고, 그래도 불렸다면 DB 가 막는다(함수 실행 권한은 anon 만 — 42501).
 *   3. 자동화 브라우저(navigator.webdriver — 검사 도구 · Lighthouse)는 세지 않는다. 숨은 탭(뒤 탭으로 열기 · 미리 그리기)은
 *      화면에 보일 때(visibilitychange → visible) 한 번만 센다.
 *   4. 같은 탭(sessionStorage)에서 같은 글은 한 번만 — 부르기 직전에 적어 연타 · 다시 열기를 막는다.
 *      sessionStorage 를 못 쓰는 곳(사생활 보호 모드 등)은 이 모듈 안 기억(Set)으로 대신한다.
 *   5. 첫 화면 성능: supabase-js 는 lazySupabase() 동적 import 로만 받고, 첫 화면이 끝난 뒤(afterFirstScreen) 부른다.
 *      부르는 쪽(PostArticle.astro)도 이 파일을 동적 import 한다 — 첫 화면 JS 에 들지 않는다.
 * - 오류(함수 없음 404 · 권한 42501 · 회선)는 모두 조용히 넘긴다(콘솔 오류 · 처리되지 않은 거절 없음).
 */
import { afterFirstScreen, lazySupabase } from './lazy-data.ts';

/** sessionStorage 열쇠 앞부분: weiz:pv:{글 번호} */
export const VIEW_KEY_PREFIX = 'weiz:pv:';
/** DB 함수 이름(supabase/post-views.sql PV-3) */
export const VIEW_RPC = 'increment_post_view';

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: unknown }>;
}

/** 시험에서 바꿔 끼우는 환경(기본은 브라우저 전역) */
export interface ViewEnv {
  /** 관리자 미리보기 iframe 안인가 */
  inPreview(): boolean;
  /** 자동화 브라우저인가(navigator.webdriver) */
  automated(): boolean;
  /** 이 브라우저에 관리자 로그인 세션이 있는가 */
  adminSession(): boolean;
  /** 지금 화면에 보이는가(document.visibilityState) */
  visible(): boolean;
  /** 보이게 되면 한 번 부른다 */
  onVisible(fn: () => void): void;
  /** 같은 탭 기록(못 쓰면 null) */
  storage(): Pick<Storage, 'getItem' | 'setItem'> | null;
  /** 첫 화면이 끝나기를 기다린다 */
  ready(): Promise<void>;
  /** DB 연결(설정이 없으면 null) */
  client(): Promise<RpcClient | null>;
}

/** 관리자 로그인 세션 열쇠(supabase-js 기본: sb-{프로젝트}-auth-token). 방문자는 로그인하지 않으므로 있으면 관리자다. */
export const AUTH_KEY = /^sb-[^-]+-auth-token$/;

export function browserEnv(): ViewEnv {
  return {
    inPreview: () => window.parent !== window && new URLSearchParams(location.search).has('preview'),
    automated: () => navigator.webdriver === true,
    adminSession: () => {
      try {
        for (let i = 0; i < localStorage.length; i++) if (AUTH_KEY.test(localStorage.key(i) ?? '')) return true;
        return false;
      } catch {
        return false;
      }
    },
    visible: () => document.visibilityState === 'visible',
    onVisible: (fn) => {
      const on = () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', on);
        fn();
      };
      document.addEventListener('visibilitychange', on);
    },
    storage: () => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    },
    ready: afterFirstScreen,
    client: () => lazySupabase() as Promise<RpcClient | null>,
  };
}

/** 집계기 하나(모듈 기억 · 기다리는 글 목록을 가진다). 시험은 가짜 환경으로 만든다. */
export function createViewRecorder(env: ViewEnv): (postId: number) => void {
  /** sessionStorage 를 못 쓸 때 대신 기억(이 탭에서 이미 센 글) */
  const memory = new Set<number>();
  /** 숨은 탭에서 보이기를 기다리는 글(같은 글에 듣기를 겹쳐 달지 않음) */
  const waiting = new Set<number>();

  const seen = (id: number): boolean => {
    if (memory.has(id)) return true;
    try {
      return env.storage()?.getItem(VIEW_KEY_PREFIX + id) != null;
    } catch {
      return false;
    }
  };
  const mark = (id: number): void => {
    memory.add(id);
    try {
      env.storage()?.setItem(VIEW_KEY_PREFIX + id, '1');
    } catch {
      // 저장 공간이 막혀도 모듈 기억(memory)으로 막는다
    }
  };

  const send = async (id: number): Promise<void> => {
    await env.ready();
    // 기다리는 사이 다른 길(창 → 정적 글 등)이 먼저 셌으면 부르지 않는다
    if (seen(id)) return;
    mark(id);
    const sb = await env.client();
    if (!sb) return;
    await sb.rpc(VIEW_RPC, { p_post_id: id });
  };

  const run = (id: number): void => {
    void send(id).catch(() => undefined);
  };

  return (postId: number) => {
    try {
      if (!Number.isSafeInteger(postId) || postId <= 0) return;
      if (env.inPreview() || env.adminSession() || env.automated()) return;
      if (seen(postId)) return;
      if (env.visible()) return run(postId);
      if (waiting.has(postId)) return;
      waiting.add(postId);
      env.onVisible(() => {
        waiting.delete(postId);
        run(postId);
      });
    } catch {
      // 집계는 화면에 영향을 주지 않는다
    }
  };
}

let recorder: ((postId: number) => void) | null = null;

/** 방문자가 글 하나를 열었다. 반환값 없음, 오류는 모두 안에서 삼킨다. */
export function recordPostView(postId: number): void {
  try {
    recorder ??= createViewRecorder(browserEnv());
    recorder(postId);
  } catch {
    // 브라우저 전역을 못 읽는 곳(빌드 등) — 세지 않는다
  }
}
