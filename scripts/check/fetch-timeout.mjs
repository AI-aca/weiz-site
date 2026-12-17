/**
 * 연결 시간 제한 규칙(2026-12-17). src/lib/supabase.ts 가 모든 요청에 10초를 걸어 서버 함수(AI 60~100초)가
 * 화면에서 10.0초에 끊기던 것을 다시 못 지나가게 한다. rules.mjs 가 쓰고 selftest.mjs 가 통과 · 실패 예시로 시험한다.
 *
 * 1. supabase-timeout(src/lib/supabase.ts):
 *    - 공통 제한을 모든 요청에 바로 거는 꼴(AbortSignal.timeout(REQUEST_TIMEOUT_MS))이 없어야 한다
 *    - '/functions/v1/' 주소는 FUNCTION_TIMEOUT_MS 를 돌려주고, 그 값은 Supabase 서버 함수 요청 대기 상한(150초) 이상
 *    - 연결의 fetch 는 timeoutFor(주소별 제한)를 거쳐야 한다
 * 2. fn-invoke-signal(src 의 시험 아닌 코드): supabase.functions.invoke(...) 는 부르는 쪽 제한(signal)을 넘긴다 —
 *    연결의 바닥 제한(160초)에만 기대면 늦음 안내 없이 오래 멈춘다.
 */

/** Supabase 서버 함수 요청 대기 상한(ms) — 이보다 짧게 끊으면 서버가 끝낸 결과를 화면이 못 받는다 */
export const SUPABASE_FUNCTION_LIMIT_MS = 150_000;

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** @returns {{ line: number, message: string }[]} */
export function checkSupabaseTimeout(_file, text) {
  const findings = [];
  const flat = /AbortSignal\.timeout\(\s*REQUEST_TIMEOUT_MS\s*\)/.exec(text);
  if (flat) {
    findings.push({
      line: lineOf(text, flat.index),
      message:
        '연결의 공통 제한(REQUEST_TIMEOUT_MS 10초)을 모든 요청에 바로 걸고 있습니다. 서버 함수(AI 60~100초)가 화면에서 10초에 끊기고 서버는 끝까지 돌아 비용 · 횟수만 쓰입니다(2026-12-17). 요청마다 timeoutFor(주소, 방법)로 제한을 고르세요.',
    });
  }
  const route = /startsWith\(\s*['"]\/functions\/v1\/['"]\s*\)\s*\)\s*return\s+FUNCTION_TIMEOUT_MS\b/.exec(text);
  if (!route) {
    findings.push({
      line: 1,
      message: "timeoutFor 에서 '/functions/v1/' 주소가 FUNCTION_TIMEOUT_MS 를 돌려주지 않습니다. 서버 함수는 공통 10초가 아니라 부르는 쪽 제한(AI_WAIT_MS 등)을 따르고, 바닥 제한은 FUNCTION_TIMEOUT_MS 하나입니다.",
    });
  }
  const value = /export\s+const\s+FUNCTION_TIMEOUT_MS\s*=\s*([\d_]+)\s*;/.exec(text);
  const ms = value ? Number(value[1].replaceAll('_', '')) : NaN;
  if (!(ms >= SUPABASE_FUNCTION_LIMIT_MS)) {
    findings.push({
      line: value ? lineOf(text, value.index) : 1,
      message: `FUNCTION_TIMEOUT_MS 가 ${Number.isNaN(ms) ? '숫자로 정해져 있지 않습니다' : `${ms}ms 입니다`}. Supabase 서버 함수 요청 대기 상한(${SUPABASE_FUNCTION_LIMIT_MS}ms) 이상이어야 서버가 끝낸 결과를 화면이 받습니다(부르는 쪽 제한 AI_WAIT_MS 150초보다도 길게).`,
    });
  }
  if (!/timeout\(\s*timeoutFor\(/.test(text)) {
    findings.push({
      line: 1,
      message: '연결의 fetch 가 timeoutFor(주소별 제한)를 거치지 않습니다. createClient 의 global.fetch 는 makeFetchWithTimeout 으로 만든 것을 쓰세요.',
    });
  }
  return findings;
}

/** 시험 · 시험 도구가 아닌 src 코드 */
export const isInvokeTarget = (f) => f.startsWith('src/') && /\.(astro|ts|tsx|js|mjs)$/.test(f) && !/(^|\/)(tests|__tests__)\//.test(f) && !/\.(test|e2e|spec)\.[a-z]+$/.test(f);

/** @returns {{ line: number, message: string }[]} */
export function checkInvokeSignal(_file, text) {
  const findings = [];
  const re = /\.functions\.invoke\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    // 부르기 괄호 끝까지(괄호 짝)
    let depth = 0;
    let end = m.index + m[0].length - 1;
    for (; end < text.length; end++) {
      const c = text[end];
      if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    const args = text.slice(m.index, end + 1);
    if (!/\bsignal\s*[:,}]/.test(args)) {
      findings.push({
        line: lineOf(text, m.index),
        message:
          'supabase.functions.invoke 에 부르는 쪽 제한(signal)이 없습니다. 연결은 서버 함수를 160초 바닥 제한까지만 기다리므로, AbortController 로 제한(예: ai-write.ts AI_WAIT_MS)을 걸고 넘으면 "응답이 늦어" 안내를 보이세요(ai-write.ts callAiWrite · accounts.ts callAccounts 같은 꼴).',
      });
    }
  }
  return findings;
}
