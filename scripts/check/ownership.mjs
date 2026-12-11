/**
 * 폴더 소유권 표(AGENTS.md 3절)와 판정 함수. git 에 기대지 않는 순수 함수라서
 * scripts/check-ownership.mjs(CI)와 scripts/check/selftest.mjs(자가 시험)가 함께 쓴다.
 * 표를 바꾸면 AGENTS.md 3절도 함께 고친다.
 */

/** @type {Record<string, { name: string, owns: RegExp[], attributeOnly?: RegExp }>} */
export const TASKS = {
  t1: {
    name: 'T1 통합 메인',
    owns: [
      /^src\/pages\/index\.astro$/,
      /^src\/components\/hub\//,
      /^src\/pages\/results\//,
      /^src\/pages\/events\//,
      // 통합 글(입시정보·통합 공지)과 통합 RSS — 원장님 결정(2026-11-30)
      /^src\/pages\/admission\//,
      /^src\/pages\/notices\//,
      /^src\/pages\/rss\.xml\.ts$/,
    ],
  },
  t2: {
    name: 'T2 센터 페이지',
    owns: [/^src\/pages\/\[center\]\//, /^src\/components\/center\//, /^src\/data\/roadmap\.json$/],
  },
  t3: {
    name: 'T3 예약 폼',
    owns: [
      /^src\/components\/forms\//,
      /^src\/lib\/booking\.ts$/,
      /^src\/pages\/reserve\//,
      /^src\/pages\/privacy\//,
    ],
  },
  t4: {
    name: 'T4 관리자',
    owns: [
      /^src\/pages\/admin\//,
      /^src\/components\/admin\//,
      /^src\/lib\/admin\//,
      /^supabase\/storage-policies\.sql$/,
      /^supabase\/functions\/invite-admin\//,
      /^docs\/07-database-and-security\.md$/,
      // 글 자동화 7단계(계획서 1-I): AI 글쓰기 서버 함수 · 서버 함수 공용 폴더(src/lib 복사본 + 프롬프트 표시 글자) · DB 묶음
      /^supabase\/functions\/ai-write\//,
      /^supabase\/functions\/_shared\//,
      /^supabase\/ai-write\.sql$/,
      // 관리자 화면만 쓰는 정적 파일(사진 가리기 자동 찾기의 같이 둔 MediaPipe 라이브러리 · 모델 — 계획서 1-J M2, 총괄 결정 2026-12-10)
      /^public\/admin\//,
    ],
  },
  t5: {
    name: 'T5 SEO',
    owns: [/^src\/components\/seo\//, /^public\/robots\.txt$/, /^astro\.config\.(mjs|ts|js)$/],
  },
  t6: {
    name: 'T6 모션',
    owns: [/^src\/lib\/motion\.ts$/],
    // 그 밖의 .astro 파일은 data-motion 속성만 더하거나 뺄 수 있다.
    attributeOnly: /^src\/.*\.astro$/,
  },
  t7: { name: 'T7 QA', owns: [/^QA-REPORT\.md$/] },
};

/** 모든 작업이 늘려 쓰는 공동 목록 */
export const COMMON_EDITABLE = [/^verify\/routes\.json$/, /^verify\/fake-data\.mjs$/];

/** 바꾸려면 PR 설명에 이유가 필요한 공용 파일 */
export const SHARED = [
  /^src\/layouts\//,
  /^src\/components\/common\//,
  /^src\/styles\//,
  /^src\/lib\/supabase\.ts$/,
  /^src\/lib\/centers\.ts$/,
  /^src\/lib\/site\.ts$/,
  // 글(posts) 공용 규칙·조회·본문 렌더러와 공용 틀 — 통합·센터·관리자가 함께 쓴다
  /^src\/lib\/posts(-build|-data)?\.ts$/,
  /^src\/lib\/post-body\.ts$/,
  // 글 틀 등록부 · 틀 공통 그리기 — 빌드 글 페이지 · 대체 주소 · 관리자 미리보기 · 공개 버튼 검사가 함께 쓴다
  /^src\/lib\/post-template\.ts$/,
  // 소식지 틀(자료 모양 · 검증 · 화면)과 공휴일 자료 — 틀 공통 그리기의 일부(2026-12-07 4단계-가·나)
  /^src\/lib\/post-newsletter\.ts$/,
  /^src\/lib\/holidays\.ts$/,
  /^src\/data\/holidays\.json$/,
  /^src\/components\/posts\//,
  // 금지 문구 목록 — 배포 검사(scripts/check/rules.mjs)와 관리자 화면의 공개 버튼 검사가 함께 쓴다(설계안 T9)
  /^src\/lib\/content-rules\.ts$/,
  // 개인정보 모양(전화번호 · 이메일 · 주민번호) — 관리자 공개 버튼 검사와 품질 채점(facts · post-score)이 함께 쓴다
  /^src\/lib\/privacy-patterns\.ts$/,
  // 보이지 않는 글자 검사(방향 제어 문자 · 보이지 않는 글자만 든 값) — 틀 자료 검증과 공개 버튼 검사가 함께 쓴다(2026-12-07 R3)
  /^src\/lib\/text-guard\.ts$/,
  // AI 문장 검사(원칙 1 · 가리기) — 서버 함수 ai-write(_shared 복사본)와 관리자 화면이 함께 쓴다(글 자동화 7단계 W1)
  /^src\/lib\/ai-guard\.ts$/,
  /^package(-lock)?\.json$/,
];

/** 브랜치 이름 → 작업 키(t1~t7). 마지막 경로 조각이 t1~t7 로 시작해야 한다. 아니면 null. */
export function taskKeyOf(branch) {
  const match = /^t([1-7])(?:[-_]|$)/i.exec(branch.split('/').pop() ?? '');
  return match ? `t${match[1]}` : null;
}

/**
 * 변경 파일 하나를 판정한다.
 * @param {string} taskKey
 * @param {string} file 저장소 기준 경로
 * @param {() => boolean} [motionOnly] T6 의 attributeOnly 파일일 때 data-motion 만 바뀌었는지 알려 주는 함수
 * @returns {'own' | 'shared' | 'outside'}
 */
export function classify(taskKey, file, motionOnly = () => false) {
  const task = TASKS[taskKey];
  if (task.owns.some((re) => re.test(file)) || COMMON_EDITABLE.some((re) => re.test(file))) return 'own';
  if (task.attributeOnly?.test(file) && motionOnly()) return 'own';
  if (SHARED.some((re) => re.test(file))) return 'shared';
  return 'outside';
}

/** PR 설명에 "## 공용 파일 변경 이유" 절과 (주석이 아닌) 내용이 있는지 */
export function hasSharedReason(body) {
  const m = /^##\s*공용 파일 변경 이유\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body ?? '');
  return Boolean(m && m[1].replace(/<!--[\s\S]*?-->/g, '').trim());
}
