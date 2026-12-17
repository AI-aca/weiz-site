/**
 * 글 카드 표시 조각(meta.ts) 시험. 실행: node --test src/components/posts/tests/meta.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardSummary } from '../meta.ts';

test('카드 요약: 공백만 있는 요약은 없는 것(null) — 빈 요약 칸을 그리지 않는다(점검 239 참고 1)', () => {
  assert.equal(cardSummary('   '), null);
  assert.equal(cardSummary('\n\t \u3000'), null);
  assert.equal(cardSummary(''), null);
  assert.equal(cardSummary(null), null);
  assert.equal(cardSummary(undefined), null);
  assert.equal(cardSummary('  겨울 특강 안내  '), '겨울 특강 안내');
  assert.equal(cardSummary('요약 한 줄'), '요약 한 줄');
});

test('카드 요약: 빌드 카드(PostCard.astro)와 브라우저 카드(client.ts fillCard)가 같은 cardSummary 로 판단한다', () => {
  const card = readFileSync(new URL('../PostCard.astro', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../client.ts', import.meta.url), 'utf8');
  assert.match(card, /cardSummary\(post\.summary\)/, 'PostCard.astro 가 요약을 cardSummary 로 거르지 않음');
  assert.doesNotMatch(card, /post\.summary\)\s*&&|\{post\?\.summary\}/, 'PostCard.astro 가 다듬지 않은 post.summary 로 칸을 그림');
  assert.match(client, /cardSummary\(post\.summary\)/, 'client.ts fillCard 가 요약을 cardSummary 로 거르지 않음');
  assert.doesNotMatch(client, /summary\.textContent = post\.summary/, 'client.ts 가 다듬지 않은 post.summary 를 넣음');
});
