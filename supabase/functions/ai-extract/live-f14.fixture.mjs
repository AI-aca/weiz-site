/**
 * 실제 시험 12-23 F14(설명회 — 글자 109자 docx + 그림 2장: 포스터 · 약도). 모든 자료는 [가짜].
 * - 자료 글: weiz-qa/make-from-fixtures-f14(scripts/make-from-trial/build-f14.mjs 로 만든 묶음)의 docx 글 · 포스터 줄 · 약도 줄 그대로.
 * - F14_COMPOSED_BEFORE: 실제 응답으로 화면이 만든 글 그대로(make-from-fixtures-f14/runs/2026-12-22T22-07-54-780Z-live-12000/result.json rows[0].composed).
 *   길 안내 "3층 · 오른쪽 두 번째 방"이 "올라오시면 오른쪽 안쪽 방"으로, "2부부터"가 "뒷부분부터"로 바뀌었다(숫자 · 한글 수를 문장에 못 쓰게 한 지시 6번 · 검사).
 * - F14_RAW_BEFORE: 그 글의 응답 모양(요점 · 소제목 · 단락 — 글에서 되짚음. 응답 원본 · quote 는 결과에 남지 않았다. quote 는 자료 줄 그대로 넣었다).
 * - F14_RAW_AFTER: 같은 응답에서 바뀐 두 문장만 자료 글자 그대로 되살린 꼴(고친 지시 PLACE_ORDER_RULE 이 바라는 모양).
 */

export const F14_DOCX = [
  '[가짜] 겨울 과학 실험 특강 안내',
  '[가짜] 겨울 방학을 맞아 과학 실험 특강을 엽니다.',
  '[가짜] 날짜 · 시간 · 장소는 아래 포스터에 있습니다.',
  '[가짜] 오시는 길은 아래 그림을 보세요.',
].join('\n');

/** 포스터 그림의 줄(그림 속 글자 — 서버는 응답의 quote 로만 본다) */
export const F14_POSTER = [
  '날짜: 2027년 1월 9일(토)',
  '시간: 오후 2시 ~ 4시',
  '장소: 센터 3층 강의실',
  '대상: 초5 ~ 중1',
  '정원: 12명',
  '준비물: 필기도구',
  '신청: 센터 안내 데스크',
  '실험 재료는 센터가 준비합니다',
  '실험복은 빌려 드립니다',
  '늦으면 2부부터 들을 수 있습니다',
];

/** 약도 그림의 줄 */
export const F14_MAP = ['센터 정문으로 들어옵니다', '엘리베이터를 타고 3층에서 내립니다', '오른쪽 두 번째 방이 강의실입니다', '주차는 건물 뒤편을 씁니다'];

export const F14_COMPOSED_BEFORE = {
  title: '겨울 과학 실험 특강 안내',
  summary: '겨울 방학을 맞아 과학 실험 특강을 엽니다.',
  body:
    '- 실험 재료와 실험복은 센터에서 준비하니 필기도구만 챙겨 오시면 좋습니다.\n- 참가 신청은 센터 안내 데스크에서 하실 수 있습니다.\n\n## 특강 참여 안내\n\n겨울 방학을 맞아 과학 실험 특강을 엽니다. 실험 재료는 센터가 준비하고 실험복도 빌려 드리니 필기도구만 챙겨 오시면 좋습니다.\n\n참가 신청은 센터 안내 데스크에서 하실 수 있습니다. 늦으시면 뒷부분부터 들으실 수 있으니 시간에 맞춰 오시면 편합니다.\n\n## 오시는 길 안내\n\n센터 정문으로 들어오신 뒤 엘리베이터를 타고 올라오시면 오른쪽 안쪽 방이 강의실입니다. 주차는 건물 뒤편을 이용하시면 편합니다.',
};

/** 바뀐 두 문장(실제 글 그대로) → 자료 글자를 되살린 문장 */
export const F14_LATE_BEFORE = '참가 신청은 센터 안내 데스크에서 하실 수 있습니다. 늦으시면 뒷부분부터 들으실 수 있으니 시간에 맞춰 오시면 편합니다.';
export const F14_LATE_AFTER = '참가 신청은 센터 안내 데스크에서 하실 수 있습니다. 늦으시면 2부부터 들으실 수 있으니 시간에 맞춰 오시면 편합니다.';
export const F14_WAY_BEFORE = '센터 정문으로 들어오신 뒤 엘리베이터를 타고 올라오시면 오른쪽 안쪽 방이 강의실입니다. 주차는 건물 뒤편을 이용하시면 편합니다.';
export const F14_WAY_AFTER = '센터 정문으로 들어오신 뒤 엘리베이터를 타고 3층에서 내리시면 오른쪽 두 번째 방이 강의실입니다. 주차는 건물 뒤편을 이용하시면 편합니다.';

const NONE = { value: '', quote: '' };
const event = { date: NONE, end_date: NONE, start_time: NONE, end_time: NONE, place: NONE, target: NONE, capacity: NONE };

function raw(late, way) {
  return {
    kind_suggest: 'event_notice',
    title: '겨울 과학 실험 특강 안내',
    title_quotes: [],
    points: [
      { text: '실험 재료와 실험복은 센터에서 준비하니 필기도구만 챙겨 오시면 좋습니다.', quotes: ['실험 재료는 센터가 준비합니다', '실험복은 빌려 드립니다', '준비물: 필기도구'] },
      { text: '참가 신청은 센터 안내 데스크에서 하실 수 있습니다.', quotes: ['신청: 센터 안내 데스크'] },
    ],
    sections: [
      {
        heading: '특강 참여 안내',
        paragraphs: ['겨울 방학을 맞아 과학 실험 특강을 엽니다. 실험 재료는 센터가 준비하고 실험복도 빌려 드리니 필기도구만 챙겨 오시면 좋습니다.', late],
        quotes: ['[가짜] 겨울 방학을 맞아 과학 실험 특강을 엽니다.', '신청: 센터 안내 데스크', '늦으면 2부부터 들을 수 있습니다'],
      },
      { heading: '오시는 길 안내', paragraphs: [way], quotes: [...F14_MAP] },
    ],
    tables: [],
    facts: { classes: [], event, dates: [] },
    omitted: [],
    images: [],
  };
}

export const F14_RAW_BEFORE = raw(F14_LATE_BEFORE, F14_WAY_BEFORE);
export const F14_RAW_AFTER = raw(F14_LATE_AFTER, F14_WAY_AFTER);
