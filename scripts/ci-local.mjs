/**
 * npm run ci:local — 이 컴퓨터에서 CI(.github/workflows/ci.yml)와 같은 검사를 한 명령으로 돌린다.
 * GitHub 자동 검사가 멈춘 동안 올리기 전 마지막 관문이다.
 *
 *   npm run ci:local -- --fast       정적 검사(타입 · CSS · 코드 · 저장소 규칙 · 자가 시험) + 단위 시험. 작업 중 · 올리기 전
 *   npm run ci:local                 build → 정적 검사(--require-dist) → 정적 점검 → 채점 자가 시험 → verify 자가 시험(가려짐 · 꺾임)
 *                                    → 단위 시험 → 헛시험 잡기(check:tests — origin/main 뒤 바뀐 시험이 바뀐 소스를 실제로 보는지) → verify → 디자인 점검. PR 전
 *   --with-capture  위(기본 · --with-e2e) 끝에 캡처 자동 찍기 + 기준선과 달라진 장 목록(npm run capture, reports/capture/changed.md).
 *                   PR 검수 직전 한 번. 포트는 VERIFY_PORT 를 이어 쓴다(단계가 순서대로라 겹치지 않음)
 *   npm run ci:local -- --with-e2e   위 전체 + 가짜 글 빌드 → 브라우저 시험 8종을 한 번에 하나씩 → (실패해도) 일반 npm run build 로 되돌림.
 *                                    화면을 건드린 PR 전
 *   npm run ci:local -- --admin-e2e  관리자 브라우저 시험만: 가짜 글 빌드 → 관리자 화면(admin-mock) → 글쓰기(editor-e2e) → 사진 가리기(mask-e2e)
 *                                    → 얼굴 자동 찾기(mask-detect-e2e) → (실패해도) 일반 build 로 되돌림. 관리자 · 글쓰기 · 사진 가리기 PR 전(약 16분)
 *                                    --with-e2e 와 함께 주면 --with-e2e 전체 + 사진 가리기 두 단계.
 *                                    --admin-e2e 만으로는 --with-capture 를 받지 않는다(관리자 전용 묶음에 캡처 단계가 없음 — PR #117 권고 2)
 *   --with-live    운영 DB 읽기 전용 조회 시험(anon-live, 행을 만들지 않음 — WEIZ_LIVE_INSERT 는 지운다). 기본에서는 돌리지 않는다
 *   --verbose      각 단계의 전체 출력을 화면에 찍는다(기본은 조용히: 통과 단계 한 줄, 실패 단계만 걸린 줄)
 *   --no-retry     브라우저 시험이 실패해도 다시 돌리지 않는다(기본은 한 번 더 돌려 보고, 다시 돌려 통과하면 '통과(재시도)' · summary.json flaky 에 남긴다)
 *   --simulate-fail <단계>   그 단계를 일부러 실패시킨다(되돌림 · 표 · 종료 코드를 확인하는 하네스 자가 점검용)
 *   --simulate-flaky <단계>  그 브라우저 단계의 첫 시도만 일부러 실패시킨다(다시 돌림 · '통과(재시도)' · flaky 기록 점검용)
 *   --only <단계,단계>       그 단계만 다시 돌린다(실패한 단계만 다시 볼 때). --with-e2e 와 함께 브라우저 단계를 고르면 끝에 일반 build 로 되돌림도 돈다
 *   값을 받는 옵션(--simulate-fail · --simulate-flaky · --only) 뒤에 값이 없으면 사용법을 찍고 종료 코드 2.
 *
 * 출력(조용한 방식): 단계마다 한 줄 → 끝에 단계별 표 한 장 → "전체 통과" 또는 "실패 N건" 한 줄. 하나라도 실패하면 종료 코드 1.
 * 단계별 전체 출력: reports/ci-local/<단계>.log (git 이 무시하는 폴더)
 * 결과 요약(기계용): reports/ci-local/summary.json — 커밋 해시 · 작업 폴더가 깨끗했는지 · 단계별 통과 여부 · 건수 · 시간.
 *   총괄 · 채점자는 이 파일의 commit 이 PR 머리와 같고 clean 이 true 이면 같은 검사를 다시 돌리지 않아도 된다.
 *
 * 공통 제약(AGENTS.md 5절 "공통 제약" — 워커 지시문에 다시 적지 않아도 이 명령이 지킨다):
 *   1. 포트 4321 금지: CI_LOCAL_PORT_BASE(기본 4460)부터 15개(PORT_KEYS)를 단계마다 나눠 쓴다. 가짜 Supabase 는 CI_LOCAL_FAKE_DB_PORT(기본 50000+기준).
 *      기준을 주지 않았는데 포트가 차 있으면(다른 작업공간의 시험) 20씩 올려 빈 묶음을 찾는다. 단계별 환경 변수(VERIFY_PORT 등)를 직접 주면 그 값을 쓴다.
 *   2. 브라우저 시험은 한 번에 하나: 단계를 순서대로 돌리고, node --test 는 --test-concurrency=1(workers=1).
 *   3. 운영 DB 는 읽기만: 어느 단계에도 WEIZ_LIVE_INSERT 를 넘기지 않고, 브라우저 시험은 가짜 Supabase(127.0.0.1)만 본다. 운영 조회는 --with-live(읽기 전용)뿐.
 * 브라우저 시험 단계(browser: true)는 흔들리면 한 번 더 돈다. 외부 패키지 없이 Node 표준 모듈만 쓴다.
 * 멈춤 대비(scripts/lib/stall-safe.mjs)를 쓰는 시험이 쪽을 다시 열었거나 networkidle 상한을 넘겼으면 그 횟수를 단계 결과 줄 끝 괄호와
 * summary.json 단계의 stall 에 남긴다(예: "멈춤으로 다시 연 쪽 2"). 0이면 찍지 않는다.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverUnitTests } from './check/unit-tests.mjs';
import { stallNote } from './lib/stall-safe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG_DIR = path.join(ROOT, 'reports', 'ci-local');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const FAST = has('--fast');
const E2E = has('--with-e2e');
const ADMIN_E2E = has('--admin-e2e');
const LIVE = has('--with-live');
const VERBOSE = has('--verbose');
const RETRY = !has('--no-retry');
const CAPTURE = has('--with-capture');
/** 값을 받는 옵션: 값이 없거나 다음 옵션(--…)이 오면 조용히 무시하지 않고 사용법을 찍고 끝낸다(PR #106 권고) */
function optionValue(flag, example) {
  const i = argv.indexOf(flag);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(`${flag} 뒤에 단계 이름이 필요합니다. 예: npm run ci:local -- ${example}`);
    process.exit(2);
  }
  return v;
}
const SIMULATE = optionValue('--simulate-fail', '--with-e2e --only build-fake,forms-e2e --simulate-fail forms-e2e');
const SIMULATE_FLAKY_ARG = optionValue('--simulate-flaky', '--with-e2e --only build-fake,forms-e2e --simulate-flaky forms-e2e');
let SIMULATE_FLAKY = SIMULATE_FLAKY_ARG;
const ONLY_ARG = optionValue('--only', '--fast --only check-rules,unit');
const ONLY = ONLY_ARG ? ONLY_ARG.split(',').map((x) => x.trim()).filter(Boolean) : null;
if (ONLY && ONLY.length === 0) {
  console.error('--only 뒤에 단계 이름이 필요합니다(쉼표로 여럿).');
  process.exit(2);
}
const FORBIDDEN_PORT = 4321;

