/**
 * Edge Function: rebuild-site (docs/12 "발행 후 자동 빌드", 적용 순서 docs/17 3절)
 *
 * 글을 발행·수정·삭제하면 Supabase Database Webhook 이 이 함수를 부르고, 이 함수가 GitHub 에
 * repository_dispatch(event_type: posts-changed)를 보내 .github/workflows/deploy.yml 이 사이트를 다시 빌드·배포한다.
 * 그래서 새 글의 정적 주소(/{center}/stories/{번호}/ 등)·RSS·sitemap 이 바뀐다. 빌드 전까지는 목록과 대체 주소(…/view/?no=)로 보인다.
 *
 * 요청: POST, 머리글 x-rebuild-secret: <REBUILD_WEBHOOK_SECRET>, 본문 = Database Webhook 본문
 *       (수동으로 다시 빌드: 본문 {"type":"MANUAL"})
 * 응답: 202 보냄 / 200 건너뜀(임시저장끼리의 변경 등) / 401 비밀 값 다름 / 500 설정 없음 / 502 GitHub 거절
 * 활동 로그: 수동 재빌드(MANUAL)를 보냈으면 rpc audit_log_write 로 한 줄(Item 155, 시스템 기록). 글 변경으로 오는 자동 재빌드는 적지 않는다
 *   (글 변경 자체가 DB 트리거로 이미 적힌다). 기록이 실패해도 응답은 그대로.
 *
 * 함수 비밀 값(Supabase → Edge Functions → Secrets. 저장소·코드·브라우저에 넣지 않는다)
 *   GITHUB_DISPATCH_TOKEN  : GitHub fine-grained 토큰. 이 저장소 하나만, 권한 Contents: Read and write. 만료일을 둔다
 *   REBUILD_WEBHOOK_SECRET : 긴 무작위 문자열. Database Webhook 의 머리글 x-rebuild-secret 에 같은 값
 *   GITHUB_REPOSITORY      : (선택) 기본 AI-aca/weiz-site
 *
 * 배포: supabase functions deploy rebuild-site --no-verify-jwt --project-ref <ref>
 *   JWT 검사를 끄는 이유: Database Webhook 이 관리자 키(service_role)를 머리글에 싣지 않게 하고, 대신 공유 비밀 값으로 확인한다.
 *
 * 연속 공개: 이 함수는 변경마다 신호를 보내고, 중복은 deploy.yml 이 줄인다(같은 그룹에서 진행 중 1개 + 대기 1개만,
 * 대기 중인 것은 새 신호로 바뀜 · 신호 뒤 잠깐 기다렸다가 빌드 시작).
 * 타입: Deno 전역은 supabase/functions/invite-admin/deno-env.d.ts 의 선언을 같이 쓴다(저장소 타입 검사용).
 */
import { decide, safeEqual, type WebhookPayload } from './decide.ts';

const TOKEN = Deno.env.get('GITHUB_DISPATCH_TOKEN') ?? '';
const SECRET = Deno.env.get('REBUILD_WEBHOOK_SECRET') ?? '';
const REPO = Deno.env.get('GITHUB_REPOSITORY') || 'AI-aca/weiz-site';
// 활동 로그(수동 재빌드만, Item 155): Supabase 가 함수 환경변수로 자동으로 넣는 값. 없으면 기록만 건너뛴다
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

/** 수동 재빌드 한 줄을 활동 로그에 적는다(supabase/audit-logs.sql audit_log_write). 실패해도 응답은 그대로(상태 코드만 함수 기록에) */
async function auditManual(): Promise<void> {
  if (!SUPABASE_URL || !SERVICE_KEY) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/audit_log_write`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_actor_id: null,
        p_category: 'system',
        p_action: 'site.rebuild',
        p_target_type: 'site',
        p_target_id: null,
        p_center_id: null,
        p_summary: '사이트 다시 만들기(수동) 요청',
        p_meta: { reason: 'manual' },
        p_actor_role: 'system',
        p_actor_name: '시스템(수동 재빌드)',
      }),
    });
    if (!res.ok) console.error(`audit_log_write 실패 ${res.status}`);
  } catch {
    console.error('audit_log_write 실패');
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  if (!TOKEN || !SECRET) return json(500, { error: '함수 비밀 값(GITHUB_DISPATCH_TOKEN, REBUILD_WEBHOOK_SECRET)이 없습니다.' });
  if (!safeEqual(req.headers.get('x-rebuild-secret') ?? '', SECRET)) return json(401, { error: 'unauthorized' });

  let payload: WebhookPayload;
  try {
    payload = (await req.json()) as WebhookPayload;
  } catch {
    return json(400, { error: 'JSON 본문이 아닙니다.' });
  }

  const decision = decide(payload);
  if (!decision.rebuild) return json(200, { dispatched: false, reason: decision.reason });

  const id = payload.record?.id ?? payload.old_record?.id ?? null;
  const res = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'weiz-site-rebuild',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      event_type: 'posts-changed',
      client_payload: { reason: decision.reason, table: payload.table ?? null, id },
    }),
  });
  if (!res.ok) {
    // 토큰 값은 남기지 않는다. GitHub 응답 상태와 앞부분만.
    const detail = (await res.text()).slice(0, 200);
    console.error(`repository_dispatch 실패 ${res.status}: ${detail}`);
    return json(502, { dispatched: false, status: res.status });
  }
  if (decision.reason === 'manual') await auditManual();
  return json(202, { dispatched: true, reason: decision.reason });
});
