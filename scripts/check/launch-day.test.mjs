/** 공개 날(docs/17 순서표 · scripts/launch-rehearsal.mjs)의 약속 — PR 411 채점 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const doc = (await readFile(path.join(ROOT, 'docs/17-launch-day.md'), 'utf8')).replace(/\r\n/g, '\n');
const boxes = [...doc.split('### 붙여넣을 명령')[1].split('\n### ')[0].matchAll(/```(?:sql|bash)\n([\s\S]*?)\n```/g)].map((m) => m[1]);
/** 운영을 바꾸는 명령 */
const CHANGES = /functions deploy|variable set|workflow run|\b(?:drop|delete|update|insert|alter|truncate)\b/;
/** 되돌릴 수 없는 것: 공개(배포) · 지우기 */
const FINAL = /workflow run|\b(?:drop|delete|truncate)\b/;

test('붙여넣을 명령: 한 상자에 한 가지 일 · 바꾸는 상자는 첫 줄이 ★ · 공개와 지우기는 "되돌릴 수 없음"', () => {
  assert.ok(boxes.length >= 5, '상자를 찾지 못함: ' + boxes.length);
  for (const box of boxes) {
    const [head, ...body] = box.split('\n');
    const commands = body.filter((l) => !/^\s*(?:--|#)/.test(l)).join('\n');
    assert.equal(box.match(/[㉮-㉻]/g)?.length, 1, '한 상자에 여러 가지가 섞임: ' + head);
    assert.equal(/★/.test(head), CHANGES.test(commands), '★ 는 운영을 바꾸는 상자에만, 그 상자에는 꼭: ' + head);
    assert.equal(/되돌릴 수 없음/.test(head), FINAL.test(commands), '"되돌릴 수 없음" 표시: ' + head);
  }
  // 순서표가 부르는 상자가 모두 있다
  const called = new Set(doc.split('### 붙여넣을 명령')[0].match(/[㉮-㉻]/g));
  for (const mark of called) assert.ok(boxes.some((b) => b.includes(mark)), '순서표가 부르는 상자가 없음: ' + mark);
});

test('순서표에 하루 한 번 예비 배포가 있다', () => {
  const rows = doc.split('### 당일')[1].split('### 붙여넣을 명령')[0].split('\n').filter((l) => l.startsWith('| '));
  assert.ok(rows.some((l) => /하루 한 번 예비 배포/.test(l) && /3-2/.test(l)), '순서표에 3-2 를 부르는 줄이 없음');
});

test('예행연습: 포트를 다른 프로그램이 쓰면 시작하기 전에 그 까닭을 말하고 멈춘다', async () => {
  const other = net.createServer((s) => s.destroy());
  await new Promise((r) => other.listen(0, r));
  const { port } = other.address();
  try {
    const p = spawn(process.execPath, ['scripts/launch-rehearsal.mjs'], { cwd: ROOT, env: { ...process.env, FAKE_SUPABASE_PORT: String(port) } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    // 첫 걸음을 시작했으면(고치기 전) 빌드까지 가지 않게 바로 멈춘다
    const code = await new Promise((r) => {
      p.stdout.on('data', () => p.kill());
      p.on('exit', r);
    });
    assert.match(out, new RegExp('포트 ' + port + ' 를 다른 프로그램이 쓰고 있습니다'));
    assert.equal(code, 1);
    assert.doesNotMatch(out, /✓/, '걸음을 시작한 뒤에야 멈춤');
  } finally {
    await new Promise((r) => other.close(r));
  }
});
