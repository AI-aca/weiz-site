/**
 * 글쓰기 시험(editor.e2e.mjs) 조각 나누기. CI 30분 한도에 걸리지 않게 두 러너에 나눠 돌린다(.github/workflows/ci.yml 글쓰기 시험 1/2 · 2/2).
 *
 *   EDITOR_SHARD=1/2 node src/lib/admin/__tests__/editor.e2e.mjs   1번 조각 묶음만
 *   EDITOR_SHARD=2/2 node src/lib/admin/__tests__/editor.e2e.mjs   2번 조각 묶음만
 *   (값 없음)                                                        전체(ci:local · 품질 측정은 그대로 전체)
 *
 * 나누는 단위는 시나리오 하나가 아니라 묶음(editor.e2e.mjs 안 시나리오 · 모듈 하나 = 묶음 하나)이다.
 * 묶음 안 시나리오끼리 모듈 변수(예: look-write.e2e.mjs 의 runs)를 함께 쓰는 곳이 있어 묶음은 쪼개지 않는다.
 * 묶음끼리는 나눠 쓰는 상태가 없다(시나리오마다 새 브라우저 창 · 가짜 응답, 결과 폴더는 editor.e2e.mjs main 이 먼저 만든다).
 * 묶음을 더하면 여기 EDITOR_GROUPS 에도 넣어야 한다 — 빠지면 단위 시험(editor-shard.test.mjs)과 실행이 모두 실패한다.
 * 조각 시간: CI 실행 49950638022(279건, 첫 시나리오부터 약 22.8분)의 줄 시각으로 잰 묶음별 시간(분, 대략)을 옆에 적는다.
 * 늦은 응답(12초) 시나리오 4건 · 사진 바꾸기 2건은 그 뒤에 더해져 시간이 없다. 조각 1 약 12.3분 · 조각 2 약 10.6분 + 더해진 6건.
 */

/** 묶음 이름 → 조각 번호(1 또는 2). editor.e2e.mjs 의 group('이름', …) 과 같은 이름 */
export const EDITOR_GROUPS = {
  editor: 1, // 0.7
  write: 1, // 3.2
  'write-facts': 2, // 4.1
  newsletter: 2, // 1.9
  'owner-fix': 1, // 0.2
  'ai-write': 2, // 2.0 + 늦은 응답 1건
  'admission-write': 1, // 0.3
  'ai-off': 1, // 관리자 점검 1218 F1 · N2(이 표의 시간을 잰 뒤에 더해짐)
  'event-target': 1, // PR #250 재채점 2차(설명회 대상 칸 잠금 · 재원생 알림 — 이 표의 시간을 잰 뒤에 더해짐)
  'name-check': 1, // 0.4
  'photo-mask': 1, // 6.6
  'write-concept': 1, // 0.4
  'look-write': 2, // 0.6 + 늦은 응답 1건
  'ai-more': 2, // 일반 공지 · 센터 이모저모 AI 15건 · 늦은 응답 2건(이 표의 시간을 잰 뒤에 더해짐)
  'slow-fn': 2, // 늦은 응답 2건(49950638022 뒤에 더해짐)
  'media-keep': 1, // 0.1
  'draft-orphans': 1, // 0.1
  'photo-replace': 2, // 2.0 + 2건
  'review-big': 1, // 0.1
  'doc-photos': 2, // 자료로 만들기 문서 속 그림 → 사진 후보 3건(이 표의 시간을 잰 뒤에 더해짐)
  'text-pic': 2, // 글 만들기 [글로 옮기기] 그림 그 자리 읽기 · [문서 올리기(PDF)] · 옛 AI 대표 문구 · 소식지 [이 문장 쓰기] 물음 12건(이 표의 시간을 잰 뒤에 더해짐)
  'walk-write': 2, // 관리자 화면 걷기 12-23: 내신분석 · 내신 우수자 · 센터 이모저모 · 입시정보를 틀 고르기부터 끝까지 8건(이 표의 시간을 잰 뒤에 더해짐)
};

/** 조각 수 */
export const EDITOR_SHARD_TOTAL = 2;

/**
 * EDITOR_SHARD 값 읽기. 비었으면 null(전체). 틀린 값은 조용히 넘기지 않고 오류(아무 시험도 안 돌고 통과하는 일을 막음).
 * @param {string | undefined} raw
 * @returns {{ index: number, total: number } | null}
 */
export function parseShard(raw) {
  if (raw === undefined || raw.trim() === '') return null;
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(raw);
  if (!m) throw new Error(`EDITOR_SHARD="${raw}" — 1/2 꼴로 쓰세요.`);
  const index = Number(m[1]);
  const total = Number(m[2]);
  if (total !== EDITOR_SHARD_TOTAL) throw new Error(`EDITOR_SHARD="${raw}" — 조각 수는 ${EDITOR_SHARD_TOTAL} 입니다(editor-shard.mjs EDITOR_SHARD_TOTAL).`);
  if (index < 1 || index > total) throw new Error(`EDITOR_SHARD="${raw}" — 조각 번호는 1~${total} 입니다.`);
  return { index, total };
}

/**
 * 이 묶음을 이 조각에서 돌리는가. 조각이 없으면(전체) 늘 참. 모르는 묶음은 오류(어느 조각에서도 빠지는 일을 막음).
 * @param {string} group
 * @param {{ index: number, total: number } | null} shard
 */
export function inShard(group, shard) {
  if (!Object.hasOwn(EDITOR_GROUPS, group)) throw new Error(`글쓰기 시험 묶음 "${group}" 가 editor-shard.mjs EDITOR_GROUPS 에 없습니다.`);
  if (!shard) return true;
  return EDITOR_GROUPS[group] === shard.index;
}
