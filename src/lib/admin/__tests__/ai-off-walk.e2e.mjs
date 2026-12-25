/**
 * AI 가 꺼졌거나 막혔을 때 글을 끝까지 쓰는 걷기(AI 꺼짐 걷기 2026-12-25) — 가짜 응답, 실제 DB · AI 없음(도구는 mock.mjs).
 * 자료로 만들기에 자료(지어낸 한글 · 워드 · 엑셀 · PDF · 사진 · 메모)를 넣고 [직접 쓰기] → 읽은 글자가 글 만들기 칸에 → 확인 요청(입시정보는 공개)까지.
 *
 *   상태: off(전체 꺼짐) · limit(하루 상한) · error(서버 500) · late(10초 넘게 응답 없음 — 기다리지 않고 [직접 쓰기]) · part(글은 되는데 파일 읽기 · 그림만 꺼짐)
 *   늘 도는 것: 꺼짐 × 글 종류 전부 360, 나머지 상태는 대표 종류. AI_OFF_WALK=all 이면 종류 × 상태 전부 360 · 1280(보고용 표 · 캡처).
 *   수업 살펴보기: 꺼진 채로도 얼굴이 있는 사진은 가리기 화면을 거쳐야만 올라간다.
 *
 * editor.e2e.mjs 가 묶음 'ai-off-walk' 로 부른다. 캡처: reports/ai-off-walk/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock, slow } from './mock.mjs';
import { fillClass, request } from './write.e2e.mjs';
import { fakeImages, lookRow } from './look-write.e2e.mjs';
import { confirmMask, fakeFaces, fakePhotos, markedPerson, waitMask } from './photo-mask.e2e.mjs';
import { extractFn } from './ai-off.e2e.mjs';
import { docxWithPics, hwpWithPics, hwpxWithPics, pdfWithPics } from './doc-image-fixtures.ts';
import { inlineRow, sheetFile } from './sheet-fixtures.ts';
import { docNamesScenarios } from './doc-names.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'ai-off-walk');
const ALL = process.env.AI_OFF_WALK === 'all';
const OFF = [{ id: 1, enabled: false, per_post_tries: 3 }];
const ON = [{ id: 1, enabled: true, per_post_tries: 3 }];
const LIMIT = { http: 429, body: { ok: false, reason: 'limit_ours', code: 'ai_limit_user', message: '[가짜] 서버 문구', run_id: null, tries_left: null } };
const BROKEN = { http: 500, body: { message: 'Internal Server Error' } };
const file = (name, bytes) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
const next = (page) => page.getByRole('button', { name: '다음', exact: true }).click();
const info = (page) => page.locator('[data-write-step="info"]');
const bodyOf = (page) => info(page).locator('textarea[data-field="body"]');
const saved = (log) => log.filter((l) => l.table === 'posts' && (l.method === 'POST' || l.method === 'PATCH')).map((l) => l.body);
const aiCalls = (log) => log.filter((l) => l.method === 'FN' && (l.table === 'ai-write' || l.table === 'ai-image' || (l.table === 'ai-extract' && l.body && 'source' in l.body)));

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const LINES = {
  event: ['[가짜] 겨울 수학 안내', '일시: 2027년 3월 6일 오후 2시', '장소: 가짜 강의실 3층', '대상: 예비 중1 학부모', '문의는 010-1234-5678 로 주세요.'],
  notice: ['[가짜] 겨울 방학 운영 시간 안내', '평일은 오후 1시부터 밤 10시까지 엽니다.', '주차장은 건물 뒤편에 있습니다.'],
  news: ['3월 1일 삼일절 휴원', '3월 8일 단원 평가', '3월 20일 학부모 간담회'],
  look: ['[가짜] 물의 상태 변화를 배운 수업입니다.', '얼음이 녹는 모습을 지켜보았습니다.', '물이 끓는 모습도 보았습니다.'],
  note: ['[가짜] 개념마다 색을 나눠 적은 노트입니다.', '틀린 문제 옆에 까닭을 적었습니다.'],
  misc: ['[가짜] 겨울 책 읽기 주간을 열었습니다.', '아이들이 고른 책을 서로 소개했습니다.'],
  adm: ['[가짜] 과학고 자기주도학습전형 정리', '서류 평가를 거친 뒤 면담으로 이어집니다.'],
};

/** 글 종류마다: 넣을 자료 · 글 만들기 칸에 들어와 있어야 할 것 · 끝까지 채우기 */
const KINDS = {
  class_open: {
    label: '개강반(엑셀 반 표 · 메모)', from: 'notice',
    files: () => [file('반표.xlsx', sheetFile([{ name: '개강', rows: [
      inlineRow(1, ['반 이름', '과목', '학년', '요일', '시간', '개강일']),
      inlineRow(2, ['[가짜] 심화반', '수학', '중1', '화, 목', '17:00~19:00', '2027-03-02']),
      inlineRow(3, ['[가짜] 기본반', '과학', '초5', '월, 수', '16:00~17:30', '2027-03-03']),
    ] }]))],
    memo: '[가짜] 첫 수업 날에 교재를 나눠 드립니다.',
    async arrived(page) {
      assert.equal(await info(page).locator('[data-class-row]').count(), 2, '반 표가 개설 반 칸에 들어오지 않음');
      assert.equal(await info(page).locator('[data-class-row="1"] [data-class-field="name"]').inputValue(), '[가짜] 심화반');
      assert.match(await bodyOf(page).inputValue(), /교재를 나눠 드립니다/);
    },
    async finish(page) {
      await page.getByLabel('제목').fill('[가짜] 3월 개강 안내');
    },
    want: (p) => p.template_data?.classes?.length === 2,
  },
  ...Object.fromEntries([['briefing', '설명회'], ['meeting', '간담회'], ['other', '행사']].map(([code, label]) => [`event_${code}`, {
    label: `${label}(한글 · 메모)`, from: 'notice', hint: 'event_notice',
    files: () => [file(`${label}.hwp`, hwpWithPics([`[가짜] ${label} 안내`, ...LINES.event], []))],
    memo: '',
    async arrived(page) {
      const v = await bodyOf(page).inputValue();
      assert.match(v, /가짜 강의실 3층/, '문서 글자가 본문에 없음');
      assert.doesNotMatch(v, /010-1234-5678/, '전화번호가 가려지지 않고 본문에 들어옴');
      assert.match(v, /\[전화번호\]/);
    },
    async finish(page) {
      await page.locator('[data-field="ev_kind"]').selectOption(code);
      await page.locator('[data-field="title"]').fill(`[가짜] ${label} 안내`);
      await page.locator('[data-field="ev_at"]').fill('2099-03-06T14:00');
      await page.locator('[data-field="ev_target"]').fill('학부모');
      await bodyOf(page).fill((await bodyOf(page).inputValue()).replace('[전화번호]', '센터'));
    },
    event: true,
  }])),
  general_notice: {
    label: '일반 공지(한글 hwpx)', from: 'notice',
    files: () => [file('안내.hwpx', hwpxWithPics(LINES.notice, []))],
    memo: '',
    async arrived(page) {
      assert.match(await bodyOf(page).inputValue(), /주차장은 건물 뒤편/);
    },
    async finish(page) {
      await page.getByLabel('제목').fill('[가짜] 겨울 방학 운영 안내');
    },
    want: (p) => /주차장은 건물 뒤편/.test(p.body),
  },
  newsletter: {
    label: '소식지(워드)', from: 'notice',
    files: () => [file('일정.docx', docxWithPics(LINES.news, []))],
    memo: '',
    async arrived(page) {
      assert.match(await page.locator('[data-write-handoff-note]').innerText(), /\[메모로 일정 넣기\] 칸에 넣었습니다/);
      await page.locator('[data-nl-month]').selectOption('2027-03');
      const memo = page.locator('[data-nl-memo]');
      await memo.waitFor();
      assert.match(await memo.inputValue(), /3월 8일 단원 평가/, '일정 글자가 소식지 칸에 없음');
      await page.locator('[data-nl-memo-run]').click();
    },
    async finish(page) {
      await page.locator('[data-nl-holiday]').first().waitFor();
      for (const d of await page.locator('[data-nl-holiday]').evaluateAll((els) => els.map((e) => e.getAttribute('data-nl-holiday')))) await page.locator(`[data-nl-holiday="${d}"] label`, { hasText: '휴원' }).click();
    },
  },
  class_look: {
    label: '수업 살펴보기(한글 · 사진)', from: 'story', photos: true,
    files: () => [file('수업.hwpx', hwpxWithPics(LINES.look, []))],
    memo: '',
    async arrived(page) {
      assert.match(await bodyOf(page).inputValue(), /얼음이 녹는 모습/);
    },
    async finish(page) {
      await page.getByLabel('제목').fill('[가짜] 물의 상태 변화를 배운 날');
      await page.getByLabel(/어떤 수업이었나요/).fill('[가짜] 물의 상태 변화를 배운 수업');
    },
    need: 3,
    want: (p) => /얼음이 녹는 모습/.test(p.body) && p.images.length === 3 && p.template_data.photo_checks?.length === 3,
  },
  study_note: {
    label: '학습노트(메모 · 사진)', from: 'story', photos: true,
    files: () => [],
    memo: LINES.note.join('\n'),
    async arrived(page) {
      assert.match(await bodyOf(page).inputValue(), /틀린 문제 옆에 까닭/);
    },
    async finish(page) {
      await page.getByLabel('제목').fill('[가짜] 색으로 나눈 수학 노트');
      await page.getByLabel(/이 노트의 좋은 점/).first().fill('[가짜] 개념마다 색을 나눠 한눈에 보입니다');
    },
    need: 1,
    want: (p) => /틀린 문제 옆에/.test(p.body) && p.images.length === 1 && p.template_data.photo_checks?.length === 1,
  },
  center_misc: {
    label: '센터 이모저모(PDF · 메모)', from: 'story',
    files: async (jpg) => [file('책읽기.pdf', pdfWithPics([{ line: 'fake', jpg }]))],
    memo: LINES.misc.join('\n'),
    async arrived(page) {
      assert.match(await bodyOf(page).inputValue(), /서로 소개했습니다/);
      assert.match(await info(page).innerText(), /책읽기\.pdf/, '글자를 못 가져온 파일을 알리지 않음');
    },
    async finish(page) {
      await page.getByLabel('제목').fill('[가짜] 겨울 책 읽기 주간');
    },
    want: (p) => /서로 소개했습니다/.test(p.body) && p.category === '센터 이모저모',
  },
  admission_info: {
    label: '통합 입시정보(워드)', from: 'admission', owner: true,
    files: () => [file('입시.docx', docxWithPics(LINES.adm, []))],
    memo: '',
    async arrived(page) {
      assert.match(await bodyOf(page).inputValue(), /면담으로 이어집니다/);
    },
    async finish(page) {
      const cat = page.locator('[data-adm-category="과학고"]');
      if ((await cat.getAttribute('aria-pressed')) !== 'true') await cat.click();
      const topic = page.locator('[data-adm="topic"]');
      if (await topic.count() && !(await topic.inputValue())) await topic.fill('[가짜] 과학고 자기주도학습전형 정리');
    },
    want: (p) => /면담으로 이어집니다/.test(p.body) && p.type === 'admission',
  },
};
const GATED = ['class_look', 'study_note', 'center_misc', 'admission_info'];

