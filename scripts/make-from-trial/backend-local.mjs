/**
 * 가짜 응답 길: 서버 함수 ai-extract 의 handle() 을 이 PC 에서 메모리 의존(가짜 로그인 · 기록)으로 부른다 — 네트워크 · 키 · DB 없음.
 * 제미나이 대신 묶음의 가짜 응답(fake/F*.json)을 돌려준다. 보낸 글에 없는 _needs 항목은 뺀다(AI 는 본 것만 쓴다).
 * 문장 만들기(ai-write)는 가짜 길에서 부르지 않는다(세기만 — 실제 판에서만).
 */
import { handle } from '../../supabase/functions/ai-extract/handler.ts';
import { readSent, trimFake } from './lib.mjs';

const ENV = {
  AI_EXTRACT_MODE: 'live',
  GEMINI_API_KEY: '[가짜]키',
  AI_EXTRACT_FILES: 'on',
};
const CENTER_NAME = '송도센터';

const geminiOk = (data) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [
        {
          content: { parts: [{ text: JSON.stringify(data) }] },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: {
        promptTokenCount: 0,
        candidatesTokenCount: 0,
        thoughtsTokenCount: 0,
      },
    }),
});

function deps(fake, centerId, seen) {
  return {
    env: ENV,
    userId: async () => 'u-trial',
    admin: async () => ({ role: 'manager', center_id: centerId }),
    centerName: async (c) => (c === centerId ? CENTER_NAME : null),
    centerNames: async () => [CENTER_NAME],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 1, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async (_url, init) => {
      const sent = readSent(String(init?.body ?? ''));
      seen.push(sent);
      return geminiOk(trimFake(fake, sent.text, sent.files.length > 0));
    },
    now: () => Date.UTC(2026, 11, 16, 3, 0),
    sleep: async () => {},
    log: () => {},
  };
}

export function fakeBackend({ centerId }) {
  return {
    mode: 'fake',
    async login() {
      return true;
    },
    /** 자료 읽기 한 번. fake = 그 묶음의 가짜 응답 */
    async extract(request, fake) {
      const seen = [];
      const r = await handle('POST', 'Bearer t-trial', async () => request, deps(fake, centerId, seen));
      return {
        status: r.status,
        body: r.body,
        sentText: seen.map((s) => s.text).join('\n') || undefined,
        tokens: null,
        usd: 0,
      };
    },
    write: null,
  };
}
