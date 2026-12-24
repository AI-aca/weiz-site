/**
 * 창 안 예약 시험(reserve.e2e.mjs) 조각 나누기. 한 러너에서 약 20 ~ 22분이라 갈래가 25분 한도에 가까워 두 러너에 나눠 돌린다
 * (.github/workflows/ci.yml 창 안 예약 시험 1/2 · 2/2).
 *
 *   RESERVE_SHARD=1/2 node --test --test-concurrency=1 src/components/posts/tests/reserve.e2e.mjs   1번 조각만
 *   (값 없음)                                                                                          전체(ci:local 은 그대로 전체)
 *
 * 나누는 단위는 시험 하나다 — 시험마다 브라우저 창 · 가짜 서버 자료를 새로 만들어 서로 나눠 쓰는 상태가 없다.
 * 파일에 적힌 차례대로, 지금까지 가장 가벼운 조각에 넣는다. 차례와 아래 시간 어림만 보고 정하므로 모든 러너에서 나눔이 같고,
 * 시험마다 꼭 한 조각에만 들어간다. 시험을 새로 써도 여기에 적을 것이 없다(오래 걸리는 시험만 HEAVY 에 적으면 더 고르게 나뉜다).
 */

/** 조각 수 */
export const RESERVE_SHARD_TOTAL = 2;

/** 오래 걸리는 시험: 이름에 든 글자 → 초(CI 실행 51487735782 · 51469383001 평균). 적지 않은 시험은 USUAL 초로 본다 */
export const HEAVY = [
  ['[센터 전화 걸기]: 768 미만', 176],
  ['같은 가짜 거절(마감', 121],
  ['기다리는 사이 창 닫기', 65],
  ['창 안 예약 3종', 47],
  ['예약 양식에 적다가 떠나면', 45],
  ['3초 안에 누르면', 40],
  ['채점 #135 막는 것 4', 34],
  ['접수 완료: 진단 테스트는', 65],
  ['센터를 바꾸면 동의가', 43],
  ['모든 칸과 단추가 잠기고', 55],
  ['끝내 오지 않으면(10초 제한)', 32],
  ['보내는 중 다른 쪽으로 옮기면 그 쪽에서', 30],
  ['기다리는 동안 관심 분야 칩', 27],
  ['보내기 전에 떠나면', 25],
  ['다른 창 열기에도', 24],
  ['보내는 중 새로 고친 뒤', 21],
];
export const USUAL = 6;

export const secondsOf = (name) => HEAVY.find(([part]) => name.includes(part))?.[1] ?? USUAL;

/**
 * RESERVE_SHARD 값 읽기. 비었으면 null(전체). 틀린 값은 오류(아무 시험도 안 돌고 통과하는 일을 막음).
 * @param {string | undefined} raw
 * @returns {{ index: number, total: number } | null}
 */
export function parseReserveShard(raw) {
  if (raw === undefined || raw.trim() === '') return null;
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(raw);
  const [index, total] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  if (total !== RESERVE_SHARD_TOTAL || index < 1 || index > total) throw new Error(`RESERVE_SHARD="${raw}" — 1/${RESERVE_SHARD_TOTAL} ~ ${RESERVE_SHARD_TOTAL}/${RESERVE_SHARD_TOTAL} 만 씁니다(reserve-shard.mjs).`);
  return { index, total };
}

/** 시험 이름을 적힌 차례대로 넣으면 조각 번호(1부터)를 돌려주는 함수를 만든다 */
export function shardPicker(total = RESERVE_SHARD_TOTAL) {
  const load = Array(total).fill(0);
  return (name) => {
    const i = load.indexOf(Math.min(...load));
    load[i] += secondsOf(name);
    return i + 1;
  };
}

/**
 * node:test 의 test 를 감싼다: 이 조각의 시험만 등록하고, 다른 조각 것은 세기만 한다.
 * 이름 뒤에 온 값(시간 제한 같은 옵션 · 시험 내용)은 받은 그대로 넘긴다 — 옵션이 있으면 내용이 버려져 빈 시험이 통과했다(PR 354 채점 −1.5).
 * @returns {{ test: (name: string, ...rest: unknown[]) => void, count: { mine: number, other: number } }}
 */
export function shardTests(base, shard) {
  const pick = shardPicker();
  const count = { mine: 0, other: 0 };
  return {
    count,
    test: (name, ...rest) => {
      if (shard && pick(name) !== shard.index) {
        count.other += 1;
        return;
      }
      count.mine += 1;
      base(name, ...rest);
    },
  };
}
