/** 시험이 연 창 닫기(scripts/lib/close-pages.mjs) — 브라우저 없이 가짜 창으로. node --test scripts/lib/close-pages.test.mjs */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { trackPages } from './close-pages.mjs';

function fakeBrowser() {
  const all = [];
  return {
    all,
    async newContext() {
      const c = new EventEmitter();
      c.closed = false;
      c.close = async () => {
        if (c.closed) throw new Error('이미 닫힘');
        c.closed = true;
        c.emit('close');
      };
      all.push(c);
      return c;
    },
  };
}

test('장면이 떨어져도 연 창을 모두 닫고, 다음 장면으로 쌓이지 않는다', async () => {
  const browser = fakeBrowser();
  const pages = trackPages(browser);
  for (let i = 0; i < 50; i++) {
    try {
      await browser.newContext();
      const second = await browser.newContext();
      if (i % 2) await second.close(); // 시험이 스스로 닫은 창
      if (i % 3 === 0) throw new Error('장면 실패');
    } catch {
      // 장면 실패는 여기서 볼 일이 아니다
    } finally {
      await pages.closeAll();
    }
  }
  assert.equal(browser.all.length, 100);
  assert.equal(browser.all.filter((c) => !c.closed).length, 0);
  assert.equal(pages.most, 2);
});

test('관리자 · 글 목록 · 센터 쪽 브라우저 시험은 모두 장면마다 창을 닫는다', () => {
  const src = new URL('../../src/', import.meta.url);
  // 이 셋은 연 창을 스스로 적어 두고 장면 끝(finally)에서 닫는다
  const own = { 'admin-mock.e2e.mjs': 'opened.splice(0)', 'mask.e2e.mjs': 'contexts.add(context)', 'mask-detect.e2e.mjs': 'contexts.add(context)' };
  const missing = ['lib/admin/__tests__/', 'components/hub/tests/', 'components/posts/tests/']
    .flatMap((d) => readdirSync(new URL(d, src)).map((f) => d + f))
    .filter((f) => f.endsWith('.e2e.mjs'))
    .filter((f) => {
      const text = readFileSync(new URL(f, src), 'utf8');
      if (!/\b(chromium|webkit)\.launch\(/.test(text)) return false;
      const mine = own[f.split('/').at(-1)];
      return !(mine ? text.includes(mine) : text.includes('trackPages(') && text.includes('pages.closeAll()'));
    });
  assert.deepEqual(missing, [], '브라우저를 띄우면서 장면마다 창을 닫지 않는 시험');
});