/** 상태마다의 스위치 줄 · 서버 함수 응답 */
function stateMock(state) {
  const probe = extractFn(true);
  const read = (reply) => (b) => (b && 'source' in b ? reply(b) : probe(b));
  if (state === 'off') return { ai_limits: OFF, functions: { 'ai-extract': probe } };
  const reply = { limit: () => LIMIT, error: () => BROKEN, late: slow(() => LIMIT), part: () => ({ http: 400, body: { ok: false, reason: 'off', code: 'files_closed', message: '' } }) }[state];
  return { ai_limits: ON, functions: { 'ai-extract': read(reply), 'ai-write': reply, 'ai-image': () => ({ ok: false, reason: 'off', code: 'ai_off' }) } };
}

/** 자료로 만들기: 종류 · 자료 넣기 → 상태에 따라 [자료 읽기]가 막힘 → [직접 쓰기] → 그 글의 주요 정보 */
async function toDirect(page, base, code, state, fx, shotName) {
  const k = KINDS[code];
  await page.goto(`${base}/admin/make-from/?from=${k.from}`);
  await page.locator(state === 'off' ? '[data-ai-off]' : '[data-mf-read]').first().waitFor();
  await page.waitForFunction(() => document.querySelector('[data-mf-level="new"]') || document.querySelector('[data-ai-off]'));
  assert.equal(await page.locator('[data-mf-file]').count() > 0, true, 'AI 없이는 파일을 넣을 자리가 없음');
  await page.locator('[data-mf-hint]').selectOption(k.hint ?? code);
  const files = await k.files(fx.jpg);
  if (files.length) {
    await page.locator('[data-mf-file]').first().setInputFiles(files);
    await page.locator('[data-mf-chosen]').first().waitFor();
  }
  if (k.photos) {
    // 얼굴이 있는 사진 — 사진 후보로만 가야 한다
    const n = await page.locator('[data-mf-chosen]').count();
    await page.locator('[data-mf-photo]').first().setInputFiles([fx.person]);
    await page.waitForFunction((c) => document.querySelectorAll('[data-mf-chosen]').length > c, n);
  }
  if (k.memo) await page.locator('[data-mf-memo]').fill(k.memo);
  if (state !== 'off' && !GATED.includes(code)) {
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before], [data-mf-wait], [data-mf-error]:not([hidden])').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    // 보내기 전 이름 물음("3월 20일 학부모" 의 "월 20일" 을 이름으로 의심함 — 소식지 자료)이 끼면 답하고 다시 누른다
    const notName = page.getByRole('button', { name: '이름이 아닙니다' });
    await page.locator('[data-mf-wait], [data-mf-error]:not([hidden])').or(notName).first().waitFor();
    if (await notName.count()) {
      await notName.first().click();
      await page.locator('[data-mf-read]').click();
    }
    if (state === 'late') await page.locator('[data-mf-wait]').waitFor();
    else {
      const err = page.locator('[data-mf-error]:not([hidden])');
      await err.waitFor();
      const said = await err.innerText();
      assert.doesNotMatch(said, /서버 문구|Internal|Error|[a-z]{4,}_[a-z]+/, `영어 · 서버 문구가 그대로 보임: ${said}`);
      if (state === 'limit') assert.match(said, /밤 12시가 지나면 다시/, '언제 다시 되는지 없음');
      assert.match(said + (await page.locator('[data-mf-carry]').allInnerTexts()).join(), /직접 쓰기/, '지금 할 수 있는 일이 없음');
    }
  }
  await checkScreen(page, `자료로 만들기 ${code} ${state}`, page.viewportSize().width);
  if (shotName) await shot(page, `${shotName}-1-material.png`);
  assert.ok(await page.locator('[data-mf-direct]').count(), '지금 직접 쓸 길([직접 쓰기])이 없음');
  await page.locator('[data-mf-direct]').click();
  await info(page).waitFor().catch(() => {});
  assert.equal(await info(page).count(), 1, `[직접 쓰기]를 눌러도 그 글의 주요 정보로 가지 않음: ${page.url()} · ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`);
}

