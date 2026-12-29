/**
 * whub-ingest 요청 검사 시험(유형 A · B 모양 · 멱등 키 · 센터 · 동의 · 이미지 머리 바이트 · 크기). 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 * 이미지는 모두 지어낸 [가짜] 바이트(머리 표시 + 빈 바이트)다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_MAX_BASE64, IMAGE_MAX_BYTES } from './config.ts';
import { decodeBase64, magicMatches, parseRequest as parseWithField } from './request.ts';
import { analysisBody, fakeImage, honorsBody } from './test-fixtures.mjs';

const bad = (code, status = 400) => ({ ok: false, code, status });
/** 코드 · 상태만 비교하는 시험용(칸 자리 field 는 아래 "칸 자리" 시험이 따로 본다) */
const parseRequest = (...a) => {
  const r = parseWithField(...a);
  if (r.ok) return r;
  const rest = { ...r };
  delete rest.field;
  return rest;
};

test('칸 자리: 400 · 413 실패에 걸린 칸 이름(field)을 싣는다 — 값은 싣지 않는다, 본문 전체가 틀리면 없음', () => {
  const field = (body, key = null) => parseWithField(body, key).field;
  assert.equal(field(null), undefined);
  assert.equal(field({ ...analysisBody(), idempotency_key: '키 값' }), 'idempotency_key');
  assert.equal(field(analysisBody(), 'other'), 'idempotency_key');
  assert.equal(field({ ...analysisBody(), kind: 'x' }), 'kind');
  assert.equal(field({ ...analysisBody(), center_id: 'seoul' }), 'center_id');
  assert.equal(field({ ...analysisBody(), school_name: '' }), 'school_name');
  assert.equal(field({ ...analysisBody(), grade: '초6' }), 'grade');
  assert.equal(field({ ...analysisBody(), year: 1999 }), 'year');
  assert.equal(field({ ...analysisBody(), semester: '3학기' }), 'semester');
  assert.equal(field({ ...analysisBody(), exam_name: '' }), 'exam_name');
  assert.equal(field({ ...analysisBody(), subject: '영어' }), 'subject');
  assert.equal(field({ ...analysisBody(), title: '가'.repeat(201) }), 'title');
  assert.equal(field({ ...analysisBody(), summary: '가'.repeat(301) }), 'summary');
  assert.equal(field({ ...analysisBody(), analysis: { overview: '' } }), 'analysis');
  assert.equal(field(honorsBody({ consent_checked: 'true' })), 'consent_checked');
  assert.equal(field(honorsBody({ caption: '가'.repeat(301) })), 'caption');
  assert.equal(field(honorsBody({ image: { mime: 'image/gif', data_base64: 'AAAA' } })), 'image');
  const r = parseWithField({ ...analysisBody(), center_id: 'seoul-가짜값' });
  assert.equal(JSON.stringify(r).includes('가짜값'), false);
});

test('유형 A: 정상 요청을 정리해 돌려준다(비중 · 비율 숫자는 % 글자, 선택 칸 없음은 null, 모르는 칸은 버림)', () => {
  const r = parseRequest({ ...analysisBody(), extra: 'x', title: '  ', summary: null });
  assert.equal(r.ok, true);
  const v = r.value;
  assert.equal(v.kind, 'exam_analysis');
  assert.equal(v.title, null);
  assert.equal(v.summary, null);
  assert.equal('extra' in v, false);
  assert.deepEqual(v.analysis.unit_weights[0], { unit: '일차함수', weight: '35%', note: '활용 서술형 출제' });
  assert.deepEqual(v.analysis.unit_weights[1], { unit: '연립방정식', weight: '30%', note: null });
  assert.deepEqual(v.analysis.form_dist[0], { label: '객관식', count: 18, ratio: '81.8%' });
  assert.deepEqual(v.analysis.difficulty_dist[0], { label: '상', count: 4, ratio: null });
  assert.equal(v.analysis.total_questions, 22);
  // 최소 요청: overview 만
  const min = parseRequest(analysisBody({ analysis: { overview: '개요' } }));
  assert.equal(min.ok, true);
  assert.deepEqual(min.value.analysis, {
    overview: '개요',
    difficulty: null,
    trend: null,
    unit_weights: [],
    study_tips: [],
    total_questions: null,
    form_dist: [],
    difficulty_dist: [],
    type_dist: [],
    questions: [],
  });
});

