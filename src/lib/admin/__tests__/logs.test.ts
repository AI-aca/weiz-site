/**
 * 활동 로그(/admin/logs/, 총괄 관리자만 — Item 155) 화면 규칙: 기간(한국 시간 하루 단위) · 건수 줄 · 다음 묶음 조건 · 상세 줄 · 오류 글 · 메뉴 자리.
 * 네트워크 없음. 화면 흐름 전체(총괄 열람 · 거르기 · 더 보기 · 센터 관리자 차단)는 admin-mock.e2e.mjs 가 본다.
 * 실행: node --test src/lib/admin/__tests__/logs.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_LABEL,
  CATEGORY_OPTIONS,
  DEFAULT_PERIOD,
  PAGE_SIZE,
  PERIOD_OPTIONS,
  countText,
  cursorFilter,
  detailLines,
  kstDayStart,
  kstToday,
  logsErrorText,
  periodRange,
  periodText,
} from '../logs.ts';
import { ADMIN_NAV_GROUPS } from '../../../components/admin/nav.ts';

// 2026-12-17 01:30 한국 시간(= 12-16 16:30 UTC) — 한국 날짜는 17일
const NOW = Date.parse('2026-12-16T16:30:00Z');

test('한국 날짜: UTC 로는 전날이어도 한국 날짜 기준', () => {
  assert.equal(kstToday(NOW), '2026-12-17');
  assert.equal(kstDayStart('2026-12-17'), '2026-12-16T15:00:00.000Z');
  assert.equal(kstDayStart('2026-13-01'), null);
  assert.equal(kstDayStart('20261217'), null);
});

test('기간: 오늘 · 최근 7일(오늘 포함) · 최근 30일 · 전체(범위 없음), 기본은 최근 7일', () => {
  assert.equal(DEFAULT_PERIOD, '7d');
  assert.deepEqual(periodRange('today', NOW), { from: '2026-12-16T15:00:00.000Z', to: null });
  assert.deepEqual(periodRange('7d', NOW), { from: '2026-12-10T15:00:00.000Z', to: null });
  assert.deepEqual(periodRange('30d', NOW), { from: '2026-11-17T15:00:00.000Z', to: null });
  assert.deepEqual(periodRange('all', NOW), { from: null, to: null });
});

test('기간 어제(관리자 점검 1219 D-5): 어제 0시 ~ 오늘 0시 전(한국 시간) · 고르기 칸에 오늘 다음', () => {
  assert.deepEqual(periodRange('yesterday', NOW), { from: '2026-12-15T15:00:00.000Z', to: '2026-12-16T15:00:00.000Z' });
  assert.deepEqual(PERIOD_OPTIONS.map((o) => o.label), ['오늘', '어제', '최근 7일', '최근 30일', '전체', '직접 선택']);
  assert.equal(periodText('yesterday'), '어제');
});

test('직접 선택: 시작일 0시 ~ 종료일 다음 날 0시 전(한국 시간), 한쪽만 · 거꾸로 · 꼴 틀림', () => {
  assert.deepEqual(periodRange('custom', NOW, '2026-12-01', '2026-12-03'), { from: '2026-11-30T15:00:00.000Z', to: '2026-12-03T15:00:00.000Z' });
  assert.deepEqual(periodRange('custom', NOW, '2026-12-03', '2026-12-03'), { from: '2026-12-02T15:00:00.000Z', to: '2026-12-03T15:00:00.000Z' }, '하루');
  assert.deepEqual(periodRange('custom', NOW, '2026-12-01', ''), { from: '2026-11-30T15:00:00.000Z', to: null });
  assert.deepEqual(periodRange('custom', NOW, '', ''), { from: null, to: null });
  assert.deepEqual(periodRange('custom', NOW, '2026-12-05', '2026-12-01'), { error: '시작일이 종료일보다 늦습니다.' });
  assert.deepEqual(periodRange('custom', NOW, 'x', ''), { error: '날짜를 다시 고르세요.' });
});

test('건수 줄: "최근 7일 · 총 142건 (30건 표시)" · 다 보이면 총 건수만 · 총 건수 모르면 표시 건수', () => {
  assert.equal(countText(periodText('7d'), 142, 30), '최근 7일 · 총 142건 (30건 표시)');
  assert.equal(countText(periodText('today'), 3, 3), '오늘 · 총 3건');
  assert.equal(countText(periodText('all'), null, 30), '전체 · 30건');
  assert.equal(periodText('custom', '2026-12-01', '2026-12-03'), '2026. 12. 01. ~ 2026. 12. 03.');
  assert.equal(periodText('custom', '2026-12-01', ''), '2026. 12. 01.부터');
  assert.equal(PAGE_SIZE, 30);
});

test('다음 묶음 조건: 앞선 시각, 같은 시각이면 더 작은 번호(시각은 큰따옴표) — 이상한 값이면 null', () => {
  assert.equal(
    cursorFilter({ created_at: '2026-12-17T05:00:00.123456+00:00', id: 77 }),
    'created_at.lt."2026-12-17T05:00:00.123456+00:00",and(created_at.eq."2026-12-17T05:00:00.123456+00:00",id.lt.77)',
  );
  assert.equal(cursorFilter({ created_at: '2026-12-17T05:00:00Z', id: 1.5 }), null);
  assert.equal(cursorFilter({ created_at: '2026",id.gt.0', id: 1 }), null, '따옴표 · 쉼표 끼워 넣기 막음');
});

test('상세 줄: 작업 · 대상 · 상태 전이(종류별 이름) · 바뀐 칸 이름 · 건수 — 모르는 칸은 그대로', () => {
  assert.deepEqual(
    detailLines({ action: 'inquiry.status_change', target_type: 'inquiries', target_id: 'u-1', category: 'inquiry', meta: { kind: 'test', from: 'new', to: 'contacted' } }),
    [
      ['작업', '예약 상태 변경'],
      ['대상', '예약 · u-1'],
      ['상태', '새 예약 → 연락함'],
      ['예약 종류', '진단 테스트'],
    ],
  );
  assert.deepEqual(
    detailLines({ action: 'post.update', target_type: 'posts', target_id: '12', category: 'post', meta: { type: 'notice', fields: ['title', 'body', 'zzz'] } }),
    [
      ['작업', '글 고침'],
      ['대상', '글 · 12'],
      ['글 종류', '공지사항'],
      ['바뀐 칸', '제목, 본문, zzz'],
    ],
  );
  assert.deepEqual(
    detailLines({ action: 'result.bulk_import', target_type: 'result_entries', target_id: null, category: 'result', meta: { count: 3, import_batch: 'b1', extra: true } }),
    [
      ['작업', '실적 붙여넣기'],
      ['대상', '합격 실적(학생별)'],
      ['건수', '3건'],
      ['가져온 묶음', 'b1'],
      ['extra', '예'],
    ],
  );
  // 실적 한 기록 안에서 "건"과 "줄"이 섞이지 않는다(PR 390 채점)
  const shown = detailLines({ action: 'result.publish', target_type: 'result_entries', target_id: null, category: 'result', meta: { count: 2, published: 2, hidden: 0 } });
  assert.deepEqual(shown.map(([k]) => k).slice(2), ['건수', '공개한 실적', '숨긴 실적']);
  assert.deepEqual(detailLines({ action: 'x.y', target_type: 'zz', target_id: null, category: 'system', meta: null }), [
    ['작업', 'x.y'],
    ['대상', 'zz'],
  ]);
});

test('오류 글: 표 없음(적용 전) · 권한 없음(총괄 관리자만) · 그 밖은 null(공통 글)', () => {
  assert.equal(logsErrorText({ code: 'PGRST205', message: 'x' }), '활동 로그를 남기는 자리가 서버에 아직 없습니다(준비 중).');
  assert.equal(logsErrorText({ code: '42501', message: 'permission denied' }), '총괄 관리자만 볼 수 있는 화면입니다.');
  assert.equal(logsErrorText({ code: 'x', status: 403 }), '총괄 관리자만 볼 수 있는 화면입니다.');
  assert.equal(logsErrorText({ code: '57014', message: 'timeout' }), null);
  assert.equal(logsErrorText(null), null);
});

test('종류 8개 · 서버 함수가 적는 작업 이름(계정 · W-HUB · 재빌드)에 화면 이름이 있다', () => {
  assert.equal(CATEGORY_OPTIONS.length, 8);
  for (const a of ['account.pre_approve', 'account.cancel_pre_approve', 'account.request_access', 'account.claim', 'account.approve', 'account.reject', 'account.update', 'account.disable', 'account.enable', 'whub.ingest', 'site.rebuild', 'ai.write', 'ai.extract', 'ai.image']) {
    assert.ok(ACTION_LABEL[a], a);
  }
});

test('메뉴: 활동 로그는 설정 묶음 맨 아래 · 총괄 관리자만(ownerOnly)', () => {
  const settings = ADMIN_NAV_GROUPS.find((g) => g.key === 'settings');
  assert.ok(settings);
  const last = settings.items.at(-1);
  assert.deepEqual(last, { key: 'logs', label: '활동 로그', href: '/admin/logs/', ownerOnly: true });
  assert.equal(settings.items.at(-2)?.key, 'accounts');
});
