/**
 * 글쓰기 시험(editor.e2e.mjs) 조각 나누기. CI 25분 한도에 걸리지 않게 세 러너에 나눠 돌린다(.github/workflows/ci.yml 글쓰기 시험 1/3 ~ 3/3).
 *
 *   EDITOR_SHARD=1/3 node src/lib/admin/__tests__/editor.e2e.mjs   1번 조각 묶음만(2/3 · 3/3 도 같게)
 *   (값 없음)                                                        전체(ci:local · 품질 측정은 그대로 전체)
 *
 * 나누는 단위는 시나리오 하나가 아니라 묶음(editor.e2e.mjs 안 시나리오 · 모듈 하나 = 묶음 하나)이다.
 * 묶음 안 시나리오끼리 모듈 변수(예: look-write.e2e.mjs 의 runs)를 함께 쓰는 곳이 있어 묶음은 쪼개지 않는다.
 * 묶음끼리는 나눠 쓰는 상태가 없다(시나리오마다 새 브라우저 창 · 가짜 응답, 결과 폴더는 editor.e2e.mjs main 이 먼저 만든다).
 * 묶음을 더하면 여기 EDITOR_GROUPS 에도 넣어야 한다 — 빠지면 단위 시험(editor-shard.test.mjs)과 실행이 모두 실패한다.
 * 묶음 옆 숫자는 걸린 시간(분): CI 실행 51487735782 · 51469383001(434건) 두 번의 평균.
 * 두 조각이던 때 2/2 갈래가 최근 5번 20.6 ~ 24.6분이라 셋으로 나눴다. 조각마다 약 13 ~ 14분.
 */

/** 묶음 이름 → 조각 번호(1 ~ EDITOR_SHARD_TOTAL). editor.e2e.mjs 의 group('이름', …) 과 같은 이름 */
export const EDITOR_GROUPS = {
  editor: 1, // 1.0
  write: 1, // 3.7
  'write-facts': 2, // 4.3
  newsletter: 2, // 2.2
  'owner-fix': 1, // 0.2
  'ai-write': 3, // 2.8
  'admission-write': 1, // 0.3
  'ai-off': 1, // 0.8
  'ai-off-walk': 3, // 3.5(작업 PC)
  'event-target': 1, // 0.1
  'name-check': 2, // 0.4
  'photo-mask': 1, // 7.5
  'write-concept': 2, // 0.3
  'look-write': 3, // 2.6
  'ai-more': 3, // 1.2
  'slow-fn': 3, // 0.4
  'media-keep': 3, // 1.2
  'draft-orphans': 3, // 0.7
  'photo-replace': 2, // 5.1
  'review-big': 2, // 0.1
  'doc-photos': 3, // 4.1
  'text-pic': 2, // 0.8
  'walk-write': 3, // 0.2
  matrix: 2, // 0.6(작업 PC)
  'help-box': 1, // 0.6(작업 PC)
  tight: 2, // 0.8(작업 PC)
};

/** 조각 수 */
export const EDITOR_SHARD_TOTAL = 3;

/**
 * EDITOR_SHARD 값 읽기. 비었으면 null(전체). 틀린 값은 조용히 넘기지 않고 오류(아무 시험도 안 돌고 통과하는 일을 막음).
 * @param {string | undefined} raw
 * @returns {{ index: number, total: number } | null}
 */
export function parseShard(raw) {
  if (raw === undefined || raw.trim() === '') return null;
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(raw);
  if (!m) throw new Error(`EDITOR_SHARD="${raw}" — 1/${EDITOR_SHARD_TOTAL} 꼴로 쓰세요.`);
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
