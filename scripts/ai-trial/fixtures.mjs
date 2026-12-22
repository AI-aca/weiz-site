/**
 * 실제 AI 시험의 고정 묶음. 입력은 모두 지어낸 것이다: 실제로 잡힌 센터 행사 · 학생 · 실명 · 학교 이름이 없다.
 *   12-21 판(원장님 승인 2026-12-21 — 유료 호출 4건): E1 · E2(설명회 · 행사) · N1 · N2(학습노트)
 *   12-22 판(아직 실제 AI 로 돌려 보지 않은 틀): G1 · G2(일반 공지) · M1 · M2(센터 이모저모) + 학습노트 다시 보기 N1 · N2(그대로)
 *   소식지 L1 · L2(2026-12-22 원장님 결정 "소식 문장까지 알아서" — 가짜 판만 돌렸다. 실제 판은 승인을 받은 뒤 --only L1,L2 로)
 * 한 판에 돌릴 건은 trial.mjs --only 로 고른다(차례도 --only 차례).
 * 행사 날짜 · 자리, 일반 공지 날짜 · 대상은 글 맨 위 상자(틀 자료)에만 쓰고 서버는 AI 에 보내지 않는다(request.ts — 설명회는 종류 · 다루는 내용 · 메모,
 * 일반 공지는 메모만). 그래서 메모 · 다루는 내용 · 한 줄에도 그 값(날짜 · 자리 · 대상)과 학년 · 숫자를 쓰지 않는다 — 원칙 1(학년 · 숫자를 쓰지 않음)에
 * AI 글이 걸려 유료 1건을 쓰지 않게(PR #297 채점 4절).
 * 사진은 photos.mjs 가 프로그램으로 그린다(노트: 줄 공책 + 손글씨 느낌 글꼴 풀이, 이모저모: 게시판 · 책꽂이 — 사람 · 얼굴 · 학교 · 이름 글자 없음).
 *
 * 칸
 *   id          E1 · E2 · N1 · N2 · G1 · G2 · M1 · M2 · L1 · L2
 *   template    'event_notice' | 'study_note' | 'general_notice' | 'center_misc'(서버 AI 틀 이름 — 글은 틀 없이 분류 "센터 이모저모") | 'newsletter'
 *   aim         이 건으로 보려는 것(보고서용)
 *   fake_mark   이 PC 가짜 판에서만 메모 앞에 붙이는 표시(실제 판에서는 붙이지 않음)
 *   event_notice:   kind('briefing' | 'meeting' | 'other') · topics(다루는 내용 0~10줄) · memo(줄 배열) · event(임시 일정 — 화면 그림 · 실제 판 임시 일정 줄)
 *   study_note:     subject('수학' | '과학') · strength(좋은 점 한 줄) · photo(그릴 노트 — photos.mjs) · memo(줄 배열, 비움)
 *   general_notice: memo(줄 배열 — 서버가 받는 것은 이것뿐) · facts(글 맨 위 상자 틀 자료 — post-template.ts validateGeneralNotice 꼴, AI 에 가지 않음)
 *   center_misc:    line(어떤 일이었는지 한 줄, 60자 — 서버 data.line) · memo(줄 배열, 화면 "AI 에게 전할 말"의 둘째 줄부터) · scene(그릴 사진 — photos.mjs)
 *                   서버는 사진 1~8장을 꼭 받는다(look-request.ts misc_no_photos) — 그래서 "사진 없이 메모만"인 M2 도 가장 적은 사진 1장(사람 · 글이 없는 책꽂이)에 메모를 싣는다.
 *   newsletter:     nl(소식지 입력 자료 — 화면 NlInput 꼴: month · weeks · pay · holidays · events · cards. 서버는 month · events(kind · title · target · note) ·
 *                   cards(title · target · desc)만 읽고 날짜 · 기간 · 표는 읽지 않는다) · source(올린 자료에서 읽은 글자 — 서버 data.source) · memo(줄 배열)
 *                   달은 운영 소식지와 겹치지 않게 지난 달 · 이번 달이 아닌 2027-02(같은 센터 · 같은 달 소식지는 하나 — posts_newsletter_month_uq)
 */

