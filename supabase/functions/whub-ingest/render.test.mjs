/**
 * whub-ingest 글 만들기 시험 — 만든 본문을 화면 본문 해석(src/lib/post-body.ts parseBody)으로 다시 읽어 표 · 소제목 · 이미지 자리를 맞대 본다.
 * 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { inlineText, parseBody } from '../../../src/lib/post-body.ts';
import { parseRequest } from './request.ts';
import {
  HEADER_MAX,
  defaultAnalysisSummary,
  defaultAnalysisTitle,
  defaultHonorsSummary,
  defaultHonorsTitle,
  honorsAlt,
  renderExamAnalysis,
  renderExamHonors,
  renderPost,
  scopeWords,
  tableCell,
} from './render.ts';
import { analysisBody, honorsBody } from './test-fixtures.mjs';

const req = (body) => {
  const r = parseRequest(body);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.value;
};
const tables = (blocks) => blocks.filter((b) => b.t === 'table');
const headTexts = (t) => t.head.map(inlineText);
const rowTexts = (t) => t.rows.map((r) => r.map(inlineText));
const headings = (blocks) => blocks.filter((b) => b.t === 'h').map((b) => inlineText(b.c));
const BRACKET = /\[[^[\]\n]{1,200}\](?!\()/g;

test('유형 A: 소제목 순서 · 표 3개가 parseBody 에서 표로 읽히고, 칸 글자 | 가 그대로 돌아온다', () => {
  const post = renderExamAnalysis(req(analysisBody()));
  const { blocks } = parseBody(post.body);
  assert.deepEqual(headings(blocks), ['시험 개요', '출제 경향', '단원별 출제 비중', '문항 유형 분포', '난이도 분포', '학습 전략']);
  const [unit, form, level] = tables(blocks);
  assert.deepEqual(headTexts(unit), ['단원', '비중', '비고']);
  assert.deepEqual(rowTexts(unit), [
    ['일차함수', '35%', '활용 서술형 출제'],
    ['연립방정식', '30%', ''],
    ['부등식 | 활용', '35%', ''],
  ]);
  assert.deepEqual(headTexts(form), ['유형', '문항 수', '비율']);
  assert.deepEqual(rowTexts(form), [
    ['객관식', '18문항', '81.8%'],
    ['서술형', '4문항', '18.2%'],
  ]);
  // 비율이 하나도 없으면 비율 열을 뺀다
  assert.deepEqual(headTexts(level), ['난이도', '문항 수']);
  assert.deepEqual(rowTexts(level), [
    ['상', '4문항'],
    ['중', '12문항'],
    ['하', '6문항'],
  ]);
  const list = blocks.filter((b) => b.t === 'list');
  assert.deepEqual(list[0].items.map(inlineText), ['총 문항 수: 22문항', '체감 난이도: 보통']);
  assert.deepEqual(list[1].items.map(inlineText), ['교과서 예제를 다시 풀어 봅니다.', '서술형은 풀이 과정을 한 줄씩 적어 봅니다.']);
  // 개요 두 줄은 한 문단 안 줄바꿈
  const p = blocks.find((b) => b.t === 'p');
  assert.ok(p.c.some((n) => n.t === 'br'));
});

test('표 머리: 2열 이후는 모두 4자 안(360px 카드 표 라벨 칸 72px)', () => {
  const { blocks } = parseBody(renderExamAnalysis(req(analysisBody())).body);
  const later = tables(blocks).flatMap((t) => headTexts(t).slice(1));
  assert.ok(later.length >= 5);
  for (const h of later) assert.ok([...h].length <= HEADER_MAX, h);
});

test('선택 열 · 선택 소제목: 비고 없음 → 2열, 분석 칸이 overview 뿐이면 시험 개요만', () => {
  const a = analysisBody();
  a.analysis.unit_weights = [{ unit: '함수', weight: 50 }, { unit: '도형', weight: 50 }];
  const { blocks } = parseBody(renderExamAnalysis(req(a)).body);
  assert.deepEqual(headTexts(tables(blocks)[0]), ['단원', '비중']);
  const min = renderExamAnalysis(req(analysisBody({ analysis: { overview: '개요 한 줄' } })));
  assert.equal(min.body, '## 시험 개요\n\n개요 한 줄');
  assert.equal(tables(parseBody(min.body).blocks).length, 0);
});

test('칸 이스케이프: 줄바꿈 · 여러 빈칸은 빈칸 하나, | 는 \\| (post-body.ts tableCell 과 같은 규칙)', () => {
  assert.equal(tableCell(' a\n b  |c '), 'a b \\|c');
  const a = analysisBody();
  a.analysis.unit_weights = [{ unit: '함수\n활용', weight: '20 |%', note: 'a|b' }];
  const { blocks } = parseBody(renderExamAnalysis(req(a)).body);
  assert.deepEqual(rowTexts(tables(blocks)[0]), [['함수 활용', '20 |%', 'a|b']]);
});

test('유형 A 기본 제목 · 요약: 대괄호 없음, 센터 이름으로 시작하지 않음, 다룬 내용만 요약에', () => {
  const r = req(analysisBody());
  assert.equal(defaultAnalysisTitle(r), '2026년 2학기 가짜중학교 중2 수학 기말고사 분석');
  assert.equal(defaultAnalysisSummary(r), '가짜중학교 중2 2026년 2학기 기말고사 수학 출제 경향 · 단원별 비중 · 학습 전략을 정리했습니다.');
  assert.equal(defaultAnalysisSummary(req(analysisBody({ analysis: { overview: '개요' } }))), '가짜중학교 중2 2026년 2학기 기말고사 수학 시험 분석입니다.');
  const post = renderExamAnalysis(r);
  for (const s of [post.title, post.summary, post.body]) assert.equal(s.match(BRACKET), null, s);
  assert.equal(post.cover_url, null);
  assert.deepEqual(post.images, []);
  // 보낸 제목 · 요약이 있으면 그대로
  const own = renderExamAnalysis(req(analysisBody({ title: '직접 쓴 제목', summary: '직접 쓴 요약' })));
  assert.equal(own.title, '직접 쓴 제목');
  assert.equal(own.summary, '직접 쓴 요약');
});

test('유형 B: cover_url 은 null, images 에 원본 한 장, 본문의 [이미지 1] 자리에 그 이미지가 놓인다', () => {
  const url = 'https://example.invalid/storage/v1/object/public/media/cheongna/exams/abc.png';
  const r = req(honorsBody({ caption: '2학기 기말고사 과학 우수자\n안내' }));
  const post = renderExamHonors(r, url);
  assert.equal(post.cover_url, null);
  assert.deepEqual(post.images, [{ url, alt: '2학기 기말고사 과학 우수자 안내' }]);
  assert.equal(post.body, '2학기 기말고사 과학 우수자 안내\n\n[이미지 1]');
  const parsed = parseBody(post.body, post.images);
  assert.deepEqual([...parsed.placed], [0]);
  const img = parsed.blocks.find((b) => b.t === 'img');
  assert.equal(img.src, url);
  assert.equal(img.width, undefined, '크기를 지어내지 않는다(원본 비율 그대로)');
  // [이미지 1] 말고 대괄호 글자는 만들지 않는다
  const other = post.body.replace(/^\[이미지 \d+\]$/m, '');
  assert.equal(other.match(BRACKET), null);
});

test('유형 B 기본 문구: "센터 전체" · "전체"는 빼고 "중등 전체"는 남긴다', () => {
  const base = req(honorsBody());
  assert.equal(defaultHonorsTitle(base), '2026년 2학기 가짜중학교 중3 과학 기말고사 우수자');
  assert.equal(defaultHonorsSummary(base), '가짜중학교 중3 2026년 2학기 기말고사 과학 우수자 소식입니다.');
  assert.equal(honorsAlt(base), '가짜중학교 중3 기말고사 과학 우수자');

  const all = req(honorsBody({ school_name: '센터 전체', grade: '전체' }));
  assert.deepEqual(scopeWords(all), []);
  assert.equal(defaultHonorsTitle(all), '2026년 2학기 과학 기말고사 우수자');
  assert.equal(defaultHonorsSummary(all), '2026년 2학기 기말고사 과학 우수자 소식입니다.');
  assert.equal(honorsAlt(all), '기말고사 과학 우수자');
  assert.equal(renderPost(all).body, '기말고사 과학 우수자를 이미지로 소개합니다.\n\n[이미지 1]');

  const mid = req(honorsBody({ school_name: '센터 전체', grade: '중등 전체' }));
  assert.equal(defaultHonorsTitle(mid), '2026년 2학기 중등 전체 과학 기말고사 우수자');
  assert.equal(defaultHonorsSummary(mid), '중등 전체 2026년 2학기 기말고사 과학 우수자 소식입니다.');

  const school = req(honorsBody({ grade: '전체' }));
  assert.equal(defaultHonorsTitle(school), '2026년 2학기 가짜중학교 과학 기말고사 우수자');
  for (const r of [all, mid, school]) {
    const t = defaultHonorsTitle(r);
    assert.equal(/센터 전체|  /.test(t), false, t);
    assert.equal(t, t.trim());
  }
});

test('유형 B 사진 설명: caption 한 줄 · 120자까지', () => {
  const long = req(honorsBody({ caption: '가'.repeat(150) }));
  assert.equal([...honorsAlt(long)].length, 120);
});
