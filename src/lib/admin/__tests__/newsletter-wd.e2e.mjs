/**
 * 입력 쉽게 W-D 가짜 응답 시험(newsletter.e2e.mjs 가 이어서 부른다 — editor.e2e.mjs 한 번에 함께 돈다). 실제 DB 에 쓰지 않는다(도구는 mock.mjs).
 * 계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A6(지난달 소식지 가져오기) · 1-4(일정 한 줄 메모 → 일정 줄, 노란 칸) · 1-7(소식지 그림 · 되돌리기).
 *
 * - 지난달 가져오기: 같은 센터 · 고른 달보다 앞선 가장 늦은 소식지에서 주차 수(날짜 비움) · 납부 문구 · "매월 사용" 카드만 → [가져오기 되돌리기]
 * - 일정 메모: "3/2 새 학기 개강" 한 줄에 하나 → 일정 줄 · 출처 표시 · 요일 다른 날짜는 노란 칸(W-C 와 같은 모양 · 문구) · 날짜 없는 줄 알림 ·
 *   전화번호 경고 · [다음] 막힘 → [맞음] → [채우기 되돌리기] · 기기 보관본에 메모 글자 없음 · 새로 고침 뒤에도 노란 칸이 막음 · 미리보기까지
 * 360 · 768 · 1280 세 폭, 화면 검사(axe · 가로 스크롤 · 44px · 16px). 캡처: reports/write/wd/(WD_SHOT_DIR 로 바꿀 수 있음)
 * 오늘은 2026-12-07(한국)로 고정한다(달 목록이 날짜에 따라 바뀌지 않게). 시험 자료 글자에는 "[가짜]"를 붙인다.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, checkScreen, mock } from './mock.mjs';

const OUT = process.env.WD_SHOT_DIR ? path.resolve(process.env.WD_SHOT_DIR) : path.join(ROOT, 'reports', 'write', 'wd');
const TODAY = new Date('2026-12-07T09:00:00+09:00');
const PHONE = '010-1234-5678';
const MEMO = `3/2 새 학기 개강\n3/3(월) 수학 특강\n3/20 단원 평가\n상담 주간 안내 문의 ${PHONE}`;

async function shotWd(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 지난 소식지(같은 센터 2027-02 · 2027-01, 다른 센터 2027-02) — 읽기만 한다 */
function prevRow(id, center, month, over = {}) {
  return {
    id, type: 'notice', center_id: center, category: null, title: `${month.replace('-', '년 ')}월 소식지`, summary: '', body: '', images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'published', published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z',
    requested_at: null, reviewed_at: null, return_reason: null, template: 'newsletter', newsletter_month: `${month}-01`,
    template_data: {
      month, weeks: [{ start: `${month}-01`, end: `${month}-07` }, { start: `${month}-08`, end: `${month}-14` }], pay: { start: `${month}-01`, end: `${month}-05`, text: `[가짜] ${month} 수강료 납부` },
      holidays: [], events: [{ start: `${month}-20`, end: '', kind: 'exam', title: '[가짜] 지난달 평가', target: '', note: '' }],
      cards: [
        { title: '[가짜] 반 시간표', period: '매월', target: '', desc: '', table: { head: ['반', '요일'], rows: [['[가짜] A', '월']] }, monthly: true },
        { title: `[가짜] ${month} 특강`, period: '', target: '', desc: '', table: null, monthly: false },
      ],
    },
    ...over,
  };
}
const PREV_ROWS = [prevRow(81, 'songdo', '2027-01'), prevRow(82, 'songdo', '2027-02'), prevRow(83, 'cheongna', '2027-02', { template_data: { month: '2027-02', weeks: [], pay: null, holidays: [], events: [], cards: [{ title: '[가짜] 다른 센터 카드', period: '', target: '', desc: '', table: null, monthly: true }] } })];

const errorNow = (page) => page.locator('[data-post-error]:not([hidden])').textContent();
const guessCount = (page) => page.locator('[data-nl-panel] [data-memo-mark="guess"]').count();
const resultNow = (page) => page.locator('[data-nl-memo-box] [data-memo-result]').textContent();
const draftText = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
const cardTitles = (page) => page.locator('[data-nl-events] > [data-nl-event] .adm-card__title').allTextContents();

async function openNl(page, base) {
  await page.clock.setFixedTime(TODAY);
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="newsletter"]').click();
  await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
}

