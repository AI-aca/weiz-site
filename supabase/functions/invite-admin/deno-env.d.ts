/**
 * 저장소의 타입 검사(npm run check → astro check)가 Deno 함수 파일도 읽기 때문에,
 * Deno 실행 환경에만 있는 이름(Deno 전역, npm: 지정자)의 타입을 알려 준다. 배포·실행에는 쓰이지 않는다.
 */
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

declare module 'npm:@supabase/supabase-js@2.119.2' {
  import type { SupabaseClient, SupabaseClientOptions } from '@supabase/supabase-js';

  export function createClient(url: string, key: string, options?: SupabaseClientOptions<'public'>): SupabaseClient;
}