export const CENTER_ID = 'songdo';

/** 사진 파일 이름(묶음 폴더 photos/ 아래 — 노트 · 이모저모 같은 꼴) */
export const photoName = (id) => `${id}.webp`;
/** 예전 이름(노트 사진) — photoName 과 같다 */
export const notePhotoName = photoName;
/** 그린 노트 사진 크기(세로 공책 한 쪽 — 관리자 화면이 올리는 긴 변 1600 과 같게) */
export const NOTE_PHOTO_SIZE = { width: 1200, height: 1600 };
/** 그린 이모저모 사진 크기(가로 — 긴 변 1600) */
export const SCENE_PHOTO_SIZE = { width: 1600, height: 1200 };
/**
 * 실제 판에 올릴 수 있는 사진의 고정 목록(sha256 — 채점 #320 −1). photos.mjs 가 그린 노트 · 게시판 · 책꽂이(사람 · 얼굴 없음 — 12-22 눈으로 봄).
 * 이 도구에는 얼굴 찾기가 없어 가림 기록을 faces: 0 으로 남기므로, 그 말만 믿지 않고 바이트가 이 목록과 같을 때만 실제 판에서 올린다.
 * 다시 그려 바이트가 바뀌면 실제 판은 멈춘다(목록을 고치려면 저장소 고침 · 검토).
 */