if (FAST && (E2E || ADMIN_E2E || CAPTURE)) {
  console.error('--fast 는 --with-e2e · --admin-e2e · --with-capture 와 함께 쓸 수 없습니다.');
  process.exit(2);
}
// 관리자 전용 묶음(--admin-e2e 단독)은 방문자 화면 단계가 없어 캡처를 찍지 않는다. 받아 놓고 건너뛰면 summary 의 mode 와 실제 단계가 어긋난다(PR #117 권고 2)
if (ADMIN_E2E && !E2E && CAPTURE) {
  console.error('--admin-e2e 단독에는 캡처 단계가 없습니다. 캡처까지 보려면 --with-e2e --admin-e2e --with-capture 로 돌리세요.');
  process.exit(2);
}
const MODE = (FAST ? 'fast' : E2E && ADMIN_E2E ? 'with-e2e+admin' : E2E ? 'with-e2e' : ADMIN_E2E ? 'admin-e2e' : 'default') + (CAPTURE ? '+capture' : '');

const bin = {
  astro: path.join(ROOT, 'node_modules/astro/bin/astro.mjs'),
  stylelint: path.join(ROOT, 'node_modules/stylelint/bin/stylelint.mjs'),
  eslint: path.join(ROOT, 'node_modules/eslint/bin/eslint.js'),
};

// ── 포트 ──
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}

// 기준 + 0 ~ 12. MASK_PORT · MASK_DETECT_PORT 는 사진 가리기 시험(두 시험 파일이 모두 MASK_PORT 를 읽으므로 단계 env 로 MASK_PORT 에 넣어 준다)
export const PORT_KEYS = ['VERIFY_PORT', 'QUALITY_PORT', 'POSTS_PORT', 'FAKE_PORT', 'HUB_PORT', 'BOARD_PORT', 'ADMIN_MOCK_PORT', 'EDITOR_MOCK_PORT', 'FORMS_PORT', 'MODAL_PORT', 'MASK_PORT', 'MASK_DETECT_PORT', 'RESERVE_PORT', 'UI_SAME_PORT', 'CLOSED_BUILD_PORT'];

