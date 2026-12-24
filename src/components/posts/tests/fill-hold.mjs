/**
 * "양식을 연 뒤 3초 안에 누름" 시험의 시계(reserve.e2e.mjs). 실제 3초에 기대면 느린 기기에서 헛떨어졌다(PR 344 채점 8절):
 *   ① 칸을 채우는 데 3초가 넘으면 기다림 없이 바로 보내 "접수 중" 안내가 없고 ② 보내는 파일이 늦으면 먼저 뜬 "보낼 준비" 안내를 기다림으로 잘못 보고
 *   ③ 다음 쪽이 늦게 오면 아직 떠나지 못한 사이 3초가 차서 보낸다.
 * 그래서 쪽의 시계(Date.now)를 세워 누를 때 늘 "0초 지남"이 되게 하고, 3초 기다림(waitBeforeSend 의 setTimeout)은 붙잡았다가 시험이 놓을 때 끝낸다.
 * 기다림이 정말 3초인지는 붙잡은 값으로 본다(held). 다른 타이머 · new Date() 는 그대로 흐른다.
 */
import assert from 'node:assert/strict';
import { MIN_FILL_MS } from '../../../lib/booking-submit.ts';

/** 쪽을 열기 전에(context) 건다 */
export const installFillHold = (context) =>
  context.addInitScript((ms) => {
    const realTimeout = window.setTimeout.bind(window);
    let now = Date.now();
    const held = [];
    const others = [];
    let armed = false;
    let released = false;
    Date.now = () => now;
    window.setTimeout = (fn, wait, ...args) => {
      if (released && wait === ms) window.__fillHold.again += 1;
      if (armed && wait >= 500 && wait !== ms) others.push(wait);
      if (!armed || wait !== ms) return realTimeout(fn, wait, ...args);
      held.push(() => fn(...args));
      return 0;
    };
    window.__fillHold = {
      held,
      others,
      again: 0,
      arm: () => {
        armed = true;
      },
      release: () => {
        armed = false;
        released = true;
        now += ms;
        for (const run of held.splice(0)) run();
      },
    };
  }, MIN_FILL_MS);

/** [예약하기]를 누르고 3초 기다림에 들어간 것까지 본다("보낼 준비" 안내와 헷갈리지 않게 안내 글이 아니라 붙잡힌 기다림으로) */
export async function pressEarly(page, submit, timeout) {
  await page.evaluate(() => window.__fillHold.arm());
  await submit.click();
  await page.waitForFunction(() => window.__fillHold.held.length > 0, null, { timeout }).catch((e) => {
    if (e?.name !== 'TimeoutError') throw e;
  });
  const got = await page.evaluate(() => ({ held: window.__fillHold.held.length, others: window.__fillHold.others }));
  assert.equal(got.held, 1, `누른 뒤 ${MIN_FILL_MS}ms 기다림이 하나여야 하는데 ${got.held}개 · 다른 길이(0.5초 이상)로 건 기다림: ${got.others.length ? got.others.map((n) => `${n}ms`).join(', ') : '없음'}`);
}

/** 놓아준 뒤 또 건 3초 기다림 수(이어서 두 번 기다리는 잘못은 접수가 3초 늦을 뿐이라 접수 여부로는 보이지 않는다) */
export const waitedAgain = (page) => page.evaluate(() => window.__fillHold.again);

/** 3초가 지난 것으로 한다. 쪽을 떠났다 새로 열렸으면 붙잡은 것이 없다. 돌려주는 값 = 끝낸 기다림 수 */
export const releaseFill = (page) =>
  page.evaluate(() => {
    const n = window.__fillHold.held.length;
    window.__fillHold.release();
    return n;
  });
