/**
 * whub-ingest 시험 공용 자료. 모두 지어낸 [가짜] 값(학교 · 시험 · 이미지 바이트)이다. 네트워크 · 키 없음.
 */
export const SECRET = 'fake-whub-secret-0123456789abcdef-0123';
export const NOW_MS = Date.UTC(2026, 11, 13, 3, 0); // 2026-12-13 12:00 KST
export const NOW_SEC = Math.floor(NOW_MS / 1000);

const MAGIC = {
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff, 0xe0],
  'image/webp': [...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))),
};

/** 머리 표시 + 빈 바이트로 된 가짜 이미지 base64(size: 전체 바이트 수) */
export function fakeImage(mime = 'image/png', size = 64) {
  const bytes = Buffer.alloc(size);
  Buffer.from(MAGIC[mime]).copy(bytes);
  return bytes.toString('base64');
}

/** 유형 A(내신 분석) 요청 */
export function analysisBody(over = {}) {
  return {
    idempotency_key: 'whub-a-0001',
    kind: 'exam_analysis',
    center_id: 'songdo',
    school_name: '가짜중학교',
    grade: '중2',
    year: 2026,
    semester: '2학기',
    exam_name: '기말고사',
    subject: '수학',
    analysis: {
      overview: '일차함수와 연립방정식 단원에서 서술형 비중이 늘었습니다.\n계산 과정을 끝까지 쓰는 문항이 많았습니다.',
      difficulty: '보통',
      trend: '교과서 예제를 바꾼 문항이 주를 이뤘습니다.',
      unit_weights: [
        { unit: '일차함수', weight: 35, note: '활용 서술형 출제' },
        { unit: '연립방정식', weight: '30%' },
        { unit: '부등식 | 활용', weight: 35 },
      ],
      study_tips: ['교과서 예제를 다시 풀어 봅니다.', '서술형은 풀이 과정을 한 줄씩 적어 봅니다.'],
      total_questions: 22,
      form_dist: [
        { form: '객관식', count: 18, ratio: 81.8 },
        { form: '서술형', count: 4, ratio: 18.2 },
      ],
      difficulty_dist: [
        { level: '상', count: 4 },
        { level: '중', count: 12 },
        { level: '하', count: 6 },
      ],
    },
    ...over,
  };
}

/** 유형 B(내신 우수자) 요청 */
export function honorsBody(over = {}) {
  return {
    idempotency_key: 'whub-b-0001',
    kind: 'exam_honors',
    center_id: 'cheongna',
    school_name: '가짜중학교',
    grade: '중3',
    year: 2026,
    semester: '2학기',
    exam_name: '기말고사',
    subject: '과학',
    consent_checked: true,
    image: { mime: 'image/png', data_base64: fakeImage('image/png') },
    ...over,
  };
}

/** 지어낸 가린 이름(W-HUB 가림 꼴 — 가림 글자 O). 실제 학생 이름이 아니다 */
const FAKE_SURNAMES = ['가', '나', '다', '라', '마', '바', '사', '아'];
const FAKE_LAST = ['진', '윤', '현', '서', '우', '준', '린', '솔'];
export function fakeMaskedName(i) {
  const s = FAKE_SURNAMES[i % FAKE_SURNAMES.length];
  const l = FAKE_LAST[Math.floor(i / FAKE_SURNAMES.length) % FAKE_LAST.length];
  return i % 7 === 0 ? `${s}O` : i % 11 === 0 ? `${s}OO${l}` : `${s}O${l}`;
}

const FAKE_SCHOOLS = { 중1: ['가짜중학교', '가짜제일중학교'], 중2: ['가짜중학교', '가짜바다중학교'], 중3: ['가짜숲중학교'], 고등: ['가짜고등학교', '가짜과학고등학교'] };
const HIGH = ['고1', '고2', '고3'];

/** 묶음 하나의 가짜 줄 n개(점수 100 → 90 으로 내려가며, 받은 순서 그대로 그리는지 보려고 순서를 정해 둔다) */
export function fakeRows(label, n, start = 0) {
  return Array.from({ length: n }, (_, k) => ({
    name: fakeMaskedName(start + k),
    school: FAKE_SCHOOLS[label][k % FAKE_SCHOOLS[label].length],
    grade: label === '고등' ? HIGH[k % 3] : label,
    score: 100 - (k % 11),
  }));
}

/** 줄 수 배치 → groups. 예: { 중1: 10, 중2: 12 } */
export function fakeGroups(counts) {
  let start = 0;
  return Object.entries(counts).map(([label, n]) => {
    const rows = fakeRows(label, n, start);
    start += n;
    return { label, rows };
  });
}

/** 화면 확인용 세 경우(1줄 · 34줄 — W-HUB 가운데값 · 240줄 — W-HUB 최대, 한 묶음 최대 88줄) */
export const ROSTER_CASES = {
  one: { 중2: 1 },
  median: { 중1: 10, 중2: 12, 중3: 8, 고등: 4 },
  max: { 중1: 50, 중2: 88, 중3: 62, 고등: 40 },
};

/** 유형 C(내신 우수자 명단) 요청 */
export function honorsListBody(over = {}, counts = ROSTER_CASES.median) {
  return {
    idempotency_key: 'whub-c-0001',
    kind: 'exam_honors_list',
    center_id: 'gimpo',
    school_name: '센터 전체',
    grade: '전체',
    year: 2026,
    semester: '2학기',
    exam_name: '기말고사',
    subject: '수학',
    consent_checked: true,
    criteria: '90점 이상',
    groups: fakeGroups(counts),
    ...over,
  };
}
