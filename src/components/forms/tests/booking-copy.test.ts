/**
 * 예약 접수 안내 문구(원장님 결정 2026-12-21): "영업일 기준 1~2일 이내에 연락드립니다".
 * 접수 안내는 BookingForm.astro 한 곳에만 있고 네 예약 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 창)이 같은 마크업을 쓴다.
 * 옛 문구("약 1~2일 이내")가 소스 어디에도 남지 않았는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const NEW = '영업일 기준 1~2일 이내에 연락드립니다.';

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(astro|ts|mjs|js|json)$/.test(name)) out.push(p);
  }
  return out;
}

test('예약 접수 안내: "○○센터에서 확인 후 영업일 기준 1~2일 이내에 연락드립니다." — 옛 "약 1~2일"은 남지 않음', () => {
  const form = readFileSync(path.join(SRC, 'components/forms/BookingForm.astro'), 'utf8');
  assert.match(form, /에서 확인 후 영업일 기준 1~2일 이내에 연락드립니다\./);
  const left = walk(SRC).filter((f) => !f.includes(`${path.sep}__tests__${path.sep}`) && !f.endsWith('booking-copy.test.ts')).filter((f) => /약 1~2일|[^준] 1~2일 이내/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(left.map((f) => path.relative(SRC, f)), [], '옛 문구가 남은 곳');
  assert.ok(NEW.startsWith('영업일 기준'));
});
