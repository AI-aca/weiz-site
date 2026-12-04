/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Supabase 프로젝트 주소. 없으면 빌드는 폴백 데이터로, 브라우저 조회는 생략된다. */
  readonly PUBLIC_SUPABASE_URL?: string;
  /** Supabase anon key(공개 가능). 관리자용 비밀 키는 어디에도 넣지 않는다. */
  readonly PUBLIC_SUPABASE_ANON_KEY?: string;
  /** 사이트 기본 주소(도메인 확정 후). */
  readonly PUBLIC_SITE_URL?: string;
  /** 네이버 서치어드바이저 소유 확인 메타 태그의 content 값(선택, 통합 메인에만 출력). docs/17 */
  readonly PUBLIC_NAVER_SITE_VERIFICATION?: string;
  /** 구글 서치 콘솔 소유 확인 메타 태그의 content 값(선택, 통합 메인에만 출력). docs/17 */
  readonly PUBLIC_GOOGLE_SITE_VERIFICATION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
