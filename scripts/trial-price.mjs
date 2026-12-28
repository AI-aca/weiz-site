/**
 * 실제 시험 도구 공통 — 답한 모델의 단가 고르기(원장님 결정 2026-12-28: 1순위가 막히면 2순위 모델이 답한다. 서버 supabase/functions/_shared/model-fallback.ts).
 * 네트워크 · 파일 읽기 없음(시험: trial-price.test.mjs).
 */

/** 2순위 글 모델의 공식 일반(Standard) 단가(백만 토큰 달러, 구글 모델 문서 2026-12-28) — 하한으로만 쓴다(반값 묶음 단가가 파일에 들어와도 적게 세지 않게) */
export const SECOND_FLOOR = Object.freeze({ 'gemini-helium': Object.freeze({ input_per_m: 1.5, output_per_m: 7.5 }) });

/**
 * 결과 파일에 적는 답한 모델. 성공 · 불합격 응답은 model, 실패 응답은 2순위를 불렀다는 표시(fallback — 시험 스위치 AI_TRIAL_SKIP_PRIMARY 때만 옴)의 모델,
 * 둘 다 없으면 begun(기록 시작 모델 — 모르면 null). fallback 표시가 있으면 함께 적는다
 */
export function answeredBy(res, begun = null) {
  const fb = res?.fallback;
  return { model: res?.model ?? fb?.model ?? begun, ...(fb ? { fallback: { model: fb.model, from_error: fb.from_error } } : {}) };
}

const good = (v) => Number.isFinite(v) && v > 0;

/**
 * 답한 모델(서버 응답 model)의 단가. 가격 파일에 그 모델 줄이 있으면 그 값(하한 이상), 없거나 이상하거나 모르는 모델이면 1순위 단가 그대로(더 비싼 쪽 — 적게 세지 않게).
 * primary = 도구가 이미 정한 1순위 단가, primaryModel = 1순위 모델 이름
 */
export function answerPrice(prices, answered, primary, primaryModel) {
  const row = prices?.models?.[answered];
  const floor = SECOND_FLOOR[answered];
  if (!answered || answered === primaryModel || !floor || !good(row?.input_per_m) || !good(row?.output_per_m)) return primary;
  return { ...primary, model: answered, input_per_m: Math.max(row.input_per_m, floor.input_per_m), output_per_m: Math.max(row.output_per_m, floor.output_per_m) };
}
