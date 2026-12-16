/**
 * 공개 버튼 자동 검사 "사람 이름으로 보이는 낱말" 고정 시험 묶음(최종 점검 2부 꼭 고칠 것 1 · 3 — name-check.test.ts 가 쓴다).
 * 글은 모두 지어낸 [가짜] 글이고, 사람 이름도 모두 지어낸 [가짜] 이름이다(실제 학생 이름 없음).
 *
 * 한 건: { id, kind, note, fields: [{ label, text }], names: 꼭 잡을 이름(놓치면 실패), falseAsk: 이름이 아닌데 물어도 되는 낱말(한도) }
 *   kind: name 이름 있는 글 · clean 이름 없는 글 · lookalike 이름처럼 보이지만 아닌 낱말(학교 · 과목 · 학년 범위 · 프로그램 · 지명)
 * 합격: 모든 글에서 names 놓침 0, 물은 낱말 가운데 names 밖 낱말은 그 글의 falseAsk 안에만 있고 묶음 전체 합이 FALSE_ASK_LIMIT 이하.
 * 묶음 밖 꼴(알려진 한계)은 docs/08 "자동 검사 · 사람 이름" 에 적는다.
 */
export const FALSE_ASK_LIMIT = 2;

export const NAME_FIXTURES = [
  // ── 이름 있는 글(놓침 0)
  { id: 'n01', kind: 'name', note: '최종 점검 그대로(수업 살펴보기 본문)', fields: [{ label: '제목', text: '[가짜] 과학 탐구 수업' }, { label: '본문', text: '박서연 학생이 발표를 잘했습니다. 이도윤 학생은 질문을 많이 했습니다.' }], names: ['박서연', '이도윤'], falseAsk: [] },
  { id: 'n02', kind: 'name', note: '이름 + 군', fields: [{ label: '요약', text: '이번 주 수업에서 이도윤 군이 실험 결과를 정리했습니다.' }], names: ['이도윤'], falseAsk: [] },
  { id: 'n03', kind: 'name', note: '호칭 없는 "…이가"', fields: [{ label: '본문', text: '오늘 서연이가 가설을 세우고 직접 확인했습니다.' }], names: ['서연'], falseAsk: [] },
  { id: 'n04', kind: 'name', note: '이름 + 어린이', fields: [{ label: '본문', text: '정하람 어린이가 만든 모형을 친구들이 함께 살펴보았습니다.' }], names: ['정하람'], falseAsk: [] },
  { id: 'n05', kind: 'name', note: '띄어 쓴 성', fields: [{ label: '본문', text: '김 지우 학생이 끝까지 풀었습니다.' }], names: ['김지우'], falseAsk: [] },
  { id: 'n06', kind: 'name', note: '…에게', fields: [{ label: '본문', text: '수업 뒤에 민준이에게 칭찬 스티커를 주었습니다.' }], names: ['민준'], falseAsk: [] },
  { id: 'n07', kind: 'name', note: '쉼표로 나열', fields: [{ label: '제목', text: '최윤서, 한지민 학생의 발표' }], names: ['최윤서', '한지민'], falseAsk: [] },
  { id: 'n08', kind: 'name', note: '사진 설명 칸', fields: [{ label: '사진 설명', text: '오태린 학생의 실험 노트' }], names: ['오태린'], falseAsk: [] },
  { id: 'n09', kind: 'name', note: '틀 칸(요점 상자 줄)', fields: [{ label: '수업에서 무엇을 했나요?', text: '용수철 길이 재기\n강나래 학생이 그래프를 그림' }], names: ['강나래'], falseAsk: [] },
  { id: 'n10', kind: 'name', note: '내신 우수자 — 가린 이름은 묻지 않고 가리지 않은 온 이름은 묻는다', fields: [{ label: '본문', text: '김O현 학생과 남궁하린 학생이 내신 우수자로 뽑혔습니다.' }], names: ['남궁하린'], falseAsk: [] },
  { id: 'n11', kind: 'name', note: '학년 범위 뒤 이름(학년 고침이 이름을 놓치지 않게)', fields: [{ label: '본문', text: '중1 윤가온 학생이 질문을 정리했습니다.' }], names: ['윤가온'], falseAsk: [] },
  // ── 이름 없는 글
  { id: 'c01', kind: 'clean', note: '수업 주제', fields: [{ label: '제목', text: '[가짜] 이번 달 수업 주제' }, { label: '본문', text: '이번 달 수업 주제는 자석과 전기 회로입니다. 학생들이 서로 설명하며 문제를 풀었습니다.' }], names: [], falseAsk: [] },
  { id: 'c02', kind: 'clean', note: '직함 + 흔한 말', fields: [{ label: '본문', text: '수학 선생님이 설명했습니다. 원장 드림' }], names: [], falseAsk: [] },
  { id: 'c03', kind: 'clean', note: '알림 글', fields: [{ label: '제목', text: '[가짜] 휴원 안내' }, { label: '본문', text: '설 연휴에는 쉽니다. 보강 일정은 따로 알려 드립니다.' }], names: [], falseAsk: [] },
  // ── 이름처럼 보이지만 아닌 낱말
  { id: 'l01', kind: 'lookalike', note: '학년 범위(최종 점검 꼭 고칠 것 3)', fields: [{ label: '대상', text: '초6~중1 학부모 대상' }, { label: '본문', text: '초6~중1 학부모님을 모시고 설명회를 엽니다.' }], names: [], falseAsk: [] },
  { id: 'l02', kind: 'lookalike', note: '학년 범위 여러 꼴', fields: [{ label: '본문', text: '초5-6 학부모, 예비 중1 학생, 예비중1 학부모, 중3~고1 학부모, 고1~고3 학부모, 초3~초6 학부모님께 알립니다.' }], names: [], falseAsk: [] },
  { id: 'l03', kind: 'lookalike', note: '학년 말(중등 · 초등 고학년)', fields: [{ label: '본문', text: '중등 학부모님과 초등 고학년 학생, 초등 저학년 학생을 위한 반입니다.' }], names: [], falseAsk: [] },
  { id: 'l04', kind: 'lookalike', note: '학교 이름', fields: [{ label: '본문', text: '송도고 · 청라중학교 · 인천과학고 진학 안내입니다.' }], names: [], falseAsk: [] },
  { id: 'l05', kind: 'lookalike', note: '과목', fields: [{ label: '본문', text: '중등 물리 · 화학 심화반과 초등 창의 수학반을 엽니다.' }], names: [], falseAsk: [] },
  { id: 'l06', kind: 'lookalike', note: '프로그램 이름', fields: [{ label: '본문', text: '창의사고력 프로그램 「탐구 놀이터」와 영재원 대비반, 경시 준비반을 소개합니다.' }], names: [], falseAsk: [] },
  { id: 'l07', kind: 'lookalike', note: '지명 · 센터 이름', fields: [{ label: '본문', text: '송도 · 청라 · 시흥배곧 · 김포한강 · 산본 센터 소식입니다. 배곧신도시 학부모님께 알립니다.' }], names: [], falseAsk: [] },
  { id: 'l09', kind: 'lookalike', note: '공휴일 이름(소식지가 공휴일 자료에서 복사 — "부처님"의 "부처")', fields: [{ label: '공휴일', text: '부처님 오신 날 · 휴원\n대체공휴일(부처님 오신 날)' }], names: [], falseAsk: [] },
  { id: 'l08', kind: 'lookalike', note: '알려진 물음(한도 안): "외 n명"의 숫자가 빠져 "외명"으로 보임', fields: [{ label: '본문', text: '김O현 학생 외 12명이 내신 우수자로 뽑혔습니다.' }], names: [], falseAsk: ['외명'] },
];
