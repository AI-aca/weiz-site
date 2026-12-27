/**
 * 추천 말 알림(fit-words.ts)의 고정 시험 묶음. 모두 지어낸 글이다(실제 메모 · 실제 글 아님).
 * from: 'report' = PR 433 재채점 보고서에 적힌 예문, 'made' = 이 묶음을 만들며 지은 예문(보고서에는 수만 있고 나머지 예문이 없다).
 * 새 꼴이 보여도 규칙을 끝없이 늘리지 않는다 — 이 묶음에서 맞으면 끝이고, 못 맞추는 것은 known: true 로 남긴다(빼지 않는다).
 */
const FIT = '꼼꼼히 공부하려는 학생에게 잘 맞습니다.';

/** 상관없는 메모: 추천 문장을 받치지 않는다 → 알린다 */
export const UNRELATED = [
  { from: 'report', memo: '처음 배우는 내용부터 천천히 합니다', line: FIT },
  { from: 'report', memo: '틀린 학생은 다시 풉니다', line: FIT },
  { from: 'report', memo: '교재는 입문 단계부터', line: FIT },
  { from: 'made', memo: '상담 뒤 알맞은 반을 정합니다', line: FIT },
  { from: 'made', memo: '상담을 환영합니다', line: FIT },
  { from: 'made', memo: '어려운 문제는 함께 풉니다', line: FIT },
  { from: 'made', memo: '대상 학년은 표를 봐 주세요', line: FIT },
  { from: 'made', memo: '친구들도 함께 발표합니다', line: FIT },
  { from: 'made', memo: '필요한 경우 보충 설명을 합니다', line: FIT },
  { from: 'made', memo: '원하는 요일을 말씀해 주세요', line: FIT },
  { from: 'made', memo: '틀리면 까닭을 공책에 적습니다', line: '계산에서 자주 틀리는 학생에게 잘 맞습니다.' },
  { from: 'made', memo: '실험을 하고 결과를 글로 정리합니다', line: '실험을 좋아하는 학생에게 좋습니다.' },
  { from: 'made', memo: '학생이 자기 풀이를 발표합니다', line: '발표를 어려워하는 학생에게 도움이 됩니다.' },
];

/** 메모가 받치는 추천 → 알리지 않는다 */
export const SUPPORTED = [
  { from: 'report', memo: '심화반', line: '어려운 문제에 도전하고 싶은 학생에게 맞는 반입니다.' },
  { from: 'report', memo: '연산 보강반', line: '계산이 느린 학생에게 잘 맞습니다.' },
  { from: 'report', memo: '수학 싫어해도 괜찮음', line: '수학을 어려워하는 학생에게도 잘 맞습니다.' },
  { from: 'made', memo: '기초 다지는 반', line: '기초가 부족한 학생에게 맞는 반입니다.' },
  { from: 'made', memo: '개념 약한 애들', line: '개념이 약한 학생에게 도움이 됩니다.' },
  { from: 'made', memo: '선행 안 한 학생 위주', line: '선행을 하지 않은 학생에게 알맞습니다.' },
  { from: 'made', memo: '경시 준비하는 상위권', line: '심화 문제를 풀고 싶은 학생에게 권합니다.' },
  { from: 'made', memo: '기말 대비반', line: '기말 시험을 준비하는 학생에게 맞는 수업입니다.' },
  { from: 'made', memo: '서술형 자꾸 깎이는 학생', line: '서술형 풀이를 어려워하는 학생에게 도움이 됩니다.' },
  { from: 'made', memo: '혼자 공부 못 하는 애들 오면 좋음', line: '혼자 공부하기 힘든 학생을 위한 수업입니다.' },
  { from: 'made', memo: '도형 싫어하는 경우 추천', line: '도형을 어려워하는 학생에게 권합니다.' },
  { from: 'made', memo: '실험 좋아하면 딱', line: '실험을 좋아하는 학생에게 잘 맞습니다.' },
  { from: 'made', memo: '과학에 흥미 있는 아이들', line: '과학에 관심이 있는 학생에게 좋습니다.' },
  { from: 'made', memo: '수포자도 가능', line: '수학에 자신이 없는 학생에게도 알맞습니다.' },
  { from: 'made', memo: '처음 오는 학생 환영', line: '수학 학원이 처음인 학생에게 맞는 반입니다.' },
  { from: 'made', memo: '예비 중1 대상', line: '중등 수학을 준비하는 학생에게 맞는 반입니다.' },
  { from: 'made', memo: '글쓰기 약한 친구', line: '생각을 글로 쓰기 어려운 학생에게 도움이 됩니다.' },
  { from: 'made', memo: '숙제 습관 안 잡힌 애들', line: '공부 습관을 들이고 싶은 학생에게 권합니다.' },
  { from: 'made', memo: '꼼꼼하지 못한 학생', line: '풀이를 꼼꼼히 쓰고 싶은 학생에게 잘 맞습니다.' },
  { from: 'made', memo: '문장제에서 막히는 학생이 많아 만든 반', line: '문장제에서 자주 막히는 학생에게 맞는 반입니다.' },
  // 첫 채점(5BHR7w9nWkHTQlU)에서 막혔던 메모 12개
  { from: 'report', memo: '기초가 부족하면 이 반으로 오세요', line: '기초가 부족한 학생에게 맞는 반입니다.' },
  { from: 'report', memo: '내신 준비반', line: '학교 시험을 준비하는 학생에게 맞는 반입니다.' },
  { from: 'report', memo: '심화 문제 풀고 싶어하는 상위권 반', line: '심화 문제를 풀고 싶은 학생에게 맞는 반입니다.' },
  { from: 'report', memo: '수학 어려워하는 애들 위주', line: '수학을 어려워하는 학생에게 잘 맞습니다.' },
  { from: 'report', memo: '예비 중등 과정, 처음 들어도 됨', line: '중등 수학을 처음 배우는 학생에게 알맞은 수업입니다.' },
  { from: 'report', memo: '방정식에서 막히는 경우 이 반', line: '방정식에서 자주 막히는 학생에게 권합니다.' },
  { from: 'report', memo: '진도가 느려도 괜찮은 반', line: '천천히 배우고 싶은 학생에게 잘 맞습니다.' },
  { from: 'report', memo: '초등 고학년이 듣는 수업', line: '중등 과정을 준비하려는 학생에게 맞는 수업입니다.' },
  { from: 'report', memo: '기초반', line: '기초를 다지고 싶은 학생에게 추천합니다.' },
  { from: 'report', memo: '상위권만 받습니다', line: '어려운 문제를 풀고 싶은 학생에게 맞는 반입니다.' },
  { from: 'report', memo: '연산이 느린 애들', line: '계산이 느린 학생에게 도움이 됩니다.' },
  { from: 'report', memo: '분수에서 자꾸 틀리면 들으면 좋음', line: '분수에서 자주 틀리는 학생에게 맞는 수업입니다.' },
];

