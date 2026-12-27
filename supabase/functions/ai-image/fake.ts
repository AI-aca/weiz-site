/**
 * 가짜 응답 묶음(AI_IMAGE_MODE=fake, 단위 · 화면 시험). 제미나이를 부르지 않고 generateContent 와 같은 모양으로 답한다.
 * 그림 모델 주소(MODEL)에는 48×32 정물 PNG(네이비 #244478 바탕 + 황동 원 · 흰 종이 — 사이트 남색을 조금 뺀 톤, 다듬기 9차), 검사 모델 주소(CHECK_MODEL)에는 검사 JSON.
 * 가짜 모드도 요청 만들기 · 응답 해석 · 그림 머리 검사 · 기록 길이 실제와 같게 돈다.
 *
 * 요청 힌트(theme_hint — 보통 글 제목)에 아래 표시가 있으면 그 경우를 흉내 낸다
 *   [가짜:글자]   검사가 has_text true  → 불합격(rejected, flags text)
 *   [가짜:사람]   검사가 has_person true → 불합격(flags person)
 *   [가짜:로고]   검사가 has_logo true  → 불합격(flags logo)
 *   [가짜:색틀림] 밝은 회색 바탕 그림 + 검사 edge_navy false → 불합격(flags edge). 화면 checkEdgeNavy 도 거절하는 그림
 *   [가짜:한도]   그림 모델 429 RESOURCE_EXHAUSTED(1순위 두 번 · 2순위 한 번) → limit_google
 *   [가짜:고장]   그림 모델 503(1순위 두 번 · 2순위 한 번) → error
 *   [가짜:2순위]  그림 · 검사 모두 1순위는 503 두 번, 2순위가 답함(model-fallback.ts) → 통과, 응답 model · check_model 은 2순위
 * 힌트 글자는 그림 지시에 들어가지 않으므로(prompt.ts) 경우는 handler 가 힌트로 골라 fakeFetch(경우)를 만든다.
 */
import { FALLBACK_MODEL } from '../_shared/model-fallback.ts';
import { CHECK_MODEL, MODEL } from './config.ts';
import type { FetchLike } from './gemini.ts';

export const FAKE_MARKS = ['글자', '사람', '로고', '색틀림', '한도', '고장', '2순위'] as const;
export type FakeCase = (typeof FAKE_MARKS)[number] | 'pass';

/** 48×32 정물 PNG(네이비 #244478 바탕 · 황동 원 · 흰 종이 사다리꼴 · 받침 #2E5594), 222바이트 — 옛 #152E58 · #2A4A80 판을 새 톤으로 바꿈(다듬기 9차) */
export const FAKE_IMAGE_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAkElEQVRYw+3WwQmAMAyF4Q7j2Sk8e3MXB3ECt3EVb4IDWChIsTFtoNGgD/5jDh8thLimG03lAAIIIIAAqgVa5t4EyDvSXgORGsa0b6siiNHcmRRBWQ1psgXymtAPQIWa2HRqpCatFwJI8l8ik8oeeghUuKlJTbkpA2qH6RKpScf4aoJimdRRAYQDDSCAvgc6AO0wJEcvJfUGAAAAAElFTkSuQmCC';
/** 같은 정물, 밝은 회색(#D8D8D8) 바탕 — 네이비가 아닌 그림 */
export const FAKE_IMAGE_LIGHT_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAAjUlEQVR42u3WwQnAIAwFUOfpKD04U2dxGzfoDN4EB+ihUETTaMC00v7wjzk8Eggx+2RlAAIIIIAAGgXyzk4B8s7WeQ1EahhTikERxGjuTIqgpoY0zQVKMZz5AahTk5sujdSkNSGAJPsSmVTu0EOgzktNavpNDdCybkVITd3GZyQol0kdA0B40AAC6HugA6aUdnmUEFA6AAAAAElFTkSuQmCC';

/** 힌트 표시 → 경우 */
export function fakeCase(hint: string): FakeCase {
  for (const m of FAKE_MARKS) if (hint.includes(`[가짜:${m}]`)) return m;
  return 'pass';
}

const usage = { promptTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 0 };
const ok200 = (parts: unknown[]) => JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: usage, modelVersion: 'fake' });
const geminiError = (code: number, status: string) => JSON.stringify({ error: { code, message: '[가짜] 오류', status } });
const reply = (status: number, text: string) => ({ status, text: async () => text });

/** 경우별 검사 답 */
export function fakeCheck(c: FakeCase) {
  return {
    has_person: c === '사람',
    has_text: c === '글자',
    has_logo: c === '로고',
    edge_navy: c !== '색틀림',
    reason: c === 'pass' || c === '2순위' ? '' : `가짜 검사: ${c}`,
  };
}

/** 주소의 모델 이름이 이것인가 */
const isModel = (url: string, model: string) => url.includes(`/models/${encodeURIComponent(model)}:`);

/** 경우 하나에 맞춘 가짜 fetch(주소의 모델 이름으로 그림 · 검사를 나눈다) */
export function fakeFetch(c: FakeCase): FetchLike {
  return async (url) => {
    if (c === '2순위' && (isModel(url, MODEL) || isModel(url, CHECK_MODEL))) return reply(503, geminiError(503, 'UNAVAILABLE'));
    if (isModel(url, CHECK_MODEL) || isModel(url, FALLBACK_MODEL[CHECK_MODEL])) {
      return reply(200, ok200([{ text: JSON.stringify(fakeCheck(c)) }]));
    }
    if (isModel(url, MODEL) || isModel(url, FALLBACK_MODEL[MODEL])) {
      if (c === '한도') return reply(429, geminiError(429, 'RESOURCE_EXHAUSTED'));
      if (c === '고장') return reply(503, geminiError(503, 'UNAVAILABLE'));
      const data = c === '색틀림' ? FAKE_IMAGE_LIGHT_PNG : FAKE_IMAGE_PNG;
      return reply(200, ok200([{ inlineData: { mimeType: 'image/png', data } }]));
    }
    return reply(404, geminiError(404, 'NOT_FOUND'));
  };
}