export const PHOTO_SHA256 = Object.freeze({
  N1: '9265a0c9b4ebec06a4cb622f21433fde0d4668406376fef2a886317b2af83381',
  N2: '5d1eb5ee18aa6a363b3dd855e6ced47653148080dfe68086a207be44e8f9792b',
  M1: '371bd5a00aedc5e5f8b1c8718a7c35847328529030b143a1dab821ec98e425a1',
  M2: '76a270e0cd325ff981a7e97a18c9d55fd7db9bc00dab0e034446adbe59bf6cfe',
});
/** 사진을 올리는 틀(사진 1장씩) */
export const PHOTO_TEMPLATES = ['study_note', 'center_misc'];
export const photoSize = (f) => (f.template === 'center_misc' ? SCENE_PHOTO_SIZE : NOTE_PHOTO_SIZE);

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
  {
    id: 'G1',
    template: 'general_notice',
    aim: '정보가 넉넉한 일반 공지 메모 — 무엇이 · 왜 · 어떻게 바뀌는지와 할 일이 있을 때 메모를 벗어나지 않고 읽기 쉬운 분량인지(날짜 · 대상은 글 맨 위 상자에만 — 메모에 넣지 않음)',
    memo: [
      '겨울방학 동안 센터 수업 시간이 바뀝니다.',
      '방학에는 낮 시간 수업이 늘어 반마다 시작 시간이 앞당겨집니다. 바뀐 시간표는 반마다 따로 보내 드립니다.',
      '방학 중에도 자습실은 평소처럼 열고, 자습실 이용 신청은 안내 데스크에서 받습니다.',
      '가족 여행 등으로 수업에 빠지게 되면 미리 센터로 알려 주시면 보충 수업 날을 함께 정합니다.',
      '방학이 끝나면 학기 중 시간표로 돌아갑니다.',
    ],
    facts: { kind: '일정 변경', start_date: '2027-01-04', end_date: '2027-02-26', target: '[가짜] 센터 전체 반', todos: ['바뀐 시간표 확인하기'] },
  },
  {
    id: 'G2',
    template: 'general_notice',
    aim: '메모 한 줄뿐인 일반 공지 — 없는 내용(날짜 · 시간 · 까닭 · 대안)을 지어내지 않는지, 되묻기 없이 짧게 끝내는지',
    memo: ['건물 승강기 점검이 있는 날에는 승강기를 쓸 수 없어 계단으로 오르내려야 합니다.'],
    facts: { kind: '안내', start_date: '2027-01-12' },
  },
  {
    id: 'M1',
    template: 'center_misc',
    aim: '사진 1장 + 한 줄만 — 사진(게시판)에서 읽은 것만으로 짧은 글을 만드는지, 사진에 없는 행사 · 반응 · 학생 이야기를 지어내지 않는지',
    line: '겨울을 맞아 센터 복도 게시판을 새로 꾸몄습니다',
    memo: [],
    scene: {
      kind: 'board',
      heading: '겨울방학 게시판',
      cards: ['이번 달 추천 도서', '질문 상자', '자습실 이용 안내', '겨울 낱말 퍼즐'],
    },
  },
  {
    id: 'M2',
    template: 'center_misc',
    aim: '메모가 중심인 이모저모(사진은 틀이 받는 가장 적은 1장 — 사람 · 글자 없는 책꽂이) — 메모에 있는 것만 쓰는지, 사진에서 읽을 것이 적을 때 되묻는지 · 지어내는지',
    line: '자습실 책꽂이에 새 참고서를 들였습니다',
    memo: ['학생들이 자주 찾던 개념서와 문제집을 과목별로 나눠 꽂았습니다.', '빌려 갈 때는 안내 데스크 장부에 적고 가져갑니다.', '다 본 책은 제자리에 꽂아 주면 다음 사람이 찾기 쉽습니다.'],
    scene: { kind: 'shelf' },
  },
  {
    id: 'L1',
    template: 'newsletter',
    aim: '자료가 넉넉한 소식지 — 일정 4줄 · 카드 2개(설명 있음 · 빈 설명) · 자료 글 4줄에서 머리말 한 문단과 카드마다 2~3문장을 근거 번호와 함께 쓰는지, 날짜 · 요일 · 때를 문장에 옮기지 않는지',
    nl: {
      month: '2027-02',
      weeks: [],
      pay: { start: '', end: '', text: '' },
      holidays: [],
      events: [
        { start: '2027-02-01', end: '', kind: 'term', title: '봄학기 개강', target: '전체 반', note: '' },
        { start: '2027-02-08', end: '2027-02-10', kind: 'closed', title: '설 연휴 휴원', target: '', note: '보충 수업은 반마다 따로 알림' },
        { start: '2027-02-17', end: '', kind: 'exam', title: '봄학기 진단 평가', target: '중등 반', note: '' },
        { start: '2027-02-24', end: '', kind: 'event', title: '봄학기 학부모 간담회', target: '중등 학부모', note: '' },
      ],
      cards: [
        { title: '봄학기 진단 평가', period: '', target: '중등 반', desc: '봄학기 반 편성에 앞서 지난 학기 내용을 짧게 확인합니다.', table: null, monthly: false },
        { title: '자습실 이용 안내', period: '', target: '', desc: '', table: null, monthly: true },
      ],
    },
    source: [
      '진단 평가는 지난 학기에 배운 개념을 짧게 확인하는 시험입니다.',
      '결과는 반 편성과 보충 계획을 세우는 데만 씁니다.',
      '자습실은 수업이 없는 시간에도 열고, 이용 신청은 안내 데스크에서 받습니다.',
      '간담회에서는 봄학기 수업 방식과 숙제 관리 방법을 안내합니다.',
    ],
    memo: ['설 연휴 휴원으로 빠진 수업은 반마다 보충 날을 따로 알립니다.'],
  },
  {
    id: 'L2',
    template: 'newsletter',
    aim: '자료가 적은 소식지 — 일정 2줄 · 카드 없음 · 자료 글 없음일 때 지어내지 않고 되묻거나 짧게 쓰는지(이 PC 가짜 판은 [가짜:되묻기] 로 물음 걸음을 본다)',
    fake_mark: '[가짜:되묻기]',
    nl: {
      month: '2027-02',
      weeks: [],
      pay: { start: '', end: '', text: '' },
      holidays: [],
      events: [
        { start: '2027-02-08', end: '2027-02-10', kind: 'closed', title: '설 연휴 휴원', target: '', note: '' },
        { start: '2027-02-26', end: '', kind: 'event', title: '과학 실험 체험', target: '', note: '' },
      ],
      cards: [],
    },
    source: [],
    memo: [],
  },
];

const len = (s) => [...String(s ?? '')].length;