/** 메모에 대상이 있지만 글의 추천은 다른 대상 → 알린다 */
export const OTHER_TARGET = [
  { from: 'made', memo: '상위권만 받습니다', line: '기초가 부족한 학생에게 맞는 반입니다.' },
  { from: 'made', memo: '기초반', line: '심화 문제를 풀고 싶은 학생에게 권합니다.' },
  { from: 'made', memo: '내신 준비반', line: '실험을 좋아하는 학생에게 잘 맞습니다.' },
  { from: 'made', memo: '연산이 느린 애들', line: '발표를 잘하고 싶은 학생에게 좋습니다.' },
  { from: 'made', memo: '과학에 흥미 있는 아이들', line: FIT },
  { from: 'made', memo: '예비 중1 대상', line: '생각을 글로 쓰고 싶은 학생에게 맞는 반입니다.' },
];

/** 고칠 점: 빼 달라는 말은 근거가 아니다 → 알린다 */
export const DROP_ASKS = [
  { from: 'report', again: '추천하는 말은 안 썼으면 좋겠어요' },
  { from: 'report', again: '추천 문구 제거' },
  { from: 'report', again: '학생에게 맞는다는 말이 광고 같아요' },
  { from: 'report', again: '추천 말을 빼 주세요' },
  { from: 'made', again: '꼼꼼히 공부하려는 학생이라는 말은 쓰지 마세요' },
  { from: 'made', again: '꼼꼼한 학생에게 맞는다는 문장을 지워 주세요' },
  { from: 'made', again: '꼼꼼한 학생에게 권한다는 말은 안 쓰면 좋겠습니다' },
].map((c) => ({ ...c, line: FIT }));

/** 추천 말이 함께 든 문장(메모에 대상 없음) → 알린다 */
export const WITH_OFFER = [
  { from: 'report', line: '꼼꼼히 공부하려는 학생에게 잘 맞으니 상담에서 물어봐 주세요.' },
  { from: 'report', line: '혼자 하기 어려운 학생에게 큰 도움이 될 수 있습니다.' },
  { from: 'made', line: '상담에서 살펴보니 꼼꼼히 공부하려는 학생에게 잘 맞는 수업입니다.' },
  { from: 'made', line: '기초를 다지고 싶은 학생에게 권하는 반이며 진단 테스트를 먼저 봅니다.' },
  { from: 'made', line: '질문 시간이 있어 혼자 공부하기 힘든 학생에게 좋습니다.' },
];

/** 반을 추천하는 말이 아닌 안내(메모에 대상 없음) → 알리지 않는다 */
export const NOT_FIT = [
  { from: 'report', line: '상담을 먼저 하고 반을 정합니다.' },
  { from: 'report', line: '수업에 빠진 학생을 위해 보충 수업을 엽니다.' },
  { from: 'report', line: '처음 오시는 분께는 진단 테스트를 먼저 권합니다.' },
  { from: 'report', line: '질문이 남은 학생에게 필요한 시간을 따로 둡니다.' },
  { from: 'made', line: '처음 오시는 분께는 상담을 먼저 권합니다.' },
  { from: 'made', line: '반을 고르기 어려운 분께는 상담을 추천합니다.' },
  { from: 'made', line: '질문이 많은 학생을 위해 수업 뒤 질문 시간을 둡니다.' },
  { from: 'made', line: '상담을 받은 학생에게 알맞은 반을 정해 드립니다.' },
];