export async function newsletterWdScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 768, 1280]) {
    await scenario(`W-D ${width}px 소식지: 지난달 가져오기 → 되돌리기 · 일정 메모 → 일정 줄 · 노란 칸 · 되돌리기 · 새로 고침 · 미리보기`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: PREV_ROWS } });
      await openNl(page, base);
      // 달을 고르기 전에는 가져오기 · 메모 칸이 없다(그 달의 해로 읽기 때문)
      assert.equal(await page.locator('[data-nl-prev]').count(), 0);
      assert.equal(await page.locator('[data-nl-memo]').count(), 0);
      await page.locator('[data-nl-month]').selectOption('2027-03');
      await page.locator('[data-nl-prev]').waitFor();
      await checkScreen(page, `W-D 달 고름 ${width}`, width);
      await shotWd(page, `1-month-${width}.png`);

      // ── 지난달 소식지 가져오기
      await page.getByRole('button', { name: '지난달 소식지 가져오기' }).click();
      const say = page.locator('[data-nl-prev-say="ok"]');
      await say.waitFor();
      assert.equal(
        await say.textContent(),
        '2027년 2월 소식지에서 가져왔습니다: 학사 주차 2개(날짜는 비움) · 수강료 납부 문구(날짜는 비움) · 소식 카드 1개. 날짜는 새 달에 맞게 넣어 주세요. "매월 사용"이 아닌 카드 1개는 가져오지 않았습니다. 일정 · 공휴일은 달마다 달라 가져오지 않습니다.',
      );
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-nl-prev-say')), true, '결과 줄로 초점이 가지 않았습니다');
      // 같은 센터 · 앞선 달만 묻는다(읽기만)
      const q = log.filter((l) => l.method === 'GET' && l.table === 'posts' && l.search.includes('newsletter_month=lt.'));
      assert.equal(q.length, 1);
      assert.match(q[0].search, /center_id=eq\.songdo/);
      assert.match(q[0].search, /newsletter_month=lt\.2027-03-01/);
      assert.equal(log.filter((l) => l.table === 'posts' && l.method !== 'GET').length, 0, '가져오기가 DB 에 썼습니다');
      assert.equal(await page.locator('[data-nl-week]').count(), 2);
      assert.deepEqual(await page.locator('[data-nl-week] input').evaluateAll((els) => els.map((e) => e.value)), ['', '', '', '']);
      assert.equal(await page.locator('[data-nl-field="pay-text"]').inputValue(), '[가짜] 2027-02 수강료 납부');
      assert.equal(await page.locator('[data-nl-field="pay-start"]').inputValue(), '');
      assert.deepEqual(await page.locator('[data-nl-cards] > [data-nl-card] .adm-card__title').allTextContents(), ['01 [가짜] 반 시간표']);
      assert.equal(await page.locator('[data-nl-event]').count(), 0, '지난달 일정을 가져왔습니다');
      await checkScreen(page, `W-D 지난달 가져온 뒤 ${width}`, width);
      await shotWd(page, `2-prev-${width}.png`);
      // [가져오기 되돌리기]
      await page.getByRole('button', { name: '가져오기 되돌리기' }).click();
      assert.equal(await say.textContent(), '가져오기 전 값으로 되돌렸습니다.');
      assert.equal(await page.locator('[data-nl-week]').count(), 0);
      assert.equal(await page.locator('[data-nl-field="pay-text"]').inputValue(), '');
      assert.equal(await page.locator('[data-nl-card]').count(), 0);
      assert.equal(await page.locator('[data-nl-prev-undo]').count(), 0);

      // ── 일정 한 줄 메모 → 일정 줄
      const box = page.locator('[data-nl-memo-box]');
      await box.getByRole('button', { name: '일정 줄 채우기' }).click();
      assert.equal(await resultNow(page), '메모가 비어 있습니다. 반 정보나 일정을 적어 주세요.');
      await page.getByLabel('주요 일정 — 한 줄에 하나').fill(MEMO);
      // 전화번호: 칸에는 넣지 않지만 메모에서 지우라는 경고(W-C 와 같은 문구)
      assert.match(await box.locator('[data-memo-personal]').textContent(), /전화번호 · 이메일 · 학생 이름으로 보이는 곳이 1곳/);
      await box.getByRole('button', { name: '일정 줄 채우기' }).click();
      await box.locator('[data-memo-result="ok"]').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-memo-result')), 'ok');
      assert.equal(await resultNow(page), '일정 3건을 넣었습니다. 노란 칸 1곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.');
      assert.match(await box.locator('[data-memo-notes]').textContent(), /"상담 주간 안내 문의 010-1234-5678" — 날짜가 없어 일정으로 읽지 않았습니다/);
      assert.deepEqual(await cardTitles(page), ['새 학기 개강', '수학 특강', '단원 평가']);
      assert.equal(await page.locator('[data-nl-summary="events"]').textContent(), '3건');
      // 출처(메모 글자 그대로) · 요일이 다른 날짜는 노란 칸(W-C 와 같은 짧은 말 · 긴 설명 · [맞음] [고치기])
      assert.equal(await page.locator('[data-memo-key="nl.0.date"]').textContent(), '메모: "3/2 새 학기 개강"');
      const guess = page.locator('[data-memo-key="nl.1.date"][data-memo-mark="guess"]');
      assert.match(await guess.textContent(), /^요일 다름 메모에 적힌 요일과 날짜의 요일이 다릅니다\.메모: "3\/3\(월\) 수학 특강"맞음고치기$/);
      assert.equal(await guessCount(page), 1);
      assert.ok(!(await page.locator('[data-nl-events]').textContent()).includes(PHONE), '전화번호가 일정에 들어갔습니다');
      await checkScreen(page, `W-D 일정 채운 뒤 ${width}`, width);
      await shotWd(page, `3-memo-filled-${width}.png`);

      // 노란 칸이 남으면 다음 걸음으로 가지 않는다 → [맞음]으로 초점
      await page.locator('[data-nl-holiday="2027-03-01"] label', { hasText: '휴원' }).click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.equal(await errorNow(page), '노란 칸 1곳을 아직 확인하지 않았습니다. 맞으면 [맞음]을, 아니면 [고치기]를 누르세요.');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-memo-ok')), 'nl.1.date', '[맞음]으로 초점이 가지 않았습니다');
      assert.equal(await page.locator('[data-write-step="info"]').count(), 1);
      // 기기 보관본: 남은 노란 칸(칸 이름 · 값 · 짐작)만, 메모 글자 · 전화번호 없음
      await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
      await page.waitForTimeout(700);
      const kept = await draftText(page);
      assert.ok(!kept.includes(PHONE) && !kept.includes('3/3(월)') && !kept.includes('상담 주간'), '보관본에 메모 글자가 있습니다');
      assert.match(kept, /"fill":\[\{"key":"nl\.1\.date","value":"2027-03-03~","guess":\["weekday"\]\}\]/);

      // [고치기]: 그 일정을 펼쳐 시작일로 초점
      await page.locator('[data-memo-fix="nl.1.date"]').click();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-nl-field')), 'e1-start');
      assert.equal(await page.locator('[data-nl-editing] [data-nl-mark-slot="nl.1.date"]').getAttribute('data-memo-state'), 'guess');
      await checkScreen(page, `W-D 노란 칸 고치는 중 ${width}`, width);
      await shotWd(page, `4-guess-edit-${width}.png`);
      await page.locator('[data-nl-editing] [data-nl-event-close]').click();

      // 새로 고침: 남은 노란 칸은 보관본에서 되살아나 다음을 막는다(메모 글자는 남지 않음)
      await page.reload();
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      assert.equal(await guessCount(page), 1);
      assert.equal(await page.locator('[data-nl-memo]').inputValue(), '', '메모는 새로 고침 뒤 남지 않는다');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.match(await errorNow(page), /노란 칸 1곳/);
      // [맞음] → 다음 걸음(미리보기)
      await page.locator('[data-memo-ok="nl.1.date"]').click();
      assert.equal(await guessCount(page), 0);
      // 확인한 칸: 노란 칸이 걷힌다(새로 고침 뒤에는 원문 조각이 없어 출처 글자도 없다 — W-C 와 같음)
      assert.deepEqual(await page.locator('[data-memo-key="nl.1.date"]').evaluateAll((els) => els.map((e) => [e.dataset.memoMark, e.textContent])), [['filled', '']]);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      const frame = page.frameLocator('[data-preview-frame]');
      await frame.locator('.post-nl-cal').first().waitFor();
      const text = await frame.locator('[data-f="body"]').innerText();
      for (const t of ['새 학기 개강', '수학 특강', '단원 평가']) assert.ok(text.includes(t), `미리보기에 "${t}"가 없습니다`);
      await page.context().close();
    });
  }

  await scenario('W-D 360px 일정 메모 종류 짐작(개강 · 종강 · 휴원 · 시험 · 납부가 행사보다 앞) · 줄 머리 날짜 줄의 "2월" 안내 없음 · [노란 칸 n곳 모두 맞음] · 되돌리기', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await page.locator('[data-nl-month]').selectOption('2027-01');
    // 송도 샘플(2026-12-16) 메모 꼴 + 요일이 다른 날짜 두 줄(노란 칸 2곳)
    const memo = '1/2 휴원(신정 연휴)\n1/4 [가짜] 겨울 특강 개강\n1/16 수학 단원 평가\n1/20 과학 실험 발표회\n1/29 [가짜] 겨울 특강 종강\n1/30 2월 반 편성 결과 알림\n1/5(월) 특강 교재비 납부\n1/12(월) 진단 테스트';
    await page.getByLabel('주요 일정 — 한 줄에 하나').fill(memo);
    await page.getByRole('button', { name: '일정 줄 채우기' }).click();
    await page.locator('[data-nl-memo-box] [data-memo-result="ok"]').waitFor();
    const kinds = await page.locator('[data-nl-events] > [data-nl-event]').evaluateAll((els) =>
      els.map((e) => [e.querySelector('.adm-card__title')?.textContent ?? '', e.querySelector('.adm-nl-tag')?.textContent?.trim() ?? '']),
    );
    const kindOf = (t) => kinds.find(([x]) => x === t)?.[1];
    assert.equal(kindOf('휴원(신정 연휴)'), '휴원');
    assert.equal(kindOf('[가짜] 겨울 특강 개강'), '개강·종강');
    assert.equal(kindOf('[가짜] 겨울 특강 종강'), '개강·종강');
    assert.equal(kindOf('수학 단원 평가'), '시험·평가');
    assert.equal(kindOf('진단 테스트'), '시험·평가');
    assert.equal(kindOf('특강 교재비 납부'), '납부');
    assert.equal(kindOf('과학 실험 발표회'), '행사');
    // 종류 낱말이 없으면 지금처럼 "종류 없음"(노란 칸)
    assert.equal(kindOf('2월 반 편성 결과 알림'), '종류 없음');
    // 줄 머리 날짜를 읽은 줄의 "2월"은 "날(일)이 없어" 안내를 내지 않는다
    assert.equal(await page.locator('[data-nl-memo-box] [data-memo-notes]').count(), 0);
    assert.ok(!(await page.locator('[data-nl-memo-box]').textContent()).includes('날(일)이 없어'));
    // 노란 칸 3곳: 요일 다름 2곳 + 종류 짐작 1곳(특강 + 납부 — 종류 낱말이 섞인 줄). 특강 개강 · 특강 종강은 특강이 꾸미는 말이라 확정 → [노란 칸 3곳 모두 맞음]
    assert.equal(await guessCount(page), 3);
    assert.equal(await page.locator('[data-nl-panel] [data-memo-mark="guess"]', { hasText: '종류 짐작' }).count(), 1);
    const all = page.locator('[data-nl-memo-box] [data-memo-ok-all]');
    assert.equal(await all.textContent(), '노란 칸 3곳 모두 맞음');
    await checkScreen(page, 'W-D 모두 맞음 360', 360);
    await shotWd(page, '5-ok-all-before-360.png');
    await all.click();
    assert.equal(await guessCount(page), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-memo-ok-all-undo')), true);
    await shotWd(page, '5-ok-all-after-360.png');
    await page.locator('[data-memo-ok-all-undo]').click();
    assert.equal(await guessCount(page), 3);
    await page.context().close();
  });

  // 접힌 일정 카드에 노란 칸(날짜 짐작 · 종류 짐작)이 붙어도 제목 칸이 줄지 않고 [고치기] · 노란 칸이 글자 위에 얹히지 않는다(#174 채점 막는 문제)
  for (const width of [360, 1280]) {
    await scenario(`W-D ${width}px 접힌 일정 카드: 날짜 짐작 + 종류 짐작 노란 칸이 붙어도 제목 폭 80px 넘음 · [고치기] · 노란 칸이 제목 · 날짜와 겹치지 않음`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await page.locator('[data-nl-month]').selectOption('2027-01');
      // 1/5(월): 요일 다름(날짜 짐작) + 특강 · 납부(종류 짐작) 한 카드 / 1/18: 종류 짐작만 / 1/20: 노란 칸 없음
      await page.getByLabel('주요 일정 — 한 줄에 하나').fill('1/5(월) 특강 교재비 납부\n1/18 시험 대비 특강\n1/20 과학 실험 발표회');
      await page.getByRole('button', { name: '일정 줄 채우기' }).click();
      await page.locator('[data-nl-memo-box] [data-memo-result="ok"]').waitFor();
      const cards = await page.locator('[data-nl-events] > [data-nl-event]').evaluateAll((els) =>
        els.map((e) => {
          const box = (el) => (el ? el.getBoundingClientRect() : null);
          const r = (b) => b && { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width };
          return {
            title: e.querySelector('.adm-card__title')?.textContent ?? '',
            titleBox: r(box(e.querySelector('.adm-card__title'))),
            metaBox: r(box(e.querySelector('.adm-nl-evcard__meta'))),
            others: [...e.querySelectorAll(':scope > .adm-card__actions, :scope > .adm-nl-markslot')].map((x) => ({ cls: x.className, ...r(box(x)) })),
            marks: [...e.querySelectorAll('[data-memo-mark="guess"]')].map((x) => x.textContent ?? ''),
          };
        }),
      );
      const both = cards.find((c) => c.title === '특강 교재비 납부');
      assert.ok(both, JSON.stringify(cards.map((c) => c.title)));
      assert.ok(both.marks.some((m) => m.includes('종류 짐작')) && both.marks.length >= 2, '날짜 짐작 + 종류 짐작이 한 카드에: ' + JSON.stringify(both.marks));
      assert.ok(cards.find((c) => c.title === '시험 대비 특강')?.marks.some((m) => m.includes('종류 짐작')), '종류 짐작만 붙은 카드');
      const cross = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      for (const c of cards) {
        assert.ok(c.titleBox.w > 80, `${c.title}: 제목 폭 ${c.titleBox.w}px`);
        for (const o of c.others) {
          assert.ok(!cross(o, c.titleBox), `${c.title}: ${o.cls} 가 제목 위에 얹힘`);
          assert.ok(!cross(o, c.metaBox), `${c.title}: ${o.cls} 가 날짜 위에 얹힘`);
        }
      }
      await checkScreen(page, `W-D 접힌 카드 노란 칸 ${width}`, width);
      await shotWd(page, `5-evcard-marks-${width}.png`);
      await page.context().close();
    });
  }

  await scenario('W-D 360px 일정 메모: [채우기 되돌리기] · 손으로 넣은 같은 일정은 넣지 않음 · 달 밖 날짜 · 지난 소식지 없음', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await page.locator('[data-nl-month]').selectOption('2027-03');
    await page.getByRole('button', { name: '지난달 소식지 가져오기' }).click();
    await page.locator('[data-nl-prev-say="ok"]', { hasText: '이 센터의 지난 소식지가 없습니다.' }).waitFor();
    // 손으로 일정 한 건
    await page.locator('[data-nl-event-add]').click();
    const row = page.locator('[data-nl-events] [data-nl-editing]');
    await row.locator('select[data-nl-field$="-kind"]').selectOption('term');
    await row.locator('input[data-nl-field$="-start"]').fill('2027-03-02');
    await row.locator('input[data-nl-field$="-title"]').fill('개강');
    await row.locator('[data-nl-event-close]').click();
    await page.getByLabel('주요 일정 — 한 줄에 하나').fill('3/2 개강, 3/20 단원평가\n4/2 설명회\n다음 주 화요일 보강');
    await page.getByRole('button', { name: '일정 줄 채우기' }).click();
    assert.equal(await resultNow(page), '일정 1건을 넣었습니다. 이미 넣은 일정과 같은 1건은 넣지 않았습니다.');
    const notes = await page.locator('[data-nl-memo-box] [data-memo-notes] li').allTextContents();
    assert.ok(notes.includes('"4/2 설명회" — 2027년 3월 밖의 날짜라 넣지 않았습니다.'), notes.join(' / '));
    assert.ok(notes.some((x) => x.includes('날짜로 바꾸지 않습니다')), notes.join(' / '));
    assert.deepEqual(await cardTitles(page), ['개강', '단원평가']);
    assert.equal(await page.locator('[data-nl-event="1"] [data-memo-mark]').count(), 0, '손으로 넣은 일정에 메모 표시');
    // 종류 낱말이 있는 일정은 종류도 채움
    assert.match(await page.locator('[data-nl-event="2"] .adm-nl-tag').textContent(), /시험/);
    await checkScreen(page, 'W-D 되돌리기 전 360', 360);
    // [채우기 되돌리기]: 채우기 직전(손으로 넣은 일정 하나)으로
    await page.getByRole('button', { name: '채우기 되돌리기' }).click();
    assert.equal(await resultNow(page), '채우기 전 값으로 되돌렸습니다.');
    assert.deepEqual(await cardTitles(page), ['개강']);
    assert.equal(await page.locator('[data-nl-panel] [data-memo-mark]').count(), 0);
    assert.equal(await page.locator('[data-nl-memo-undo]').count(), 0);
    assert.match(await page.locator('[data-nl-memo]').inputValue(), /^3\/2 개강/, '메모 글자는 남는다');
    await shotWd(page, '5-undone-360.png');
    await page.context().close();
  });
}