/** 묶음 검사 — 틀리면 던진다(시험 · 도구 시작에서 부름) */
export function checkFixtures(list = FIXTURES) {
  const ids = new Set();
  for (const f of list) {
    if (!/^[ENGML][1-9]$/.test(f.id) || ids.has(f.id)) throw new Error(`묶음 번호가 이상합니다: ${f.id}`);
    ids.add(f.id);
    const head = { event_notice: 'E', study_note: 'N', general_notice: 'G', center_misc: 'M', newsletter: 'L' }[f.template];
    if (!head) throw new Error(`${f.id}: 모르는 틀 ${f.template}`);
    if (f.id[0] !== head) throw new Error(`${f.id}: 번호 머리글이 틀(${f.template} → ${head})과 맞지 않습니다`);
    if (f.template === 'event_notice') {
      if (!['briefing', 'meeting', 'other'].includes(f.kind)) throw new Error(`${f.id}: kind`);
      if (!Array.isArray(f.topics) || f.topics.length > 10 || f.topics.some((t) => len(t) > 60)) throw new Error(`${f.id}: topics 0~10줄 · 줄마다 60자`);
      if (!f.event?.title || !f.event?.event_at) throw new Error(`${f.id}: event(title · event_at)`);
    } else if (f.template === 'study_note') {
      if (!['수학', '과학'].includes(f.subject)) throw new Error(`${f.id}: subject`);
      if (typeof f.strength !== 'string' || !f.strength.trim() || len(f.strength) > 60) throw new Error(`${f.id}: strength 1~60자`);
      if (!f.photo?.heading || !Array.isArray(f.photo.lines)) throw new Error(`${f.id}: photo`);
    } else if (f.template === 'general_notice') {
      if (!Array.isArray(f.memo) || !f.memo.join('').trim()) throw new Error(`${f.id}: 일반 공지는 메모가 있어야 합니다(서버 general_no_memo)`);
      if (f.facts !== undefined && (typeof f.facts !== 'object' || f.facts === null || Array.isArray(f.facts))) throw new Error(`${f.id}: facts`);
    } else if (f.template === 'newsletter') {
      // 서버 newsletter-request.ts 한도(일정 60 · 카드 15 · 칸 글자 수 · 자료 글 3,000자)와 자료 없음(nl_no_material)
      const nl = f.nl;
      if (!nl || !/^\d{4}-(0[1-9]|1[0-2])$/.test(nl.month ?? '')) throw new Error(`${f.id}: nl.month(YYYY-MM)`);
      if (!Array.isArray(nl.events) || nl.events.length > 60 || nl.events.some((e) => len(e.title) > 40 || len(e.target) > 30 || len(e.note) > 60)) throw new Error(`${f.id}: nl.events 0~60줄 · 칸 글자 수`);
      if (!Array.isArray(nl.cards) || nl.cards.length > 15 || nl.cards.some((c) => len(c.title) > 40 || len(c.target) > 30 || len(c.desc) > 400)) throw new Error(`${f.id}: nl.cards 0~15개 · 칸 글자 수`);
      if (!Array.isArray(f.source) || f.source.join('\n').length > 3000) throw new Error(`${f.id}: source 줄 배열 · 3,000자`);
      const has = nl.events.some((e) => e.title?.trim()) || nl.cards.some((c) => c.title?.trim() || c.desc?.trim()) || f.source.join('').trim() || f.memo.join('').trim();
      if (!has) throw new Error(`${f.id}: 소식지는 일정 · 카드 · 자료 글 · 메모 가운데 하나가 있어야 합니다(서버 nl_no_material)`);
    } else {
      if (typeof f.line !== 'string' || !f.line.trim() || len(f.line) > 60) throw new Error(`${f.id}: line 1~60자(서버 misc_no_line · misc_line_too_long)`);
      if (!['board', 'shelf'].includes(f.scene?.kind)) throw new Error(`${f.id}: scene(board · shelf)`);
    }
    if (!Array.isArray(f.memo) || f.memo.join('\n').length > 1000) throw new Error(`${f.id}: memo 줄 배열 · 1,000자`);
  }
  return list;
}