async function pickPorts() {
  const fixedBase = process.env.CI_LOCAL_PORT_BASE ? Number(process.env.CI_LOCAL_PORT_BASE) : null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const base = (fixedBase ?? 4460) + (fixedBase ? 0 : attempt * 20);
    const ports = {};
    PORT_KEYS.forEach((k, i) => (ports[k] = process.env[k] ? Number(process.env[k]) : base + i));
    ports.FAKE_SUPABASE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? process.env.CI_LOCAL_FAKE_DB_PORT ?? 50000 + base);
    // 정기 휴무 칸 빌드 시험(closed-build)이 따로 띄우는 가짜 Supabase
    ports.CLOSED_BUILD_DB_PORT = Number(process.env.CLOSED_BUILD_DB_PORT ?? 50000 + ports.CLOSED_BUILD_PORT);
    const values = Object.values(ports);
    if (values.includes(FORBIDDEN_PORT)) {
      if (fixedBase) throw new Error(`포트 ${FORBIDDEN_PORT} 은 쓰지 않습니다. CI_LOCAL_PORT_BASE · 포트 환경 변수를 바꾸세요.`);
      continue;
    }
    const busy = [];
    for (const [k, p] of Object.entries(ports)) if (!(await portFree(p))) busy.push(`${k}=${p}`);
    if (busy.length === 0) return ports;
    if (fixedBase) throw new Error(`포트가 차 있습니다(${busy.join(', ')}). CI_LOCAL_PORT_BASE 를 바꾸거나 비워 두세요(빈 묶음을 찾음).`);
  }
  throw new Error('빈 포트 묶음을 찾지 못했습니다. CI_LOCAL_PORT_BASE 를 주세요.');
}

// ── 단계 정의 ──
/**
 * browser: 브라우저 시험(흔들림 한 번 재시도 · --simulate-flaky 대상). needs 와 따로 둔다(사진 가리기 시험은 가짜 글 빌드가 필요 없다).
 * @typedef {{ name: string, label: string, cmd: string[], env?: Record<string, string>, needs?: string, preview?: boolean, always?: boolean, browser?: boolean }} Step
 */
