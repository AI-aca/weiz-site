/**
 * 공지 · 입시정보 기본 사진 고르기(src/lib/notice-photo.ts, 원장님 결정 2026-12-14) 시험.
 * 실행: node --test src/lib/__tests__/notice-photo.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PHOTO_KINDS, PHOTO_WORDS, photoKindByWords, photoKindOf, photoVariant } from '../notice-photo.ts';

const visuals = JSON.parse(readFileSync(new URL('../../data/visuals.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../data/image-manifest.json', import.meta.url), 'utf8'));

test('낱말 목록은 닫힌 목록: 종류 · 낱말 · 차례가 정한 그대로', () => {
  assert.deepEqual(
    PHOTO_WORDS.map(([k, w]) => [k, [...w]]),
    [
      ['briefing', ['설명회']],
      ['meeting', ['간담회']],
      ['newsletter', ['소식지']],
      ['class', ['개강', '개설', '시간표']],
      ['event', ['행사', '특강', '캠프']],
      ['admission', ['입시', '전형', '원서']],
    ],
  );
});

test('일반 공지: 제목 → 요약 차례로 낱말을 찾고, 없으면 general', () => {
  const g = (title: string, summary: string | null = null) => photoKindOf({ type: 'notice', template: null, title, summary });
  assert.equal(g('[가짜] 겨울방학 설명회 일정'), 'briefing');
  assert.equal(g('[가짜] 학부모 간담회'), 'meeting');
  assert.equal(g('[가짜] 12월 소식지'), 'newsletter');
  assert.equal(g('[가짜] 1월 개강 안내'), 'class');
  assert.equal(g('[가짜] 새 반 개설'), 'class');
  assert.equal(g('[가짜] 겨울 시간표'), 'class');
  assert.equal(g('[가짜] 송년 행사'), 'event');
  assert.equal(g('[가짜] 방학 특강'), 'event');
  assert.equal(g('[가짜] 과학 캠프'), 'event');
  assert.equal(g('[가짜] 영재학교 입시 일정'), 'admission');
  assert.equal(g('[가짜] 전형 안내'), 'admission');
  assert.equal(g('[가짜] 원서 접수'), 'admission');
  assert.equal(g('[가짜] 휴원 안내'), 'general');
  // 제목에 없으면 요약에서(본문은 보지 않는다 — 목록 조회에 본문이 없다)
  assert.equal(g('[가짜] 알려 드립니다', '[가짜] 다음 주 설명회가 있습니다'), 'briefing');
  // 제목이 요약보다 먼저
  assert.equal(g('[가짜] 방학 특강', '[가짜] 설명회도 엽니다'), 'event');
  // 같은 글자 안에서는 목록 차례(설명회가 입시보다 먼저)
  assert.equal(g('[가짜] 입시 설명회'), 'briefing');
  assert.equal(photoKindByWords(null), null);
  assert.equal(photoKindByWords(''), null);
});

test('틀 · 짝 일정 종류가 낱말보다 먼저: 종류 사진. 입시정보는 admission, 센터 이야기는 null', () => {
  const n = (template: string | null, title: string, ev?: string | null) =>
    photoKindOf({ type: 'notice', template: template as never, title, summary: null }, ev);
  assert.equal(n('event_notice', '[가짜] 입시 안내', 'briefing'), 'briefing');
  assert.equal(n('event_notice', '[가짜] 입시 안내', 'meeting'), 'meeting');
  assert.equal(n('event_notice', '[가짜] 설명회', 'other'), 'event');
  assert.equal(n('event_notice', '[가짜] 설명회'), 'event', '짝 일정을 모르면 행사');
  assert.equal(n('newsletter', '[가짜] 설명회 소식'), 'newsletter');
  assert.equal(n('class_open', '[가짜] 간담회'), 'class');
  assert.equal(n('general_notice', '[가짜] 간담회'), 'meeting', '일반 공지 틀은 낱말로');
  assert.equal(photoKindOf({ type: 'admission', template: 'admission_info', title: '[가짜] 설명회' }), 'admission');
  assert.equal(photoKindOf({ type: 'story', template: null, title: '[가짜] 설명회' }), null);
});

test('a · b: 글 번호 짝수 a, 홀수 b — 같은 글은 늘 같고, 이어진 번호는 번갈아', () => {
  assert.equal(photoVariant(10), 0);
  assert.equal(photoVariant(11), 1);
  assert.equal(photoVariant(10), photoVariant(10));
  for (let id = 1; id < 20; id += 1) assert.notEqual(photoVariant(id), photoVariant(id + 1));
  assert.equal(photoVariant(undefined), 0);
  assert.equal(photoVariant(1.5), 0);
});

test('배정표(visuals.json photos)와 이미지 목록(image-manifest.json): 종류마다 a · b 두 장, 카드 세로 위치(cardY) 있음, alt 는 장식(빈 값)', () => {
  const photos = visuals.postDefaults.photos as Record<string, string[]>;
  assert.deepEqual(Object.keys(photos).sort(), [...PHOTO_KINDS].sort());
  for (const kind of PHOTO_KINDS) {
    assert.deepEqual(photos[kind], [`notice-${kind}-a`, `notice-${kind}-b`], kind);
    for (const name of photos[kind]) {
      const entry = manifest.images[name];
      assert.ok(entry, `${name} 이 image-manifest.json 에 없음(npm run images)`);
      assert.deepEqual(entry.ratio, [1248, 832], `${name} 3:2 원본 그대로`);
      assert.ok(Number.isFinite(entry.cardY) && entry.cardY >= 0 && entry.cardY <= 100, `${name} cardY`);
      assert.equal(visuals.alt[name], '', `${name} 은 장식 그림`);
    }
  }
  // 예전 하나짜리 배정(공지 P4 · 입시정보 P1)은 더 쓰지 않는다
  assert.equal(visuals.postDefaults.notice, undefined);
  assert.equal(visuals.postDefaults.admission, undefined);
  // class-a 는 아래 연필이 잘리지 않게 가운데(50)보다 아래쪽을 보인다
  assert.ok(manifest.images['notice-class-a'].cardY > 60);
});
