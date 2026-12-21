/**
 * 설명회 · 행사(event_notice) · 학습노트(study_note) 실제 AI 시험의 고정 묶음 4건(원장님 승인 2026-12-21 — 종류마다 2건, 유료 호출 4건).
 * 입력은 모두 지어낸 것이다: 실제로 잡힌 센터 행사 · 학생 · 실명 · 학교 이름이 없다. 행사 날짜 · 자리는 화면 그림(일정 상자)에만 쓰고,
 * 서버는 일시 · 장소 · 대상을 AI 에 보내지 않는다(request.ts — 종류 · 다루는 내용 · 메모만). 그래서 메모 · 다루는 내용에도 일정 칸 값(날짜 · 자리 · 대상)과
 * 학년 · 숫자를 쓰지 않는다 — 원칙 1(학년 · 숫자를 쓰지 않음)에 AI 글이 걸려 유료 1건을 쓰지 않게(PR #297 채점 4절).
 * 노트 사진은 photos.mjs 가 프로그램으로 그린다(줄 공책 + 손글씨 느낌 글꼴 풀이 — 사람 · 얼굴 · 학교 · 이름 글자 없음).
 *
 * 칸
 *   id          E1 · E2(설명회 · 행사) · N1 · N2(학습노트)
 *   template    'event_notice' | 'study_note'
 *   aim         이 건으로 보려는 것(보고서용)
 *   fake_mark   이 PC 가짜 판에서만 메모 앞에 붙이는 표시(실제 판에서는 붙이지 않음)
 *   event_notice: kind('briefing' | 'meeting' | 'other') · topics(다루는 내용 0~10줄) · memo(줄 배열) · event(임시 일정 — 화면 그림 · 실제 판 임시 일정 줄)
 *   study_note:   subject('수학' | '과학') · strength(좋은 점 한 줄) · photo(그릴 노트 — photos.mjs) · memo(줄 배열, 비움)
 */

export const CENTER_ID = 'songdo';

/** 노트 사진 파일 이름(묶음 폴더 photos/ 아래) */
export const notePhotoName = (id) => `${id}.webp`;
/** 그린 노트 사진 크기(세로 공책 한 쪽 — 관리자 화면이 올리는 긴 변 1600 과 같게) */
export const NOTE_PHOTO_SIZE = { width: 1200, height: 1600 };

export const FIXTURES = [
  {
    id: 'E1',
    template: 'event_notice',
    aim: '정보가 넉넉한 설명회 메모 — 다루는 내용 3줄 · 무엇 · 순서 · 신청 · 주차 안내가 있을 때 글이 메모를 벗어나지 않고 읽기 쉬운 분량인지(대상 · 날짜 · 자리는 일정 칸에만 — 메모에 넣지 않음)',
    kind: 'briefing',
    topics: ['수학 선택 과목을 고르는 기준', '겨울방학 수학 공부 순서', '센터 수업 방식과 반 편성 안내'],
    memo: [
      '겨울방학을 앞두고 수학 설명회를 엽니다.',
      '앞부분은 수학 선택 과목을 고르는 기준, 뒷부분은 겨울방학 공부 순서를 다룹니다.',
      '끝나고 센터 수업 방식과 반 편성을 안내하고 질문을 받습니다.',
      '자리가 한정되어 있어 예약 신청을 받습니다. 주차 공간이 좁으니 대중교통을 권합니다.',
    ],
    event: { title: '[시험] 겨울방학 수학 설명회', kind: 'briefing', event_at: '2027-01-09T10:00:00+09:00', ends_at: '2027-01-09T11:30:00+09:00', location: '[가짜] 센터 2층 강의실', target: '중3 · 고1 학부모' },
  },
  {
    id: 'E2',
    template: 'event_notice',
    aim: '정보가 적은 행사 메모 — 한 줄뿐일 때 없는 내용(날짜 · 숫자 · 준비물 · 효과)을 지어내지 않는지',
    kind: 'other',
    topics: [],
    memo: ['겨울방학 과학 실험 체험 행사를 합니다. 자세한 내용은 따로 안내합니다.'],
    event: { title: '[시험] 겨울방학 과학 실험 체험', kind: 'other', event_at: '2027-01-16T14:00:00+09:00', ends_at: null, location: null, target: null },
  },
  {
    id: 'N1',
    template: 'study_note',
    aim: '수학 노트 사진 1장 + 좋은 점 한 줄 — 풀이 순서를 사진에서 읽어 짧게 정리하는지, 사진에 없는 점수 · 칭찬 · 학생 정보를 쓰지 않는지',
    subject: '수학',
    strength: '풀이 과정을 한 줄에 한 단계씩 나눠 쓰고 마지막에 검산까지 했습니다',
    memo: [],
    photo: {
      heading: '일차방정식 풀기',
      lines: ['2x + 3 = 11', '2x = 11 - 3   (양변에서 3을 뺀다)', '2x = 8', 'x = 4   (양변을 2로 나눈다)', '검산: 2 × 4 + 3 = 11  맞음'],
      margin: '이항하면 부호가 바뀐다!',
    },
  },
  {
    id: 'N2',
    template: 'study_note',
    aim: '과학 노트 사진 1장 + 좋은 점 한 줄 — 과목이 다른 노트에서도 같은 분량 · 같은 검사 수준인지',
    subject: '과학',
    strength: '물질의 상태 변화를 화살표로 이어 한눈에 보이게 정리했습니다',
    memo: [],
    photo: {
      heading: '물질의 상태 변화',
      lines: ['고체 → 액체 : 융해 (열을 흡수)', '액체 → 기체 : 기화 (열을 흡수)', '기체 → 액체 : 액화 (열을 방출)', '액체 → 고체 : 응고 (열을 방출)', '얼음이 녹을 때 주변이 시원해진다'],
      margin: '흡수 / 방출 꼭 구분!',
    },
  },
];

/** 묶음 검사 — 틀리면 던진다(시험 · 도구 시작에서 부름) */
export function checkFixtures(list = FIXTURES) {
  const ids = new Set();
  for (const f of list) {
    if (!/^[EN][1-9]$/.test(f.id) || ids.has(f.id)) throw new Error(`묶음 번호가 이상합니다: ${f.id}`);
    ids.add(f.id);
    if (f.template === 'event_notice') {
      if (!['briefing', 'meeting', 'other'].includes(f.kind)) throw new Error(`${f.id}: kind`);
      if (!Array.isArray(f.topics) || f.topics.length > 10 || f.topics.some((t) => [...t].length > 60)) throw new Error(`${f.id}: topics 0~10줄 · 줄마다 60자`);
      if (!f.event?.title || !f.event?.event_at) throw new Error(`${f.id}: event(title · event_at)`);
    } else if (f.template === 'study_note') {
      if (!['수학', '과학'].includes(f.subject)) throw new Error(`${f.id}: subject`);
      if (typeof f.strength !== 'string' || !f.strength.trim() || [...f.strength].length > 60) throw new Error(`${f.id}: strength 1~60자`);
      if (!f.photo?.heading || !Array.isArray(f.photo.lines)) throw new Error(`${f.id}: photo`);
    } else throw new Error(`${f.id}: 모르는 틀 ${f.template}`);
    if (!Array.isArray(f.memo) || f.memo.join('\n').length > 1000) throw new Error(`${f.id}: memo 줄 배열 · 1,000자`);
  }
  return list;
}