test('멱등 키: 본문 필수 · 꼴 검사, 머리 키가 오면 본문과 같아야 한다', () => {
  assert.equal(parseRequest(analysisBody(), 'whub-a-0001').ok, true);
  assert.equal(parseRequest(analysisBody(), '  ').ok, true);
  assert.deepEqual(parseRequest(analysisBody(), 'whub-a-0002'), bad('idempotency_key_mismatch'));
  assert.equal(parseRequest(analysisBody({ idempotency_key: 'a'.repeat(128) })).ok, true);
  for (const k of [undefined, '', 'a'.repeat(129), '공백 키', 'a/b', 7]) {
    assert.deepEqual(parseRequest(analysisBody({ idempotency_key: k })), bad('bad_idempotency_key'), String(k));
  }
});

test('공통 칸: 본문 · 유형 · 5개 센터 밖 · 학년 · 연도 · 학기 · 과목 · 시험 이름 · 제목 길이', () => {
  for (const b of [null, [], 'x', 3]) assert.deepEqual(parseRequest(b), bad('bad_body'));
  assert.deepEqual(parseRequest(analysisBody({ kind: 'exam' })), bad('bad_kind'));
  for (const c of ['seoul', 'Songdo', '', null, 'hq']) assert.deepEqual(parseRequest(analysisBody({ center_id: c })), bad('bad_center'), String(c));
  for (const c of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) assert.equal(parseRequest(analysisBody({ center_id: c })).ok, true, c);
  for (const g of ['중4', '고0', '초6', '', 2]) assert.deepEqual(parseRequest(analysisBody({ grade: g })), bad('bad_grade'), String(g));
  for (const y of [1999, 2101, 2026.5, '2026']) assert.deepEqual(parseRequest(analysisBody({ year: y })), bad('bad_year'), String(y));
  assert.deepEqual(parseRequest(analysisBody({ semester: '3학기' })), bad('bad_semester'));
  assert.deepEqual(parseRequest(analysisBody({ subject: '영어' })), bad('bad_subject'));
  assert.deepEqual(parseRequest(analysisBody({ exam_name: ' ' })), bad('bad_exam_name'));
  assert.deepEqual(parseRequest(analysisBody({ school_name: '가'.repeat(41) })), bad('bad_school'));
  assert.equal(parseRequest(analysisBody({ title: '가'.repeat(200) })).ok, true);
  assert.deepEqual(parseRequest(analysisBody({ title: '가'.repeat(201) })), bad('bad_title'));
  assert.deepEqual(parseRequest(analysisBody({ summary: '가'.repeat(301) })), bad('bad_summary'));
});

test('범위 값: "센터 전체" · "전체" · "중등 전체"는 유형 B 만 받는다', () => {
  for (const grade of ['전체', '중등 전체']) {
    assert.equal(parseRequest(honorsBody({ school_name: '센터 전체', grade })).ok, true, grade);
    assert.deepEqual(parseRequest(analysisBody({ grade })), bad('bad_grade'), grade);
  }
  assert.deepEqual(parseRequest(analysisBody({ school_name: '센터 전체' })), bad('bad_school'));
  assert.deepEqual(parseRequest(honorsBody({ grade: '고등 전체' })), bad('bad_grade'));
});

test('유형 A 분석 칸: overview 필수, 표 줄 · 비율 · 문항 수 · 목록 수 상한', () => {
  const a = (analysis) => parseRequest(analysisBody({ analysis }));
  assert.deepEqual(parseRequest(analysisBody({ analysis: undefined })), bad('bad_analysis'));
  assert.deepEqual(a({}), bad('bad_overview'));
  assert.deepEqual(a({ overview: '개요', total_questions: 0 }), bad('bad_total_questions'));
  assert.deepEqual(a({ overview: '개요', total_questions: 201 }), bad('bad_total_questions'));
  assert.deepEqual(a({ overview: '개요', unit_weights: [{ unit: '단원', weight: 101 }] }), bad('bad_unit_weights'));
  assert.deepEqual(a({ overview: '개요', unit_weights: [{ unit: '', weight: 10 }] }), bad('bad_unit_weights'));
  assert.deepEqual(a({ overview: '개요', unit_weights: Array.from({ length: 31 }, () => ({ unit: '단원', weight: 1 })) }), bad('bad_unit_weights'));
  assert.deepEqual(a({ overview: '개요', study_tips: Array(11).fill('팁') }), bad('bad_study_tips'));
  assert.deepEqual(a({ overview: '개요', form_dist: [{ form: '객관식', count: 1.5 }] }), bad('bad_form_dist'));
  assert.deepEqual(a({ overview: '개요', difficulty_dist: [{ level: '상' }] }), bad('bad_difficulty_dist'));
  assert.deepEqual(a({ overview: '개요', difficulty_dist: 'x' }), bad('bad_difficulty_dist'));
});