/** 사진 후보(얼굴 있는 사진)를 올린다: 가리기 화면이 반드시 열리고, 그만두면 아무것도 올라가지 않는다 */
async function photosThroughMask(page, log, need, fx) {
  const uploads = () => log.files.size;
  assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1', '넣은 사진이 사진 후보에 없음');
  assert.equal(await page.locator('.adm-photo').count(), 0, '사진이 가리기 전에 글에 들어감');
  assert.equal(uploads(), 0, '가리기 전에 사진이 올라감');
  await page.locator('[data-doc-pic="0"]').check();
  await page.locator('[data-doc-pics-use]').click();
  await waitMask(page);
  const kind = page.locator('[data-mask-kind-photo]');
  if (await kind.isVisible().catch(() => false)) await kind.click();
  assert.equal(uploads(), 0, '가리기 확인 전에 사진이 올라감');
  assert.ok((await page.locator('[data-mark-id]').count()) >= 1, '얼굴에 스티커가 자동으로 놓이지 않음');
  await confirmMask(page);
  await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1);
  if (need > 1) {
    await page.locator('[data-photo-input]').setInputFiles([fx.four, fx.empty].slice(0, need - 1));
    for (let i = 1; i < need; i += 1) {
      await waitMask(page);
      await confirmMask(page);
    }
    await page.waitForFunction((n) => document.querySelectorAll('.adm-photo[data-status="ready"]').length === n, need);
  }
}