async function planSteps(ports) {
  const { files: unitFiles } = await discoverUnitTests(ROOT);
  const node = (...a) => [process.execPath, ...a];
  const fakeUrl = `http://127.0.0.1:${ports.FAKE_SUPABASE_PORT}`;
  /** @type {Step[]} */
  const steps = [];
  const t = (...files) => node('--test', '--test-concurrency=1', ...files);
  const mockEnv = { PUBLIC_SUPABASE_URL: fakeUrl };
  const buildFake = { name: 'build-fake', label: '가짜 글 빌드', cmd: node('scripts/build-fake.mjs') };
  const adminMock = { name: 'admin-mock', label: '관리자 화면 시험', cmd: node('src/lib/admin/__tests__/admin-mock.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true };
  const editor = { name: 'editor-e2e', label: '글쓰기 시험', cmd: node('src/lib/admin/__tests__/editor.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true };
  // 관리자 화면끼리 같은 요소(제목 · 단추 · 입력 칸 · 카드 · 머리말 · 포커스, 360 · 1280 × 두 역할) — 의도된 차이는 scripts/admin-audit/same-rules.mjs INTENDED. 포트는 빈 포트(ADMIN_SAME_PORT)
  const adminSame = { name: 'admin-same', label: '관리자 화면끼리 같은 요소 시험', cmd: node('scripts/admin-audit/same.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true };
  // 자료로 만들기 · AI 대표 이미지: editor.e2e 와 따로 선 node --test 묶음(ci.yml e2e-make-from 작업 — 채점 #301, 어느 검사에도 없던 것)
  const makeFrom = [
    { name: 'make-from-e2e', label: '자료로 만들기 시험', cmd: node('--test', '--test-concurrency=1', 'src/lib/admin/__tests__/make-from.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true },
    { name: 'ai-image-e2e', label: 'AI 대표 이미지 시험', cmd: node('--test', '--test-concurrency=1', 'src/lib/admin/__tests__/ai-image.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true },
    // 화면 단추 시험 도구 가짜 판(scripts/screen-trial — 세 흐름 · 늦은 응답 15초 · 60초 · 막이). 약 4분
    { name: 'screen-trial-e2e', label: '화면 단추 시험 도구(가짜 판)', cmd: node('--test', '--test-concurrency=1', 'scripts/screen-trial/screen-trial.e2e.mjs'), env: mockEnv, needs: 'build-fake', browser: true },
  ];
  const mask = [
    { name: 'mask-e2e', label: '사진 가리기 시험', cmd: node('src/lib/admin/__tests__/mask.e2e.mjs'), env: { MASK_PORT: String(ports.MASK_PORT) }, browser: true },
    { name: 'mask-detect-e2e', label: '얼굴 자동 찾기 시험', cmd: node('src/lib/admin/__tests__/mask-detect.e2e.mjs'), env: { MASK_PORT: String(ports.MASK_DETECT_PORT) }, browser: true },
  ];
  // 나쁜 통신에서의 관리자(걷기 2026-12-26) — 웹킷 필요(처음 한 번: npx playwright install webkit). admin-mock 뒤에 차례로 돌므로 같은 포트를 쓴다
  const adminBadnet = { name: 'admin-badnet', label: '나쁜 통신에서의 관리자 시험', cmd: node('--test', '--test-concurrency=1', 'src/lib/admin/__tests__/admin-badnet.e2e.mjs'), env: { ...mockEnv, ADMIN_BADNET_PORT: String(ports.ADMIN_MOCK_PORT) }, needs: 'build-fake', browser: true };
  const restore = { name: 'restore-build', label: '일반 빌드로 되돌림', cmd: node(bin.astro, 'build'), always: true };
  if (ADMIN_E2E && !E2E) {
    // 관리자 전용: 정적 검사 · 방문자 브라우저 시험 없이 관리자 시험 4단계만(admin-e2e-audit 설계)
    steps.push(buildFake, adminMock, adminSame, adminBadnet, editor, ...makeFrom, ...mask, restore);
    return steps;
  }
  if (!FAST) steps.push({ name: 'build', label: '빌드', cmd: node(bin.astro, 'build') });
  steps.push(
    { name: 'check-types', label: '타입(astro check)', cmd: node(bin.astro, 'check') },
    { name: 'check-style', label: 'CSS(stylelint)', cmd: node(bin.stylelint, 'src/**/*.{css,astro}') },
    { name: 'check-lint', label: '코드(eslint)', cmd: node(bin.eslint, '.') },
    {
      name: 'check-rules',
      label: FAST ? '저장소 규칙' : '저장소 규칙(--require-dist)',
      cmd: node('scripts/check/run.mjs', ...(FAST ? [] : ['--require-dist'])),
      needs: FAST ? undefined : 'build',
    },
    { name: 'check-selftest', label: '규칙 자가 시험', cmd: node('scripts/check/selftest.mjs') },
  );
  if (!FAST) {
    steps.push(
      { name: 'static-probe', label: '품질 정적 점검', cmd: node('scripts/quality/static-probe.mjs'), needs: 'build' },
      { name: 'score-selftest', label: '채점 자가 시험', cmd: node('--test', 'scripts/quality/tests/facts.test.mjs', 'scripts/quality/tests/post-score.test.mjs', 'scripts/quality/tests/score.test.mjs') },
      { name: 'verify-selftest', label: 'verify 자가 시험(가려짐 · 꺾임)', cmd: t('scripts/verify-selftest.mjs') },
    );
  }
  steps.push({ name: 'unit', label: `단위 시험(자동 탐색 ${unitFiles.length}개)`, cmd: node('--test', ...unitFiles) });
  if (!FAST) {
    steps.push(
      { name: 'check-tests', label: '헛시험 잡기(check:tests)', cmd: node('scripts/check-mutation.mjs') },
      { name: 'verify', label: '화면 검사(verify)', cmd: node('scripts/verify.mjs'), needs: 'build' },
      { name: 'design-probe', label: '디자인 점검', cmd: node('scripts/quality/design-probe.mjs'), needs: 'build' },
    );
  }
  if (E2E) {
    const fake = { needs: 'build-fake', browser: true };
    steps.push(
      // 멈춤 대비(scripts/lib/stall-safe.mjs — 쪽 열기 한 번 다시 · networkidle 상한)가 멈춤은 넘기고 진짜 고장은 잡는지. 빌드 필요 없음
      { name: 'stall-selftest', label: '멈춤 대비 자가 시험', cmd: t('scripts/lib/stall-safe.e2e.mjs'), browser: true },
      buildFake,
      { name: 'posts-e2e', label: '글 화면 시험', cmd: t('src/components/posts/tests/posts.e2e.mjs'), ...fake },
      { name: 'modal-e2e', label: '카드 목록 · 바로 보기 창 시험', cmd: t('src/components/posts/tests/modal.e2e.mjs'), ...fake },
      // 방문자 글 목록 찾기(Item 166 가-9): 찾기 파일 · 주소 ?q= · 칩과 함께 · 파일 못 받음(modal-e2e 와 같은 포트, 차례로)
      { name: 'find-e2e', label: '글 목록 찾기 시험', cmd: t('src/components/posts/tests/find.e2e.mjs'), ...fake },
      // 공지 종류 칩 6종 · 센터 메인 카드 규격 · 설명회 카드 · 창 안 예약(채점 #135 E — 칩 시험이 CI 밖에 있었다)
      { name: 'reserve-e2e', label: '공지 종류 칩 · 센터 카드 규격 · 창 안 예약 시험', cmd: t('src/components/posts/tests/reserve.e2e.mjs'), ...fake },
      { name: 'center-fake', label: '센터 가짜 데이터 시험', cmd: t('src/components/center/tests/fake-data.test.mjs'), ...fake },
      { name: 'hub-e2e', label: '합격 실적 · 설명회 시험', cmd: t('src/components/hub/tests/hub.e2e.mjs'), ...fake },
      // 센터에서 들어온 입시정보 화면의 돌아가기 줄 · 예약 센터 잇기(원장님 결정 2026-12-18) — hub-e2e 와 차례로 돌므로 같은 포트를 쓴다
      { name: 'from-center-e2e', label: '센터에서 들어온 입시정보 시험', cmd: t('src/components/hub/tests/from-center.e2e.mjs'), env: { FROM_CENTER_PORT: String(ports.HUB_PORT) }, ...fake },
      { name: 'results-board', label: '실적 숫자판 배치 시험', cmd: t('src/components/hub/tests/results-board.e2e.mjs'), ...fake },
      adminMock,
      adminSame,
      editor,
      ...makeFrom,
      { name: 'forms-e2e', label: '예약 폼 시험', cmd: t('src/components/forms/tests/forms.e2e.ts'), env: { WEIZ_BASE: `http://127.0.0.1:${ports.FORMS_PORT}` }, ...fake, preview: true },
      // 빌드가 DB 정기 휴무 칸(closed_weekdays)을 예약 양식에 넣는지(채점 #274 W7) — 이 시험만 쓰는 가짜 서버로 따로 빌드(reports/closed-build/dist, dist 는 그대로)
      { name: 'closed-build', label: '정기 휴무 칸 빌드 시험', cmd: t('src/components/forms/tests/closed-build.e2e.mjs'), env: { CLOSED_BUILD_PORT: String(ports.CLOSED_BUILD_PORT), CLOSED_BUILD_DB_PORT: String(ports.CLOSED_BUILD_DB_PORT) }, browser: true },
      // 화면끼리 같은 요소(구역 머리 · 더 보기 · 글 카드 · 칩 · 움직임 유무, 360 · 1440) — 의도된 차이는 scripts/ui-audit/same-rules.mjs INTENDED
      { name: 'ui-same', label: '화면끼리 같은 요소 시험', cmd: node('scripts/ui-audit/same.e2e.mjs'), ...fake },
      // 겹침 · 가림(맨 위 넘김 조절 묶음 · 누를 것 가림 · 전화 시트 뒤 굴림 · 설명회 자리 상자 글, 겹침 점검 2026-12-15) — ui-same 과 차례로 돌므로 같은 포트를 쓴다
      { name: 'ui-overlap', label: '겹침 · 가림 시험', cmd: node('scripts/ui-audit/overlap.e2e.mjs'), env: { UI_OVERLAP_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 구역 이동 자리(#구역 링크 · 해시 주소로 도착한 구역 위 끝이 머리 아래 −4~+24px, 최종 점검 2026-12-16) — 같은 포트를 차례로 쓴다
      { name: 'ui-jump', label: '구역 이동 자리 시험', cmd: node('scripts/ui-audit/jump.e2e.mjs'), env: { UI_JUMP_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 구역 이동 뒤 굴릴 때 화면이 튀지 않음(WebKit 이 있어야 함: npx playwright install webkit) — 같은 포트를 차례로 쓴다
      { name: 'ui-jump-roll', label: '구역 이동 뒤 굴리기 시험', cmd: t('scripts/ui-audit/jump-roll.e2e.mjs'), env: { UI_ROLL_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 남색 기울기 위 글자 실제 픽셀 대비(반투명 칸 위 글자를 axe 가 "판단 보류"로 넘김 — PR #263 채점) — 같은 포트를 차례로 쓴다
      { name: 'ui-narrow', label: '아주 좁은 폭 · 스크립트 전 누름 시험', cmd: t('scripts/ui-audit/narrow.e2e.mjs'), env: { UI_NARROW_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      { name: 'ui-a11y', label: '자판 걷기 · 초점 테두리 시험', cmd: t('scripts/ui-audit/a11y.e2e.mjs'), env: { UI_A11Y_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 아이폰 엔진(웹킷) 예약 양식 · 전화 시트 · 노치와 홈 막대(웹킷 걷기 2026-12-26). 처음 한 번: npx playwright install webkit
      { name: 'ui-webkit', label: '아이폰 엔진 · 화면 가장자리 시험', cmd: t('scripts/ui-audit/webkit.e2e.mjs'), env: { ...mockEnv, UI_WEBKIT_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 나쁜 통신에서의 예약: 답을 잃고 다시 눌러도 접수 1건(걷기 2026-12-26) — 웹킷 필요, 같은 포트를 차례로 쓴다
      { name: 'forms-badnet', label: '나쁜 통신에서의 예약 시험', cmd: t('src/components/forms/tests/badnet.e2e.mjs'), env: { BADNET_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      // 휴대폰에서 처음 받는 양 · 보이는 크기보다 큰 그림 · 화면 밖 그림(휴대폰 속도 점검 2026-12-25)
      { name: 'ui-speed', label: '처음 받는 양 · 그림 크기 시험', cmd: t('scripts/ui-audit/speed.e2e.mjs'), env: { UI_SPEED_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      { name: 'navy-contrast', label: '남색 기울기 위 글자 대비 시험', cmd: node('scripts/ui-audit/navy-contrast.e2e.mjs'), env: { NAVY_CONTRAST_PORT: String(ports.UI_SAME_PORT) }, ...fake },
      ...(ADMIN_E2E ? mask : []),
      // 드문 글자 빌드(관리자 글자 칸을 s 밖 음절로 바꾼 가짜 자료)로 다시 빌드해 DB 글자 자리 표시 빠짐을 잡는다 — dist 를 바꾸므로 되돌림 바로 앞
      { name: 'db-glyphs', label: '드문 글자 빌드 시험(DB 글자 자리)', cmd: node('scripts/check/db-glyphs.mjs'), ...fake },
      // 정식 주소 · 테스트 주소로 각각 빌드해 검색 · 공유 정보를 본다(도메인만 넣으면 공개할 수 있는지) — 이것도 dist 를 바꾼다
      { name: 'launch-build', label: '공개 준비 검사(정식 · 테스트 주소 빌드)', cmd: node('scripts/check/launch-build.mjs') },
      restore,
    );
  }
  if (CAPTURE) {
    // --with-e2e 면 끝의 restore-build(일반 빌드) 뒤에 찍는다
    steps.push({ name: 'capture', label: '캡처 · 달라진 장 목록', cmd: node('scripts/capture-diff.mjs'), env: { CAPTURE_PORT: String(ports.VERIFY_PORT) }, needs: E2E ? 'restore-build' : 'build' });
  }
  if (LIVE) {
    steps.push({ name: 'anon-live', label: '운영 DB anon 조회(읽기 전용)', cmd: node('--test', 'src/components/forms/tests/anon-live.test.ts'), env: { WEIZ_LIVE_INSERT: '' } });
  }
  return steps;
}

// ── 실행 ──
let current = null;
let interrupted = false;
process.on('SIGINT', () => {
  interrupted = true;
  current?.kill();
});

function startPreview(port, log) {
  const child = spawn(process.execPath, [bin.astro, 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  return child;
}

async function waitUrl(url, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      /* 아직 안 뜸 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** 단계 하나를 돌린다. 전체 출력은 로그 파일로(--verbose 면 화면에도). */
async function runStep(step, ports) {
  const logPath = path.join(LOG_DIR, `${step.name}.log`);
  const log = createWriteStream(logPath);
  const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', FORCE_COLOR: '0', NO_COLOR: '1' };
  for (const k of Object.keys(ports)) env[k] = String(ports[k]);
  Object.assign(env, step.env); // 단계 env 가 포트 기본값보다 앞선다(mask-detect-e2e 의 MASK_PORT 등)
  delete env.WEIZ_LIVE_INSERT; // 공통 제약 3: 어느 단계도 운영 DB 에 쓰지 않는다
  log.write(`$ ${step.cmd.map((a) => (a === process.execPath ? 'node' : path.isAbsolute(a) ? path.relative(ROOT, a).split(path.sep).join('/') : a)).join(' ')}\n\n`);
  let cmd = step.cmd;
  // 일부러 실패시키는 시도면 미리보기 서버를 띄우지 않는다(PR #106 권고: --simulate-flaky 첫 시도도 포함)
  const simulated = SIMULATE === step.name || SIMULATE_FLAKY === step.name;
  if (SIMULATE === step.name) {
    log.write('[--simulate-fail] 하네스 자가 점검을 위해 이 단계를 일부러 실패시킵니다.\n');
    cmd = [process.execPath, '-e', "console.error('✗ 의도한 실패(--simulate-fail)'); process.exit(1)"];
  } else if (SIMULATE_FLAKY === step.name) {
    SIMULATE_FLAKY = null; // 첫 시도만
    log.write('[--simulate-flaky] 하네스 자가 점검을 위해 첫 시도만 일부러 실패시킵니다.\n');
    cmd = [process.execPath, '-e', "console.error('✗ 의도한 첫 시도 실패(--simulate-flaky)'); process.exit(1)"];
  }
  let preview = null;
  if (step.preview && !simulated) {
    preview = startPreview(ports.FORMS_PORT, log);
    if (!(await waitUrl(`http://127.0.0.1:${ports.FORMS_PORT}/`))) {
      preview.kill();
      log.write(`\n✗ 미리보기 서버가 30초 안에 뜨지 않았습니다(포트 ${ports.FORMS_PORT}).\n`);
      log.end();
      return 1;
    }
  }
  const code = await new Promise((resolve) => {
    const child = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    current = child;
    child.stdout.on('data', (d) => {
      log.write(d);
      if (VERBOSE) process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      log.write(d);
      if (VERBOSE) process.stderr.write(d);
    });
    child.on('error', (e) => {
      log.write(`\n${e.stack ?? e}\n`);
      resolve(1);
    });
    child.on('exit', (c, signal) => {
      // 걸린 줄 없이 끝난 실패도 까닭을 알 수 있게 종료 코드 · 신호를 로그 끝에 남긴다
      if (c !== 0) log.write(`\n✗ 종료 코드 ${c ?? '없음'}${signal ? ` · 신호 ${signal}` : ''}\n`);
      resolve(c ?? 1);
    });
  });
  current = null;
  if (preview) {
    preview.stdout.unpipe(log);
    preview.stderr.unpipe(log);
    preview.kill();
  }
  await new Promise((r) => log.end(r));
  return code;
}

/** 로그에서 건수를 읽는다(모르면 빈칸) */
export function countOf(text) {
  const t = text.replace(/\r/g, '');
  const tests = /^ℹ tests (\d+)$/m.exec(t);
  const pass = /^ℹ pass (\d+)$/m.exec(t);
  if (tests && pass) return `${pass[1]}/${tests[1]}`;
  let m = /자가 시험 (?:통과|실패) (\d+)\/(\d+)/.exec(t);
  if (m) return /자가 시험 실패/.test(t) ? `실패 ${m[1]}/${m[2]}` : `${m[1]}/${m[2]}`;
  m = /(\d+)\/(\d+) 통과/.exec(t);
  if (m) return `${m[1]}/${m[2]}`;
  m = /(\d+)개 규칙, 파일 (\d+)개/.exec(t);
  if (m) return `규칙 ${m[1]} · 파일 ${m[2]}`;
  m = /캡처 (\d+)장 · 달라진 장 (\d+)장/.exec(t);
  if (m) return `달라짐 ${m[2]}/${m[1]}`;
  m = /경로 (\d+)개 × 폭 ([\d·]+)/.exec(t);
  if (m) return `경로 ${m[1]} × 폭 ${m[2]}`;
  m = /verify 실패 (\d+)건/.exec(t) ?? /위반 (\d+)건/.exec(t);
  if (m) return `실패 ${m[1]}건`;
  m = /(\d+) problems? \((\d+) errors?/.exec(t);
  if (m) return `오류 ${m[2]}`;
  m = /Result \((.*?)\)/.exec(t) ?? /- (\d+) errors?\b/.exec(t);
  if (m) return m[1];
  const ok = (t.match(/^\s*[✓✔] /gm) ?? []).length;
  const bad = (t.match(/^\s*[✗✖✘] /gm) ?? []).length;
  if (ok + bad) return `${ok}/${ok + bad}`;
  return '';
}

/** 실패한 단계의 로그에서 걸린 줄과 앞뒤 몇 줄만 뽑는다 */
export function excerptOf(text, max = 30) {
  const lines = text.replace(/\r/g, '').split('\n');
  const hit = /(^|\s)(✗|✖|✘|not ok\b)|Error\b|error\b|실패|위반|failed|ERR!|AssertionError|expected|actual:/;
  const keep = new Set();
  lines.forEach((l, i) => {
    // 통과 줄(✓ · ✔ · ok)은 시험 이름에 '실패' 같은 낱말이 있어도 뽑지 않는다
    if (hit.test(l) && !/^\s*([✓✔]|ok\b)/.test(l) && !/^ℹ (fail|cancelled) 0$/.test(l)) for (let k = Math.max(0, i - 1); k <= Math.min(lines.length - 1, i + 2); k += 1) keep.add(k);
  });
  let picked = [...keep].sort((a, b) => a - b).map((i) => lines[i]).filter((l) => l.trim());
  if (picked.length === 0) picked = lines.filter((l) => l.trim()).slice(-8);
  if (picked.length > max) picked = [...picked.slice(0, max - 1), `… (${picked.length - max + 1}줄 더 — 로그 파일 참고)`];
  return picked;
}

function git(...args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

function fmtSec(s) {
  return s >= 60 ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : `${s.toFixed(1)}초`;
}

/** 표 칸 너비(한글은 2칸으로 센다) */
function width(s) {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᇿ　-鿿가-힣＀-￯]/.test(ch) ? 2 : 1;
  return w;
}
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));

async function main() {
  const started = new Date();
  await mkdir(LOG_DIR, { recursive: true });
  const commit = git('rev-parse', 'HEAD');
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const dirtyFiles = git('status', '--porcelain').split('\n').filter(Boolean);
  let ports;
  try {
    ports = await pickPorts();
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(1);
  }
  const planned = await planSteps(ports);
  if (ONLY) {
    const unknown = ONLY.filter((n) => !planned.some((st) => st.name === n));
    if (unknown.length) {
      console.error(`--only ${unknown.join(',')}: 이 방식에 없는 단계입니다(${planned.map((st) => st.name).join(', ')}).`);
      process.exit(2);
    }
  }
  // --only: 고른 단계만(고르지 않은 앞 단계를 기다리지 않음). 가짜 글 빌드를 쓰는 단계가 있으면 되돌림(always)은 남긴다
  const steps = ONLY ? planned.filter((st) => ONLY.includes(st.name) || (st.always && planned.some((p) => ONLY.includes(p.name) && p.needs === 'build-fake'))) : planned;
  if (SIMULATE_FLAKY && !steps.some((s) => s.name === SIMULATE_FLAKY && s.browser)) {
    console.error(`--simulate-flaky ${SIMULATE_FLAKY}: 브라우저 시험 단계만 고를 수 있습니다(--with-e2e · --admin-e2e).`);
    process.exit(2);
  }
  if (SIMULATE && !steps.some((s) => s.name === SIMULATE)) {
    console.error(`--simulate-fail ${SIMULATE}: 이 방식에 없는 단계입니다(${steps.map((s) => s.name).join(', ')}).`);
    process.exit(2);
  }
  const stepPorts = PORT_KEYS.map((k) => ports[k]);
  console.log(
    `ci:local ${MODE}${LIVE ? ' + live' : ''}${ONLY ? ` (only ${ONLY.join(',')})` : ''} · ${commit.slice(0, 7)}${dirtyFiles.length ? ` (수정 ${dirtyFiles.length}개)` : ''} · 포트 ${Math.min(...stepPorts)}~${Math.max(...stepPorts)}, 가짜 DB ${ports.FAKE_SUPABASE_PORT} · 로그 ${path.relative(ROOT, LOG_DIR).split(path.sep).join('/')}/`,
  );

  /** @type {{ name: string, label: string, status: 'pass' | 'fail' | 'skip', count: string, seconds: number, log: string | null, note?: string }[]} */
  const results = [];
  const statusOf = (name) => results.find((r) => r.name === name)?.status;
  for (const step of steps) {
    const rel = path.relative(ROOT, path.join(LOG_DIR, `${step.name}.log`)).split(path.sep).join('/');
    if (!step.always && (interrupted || (step.needs && steps.some((st) => st.name === step.needs) && statusOf(step.needs) !== 'pass'))) {
      const note = interrupted ? '중단됨' : `${step.needs} 실패`;
      results.push({ name: step.name, label: step.label, status: 'skip', count: '', seconds: 0, log: null, note });
      console.log(`- ${step.name}  건너뜀(${note})`);
      continue;
    }
    const t0 = Date.now();
    let code = await runStep(step, ports);
    /** @type {{ log: string, count: string, first: string } | null} */
    let retried = null;
    // 브라우저 시험(browser: true)은 기계가 바쁠 때 첫 페이지 열기가 30초를 넘는 등 흔들릴 수 있어 한 번 더 돌린다.
    // 다시 돌려 통과해도 숨기지 않는다: 표에 '통과(재시도)', summary.json 에 flaky · 첫 시도 로그(<단계>.try1.log)를 남긴다.
    if (code !== 0 && RETRY && step.browser && SIMULATE !== step.name && !interrupted) {
      const first = path.join(LOG_DIR, `${step.name}.try1.log`);
      await rename(path.join(LOG_DIR, `${step.name}.log`), first);
      const firstText = await readFile(first, 'utf8').catch(() => '');
      retried = { log: path.relative(ROOT, first).split(path.sep).join('/'), count: countOf(firstText), first: excerptOf(firstText, 3).join(' / ') };
      console.log(`↻ ${step.name}  첫 시도 실패(${retried.count}) — 한 번 더 돌립니다  → ${retried.log}`);
      code = await runStep(step, ports);
    }
    const seconds = (Date.now() - t0) / 1000;
    const text = await readFile(path.join(LOG_DIR, `${step.name}.log`), 'utf8').catch(() => '');
    const count = countOf(text);
    // 멈춤 대비가 다시 연 쪽 · networkidle 상한 넘김(0이면 빈 글) — 통과해도 숨기지 않고 결과 줄 · summary.json 에 남긴다
    const stall = stallNote(text);
    const status = code === 0 ? 'pass' : 'fail';
    results.push({
      name: step.name,
      label: step.label,
      status,
      count,
      seconds: Number(seconds.toFixed(1)),
      log: rel,
      ...(SIMULATE === step.name ? { note: '--simulate-fail' } : {}),
      ...(stall ? { stall } : {}),
      ...(retried ? { retried, flaky: status === 'pass', note: status === 'pass' ? '다시 돌려 통과(흔들림)' : '두 번 모두 실패' } : {}),
    });
    if (status === 'pass') console.log(`✓ ${step.name}  ${count ? `${count}  ` : ''}${fmtSec(seconds)}${retried ? '  (다시 돌려 통과 — 흔들림)' : ''}${stall ? `  (${stall})` : ''}`);
    else {
      console.log(`✗ ${step.name}  ${count ? `${count}  ` : ''}${fmtSec(seconds)}  → ${rel}${stall ? `  (${stall})` : ''}`);
      if (!VERBOSE) for (const l of excerptOf(text)) console.log(`    ${l}`);
    }
  }

  const failed = results.filter((r) => r.status === 'fail');
  const skipped = results.filter((r) => r.status === 'skip');
  const total = results.reduce((n, r) => n + r.seconds, 0);
  const head = ['단계', '결과', '건수', '시간'];
  const rows = results.map((r) => [r.name, r.status === 'pass' ? (r.flaky ? '통과(재시도)' : '통과') : r.status === 'fail' ? '실패' : '건너뜀', r.count, r.status === 'skip' ? '-' : fmtSec(r.seconds)]);
  const w = head.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r[i]))));
  const line = (cells) => `| ${cells.map((c, i) => pad(c, w[i])).join(' | ')} |`;
  console.log(`\n${line(head)}\n|${w.map((n) => '-'.repeat(n + 2)).join('|')}|`);
  for (const r of rows) console.log(line(r));
  const ok = failed.length === 0 && skipped.length === 0 && !interrupted;
  const flaky = results.filter((r) => r.flaky).map((r) => r.name);
  const verdict = ok
    ? `전체 통과 (${results.length}단계${flaky.length ? ` · 다시 돌려 통과 ${flaky.join(', ')}` : ''}, ${fmtSec(total)})`
    : `실패 ${failed.length}건${failed.length ? `: ${failed.map((r) => r.name).join(', ')}` : ''}${skipped.length ? ` · 건너뜀 ${skipped.length}` : ''}${interrupted ? ' · 중단됨' : ''} (${fmtSec(total)})`;

  const summary = {
    tool: 'ci:local',
    mode: MODE,
    live: LIVE,
    simulateFail: SIMULATE,
    simulateFlaky: SIMULATE_FLAKY_ARG,
    only: ONLY,
    retry: RETRY,
    ok,
    flaky,
    verdict,
    commit,
    branch,
    clean: dirtyFiles.length === 0,
    dirtyFiles,
    startedAt: started.toISOString(),
    finishedAt: new Date().toISOString(),
    seconds: Number(total.toFixed(1)),
    node: process.version,
    ports,
    steps: results,
  };
  await writeFile(path.join(LOG_DIR, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(`\n${verdict} → ${path.relative(ROOT, LOG_DIR).split(path.sep).join('/')}/summary.json`);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
