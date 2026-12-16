/**
 * 실제 길(원장님 승인 · 총괄 절차서 뒤에만): 설치된 서버 함수 ai-extract · ai-write 를 관리자 시험 계정으로 부른다(관리자 화면과 같은 권한 — 공개 anon 키 + 계정 토큰).
 * trial.mjs 가 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 둘 다 있을 때만 만든다. 이 도구는 서버 설치 · 비밀 값 · 상한 · 스위치를 바꾸지 않는다.
 * 쓰기: 없음(서버 함수가 ai_runs 에 기록하는 것뿐). 읽기: ai_runs 그 줄의 토큰(관리자 읽기 정책) — 비용 어림에.
 * 값(이름만 — 값은 어디에도 적지 않는다): PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY(.env 또는 환경 값), WEIZ_TRIAL_EMAIL · WEIZ_TRIAL_PASSWORD(환경 값만).
 * 이 파일은 아직 한 번도 돌리지 않았다(P8 — 실제 호출 없음).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function envFile(root) {
  const file = path.join(root, '.env');
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

export function liveBackend({ root }) {
  const fileEnv = envFile(root);
  const base = (process.env.PUBLIC_SUPABASE_URL || fileEnv.PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const anon = process.env.PUBLIC_SUPABASE_ANON_KEY || fileEnv.PUBLIC_SUPABASE_ANON_KEY;
  if (!/^https:\/\//.test(base) || !anon) throw new Error('PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY 가 없습니다(.env 또는 환경 값)');
  let token = null;
  const headers = (extra = {}) => ({
    apikey: anon,
    Authorization: `Bearer ${token ?? anon}`,
    ...extra,
  });

  async function fn(name, body) {
    const r = await fetch(`${base}/functions/v1/${name}`, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: r.status, body: json };
  }
  async function tokens(runId) {
    if (typeof runId !== 'number') return null;
    const r = await fetch(`${base}/rest/v1/ai_runs?select=tokens_prompt,tokens_output,tokens_thought&id=eq.${runId}`, { headers: headers() });
    if (!r.ok) return null;
    const row = (await r.json().catch(() => null))?.[0];
    return row
      ? {
          prompt: row.tokens_prompt,
          output: row.tokens_output,
          thought: row.tokens_thought ?? 0,
        }
      : null;
  }

  return {
    mode: 'live',
    async login() {
      const email = process.env.WEIZ_TRIAL_EMAIL;
      const password = process.env.WEIZ_TRIAL_PASSWORD;
      if (!email || !password) throw new Error('WEIZ_TRIAL_EMAIL · WEIZ_TRIAL_PASSWORD 환경 값이 없습니다(값은 파일에 적지 않는다)');
      const r = await fetch(`${base}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: anon, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.access_token) throw new Error('시험 계정 로그인 실패');
      token = j.access_token;
      return true;
    },
    async extract(request) {
      const r = await fn('ai-extract', request);
      return { ...r, tokens: await tokens(r.body?.run_id) };
    },
    async write(request) {
      const r = await fn('ai-write', request);
      return { ...r, tokens: await tokens(r.body?.run_id) };
    },
  };
}