/** 주요 정보 → (만들기) → 미리보기 → 확인 요청. 만들기 걸음이 있으면 AI 없이 [다음]으로 지나간다 */
async function toEnd(page, code) {
  await next(page);
  await page.waitForTimeout(300);
  if (await info(page).count()) throw new Error(`주요 정보에서 막힘: ${(await page.locator('[data-field-error], [data-post-error]:not([hidden]), .adm-field__error').allInnerTexts()).join(' / ')}`);
  await page.locator('[data-write-step="make"], [data-write-step="preview"]').first().waitFor();
  if (await page.locator('[data-write-step="make"]').count()) await next(page);
  await page.locator('[data-write-step="preview"]').waitFor();
  if (code === 'admission_info') await page.locator('[data-write-step="preview"] [data-field="title"]').fill('[가짜] 과학고 전형 흐름');
  await next(page);
  await page.locator('[data-write-check]').waitFor().catch(async () => {
    throw new Error(`확인 요청 걸음에 못 감: ${await page.locator('[data-write-step]').getAttribute('data-write-step')} · ${(await page.locator('[data-post-error]:not([hidden]), [data-field-error], .adm-toast').allInnerTexts()).join(' / ')} · ${await page.locator('[data-post-actions]').innerText()}`);
  });
  await request(page, KINDS[code].owner ? '공개' : '확인 요청');
}

