/**
 * 이 PC 가짜 길: 서버 함수 흐름(handler.ts handle)을 그대로 부르고, 로그인 · 글 · 일정 · 저장소 · 기록은 메모리에 둔다.
 * AI_WRITE_MODE=fake 라 제미나이를 부르지 않는다(fake.ts · note-fake.ts 가짜 응답). 운영 DB · 저장소 · 네트워크를 쓰지 않는다.
 * 열린 틀은 시험할 다섯 틀(event_notice · study_note · general_notice · center_misc · newsletter)만 — 실제 판에서 비밀 값 AI_WRITE_TEMPLATES 에 더할 것과 같다.
 */
import { randomUUID } from 'node:crypto';
import { handle } from '../../supabase/functions/ai-write/handler.ts';

const BASE = 'http://127.0.0.1:54321/storage/v1/object/public/media/';

export function localBackend({ centerId, templates = 'event_notice,study_note,general_notice,center_misc,newsletter' }) {
  const posts = new Map();
  const events = new Map();
  const files = new Map();
  const runs = new Map();
  let nextPost = 9001;
  let nextRun = 1;
  const counter = { invokes: 0 };

  const deps = {
    env: { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: templates },
    userId: async (h) => (h === 'Bearer local-trial' ? 'u-trial' : null),
    admin: async (id) => (id === 'u-trial' ? { role: 'manager', center_id: centerId, is_active: true } : null),
    centerName: async (c) => (c === centerId ? '[가짜] 시험 센터' : null),
    post: async (id) => {
      const p = posts.get(id);
      return p ? { center_id: p.center_id, template: p.template, category: p.category ?? null, photo_checks: p.template_data?.photo_checks } : null;
    },
    schoolNames: async () => [],
    begin: async (args) => {
      const used = [...runs.values()].filter((r) => r.p_post_id !== null && r.p_post_id === args.p_post_id).length;
      if (args.p_post_id !== null && used >= 3) return { data: null, error: { code: 'P0001', message: 'ai_limit_post' } };
      const run_id = nextRun++;
      runs.set(run_id, { ...args, outcome: 'started' });
      return { data: { run_id, tries_left: args.p_post_id === null ? null : 3 - used - 1 }, error: null };
    },
    finish: async (args) => {
      const r = runs.get(args.p_run_id);
      if (r) Object.assign(r, args, { outcome: args.p_outcome });
      return { error: null };
    },
    fetch: async () => ({ status: 500, text: async () => '' }),
    now: () => Date.now(),
    sleep: async () => {},
    log: () => {},
    mediaBase: BASE,
    photo: async (path) => files.get(path) ?? null,
    askedBefore: async (postId) => [...runs.values()].some((r) => r.p_post_id === postId && r.p_output_masked?.kind === 'questions'),
  };

  return {
    mode: 'local',
    counter,
    async login() {
      return true;
    },
    async limits() {
      return { enabled: true, per_user_day: null, per_center_day: null, total_day: null, note: '이 PC 가짜 — 운영 상한 아님' };
    },
    async upload(bytes) {
      const path = `${centerId}/posts/2026/${randomUUID()}.webp`;
      files.set(path, bytes);
      return `${BASE}${path}`;
    },
    /** 설명회 · 행사 임시 글 + 짝 일정(운영은 event_notice_create 한 거래) */
    async createEventPost(event, row) {
      const eventId = randomUUID();
      events.set(eventId, { ...event, id: eventId, center_id: centerId, status: 'draft' });
      const id = nextPost++;
      posts.set(id, { ...row, id, type: 'notice', center_id: centerId, template: 'event_notice', event_id: eventId, status: 'draft' });
      return { postId: id, eventId };
    },
    async createPost(row) {
      const id = nextPost++;
      posts.set(id, { ...row, id });
      return id;
    },
    async savePost(id, values) {
      const p = posts.get(id);
      if (!p || p.status !== 'draft') throw new Error(`임시 글 ${id} 을 고치지 못했습니다(임시저장 상태가 아님)`);
      const rest = { ...values };
      delete rest.status;
      Object.assign(p, rest);
    },
    async invoke(body) {
      counter.invokes += 1;
      const r = await handle('POST', 'Bearer local-trial', async () => JSON.parse(JSON.stringify(body)), deps);
      return r.body;
    },
    async runsForPost(postId) {
      return [...runs.entries()]
        .filter(([, r]) => r.p_post_id === postId)
        .map(([id, r]) => ({ id, tokens_prompt: r.p_tokens_prompt ?? null, tokens_output: r.p_tokens_output ?? null, tokens_thought: r.p_tokens_thought ?? null, outcome: r.outcome }));
    },
    async run(runId) {
      const r = runs.get(runId);
      if (!r) return null;
      return {
        input_masked: r.p_input_masked,
        memo_masked: r.p_memo_masked,
        outcome: r.outcome,
        latency_ms: r.p_latency_ms ?? null,
        tokens_prompt: r.p_tokens_prompt ?? null,
        tokens_output: r.p_tokens_output ?? null,
        tokens_thought: r.p_tokens_thought ?? null,
        model: r.p_model,
      };
    },
    post(id) {
      return posts.get(id);
    },
    event(id) {
      return events.get(id);
    },
  };
}