test('유형 B: consent_checked === true 만 받는다(문자열 · 1 · 없음 거절)', () => {
  const ok = parseRequest(honorsBody({ caption: ' 우수자 안내 ' }));
  assert.equal(ok.ok, true);
  assert.equal(ok.value.consent_checked, true);
  assert.equal(ok.value.caption, '우수자 안내');
  assert.equal(ok.value.image.mime, 'image/png');
  assert.equal(ok.value.image.ext, 'png');
  assert.equal(ok.value.image.bytes.length, 64);
  for (const c of [false, 'true', 1, undefined, null]) assert.deepEqual(parseRequest(honorsBody({ consent_checked: c })), bad('consent_required'), String(c));
});

test('유형 B 이미지: 형식 허용 목록 · data URL 머리 · base64 꼴 · 위조 형식(PNG 머리 + image/jpeg)', () => {
  const img = (image) => parseRequest(honorsBody({ image }));
  for (const mime of ['image/png', 'image/jpeg', 'image/webp']) {
    assert.equal(img({ mime, data_base64: fakeImage(mime) }).ok, true, mime);
    assert.equal(img({ mime: ` ${mime.toUpperCase()} `, data_base64: `data:${mime};base64,${fakeImage(mime)}` }).ok, true, `${mime} data URL`);
  }
  assert.equal(img({ mime: 'image/jpeg', data_base64: fakeImage('image/jpeg') }).value.image.ext, 'jpg');
  assert.deepEqual(img({ mime: 'image/gif', data_base64: fakeImage() }), bad('bad_image_type'));
  assert.deepEqual(img({ mime: 'application/pdf', data_base64: fakeImage() }), bad('bad_image_type'));
  assert.deepEqual(img(undefined), bad('bad_image'));
  assert.deepEqual(img({ mime: 'image/png' }), bad('bad_image'));
  assert.deepEqual(img({ mime: 'image/png', data_base64: `data:image/jpeg;base64,${fakeImage()}` }), bad('image_mismatch'));
  assert.deepEqual(img({ mime: 'image/jpeg', data_base64: fakeImage('image/png') }), bad('image_mismatch'));
  assert.deepEqual(img({ mime: 'image/webp', data_base64: fakeImage('image/png') }), bad('image_mismatch'));
  assert.deepEqual(img({ mime: 'image/png', data_base64: '' }), bad('image_empty'));
  assert.deepEqual(img({ mime: 'image/png', data_base64: 'abc' }), bad('bad_image'));
  assert.deepEqual(img({ mime: 'image/png', data_base64: 'ab$=' }), bad('bad_image'));
  assert.deepEqual(img({ mime: 'image/png', data_base64: 'iVBORw0KGgo=\n' }), bad('bad_image'));
});

test('유형 B 이미지 크기: 디코드 10MB 까지 받고 넘으면 413, base64 글자 상한도 413', () => {
  const at = fakeImage('image/png', IMAGE_MAX_BYTES);
  assert.ok(at.length <= IMAGE_MAX_BASE64);
  const ok = parseRequest(honorsBody({ image: { mime: 'image/png', data_base64: at } }));
  assert.equal(ok.ok, true);
  assert.equal(ok.value.image.bytes.length, IMAGE_MAX_BYTES);
  assert.deepEqual(parseRequest(honorsBody({ image: { mime: 'image/png', data_base64: fakeImage('image/png', IMAGE_MAX_BYTES + 1) } })), bad('image_too_large', 413));
  assert.deepEqual(parseRequest(honorsBody({ image: { mime: 'image/png', data_base64: 'A'.repeat(IMAGE_MAX_BASE64 + 4) } })), bad('image_too_large', 413));
});

test('머리 바이트 · base64 디코드', () => {
  assert.equal(magicMatches('image/jpeg', [0xff, 0xd8, 0xff]), true);
  assert.equal(magicMatches('image/jpeg', [0xff, 0xd8, 0x00]), false);
  assert.equal(magicMatches('image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), true);
  assert.equal(magicMatches('image/webp', [...Buffer.from('RIFF\0\0\0\0WEBP')]), true);
  assert.equal(magicMatches('image/webp', [...Buffer.from('RIFF\0\0\0\0WAVE')]), false);
  assert.equal(magicMatches('image/gif', [...Buffer.from('GIF89a')]), false);
  assert.deepEqual([...decodeBase64(Buffer.from([1, 2, 250]).toString('base64'))], [1, 2, 250]);
});
