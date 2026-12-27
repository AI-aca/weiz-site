import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateParts } from '../date-parts.ts';
import { bodyToHtml } from '../post-body.ts';
import { factsHtml, factsNode } from '../post-facts.ts';

const dates = (s: string): string[] => dateParts(s).filter((p) => p.date).map((p) => p.v);

test('날짜 묶기: 날짜 · 요일 · 기간의 "~" 까지 한 덩어리, 글자는 그대로', () => {
  for (const [text, want] of [
    ['2027년 1월 4일(월) ~ 2027년 2월 26일(금)', ['2027년 1월 4일(월) ~', '2027년 2월 26일(금)']],
    ['설명회는 1월 9일(토)에 엽니다', ['1월 9일(토)']],
    ['1월 4일(월)~2월 26일(금)까지', ['1월 4일(월)~', '2월 26일(금)']],
    ['1월 4일(월) ~ 8일(금)', ['1월 4일(월) ~', '8일(금)']],
    ['12월 3일 (목요일) 14:00', ['12월 3일 (목요일)']],
    ['신청 받는 중 · 2027년 1월\u00a025일\u2060(월) 마감', ['2027년 1월\u00a025일\u2060(월)']],
    ['3일 동안 · 1월에 · 2027년 봄 · 5일(화학)', []],
    ['', []],
  ] as const) {
    assert.deepEqual(dates(text), want, text);
    assert.equal(dateParts(text).map((p) => p.v).join(''), text);
  }
});

test('날짜 묶기: 본문 · 요점 상자는 그릴 때만 감싸고(글자 그대로), 날짜가 없으면 마크업이 전과 같다', () => {
  assert.equal(bodyToHtml('**1월 9일(토)**에 <b>').body, '<p><strong><span class="post-day">1월 9일(토)</span></strong>에 &lt;b&gt;</p>');
  assert.equal(bodyToHtml('1월 4일~1월 8일').body, '<p><span class="post-day">1월 4일~</span><wbr><span class="post-day">1월 8일</span></p>');
  assert.equal(bodyToHtml('날짜 없는 글').body, '<p>날짜 없는 글</p>');
  const box = (value: string) => factsHtml(factsNode({ title: '알림 한눈에', badge: null, rows: [{ label: '날짜', value }] }));
  assert.match(box('1월 4일(월) ~ 1월 8일(금)'), /<dd><span class="post-day">1월 4일\(월\) ~<\/span> <span class="post-day">1월 8일\(금\)<\/span><\/dd>/);
  assert.match(box('초5'), /<dd>초5<\/dd>/);
});
