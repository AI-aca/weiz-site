/**
 * 1순위 모델이 막혔을 때 2순위 모델로 넘어가기(원장님 결정 2026-12-28) — ai-write · ai-extract · ai-image 가 함께 쓴다. 순수 모듈.
 *
 * - 넘어가는 때는 "모델 쪽이 막힘"뿐이다: 그 모델을 찾을 수 없음(404) · 한도(429) · 구글 서버 오류(500 · 502 · 503 · 504).
 *   잘못된 요청(400) · 키(401 · 403) · 결제(402) · 안전 차단 · 답 모양 오류 · 우리 자동 검사 불합격 · 연결 끊김 · 우리 쪽 시간 한도에는 넘어가지 않는다.
 * - 같은 모델 다시 부르기(함수마다 gemini.ts 의 규칙 그대로)를 먼저 하고, 그래도 막히면 2순위로 한 번만 부른다. 2순위는 다시 부르지 않는다.
 * - 시간 한도(110초)는 1순위 · 다시 부르기 · 2순위가 함께 쓴다. 남은 시간이 FALLBACK_MIN_LEFT_MS 보다 적으면 넘어가지 않는다.
 * - 2순위가 쓴 결과도 1순위와 같은 자동 검사를 거친다(handler 가 모델을 가리지 않고 검사한다).
 * - 한 번 누르면 기록 한 줄 · 횟수 한 번이다. ai_runs.model 은 시작할 때 적어 1순위로 남고(DB 가 마칠 때 바꾸는 것을 거절),
 *   2순위를 불렀으면 ai_runs.checks 에 fallback { model, from_error } 를 남긴다. 이 칸이 없으면 ai_runs.model 이 부른 모델이다.
 */

/** 1순위 → 2순위. 요청 모양 · 생각 정도 · 그림 크기는 그대로 보낸다(구글 모델 문서 2026-12-28 확인: 2순위도 같은 값을 받음) */
export const FALLBACK_MODEL: Readonly<Record<string, string>> = {
  'gemini-4-neon': 'gemini-helium',
  'gemini-nano-banana-3': 'gemini-nano-banana-2.1',
};

/** "모델 쪽이 막힘"으로 보는 HTTP 상태 */
export const FALLBACK_STATUS: readonly number[] = [404, 429, 500, 502, 503, 504];

/** 2순위로 넘어갈 때 남아 있어야 하는 시간 */
export const FALLBACK_MIN_LEFT_MS = 30_000;

/** 부를 2순위(모델 이름 · 주소) */
export interface FallbackTarget {
  model: string;
  url: string;
}

/** 2순위를 불렀다는 기록: 부른 모델 · 1순위의 마지막 오류 코드(정해진 낱말만) */
export interface FallbackUsed {
  model: string;
  from_error: string;
}

/** 1순위 모델의 2순위. 정해 둔 것이 없으면 undefined(넘어가지 않음) */
export function fallbackTarget(model: string, endpoint: (model: string) => string): FallbackTarget | undefined {
  const next = FALLBACK_MODEL[model];
  return next ? { model: next, url: endpoint(next) } : undefined;
}

/** 이 응답 상태와 남은 시간이면 2순위로 넘어가도 되나 */
export const canFallback = (status: number, leftMs: number): boolean => FALLBACK_STATUS.includes(status) && leftMs >= FALLBACK_MIN_LEFT_MS;

/** 기록(ai_runs.checks)에 2순위 표시를 더한다. 1순위만 불렀으면 받은 값 그대로 */
export function withFallback(checks: unknown, used: { fallback?: FallbackUsed; check_fallback?: FallbackUsed }): unknown {
  const marks = Object.fromEntries(Object.entries(used).filter(([, v]) => v));
  return Object.keys(marks).length ? { ...((checks ?? {}) as Record<string, unknown>), ...marks } : checks;
}
