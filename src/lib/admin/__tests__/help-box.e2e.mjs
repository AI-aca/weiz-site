/**
 * 설명 글 바로 아래에 오는 안내 상자의 위 간격(사이트 채점 1227b 뒤 남은 것): 다른 안내 상자 위와 같은 16px.
 * 상황마다 실제로 그 상자가 나타나게 한 뒤 "바로 위에 보이는 글의 아랫선 ~ 상자 윗선"을 잰다. editor.e2e.mjs 가 묶음 help-box 로 부른다.
 * 자료로 만들기 ③ 확인은 상자가 위아래로 이어져, 화면에 뜬 상자마다 바로 위 요소와의 간격을 모두 재어 짝 목록과 함께 견준다(PR 431 채점).
 * 짧은 글 안내만 바로 위가 검사 결과 한 줄("자동 검사를 통과했습니다")이다.
 * 실제 DB · 보관함 · AI 를 부르지 않는다(mock.mjs). 자료는 모두 지어낸 것. 캡처: ADMIN_FIX_SHOTS 폴더를 줄 때만.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';
import { MANAGER, checkScreen, mock } from './mock.mjs';
import { draft, fakeImages, lookRow, openMake, questions } from './look-write.e2e.mjs';
import { asText, open as openText, poster } from './text-pic.e2e.mjs';
import { month, openNl } from './newsletter.e2e.mjs';
import { extractFn, openBeforeBox } from './ai-off.e2e.mjs';
import { fixTables, seatCounts } from './admin-fix2.e2e.mjs';
import { fakeFaces } from './photo-mask.e2e.mjs';
import { docxWithPics, pdfWithPics } from './doc-image-fixtures.ts';
import { confirmPdf } from './pdf-pick-steps.mjs';

const GAP = 16;
const SHOTS = process.env.ADMIN_FIX_SHOTS;

const MEMO = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시 새 반을 안내합니다';

/** ③ 확인 화면의 상자(이름, 자리). 접은 상자끼리는 12px 그대로 */
const CHECK_BOXES = [
  ['사진 글 안내', '[data-mf-gate]'],
  ['이름 물음', '[data-ai-ask]'],
  ['빠진 것', '[data-mf-missing]'],
  ['모두 맞음', '[data-mf-ok-all-box]'],
  ['불합격', '[data-mf-rejected]'],
  ['다른 기관 이름', '[data-mf-warns]'],
  ['넣지 않은 것', 'details[data-mf-omitted]'],
  ['비워 둔 곳', '[data-mf-blanked]'],
  ['안내 줄', 'p.adm-mf-warn'],
  ['넣지 않은 것 없음', 'p[data-mf-omitted]'],
];
const NAMES = { name_suspects: [{ where: 'points.0', words: ['노가비'], text: '가짜 응답입니다. 담임 노가비 안내입니다.' }], blanked: [{ where: 'points.0', problem: 'pending_name' }] };
const REJECT = { ok: false, reason: 'rejected', hits: [{ rule: 'length', field: 'body', sentence: '', match: '368자', why: '[가짜] 문단이 깁니다.', level: 'block' }] };
const WARNS = { warns: [{ rule: 'other_org', where: 'source', match: '[가짜] 하늘별학원', why: '[가짜]' }] };
const PRIVACY = { blanked: [{ where: 'points.0', problem: 'privacy' }] };
/** 이름, 캡처 이름, 가짜 응답에 덮을 값(ask: 빠진 요일 · sure: 노란 칸 없음 · omitted), 자료에 못 읽은 그림이 있는지, 위에서 아래로 이어진 짝 */
const CHECK_CASES = [
  ['이름 물음 · 빠진 것', 'names-missing', { ...NAMES, ask: true, omitted: ['[가짜] 주차 안내'] }, false, ['설명 글 → 이름 물음', '이름 물음 → 빠진 것', '빠진 것 → 모두 맞음', '만든 글 → 넣지 않은 것', '넣지 않은 것 → 비워 둔 곳']],
  ['이름 물음 · 모두 맞음 · 불합격 · 다른 기관', 'names-okall', { ...NAMES, ...REJECT, ...WARNS }, false, ['설명 글 → 이름 물음', '이름 물음 → 모두 맞음', '모두 맞음 → 불합격', '불합격 → 다른 기관 이름', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
  ['이름 물음 · 불합격', 'names-rejected', { ...NAMES, ...REJECT, sure: true }, false, ['설명 글 → 이름 물음', '이름 물음 → 불합격', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
  ['이름 물음 · 다른 기관', 'names-warns', { ...NAMES, ...WARNS, sure: true }, false, ['설명 글 → 이름 물음', '이름 물음 → 다른 기관 이름', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
  ['모두 맞음 · 다른 기관', 'okall-warns', { ...WARNS, ...PRIVACY }, false, ['설명 글 → 모두 맞음', '모두 맞음 → 다른 기관 이름', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
  ['못 읽은 그림 · 사진 글 안내', 'pics-gate', { gate: true, sure: true, ...WARNS }, true, ['설명 글 → 안내 줄', '안내 줄 → 사진 글 안내', '사진 글 안내 → 다른 기관 이름', '만든 글 → 넣지 않은 것 없음']],
  ['못 읽은 그림 · 이름 물음', 'pics-names', { ...NAMES, sure: true }, true, ['설명 글 → 안내 줄', '안내 줄 → 이름 물음', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
  ['못 읽은 그림 · 빠진 것', 'pics-missing', { ask: true, sure: true }, true, ['설명 글 → 안내 줄', '안내 줄 → 빠진 것', '만든 글 → 넣지 않은 것 없음']],
  ['못 읽은 그림 · 모두 맞음', 'pics-okall', {}, true, ['설명 글 → 안내 줄', '안내 줄 → 모두 맞음', '만든 글 → 넣지 않은 것 없음']],
  ['못 읽은 그림 · 불합격', 'pics-rejected', { ...REJECT, sure: true }, true, ['설명 글 → 안내 줄', '안내 줄 → 불합격', '만든 글 → 넣지 않은 것 없음']],
  ['못 읽은 그림 · 다른 기관', 'pics-warns', { ...WARNS, sure: true }, true, ['설명 글 → 안내 줄', '안내 줄 → 다른 기관 이름', '만든 글 → 넣지 않은 것 없음']],
  ['뺀 PDF 쪽 · 설명회', 'pdf-event', { pdf: true, kind: 'event_notice' }, false, ['설명 글 → 안내 줄', '안내 줄 → 빠진 것', '만든 글 → 넣지 않은 것 없음']],
  ['뺀 PDF 쪽 · 일반 공지', 'pdf-general', { pdf: true, kind: 'general_notice', sure: true }, false, ['설명 글 → 안내 줄', '안내 줄 → 빠진 것', '만든 글 → 넣지 않은 것 없음']],
  ['설명회 · 이름 물음', 'event-names', { ...NAMES, kind: 'event_notice' }, false, ['설명 글 → 이름 물음', '이름 물음 → 빠진 것', '만든 글 → 넣지 않은 것 없음', '넣지 않은 것 없음 → 비워 둔 곳']],
];
/** 가짜 모드 서버 응답에 상황 값을 덮는다. 그림을 붙인 요청은 파일 읽기가 닫힌 서버처럼 돌려준다(글자만 다시 읽음) */
const checkFn = ({ ask, sure, gate, omitted, pdf, ...over }) => {
  const real = extractFn(true);
  return async (body) => {
    // 문서 글자도 메모처럼 읽는다(가짜 모드의 문서 응답에는 반 칸이 없다)
    const r = await real(body?.source ? { ...body, source: 'memo', files: undefined, ...(pdf ? { text: MEMO } : {}) } : body);
    if (body?.files?.length && !pdf) return { ok: false, reason: 'off', code: 'files_closed', message: '[가짜] 닫힘', run_id: null, masked: null, build: r.build };
    if (!r?.extracted) return r;
    const [c] = r.extracted.facts.classes;
    if (sure) for (const v of Object.values(c)) Object.assign(v, { status: 'ok', guess: [] });
    if (ask) Object.assign(c.days, { value: [], quote: '', status: 'empty', guess: [] });
    if (gate) r.extracted.kind_suggest = 'class_look';
    if (omitted) r.extracted.omitted = omitted;
    return { ...r, ...over };
  };
};

const make = (page) => page.locator('[data-action="ai-make"]').click();

export async function helpBoxScenarios({ scenario, newPage, ref, base }) {
  /** 저장한 사진 글 → 만들기 걸음 */
  const look = async (page, row, ai = () => draft()) => {
    await fakeImages(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] }, functions: { 'ai-write': ai } });
    if (row.category !== '센터 이모저모') return openMake(page, base, row.id);
    // 센터 이모저모는 따로 적을 칸이 없어 바로 [다음]
    await page.goto(`${base}/admin/write/?id=${row.id}&misc=1`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
  };
  const mf = async (page) => {
    await fakeFaces(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] }, functions: { 'ai-extract': extractFn(true) } });
    await page.goto(`${base}/admin/make-from/?from=story`);
  };
  const CASES = [
    ['학습노트 만들기 안내', 'note', '[data-look-thin]', (page) =>
      look(page, lookRow(91, { category: '학습노트 및 우수일기', template: 'study_note' }, { lesson: undefined, activities: undefined, strength: '[가짜] 개념을 색으로 나눠 정리' }))],
    ['수업 살펴보기 자료 적음 안내', 'thin', '[data-look-thin]', (page) => look(page, lookRow(92, {}, { activities: [] }))],
    ['수업 살펴보기 이름 물음 알림', 'ask-first', '[data-ai-ask-first]', async (page) => {
      await look(page, lookRow(93));
      await page.locator('[data-look-make] [data-field="memo"]').fill('담임 엄사온이 수업을 안내합니다.');
      await make(page);
      await page.locator('[data-ai-ask="input"]').waitFor();
      await make(page);
    }],
    ['수업 살펴보기 [참고] 안내', 'concept', '[data-look-concept]', async (page) => {
      await look(page, lookRow(94));
      await make(page);
    }],
    ['수업 살펴보기 짧은 글 안내', 'short', '[data-look-short]', async (page) => {
      const answer = { first: questions(), answers: draft({ short: true, short_message: '[가짜] 자료가 적어 짧게', concept: null }) };
      await look(page, lookRow(95, {}, { activities: [] }), (b) => answer[b.step]);
      await make(page);
      await page.locator('[data-look-skipall]').click();
    }],
    ['센터 이모저모 적어 둔 글 옮기기', 'carry', '[data-ai-carry]', async (page) => {
      await look(page, lookRow(96, { category: '센터 이모저모', template: null }, { lesson: undefined, subject: undefined, grade: undefined, activities: undefined }));
      await page.locator('[data-look-make] [data-field="memo"]').fill('[가짜] 얼음을 만져 보았습니다.');
      await page.locator('[data-action="ai-direct"]').click();
    }],
    ['일반 공지 그림 읽기 실패', 'text-pic', '[data-text-pics-error]', async (page) => {
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn(true) } });
      await fakeFaces(page);
      await page.route(/\/_astro\/text-pic-call\.[\w-]+\.js$/, (r) => r.abort());
      await openText(page, base, 'general_notice');
      await asText(page, [await poster(1)]);
      await page.locator('[data-text-pics-read]').click();
    }],
    ['소식지 미리보기 공휴일 안내', 'nl-preview', '[data-nl-preview-unset]', async (page) => {
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await month(page).selectOption('2027-05');
      await page.getByRole('button', { name: '다음', exact: true }).click();
    }],
    ['자료로 만들기 되묻기', 'mf-before', '[data-mf-before]', async (page) => {
      await mf(page);
      await openBeforeBox(page, '[가짜] 중1 수학', '[가짜] 중1 심화반');
    }],
    ['자료로 만들기 PDF 쪽 고르기', 'mf-pdf', '[data-mf-stage] > [data-pdf-pick]', async (page) => {
      await mf(page);
      const jpg = { bytes: new Uint8Array(await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer()), width: 640, height: 480 };
      await page.locator('[data-mf-level="new"]').waitFor();
      await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 스캔.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithPics([{ line: '', jpg }])) });
      await page.waitForFunction(() => !document.querySelector('[data-mf-picking]') && document.querySelector('[data-mf-chosen]'));
      await page.locator('[data-mf-read]').click();
    }],
    ['상담 신청 메모가 바뀐 안내', 'memo', '[data-memo-changed]', async (page) => {
      const t = fixTables();
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      await page.goto(`${base}/admin/inquiries/`);
      const card = page.locator('.adm-list .adm-card', { hasText: '가짜학생' }).first();
      await card.click();
      await page.locator('dialog[open] textarea').fill('[가짜] 내일 다시 전화');
      // 저장하지 않고 창을 닫은 사이 다른 관리자가 서버 메모를 바꿈
      t.inquiries.find((r) => r.student_name === '가짜학생').admin_memo = '[가짜] 다른 관리자가 통화함';
      await page.reload();
      await card.click();
    }],
  ];
  for (const width of [360, 1280]) {
    for (const [name, file, box, open] of CASES) {
      await scenario(`상자1228 ${width}px ${name}: 설명 글 바로 아래 안내 상자 위 간격이 다른 안내 상자와 같은 ${GAP}px`, async () => {
        const page = await newPage(width);
        await open(page);
        const el = page.locator(box).first();
        await el.waitFor({ timeout: 60_000 });
        const got = await el.evaluate((b) => {
          const seen = (e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height > 0;
          let up = null;
          for (let n = b; n && !up; n = n.parentElement) {
            up = n.previousElementSibling;
            while (up && !seen(up)) up = up.previousElementSibling;
          }
          while (up.tagName !== 'P' && up.lastElementChild && seen(up.lastElementChild)) up = up.lastElementChild;
          return { gap: Math.round(b.getBoundingClientRect().top - up.getBoundingClientRect().bottom), help: Boolean(up.closest('.adm-help, [data-ai-passed]')), up: up.outerHTML.slice(0, 80) };
        });
        console.log(`  상자 ${width} ${name}: ${got.gap}px`);
        if (SHOTS) {
          await el.evaluate((b) => b.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: path.join(SHOTS, `box-${file}-${width}.png`) });
        }
        assert.ok(got.help, `상자 바로 위가 설명 글이 아님: ${got.up}`);
        assert.equal(got.gap, GAP, `설명 글과 안내 상자 사이 ${got.gap}px`);
        await checkScreen(page, `상자 ${name} ${width}`, width);
      });
    }
  }

  // 포스터 크기 · 무늬가 있는 그림(작거나 단색이면 글자가 없다고 보고 보내지 않는다)
  const strip = Buffer.from({ length: 1131 * 240 * 3 }, (_, i) => (i * 2654435761) >>> 24);
  const pic = await sharp({ create: { width: 1131, height: 1600, channels: 3, background: '#1d3b6a' } })
    .composite([{ input: strip, raw: { width: 1131, height: 240, channels: 3 }, left: 0, top: 800 }])
    .png()
    .toBuffer();
  const doc = Buffer.from(docxWithPics([MEMO], [{ file: 'image1.png', bytes: pic }]));
  const jpg = { bytes: new Uint8Array(await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer()), width: 640, height: 480 };
  // 둘째 쪽을 빼고 보낸다 — ③ 에 "빼고 읽은 쪽" 안내 줄이 남는다
  const twoPages = Buffer.from(pdfWithPics([{ line: '', jpg }, { line: '', jpg }]));
  for (const width of [360, 1280]) {
    for (const [name, file, over, unread, pairs] of CHECK_CASES) {
      await scenario(`상자1228 ${width}px ③ 확인 ${name}: 이어진 상자마다 위 간격 ${GAP}px`, async () => {
        const page = await newPage(width);
        await fakeFaces(page);
        await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] }, functions: { 'ai-extract': checkFn(over) } });
        await page.goto(`${base}/admin/make-from/`);
        await page.locator('[data-mf-level="new"]').waitFor();
        if (unread) {
          await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 새 반.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: doc });
          await page.locator('[data-mf-chosen="docx"]').waitFor();
        } else if (over.pdf) {
          await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 안내.pdf', mimeType: 'application/pdf', buffer: twoPages });
          await page.locator('[data-mf-chosen="pdf"]').waitFor();
        } else await page.locator('[data-mf-memo]').fill(MEMO);
        await page.locator('[data-mf-read]').click();
        const kind = page.locator('[data-mf-stage="kind"]');
        await page.locator('[data-mf-before], [data-pdf-pick], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
        if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
        if (unread || over.pdf) await confirmPdf(page, over.pdf ? { drop: [2] } : {});
        await kind.waitFor({ timeout: 60_000 });
        // 사진 글로 보인 자료는 개강반으로 바꿔 만든다(③ 에 사진 글 안내가 남는다). 다른 종류(설명회 · 일반 공지)도 여기서 고른다
        if (over.gate || over.kind) {
          await page.locator('[data-mf-other] > summary').click();
          await page.locator(`[data-mf-kind="${over.kind ?? 'class_open'}"]`).click();
        } else await page.locator('[data-mf-keep]').click();
        const scope = page.locator('[data-mf-stage="check"]');
        await scope.waitFor();
        assert.equal(await page.locator('[data-mf-pics-unread]').count(), unread ? 1 : 0, '못 읽은 그림 안내 줄');
        const got = await scope.evaluate((el, boxes) => {
          const nameOf = (e) => boxes.find(([, sel]) => e.matches(sel))?.[0] ?? (e.matches('p.adm-help') ? '설명 글' : e.matches('.adm-section') ? '만든 글' : e.outerHTML.slice(0, 60));
          return [...el.children].flatMap((b) => {
            if (!boxes.some(([, sel]) => b.matches(sel))) return [];
            const up = b.previousElementSibling;
            return [{ pair: `${nameOf(up)} → ${nameOf(b)}`, gap: Math.round(b.getBoundingClientRect().top - up.getBoundingClientRect().bottom) }];
          });
        }, CHECK_BOXES);
        console.log(`  ③ ${width} ${name}: ${got.map((x) => `${x.pair} ${x.gap}px`).join(' · ')}`);
        if (SHOTS) {
          await scope.locator(':scope > .adm-help').first().evaluate((b) => window.scrollTo(0, b.getBoundingClientRect().top + window.scrollY - 80));
          await page.screenshot({ path: path.join(SHOTS, `check-${file}-${width}.png`) });
        }
        assert.deepEqual(got.map((x) => x.pair), pairs, '상자 차례');
        assert.deepEqual(got, pairs.map((pair) => ({ pair, gap: pair === '넣지 않은 것 → 비워 둔 곳' ? 12 : GAP })), '③ 확인의 상자 · 안내 줄 사이');
        if (over.pdf) {
          assert.match(await page.locator('[data-mf-pdf-left]').textContent(), /2쪽/, '뺀 쪽 안내 줄');
          // 안내 줄이 둘이면(그림 · PDF) 그 사이는 8px — 같은 줄을 하나 더 넣어 잰다
          const two = await page.locator('[data-mf-pdf-left]').evaluate((p) => {
            const more = p.cloneNode(true);
            p.after(more);
            const gap = more.getBoundingClientRect().top - p.getBoundingClientRect().bottom;
            more.remove();
            return Math.round(gap);
          });
          assert.equal(two, 8, '이어진 안내 줄 사이');
        }
        await checkScreen(page, `③ 확인 ${name} ${width}`, width);
      });
    }
  }
}
