/**
 * 화면 확인 · 시험용 25문항 예(원장님이 본 공개 글 — 청라 147번 "청람중 중2 2026학년도 1학기 중간고사 수학 기출 분석"의 값).
 * 받은 값: 단원 1~7 유리수와 순환소수 · 8~14 식의 계산 · 15~25 일차부등식, 난이도 상 3(9 · 13 · 14) 중 15 하 7, 유형 일반/교과 21 · 융합 2 · 신경향 2,
 * 13 · 14번의 유형과 메모. 나머지(하 7문항이 어느 번호인지 · 융합 · 신경향의 둘째 번호 · 총평 문장)는 화면을 채우려고 정한 값이다.
 */
const EXAM_UNITS = ['[중2] 유리수와 순환소수 (22개정)', '[중2] 식의 계산 (22개정)', '[중2] 일차부등식 (22개정)'];
const EXAM_LOW = [1, 2, 3, 8, 15, 16, 17];
const EXAM_HIGH = [9, 13, 14];
const EXAM_TYPES = { 9: '융합', 13: '융합', 14: '신경향', 20: '신경향' };
const EXAM_NOTES = {
  13: '칠교놀이를 이용하여 만들어진 도형의 둘레의 길이 구하는 문제. 계산실수가능성이 높음.',
  14: '일품의 최고수준 문제와 똑같은 문제 출제됨.',
};
export function examQuestions() {
  return Array.from({ length: 25 }, (_, i) => {
    const no = i + 1;
    return {
      no,
      difficulty: EXAM_HIGH.includes(no) ? '상' : EXAM_LOW.includes(no) ? '하' : '중',
      form: '객관식',
      type: EXAM_TYPES[no] ?? '일반/교과',
      unit: EXAM_UNITS[no <= 7 ? 0 : no <= 14 ? 1 : 2],
      ...(EXAM_NOTES[no] ? { note: EXAM_NOTES[no] } : {}),
    };
  });
}
export function examDetailBody(over = {}) {
  return {
    idempotency_key: 'whub-a-0147',
    kind: 'exam_analysis',
    center_id: 'cheongna',
    school_name: '청람중',
    grade: '중2',
    year: 2026,
    semester: '1학기',
    exam_name: '중간고사',
    subject: '수학',
    title: '청람중 중2 2026학년도 1학기 중간고사 수학 기출 분석',
    analysis: {
      overview: '전반적으로 평이한 난이도의 시험지임. 25문항이 모두 객관식으로 출제되었고, 일차부등식 문항이 가장 많았음.',
      unit_weights: [
        { unit: EXAM_UNITS[0], weight: 28 },
        { unit: EXAM_UNITS[1], weight: 28 },
        { unit: EXAM_UNITS[2], weight: 44 },
      ],
      total_questions: 25,
      form_dist: [{ form: '객관식', count: 25, ratio: 100 }],
      type_dist: [
        { label: '일반/교과', count: 21, ratio: 84 },
        { label: '융합', count: 2, ratio: 8 },
        { label: '신경향', count: 2, ratio: 8 },
      ],
      difficulty_dist: [
        { level: '상', count: 3, ratio: 12 },
        { level: '중', count: 15, ratio: 60 },
        { level: '하', count: 7, ratio: 28 },
      ],
      questions: examQuestions(),
    },
    ...over,
  };
}

/** W-HUB 가 실제로 보내는 꼴(2026-12-29 알려 옴): 글 번호 · 빈 난이도 · 빈 유형 · 꼬리표를 뗀 단원 · 유형 합계가 전체보다 적음. 값은 지어낸 것 */
export function examWhubBody() {
  const b = examDetailBody();
  const bare = (u) => u.replace(/^\[중2\] | \(22개정\)$/g, '');
  const questions = examQuestions().map((q) => ({ ...q, unit: bare(q.unit), ...(q.no === 5 ? { difficulty: '' } : {}), ...(q.no === 6 ? { type: '' } : {}), ...(q.no === 13 ? { difficulty: '', type: '' } : {}) }));
  questions.push(
    { no: '서답형 1', difficulty: '상', form: '서답형', type: '융합', unit: '일차부등식', note: '식을 세우는 과정을 모두 적는 문제입니다.' },
    { no: '서답형 2', difficulty: '', form: '서답형', type: '', unit: '식의 계산' },
  );
  return { ...b, analysis: { ...b.analysis, overview: EXAM_POLISHED.overview, total_questions: 27, unit_weights: b.analysis.unit_weights.map((u) => ({ ...u, unit: bare(u.unit) })), questions } };
}

/** 위 예를 합니다체로 다듬은 답(지어낸 가짜 응답 — 실제 AI 답이 아니다) */
export const EXAM_POLISHED = {
  overview: '전반적으로 평이한 난이도의 시험지입니다. 25문항이 모두 객관식으로 출제되었고, 일차부등식 문항이 가장 많았습니다.',
  note13: '칠교놀이를 이용하여 만들어진 도형의 둘레의 길이 구하는 문제입니다. 계산실수가능성이 높습니다.',
  note14: '일품의 최고수준 문제와 똑같은 문제 출제되었습니다.',
};
/** 원장님 계정 번호 자리에 쓰는 지어낸 값 */
export const POLISH_USER = '00000000-0000-4000-8000-000000000001';
export const POLISH_ENV = { WHUB_POLISH_MODE: 'live', WHUB_POLISH_USER_ID: POLISH_USER, GEMINI_API_KEY: 'fake-key' };
/** 가짜 AI 접속: 다듬은 글(칸 이름 → 글)을 답한다. calls 에 부른 주소, runs 에 기록 함수로 보낸 값을 남긴다 */
export function polishDeps(texts = EXAM_POLISHED, over = {}) {
  const d = {
    calls: [],
    runs: [],
    async begin(args) {
      d.runs.push(['begin', args]);
      return { data: { run_id: 77 }, error: null };
    },
    async finish(args) {
      d.runs.push(['finish', args]);
      return { error: null };
    },
    async fetch(url) {
      d.calls.push(url);
      const items = Object.entries(texts).map(([id, text]) => ({ id, text }));
      const answer = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ items }) }] } }] };
      return { status: 200, text: async () => JSON.stringify(answer) };
    },
    ...over,
  };
  return d;
}
