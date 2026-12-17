/**
 * AI 스위치 읽기(관리자 점검 1218 F1): ai_limits.enabled — 비상 스위치(supabase/ai-write.sql 7B). false 이면 서버 ai_run_begin 이
 * 모든 AI 요청(글 만들기 · 자료 읽기 · 대표 이미지)을 ai_off 로 거절한다. 화면은 들어갈 때 이 값을 읽어 미리 알린다.
 *
 * - 읽기 정책 ai_limits_read(select, authenticated): 활성 관리자 모두(총괄 · 센터 관리자) — supabase/ai-write.sql 7B · google-auth.sql GA-5.
 * - 돌려주는 값: true(켜짐) · false(꺼짐 — 이때만 화면이 AI 단추 · 남은 횟수를 숨기고 직접 쓰기로 안내) ·
 *   null(못 읽음 · 줄 없음 · 모양이 다름 · 늦음 — 꺼짐으로 단정하지 않고 지금 화면 그대로. 누르면 서버가 판단한다).
 * - 던지지 않는다. 읽기만 한다(DB 를 바꾸지 않는다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** 이보다 늦으면 못 읽음(null) — 화면을 오래 막지 않는다 */
export const AI_SWITCH_WAIT_MS = 4000;

export async function readAiEnabled(supabase: SupabaseClient, waitMs = AI_SWITCH_WAIT_MS): Promise<boolean | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = (async () => {
      const { data, error } = await supabase.from('ai_limits').select('enabled').eq('id', 1).maybeSingle();
      if (error || !data) return null;
      const v = (data as { enabled?: unknown }).enabled;
      return typeof v === 'boolean' ? v : null;
    })();
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    return await Promise.race([read, late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 꺼짐 안내(쉬운 말 — 직접 쓰기로 이어 준다) */
export const AI_OFF_TEXT = {
  title: '지금은 AI 글 만들기가 꺼져 있습니다.',
  /** 글 만들기 주요 정보 걸음(AI 를 붙인 틀) */
  write: '이 글은 직접 쓰기로 작성합니다. 제목 · 본문을 칸에 직접 써 주세요.',
  /** 글 만들기 주요 정보 걸음(입시정보 — 제목은 다음 걸음 미리보기에서 적는다) */
  writeAdmission: '이 글은 직접 쓰기로 작성합니다. 아래 본문 칸에 글을 쓰고, 다음 걸음(미리보기)에서 제목을 적어 주세요.',
  /** 글 만들기 만들기 걸음 */
  make: '이 걸음은 건너뛰고 직접 쓰기로 작성합니다. [직접 쓰기]를 누르면 주요 정보의 본문 칸으로 갑니다.',
  /** 자료로 만들기 */
  makeFrom: '자료로 만들기는 AI 가 자료를 읽어 칸을 채우는 기능이라 지금은 쓸 수 없습니다. [직접 쓰기]를 눌러 틀을 고르고 직접 써 주세요.',
  /** 자료로 만들기 — 늦은 꺼짐 응답이 왔는데 이미 적은 메모 · 고른 파일이 있을 때 */
  makeFromKeep: '자료로 만들기는 AI 가 자료를 읽어 칸을 채우는 기능이라 지금은 쓸 수 없습니다. 적어 둔 메모는 아래 칸에 그대로 두었으니 복사해 [직접 쓰기]로 옮겨 주세요.',
  /** 입시정보 목록 */
  admission: '[새 입시정보 직접 쓰기]로 직접 써 주세요.',
  direct: '직접 쓰기',
} as const;
