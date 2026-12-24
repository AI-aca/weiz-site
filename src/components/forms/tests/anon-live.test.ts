/**
 * 실제 Supabase 프로젝트에서 방문자(anon) 권한 확인(docs/13 T3 완료 조건, docs/07).
 * 저장소 루트 .env 의 PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY 만 쓴다(공개 키).
 *
 *   node --test src/components/forms/tests/anon-live.test.ts
 *     → anon 조회 거부만 확인(행을 만들지 않음)
 *   WEIZ_LIVE_INSERT=1 node --test src/components/forms/tests/anon-live.test.ts
 *     → 추가로 inquiries 에 시험 행 1개 제출(학생 이름 "[테스트] …"). 운영 DB 이므로 소유자 승인 후에만,
 *       시험 뒤 관리자가 지운다.
 *
 * Supabase 클라이언트 대신 REST(PostgREST)를 직접 부른다. 클라이언트는 src/lib/supabase.ts 에서만 만들고,
 * 그 파일은 Astro 환경변수(import.meta.env)를 읽어 node 에서 바로 쓸 수 없기 때문이다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localDateString, submitInquiry, type InquiryInput } from '../../../lib/booking.ts';
import { toInquiryRow } from '../../../lib/booking-submit.ts';

function readEnv(): { url: string; key: string } | null {
  let text = '';
  try {
    text = readFileSync(new URL('../../../../.env', import.meta.url), 'utf8');
  } catch {
    return null;
  }
  const env = Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
  const url = env.PUBLIC_SUPABASE_URL;
  const key = env.PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

const env = readEnv();
const live = process.env.WEIZ_LIVE_INSERT === '1';
const skip = env ? false : '.env 에 Supabase 공개 설정이 없습니다';

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: env!.key, Authorization: `Bearer ${env!.key}`, ...extra };
}

/** booking.ts 의 submit* 가 쓰는 .from(table).insert(row) 만 REST 로 구현한다. */
const restClient = {
  from(table: string) {
    return {
      async insert(row: unknown) {
        const res = await fetch(`${env!.url}/rest/v1/${table}`, {
          method: 'POST',
          headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
          body: JSON.stringify(row),
        });
        if (res.ok) return { error: null };
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        return { error: { message: `${res.status} ${body.code ?? ''} ${body.message ?? ''}`.trim() } };
      },
    };
  },
};

/**
 * anon 조회가 "실패"하는지: 권한 거부(401/403) 이거나, 응답은 200 이어도 행이 하나도 보이지 않아야 한다.
 * Supabase 는 public 스키마 테이블에 anon SELECT 권한을 기본으로 주므로(schema.sql 이 회수하지 않음)
 * 실제 프로젝트에서는 RLS 가 행을 걸러 200 + [] 가 된다. 표가 비어 있으면 이 확인만으로는 부족하므로
 * WEIZ_LIVE_INSERT=1 시험은 행을 넣은 뒤 다시 조회한다.
 */
async function assertAnonCannotRead(table: string): Promise<void> {
  const res = await fetch(`${env!.url}/rest/v1/${table}?select=id&limit=5`, { headers: headers() });
  if (res.status === 401 || res.status === 403) return;
  assert.equal(res.status, 200, `예상하지 못한 응답 ${res.status}`);
  const rows = (await res.json()) as unknown[];
  assert.deepEqual(rows, [], `anon 에게 ${table} 행이 보입니다(${rows.length}행)`);
}

for (const table of ['inquiries', 'course_applications']) {
  test(`anon 은 ${table} 행을 볼 수 없다`, { skip }, async () => {
    await assertAnonCannotRead(table);
  });
}

test('anon 은 공개 테이블(centers)은 조회할 수 있다', { skip }, async () => {
  const res = await fetch(`${env!.url}/rest/v1/centers?select=id`, { headers: headers() });
  assert.equal(res.status, 200);
});

const testInput: InquiryInput = {
  kind: 'test',
  event_id: '',
  center_id: 'songdo',
  subject: 'math',
  method: '',
  preferred_date: localDateString(new Date(Date.now() + 30 * 86_400_000)), // 오늘 + 30일(날짜를 박으면 그날 뒤 떨어짐)
  preferred_time: '평일 16:00–18:00',
  student_name: '[테스트] 제출확인',
  school: '[테스트]',
  grade: '중1',
  parent_phone: '01000000000',
  // 시험 행 표시는 관심 분야 기타 글로 남긴다(message = "기타: [테스트] …")
  interests: ['기타'],
  interest_other: '[테스트] T3 anon 제출 시험 행 — 삭제 예정',
  privacy_agreed: true,
};

test('anon 은 inquiries 에 제출할 수 있다(시험 행 1개)', { skip: skip || (live ? false : 'WEIZ_LIVE_INSERT=1 일 때만') }, async () => {
  const result = await submitInquiry(restClient as never, toInquiryRow(testInput));
  assert.deepEqual(result, { ok: true });
  // 방금 넣은 행이 있어도 anon 에게는 보이지 않아야 한다.
  await assertAnonCannotRead('inquiries');
});

test('anon 은 status 를 정해서 제출할 수 없다(RLS)', { skip: skip || (live ? false : 'WEIZ_LIVE_INSERT=1 일 때만') }, async () => {
  const { error } = await restClient.from('inquiries').insert({ ...toInquiryRow(testInput), status: 'booked' });
  assert.ok(error, 'status 를 넣은 제출은 거부돼야 합니다');
});