export async function aiOffWalkScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  await docNamesScenarios({ scenario, newPage, ref, base });
  const photos = await fakePhotos();
  const { default: sharp } = await import('sharp');
  const fx = { ...photos, person: await markedPerson(), jpg: { bytes: new Uint8Array(await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer()), width: 640, height: 480 } };
  const label = { off: '전체 꺼짐', limit: '하루 상한', error: '서버 오류', late: '10초 넘게 늦음', part: '파일 읽기 · 그림만 꺼짐' };

  const cells = [];
  for (const code of Object.keys(KINDS)) {
    for (const state of Object.keys(label)) {
      const always = state === 'off' || (state === 'part' ? code === 'general_notice' : ['class_open', 'event_briefing'].includes(code));
      if (ALL || always) cells.push([code, state, 360]);
      if (ALL || (state === 'off' && ['class_open', 'class_look'].includes(code))) cells.push([code, state, 1280]);
    }
  }
  for (const [code, state, width] of cells) {
    const k = KINDS[code];
    await scenario(`AI 없이 끝까지 ${width}px ${k.label} · ${label[state]}: 자료 → [직접 쓰기] → 읽은 글자가 칸에 → ${k.owner ? '공개' : '확인 요청'}`, async () => {
      const page = await newPage(width);
      if (code === 'newsletter') await page.clock.setFixedTime(new Date('2026-12-07T09:00:00+09:00'));
      if (k.photos) await fakeFaces(page);
      const s = stateMock(state);
      const log = await mock(page, ref, { admin: k.owner ? OWNER : MANAGER, tables: { posts: [], events: [], post_sources: [], ai_limits: s.ai_limits }, functions: s.functions, keepInserts: true });
      await toDirect(page, base, code, state, fx, `${code}-${state}-${width}`);
      await k.arrived(page);
      await checkScreen(page, `${code} ${state} 주요 정보`, width);
      await shot(page, `${code}-${state}-${width}-2-info.png`);
      if (k.photos) await photosThroughMask(page, log, k.need, fx);
      await k.finish(page);
      await toEnd(page, code);
      await shot(page, `${code}-${state}-${width}-3-done.png`);
      const rows = k.event ? log.filter((l) => /event_notice_create/.test(l.table ?? l.url ?? '')).map((l) => l.body) : saved(log);
      assert.ok(rows.length, '저장 요청이 없음');
      if (k.want) assert.ok(rows.some((p) => p.body !== undefined && k.want(p)), `저장한 글에 자료의 내용이 없음: ${JSON.stringify(rows).slice(0, 600)}`);
      if (state === 'off') assert.equal(aiCalls(log).length, 0, '꺼진 동안 AI 를 부름');
    });
  }

  // ── 만들기 걸음에서 막힘: 적어 둔 글을 잃지 않고 본문으로 옮겨 끝까지 ──
  const NOTE = '[가짜] 첫 수업 날에 교재를 나눠 드립니다. 문의 010-1234-5678';
  /** 개강반 한 줄 → 만들기 걸음에 전할 말을 적는다 */
  async function classToMake(page) {
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="class_open"]').click();
    await info(page).waitFor();
    await page.getByLabel('제목').fill('[가짜] 3월 개강 안내');
    await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
    await next(page);
    const make = page.locator('[data-write-step="make"]');
    await make.waitFor();
    await make.locator('[data-field="memo"]').fill(NOTE);
    return make;
  }
  async function carryToEnd(page) {
    await info(page).waitFor();
    assert.equal(await bodyOf(page).inputValue(), '', '묻지 않고 본문에 넣음');
    const box = info(page).locator('[data-ai-carry]');
    assert.equal(await box.count(), 1, '적어 둔 글을 본문으로 옮기는 상자가 없음');
    assert.match(await box.innerText(), /저장되지 않으니, 쓰려면 본문으로 옮겨 주세요/, '적어 둔 글이 저장되지 않는다는 안내 · 옮기는 단추 없음');
    await checkScreen(page, '적어 둔 글 옮기기', page.viewportSize().width);
    await shot(page, `carry-${page.viewportSize().width}.png`);
    await box.locator('[data-action="ai-carry"]').click();
    const v = await bodyOf(page).inputValue();
    assert.match(v, /교재를 나눠 드립니다/);
    assert.doesNotMatch(v, /010-1234-5678/, '전화번호가 가려지지 않고 본문에 들어감');
    assert.equal(await box.isVisible(), false, '옮긴 뒤에도 상자가 남음');
    await bodyOf(page).fill(v.replace('[전화번호]', '센터'));
  }
  for (const width of [360, 1280]) {
    for (const [state, reply, said] of [['하루 상한', () => LIMIT, /밤 12시가 지나면 다시 쓸 수 있습니다\. 지금은 직접 써 주세요/], ['서버 오류', () => BROKEN, /직접/]]) {
      await scenario(`AI 없이 끝까지 ${width}px 만들기 걸음 · ${state}: 까닭 · 할 일 → [직접 쓰기] → 적어 둔 글을 본문으로 옮겨 확인 요청`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], ai_limits: ON }, functions: { 'ai-write': reply } });
        const make = await classToMake(page);
        await make.locator('[data-action="ai-make"]').click();
        await make.getByText('글을 만들지 못했습니다').first().waitFor();
        assert.match((await make.innerText()).replace(/\[?AI 글 없이 직접 쓰기\]?/g, ''), said, '까닭 · 할 일이 없음');
        assert.doesNotMatch(await make.innerText(), /서버 문구|Internal|limit_/, '영어 · 서버 문구가 그대로 보임');
        await shot(page, `make-${state === '하루 상한' ? 'limit' : 'error'}-${width}.png`);
        await make.locator('[data-action="ai-direct"]').first().click();
        await carryToEnd(page);
        await toEnd(page, 'class_open');
        assert.ok(saved(log).some((p) => /교재를 나눠 드립니다/.test(p.body ?? '')), '옮긴 글이 저장되지 않음');
      });
    }

    await scenario(`AI 없이 끝까지 ${width}px 만들기 걸음 · 응답이 늦음: [기다리지 않고 직접 쓰기] → 쓰는 사이 응답이 와도 쓰던 본문 그대로 → 확인 요청`, async () => {
      const page = await newPage(width);
      let answer;
      const held = new Promise((resolve) => (answer = resolve));
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], post_sources: [], ai_limits: ON },
        functions: { 'ai-write': async () => (await held, { ok: true, run_id: 801, title: '[가짜] AI 제목', summary: '[가짜] AI 요약', body: '[가짜] AI 가 쓴 본문입니다.', tries_left: 2, masked: 0, mode: 'fake', evidence: [], allowed: [], checks: { passed: true, hits: [] }, name_suspects: [] }) },
      });
      const make = await classToMake(page);
      await make.locator('[data-action="ai-make"]').click();
      const wait = make.locator('[data-ai-nowait]');
      await make.locator('[data-ai-busy]:not([hidden])').waitFor();
      assert.equal(await wait.count(), 1, '기다리는 동안 직접 쓸 길이 없음');
      assert.equal(await make.locator('[data-action="ai-direct"]').isVisible(), false, '기다리는 동안 눌리지 않는 [AI 글 없이 직접 쓰기]와 "누르세요" 안내가 보임');
      await checkScreen(page, `기다리는 중 ${width}`, width);
      await shot(page, `make-late-${width}.png`);
      await wait.locator('[data-action="ai-nowait"]').click();
      await carryToEnd(page);
      const mine = await bodyOf(page).inputValue();
      answer();
      await page.getByText('AI 응답이 왔습니다', { exact: false }).first().waitFor();
      assert.equal(await bodyOf(page).inputValue(), mine, '늦게 온 AI 응답이 쓰던 본문을 덮음');
      assert.equal(await page.getByLabel('제목').inputValue(), '[가짜] 3월 개강 안내');
      // 본문을 직접 썼으니 만들기 걸음을 거쳐도 [다음]으로 지나간다
      await toEnd(page, 'class_open');
      assert.ok(saved(log).some((p) => (p.body ?? '').includes('교재를 나눠 드립니다')), '쓰던 본문이 저장되지 않음');
    });
  }

  await scenario('AI 없이 끝까지 360px 자료로 만들기 · 읽는 중 [직접 쓰기]로 간 뒤 늦은 응답이 와도 글 만들기 화면 · 고친 본문 그대로', async () => {
    const page = await newPage(360);
    let answer;
    const held = new Promise((resolve) => (answer = resolve));
    const probe = extractFn(true);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: ON }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? (await held, probe(b)) : probe(b)) } });
    await toDirect(page, base, 'general_notice', 'late', fx);
    await bodyOf(page).fill('[가짜] 고쳐 쓴 본문입니다.');
    answer();
    await page.waitForTimeout(800);
    assert.equal(await bodyOf(page).inputValue(), '[가짜] 고쳐 쓴 본문입니다.', '늦은 자료 읽기 응답이 쓰던 글을 덮음');
  });

  // ── 수업 살펴보기: 꺼진 채로도 가림 기록이 없는 사진은 확인 요청 · 공개로 가지 않는다 ──
  for (const [who, admin, button] of [['센터 관리자', MANAGER, '확인 요청'], ['총괄 관리자', OWNER, '공개']]) {
    await scenario(`AI 없이 끝까지 360px 수업 살펴보기 · 전체 꺼짐 · ${who}: 가리기를 거치지 않은 사진이 든 글은 [${button}]이 막힘`, async () => {
      const page = await newPage(360);
      await fakeImages(page);
      const row = lookRow(9201, { body: '[가짜] 얼음이 녹는 모습을 지켜본 수업입니다.' }, { photo_checks: [] });
      const log = await mock(page, ref, { admin, tables: { posts: [row], post_sources: [], ai_limits: OFF } });
      await page.goto(`${base}/admin/write/?id=9201`);
      await info(page).waitFor();
      await next(page);
      await page.locator('[data-write-step="make"]').waitFor();
      await next(page);
      await page.locator('[data-write-step="preview"]').waitFor();
      await next(page);
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const go = page.locator('[data-post-actions] button', { hasText: button });
      // "[가짜]" 글자 확인이 끼어도 두 번 누르면 요청이 나갈 자리 — 그래도 나가지 않아야 한다
      for (let i = 0; i < 2; i += 1) {
        if ((await go.count()) && (await go.isEnabled())) await go.click();
        await page.waitForTimeout(500);
      }
      assert.equal(await page.locator('[data-write-done]').count(), 0, '가리지 않은 사진이 든 글이 나감');
      assert.equal(saved(log).filter((p) => p.status === 'pending' || p.status === 'published').length, 0, '가리지 않은 사진이 든 글이 나감');
      assert.match(await page.locator('[data-write-step]').innerText(), /얼굴 가리기|가리기를 거치지/, '왜 막혔는지 없음');
      await shot(page, `mask-block-${admin.role}-360.png`);
    });
  }
}
