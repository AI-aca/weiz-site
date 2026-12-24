/**
 * 품질 채점 갈래의 끝 단계(ci.yml score): 앞 갈래(needs) 가운데 성공이 아닌 것이 있으면 이름을 적고 1 로 끝난다.
 * 채점은 기록이 모자라도 이어서 하므로(--ci 는 즉시 불합격만 봄) 이것이 없으면 시험 조각이 떨어지거나 취소돼도 "품질 채점" 칸이 초록으로 남는다(PR 354 채점 4절).
 * 조각으로 나뉜 갈래(matrix)는 조각 하나라도 실패 · 취소면 갈래 결과가 실패 · 취소다. 점수표는 이 단계보다 먼저 만들고 올린다.
 *   NEEDS='${{ toJSON(needs) }}' node scripts/quality/needs.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORD = { failure: '실패', cancelled: '취소됨(시간 제한 포함)', skipped: '돌지 않음' };

/**
 * @param {Record<string, { result?: string }>} needs GitHub 의 toJSON(needs)
 * @returns {string[]} 성공이 아닌 갈래마다 한 줄
 */
export function notPassed(needs) {
  return Object.entries(needs)
    .filter(([, job]) => job?.result !== 'success')
    .map(([id, job]) => `${id}: ${WORD[job?.result] ?? `알 수 없는 결과 ${job?.result}`}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const needs = JSON.parse(process.env.NEEDS || '{}');
  const total = Object.keys(needs).length;
  // 값을 못 받았으면 통과로 치지 않는다
  if (!total) {
    console.error('앞 갈래 결과(NEEDS)를 받지 못했습니다.');
    process.exit(1);
  }
  const bad = notPassed(needs);
  if (bad.length) {
    console.error(`앞 갈래 ${total}개 가운데 ${bad.length}개가 통과하지 못했습니다. 점수표는 남은 기록만으로 매긴 것입니다.\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`앞 갈래 ${total}개 모두 통과`);
}
