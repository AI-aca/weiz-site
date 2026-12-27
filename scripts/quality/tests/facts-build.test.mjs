/**
 * 채점용 가짜 빌드(node scripts/build-fake.mjs --facts, 사이트 채점 1227): 가짜 센터에 사업자 정보가 비어 거의 모든 방문자 화면이 자리표시로 2점씩 깎이던 것.
 *   - 채점용에서만 채운다: 다른 시험은 빈 센터 정보(자리표시)를 그대로 본다
 *   - 진짜 자리표시([시행일 — 확정 필요] · 정보가 빈 센터)는 여전히 센다
 *   node --test scripts/quality/tests/facts-build.test.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { placeholderItems } from '../../lib/placeholder-items.mjs';
import { STEPS } from '../collect.mjs';
import { scoreContent } from '../score.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const centers = (facts) => {
  const env = { ...process.env };
  delete env.FAKE_CENTER_FACTS;
  if (facts) env.FAKE_CENTER_FACTS = facts;
  const code = "import('./verify/fake-data.mjs').then((m) => process.stdout.write(JSON.stringify(m.FAKE_CENTERS)))";
  return JSON.parse(execFileSync(process.execPath, ['-e', code], { cwd: ROOT, env, encoding: 'utf8' }));
};
/** 비면 화면에 [센터 ○○] 자리표시가 나오는 칸 */
const COLUMNS = ['address', 'phone', 'hours', 'map_url', 'corp_name', 'ceo_name', 'biz_no', 'academy_reg_no', 'privacy_officer', 'privacy_contact'];

test('채점용(all)은 다섯 센터의 정보 칸을 모두 [가짜] 값으로 채우고, 보통 가짜 빌드는 지금처럼 비워 둔다', () => {
  const full = centers('all');
  assert.equal(full.length, 5);
  for (const c of full) for (const k of COLUMNS) assert.ok(typeof c[k] === 'string' && c[k].trim(), `${c.id} ${k} 가 빔`);
  for (const c of full) for (const k of ['address', 'corp_name', 'ceo_name', 'academy_reg_no', 'privacy_officer']) assert.match(c[k], /\[가짜\]/, `${c.id} ${k}: 지어낸 값 표시`);
  for (const c of full) assert.match(c.phone, /^000-/, '진짜로 걸리는 번호를 쓰지 않는다');
  for (const c of centers(null)) for (const k of COLUMNS) assert.equal(c[k], null, `${c.id} ${k}: 다른 시험이 보는 빈 값이 바뀜`);
  // 공개 준비 검사(launch-build.mjs)의 1 은 주소 · 전화 · 운영시간만
  for (const c of centers('1')) assert.equal(c.corp_name, null);
});

test('자리표시 고르기: 지어낸 값 · [참고] 상자는 빼고, 진짜 자리표시는 센다', () => {
  const html = '<p>[가짜] 가람학원 1</p><h2>[참고] 상태 변화</h2><p>[시행일 — 확정 필요]</p><p>[송도센터 법인명]</p><script>x["[코드]"]</script>';
  assert.deepEqual(placeholderItems(html, { fake: true }), ['[시행일 — 확정 필요]', '[송도센터 법인명]']);
  assert.deepEqual(placeholderItems(html), ['[가짜]', '[시행일 — 확정 필요]', '[송도센터 법인명]'], '배포용 빌드에 시험 자료가 남으면 센다');
});

test('채점(M2): 채운 화면은 2점, 시행일이 남은 처리방침은 여전히 깎인다', () => {
  const m2 = (items) => {
    const inp = { placeholders: [{ path: '/privacy/', items: items.map((text) => ({ text, count: 1 })) }], static: null };
    return scoreContent(inp, { name: 'privacy', path: '/privacy/' }, null).details.find((x) => x.id === 'M2').points;
  };
  assert.equal(m2(placeholderItems('<p>[가짜] 가람학원 1</p>', { fake: true })), 2);
  assert.equal(m2(placeholderItems('<p>[가짜] 가람학원 1</p><p>[시행일 — 확정 필요]</p>', { fake: true })), 1);
});

test('측정 차례(collect): 화면을 재는 가짜 단계는 채점용 빌드에서, 흐름 시험은 다시 지은 보통 가짜 빌드에서 돈다', () => {
  const at = (id) => STEPS.findIndex((s) => s.id === id);
  const build = STEPS[at('build-fake-facts')];
  assert.ok(build?.cmd.includes('--facts'), '채점용 빌드 단계가 없음');
  for (const id of ['verify-fake', 'static-probe-fake', 'placeholders-fake', 'design-probe-fake']) {
    assert.ok(at('build-fake-facts') < at(id) && at(id) < at('build-fake'), `${id} 차례`);
    assert.equal(STEPS[at(id)].env?.FAKE_CENTER_FACTS, 'all', `${id}: 화면이 읽는 가짜 자료가 빌드와 다름`);
  }
  for (const id of ['posts-e2e', 'center-fake', 'make-from-e2e', 'admin-mock']) assert.ok(at('build-fake') < at(id), `${id} 차례`);
});
