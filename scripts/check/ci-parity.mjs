/**
 * ci-local 단계 ↔ GitHub 검사 맞대기(ci-parity): scripts/ci-local.mjs 의 단계(name: '…')는 모두
 * .github/workflows/ci.yml 에 있거나(record.mjs <단계> 또는 ALIASES 의 다른 꼴), 빠진 까닭이 적힌 CI_PARITY_EXCEPT 에 있어야 한다.
 * PC 에서 전체 ci:local --with-e2e 를 돌리지 않으므로(AGENTS.md 5절), ci.yml 에 없는 단계는 아무도 돌리지 않는 시험이 된다
 * (얼굴 자동 찾기 · 사진 가리기 시험이 그랬다 — PR #182).
 * npm run check:rules(run.mjs)가 저장소 파일로, 자가 시험(selftest.mjs)이 표본 글로 부른다.
 */

/** ci.yml 에 record.mjs <단계> 로 감싸지 않고 다른 꼴로 도는 단계: 이 글자가 ci.yml 에 있으면 있음 */
export const CI_PARITY_ALIASES = {
  'build-fake': 'node scripts/build-fake.mjs',
  'static-probe': 'node scripts/quality/static-probe.mjs',
  'score-selftest': 'npm run score:selftest',
  'design-probe': 'node scripts/quality/design-probe.mjs',
  verify: 'record.mjs verify-shard-',
  // 글쓰기 시험은 ci.yml 에서 조각 1/3 ~ 3/3(EDITOR_SHARD)으로 나눠 돈다 — 조각 수 · 묶음 합은 ci-parity.test.mjs · editor-shard.test.mjs 가 본다
  'editor-e2e': 'record.mjs editor-e2e-shard-',
  // 창 안 예약 시험은 조각 1/2 · 2/2(RESERVE_SHARD) — ci-parity.test.mjs · reserve-shard.test.mjs 가 본다
  'reserve-e2e': 'record.mjs reserve-e2e-shard-',
};

/** GitHub 검사에 없는 단계와 그 까닭. 넣으면 여기서 빼야 한다(남아 있으면 검사가 알린다). */
export const CI_PARITY_EXCEPT = {
  'restore-build': 'PC 전용 — 같은 작업 폴더의 dist 를 일반 빌드로 되돌린다. GitHub 은 갈래마다 새 러너라 되돌릴 것이 없다',
  capture: 'PC 전용 — --with-capture 로 PC 에 둔 기준선 캡처와 견준다(기준선이 러너에 없음)',
  'anon-live': '운영 DB 조회 — PR 검사는 실제 DB 에 닿지 않는다(--with-live 만)',
};

/** ci-local.mjs 글에서 단계 이름 */
export function ciLocalSteps(ciLocalText) {
  return [...new Set([...ciLocalText.matchAll(/\bname: '([a-z0-9-]+)'/g)].map((m) => m[1]))];
}

/**
 * @param {string} ciLocalText scripts/ci-local.mjs
 * @param {string} ciYmlText .github/workflows/ci.yml
 * @param {{ aliases?: Record<string, string>, except?: Record<string, string> }} [opts]
 * @returns {{ step: string, message: string }[]}
 */
export function checkCiParity(ciLocalText, ciYmlText, opts = {}) {
  const aliases = opts.aliases ?? CI_PARITY_ALIASES;
  const except = opts.except ?? CI_PARITY_EXCEPT;
  const steps = ciLocalSteps(ciLocalText);
  const inCi = (s) => new RegExp(`record\\.mjs ${s}(?![a-z0-9-])`).test(ciYmlText) || (aliases[s] !== undefined && ciYmlText.includes(aliases[s]));
  const out = [];
  for (const s of steps) {
    const present = inCi(s);
    if (!present && !except[s]) out.push({ step: s, message: `ci-local 단계 "${s}" 가 .github/workflows/ci.yml 에 없습니다. ci.yml 에 node scripts/quality/record.mjs ${s} -- … 로 넣거나, 빠진 까닭을 scripts/check/ci-parity.mjs CI_PARITY_EXCEPT 에 적으세요.` });
    if (present && except[s]) out.push({ step: s, message: `"${s}" 는 이제 ci.yml 에 있습니다. scripts/check/ci-parity.mjs CI_PARITY_EXCEPT 에서 빼세요.` });
  }
  for (const s of [...Object.keys(except), ...Object.keys(aliases)]) {
    if (!steps.includes(s)) out.push({ step: s, message: `"${s}" 는 ci-local 단계에 없습니다. scripts/check/ci-parity.mjs 목록에서 빼세요.` });
  }
  return out;
}
