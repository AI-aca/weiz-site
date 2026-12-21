/**
 * 실제 길: 설치된 서버 함수 ai-write 를 관리자 시험 계정으로 부른다(관리자 화면과 같은 권한 — 공개 anon 키 + 그 계정 토큰, RLS 그대로).
 * 수업 살펴보기 도구(../class-look-trial/backend-live.mjs)와 같은 꼴이고 그 파일은 바꾸지 않는다. 다른 점:
 *   - 설명회 · 행사 임시 글은 짝 일정이 있어야 해(posts_event_required) 관리자 화면과 같은 DB 함수 event_notice_create(상태 draft)로 만든다.
 *   - 학습노트 임시 글은 template study_note · 분류 "학습노트 및 우수일기".
 *   - 일반 공지 임시 글은 template general_notice · 분류 "일반 공지"(type notice). 센터 이모저모 임시 글은 틀 없음(template null) · 분류 "센터 이모저모"(type story).
 *   - 끊긴 예약 줄 되살리기(runsForPost)는 이 네 틀의 ai_runs 만 본다.
 * 하는 쓰기: 저장소 media 에 가린 노트 · 이모저모 사진 올리기, 임시 일정 · 임시 글(status draft) 만들기 · 고치기. 그 밖의 표 · 상한 · 비밀 값은 바꾸지 않는다.
 * 읽기: admins(시험 계정 권한 확인), ai_limits(지금 값 보이기만), ai_runs(그 호출의 가린 요청 · 토큰 — 관리자 읽기 정책).
 * 값(이름만 — 값은 어디에도 적지 않는다): PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY(환경 값 또는 .env),
 *   WEIZ_TRIAL_EMAIL · WEIZ_TRIAL_PASSWORD(환경 값만).
 * 오류는 첫 줄(방법 · 경로 · 상태 · 메시지)만 던진다 — 요청 머리(키 · 토큰)를 오류 글에 넣지 않는다.
 */
import { randomUUID } from 'node:crypto';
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

const firstLine = (s) => String(s ?? '').split(/\r?\n/)[0].slice(0, 200);

export function liveBackend({ centerId, root, env = process.env }) {
  const fileEnv = envFile(root);
  const base = (env.PUBLIC_SUPABASE_URL || fileEnv.PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const anon = env.PUBLIC_SUPABASE_ANON_KEY || fileEnv.PUBLIC_SUPABASE_ANON_KEY;
  if (!/^https:\/\//.test(base) || !anon) throw new Error('PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY 가 없습니다(환경 값 또는 .env)');
  const year = new Date().getFullYear();
  let token = null;

  const headers = (extra = {}) => ({ apikey: anon, Authorization: `Bearer ${token ?? anon}`, ...extra });
  const publicUrl = (p) => `${base}/storage/v1/object/public/media/${p}`;

  async function rest(method, pathAndQuery, body, prefer) {
    const r = await fetch(`${base}/rest/v1/${pathAndQuery}`, {
      method,
      headers: headers({ 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) }),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!r.ok) throw new Error(firstLine(`${method} ${pathAndQuery.split('?')[0]} ${r.status} ${json?.message ?? ''}`.trim()));
    return json;
  }

  return {
    mode: 'live',
    async login() {
      const email = env.WEIZ_TRIAL_EMAIL;
      const password = env.WEIZ_TRIAL_PASSWORD;
      if (!email || !password) throw new Error('WEIZ_TRIAL_EMAIL · WEIZ_TRIAL_PASSWORD 환경 값이 없습니다(값은 파일에 적지 않는다)');
      const r = await fetch(`${base}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: anon, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const j = await r.json().catch(() => null);
      // 이메일 · 비밀번호 로그인이 꺼진 프로젝트면 여기서 멈춘다(보고서 "시험 계정 로그인" 절 — 대신 쓸 길은 제안만)
      if (!r.ok || !j?.access_token) throw new Error(firstLine(`시험 계정 로그인 실패 ${r.status} ${j?.error_code ?? j?.error ?? ''}`.trim()));
      token = j.access_token;
      const rows = await rest('GET', `admins?select=role,center_id,is_active&id=eq.${encodeURIComponent(j.user.id)}`);
      const me = rows?.[0];
      if (!me) throw new Error('시험 계정이 관리자가 아닙니다');
      if (me.is_active === false) throw new Error('시험 계정이 비활성 관리자입니다');
      if (me.role !== 'owner' && me.center_id !== centerId) throw new Error(`시험 계정이 ${centerId} 센터를 다룰 수 없습니다`);
      return true;
    },
    async limits() {
      const rows = await rest('GET', 'ai_limits?select=enabled,per_user_day,per_center_day,total_day,per_post_tries&id=eq.1');
      return rows?.[0] ?? null;
    },
    async upload(bytes) {
      const p = `${centerId}/posts/${year}/${randomUUID()}.webp`;
      const r = await fetch(`${base}/storage/v1/object/media/${p}`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'image/webp', 'cache-control': 'max-age=31536000', 'x-upsert': 'false' }),
        body: bytes,
      });
      if (!r.ok) throw new Error(`사진 올리기 실패 ${r.status}`);
      return publicUrl(p);
    },
    async createEventPost(event, row) {
      const p_event = { center_id: centerId, kind: event.kind, title: event.title, event_at: event.event_at, ends_at: event.ends_at ?? '', location: event.location ?? '', target: event.target ?? '' };
      const p_post = { category: row.category, title: row.title, summary: row.summary ?? '', body: row.body ?? '', images: [], template_data: row.template_data };
      const id = await rest('POST', 'rpc/event_notice_create', { p_event, p_post, p_status: 'draft' });
      const postId = Number(id);
      const got = await rest('GET', `posts?select=event_id&id=eq.${postId}`);
      return { postId, eventId: got?.[0]?.event_id ?? null };
    },
    async createPost(row) {
      const rows = await rest('POST', 'posts?select=id', row, 'return=representation');
      return rows[0].id;
    },
    async savePost(id, values) {
      // 상태는 보내지 않는다(임시저장 그대로). 임시저장 글만 고친다
      const rest_ = { ...values };
      delete rest_.status;
      const rows = await rest('PATCH', `posts?id=eq.${Number(id)}&status=eq.draft&select=id`, rest_, 'return=representation');
      if (!rows?.length) throw new Error(`임시 글 ${id} 을 고치지 못했습니다(임시저장 상태가 아님)`);
    },
    async invoke(body) {
      let r;
      try {
        r = await fetch(`${base}/functions/v1/ai-write`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
      } catch {
        return { ok: false, reason: 'transport', code: 'fetch_failed' };
      }
      const j = await r.json().catch(() => null);
      return j && typeof j === 'object' ? j : { ok: false, reason: 'transport', code: `http_${r.status}` };
    },
    /** 이 글의 ai_runs 줄(장부 예약 줄 채우기 — 관리자 읽기 정책) */
    async runsForPost(postId) {
      const rows = await rest('GET', `ai_runs?select=id,tokens_prompt,tokens_output,tokens_thought,outcome&post_id=eq.${Number(postId)}&template=in.(event_notice,study_note,general_notice,center_misc)&order=id.asc`);
      return Array.isArray(rows) ? rows : [];
    },
    async run(runId) {
      const rows = await rest('GET', `ai_runs?select=input_masked,memo_masked,outcome,latency_ms,tokens_prompt,tokens_output,tokens_thought,model,error_code&id=eq.${Number(runId)}`).catch(() => null);
      return rows?.[0] ?? null;
    },
  };
}
