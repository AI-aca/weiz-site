/**
 * 관리자 화면끼리 같은 요소 단언(same-rules.mjs)의 자가 시험 — 브라우저 없이 지어낸 값으로 통과 · 실패를 본다.
 * 실행: node --test scripts/admin-audit/same-rules.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkErrors, checkSame, emptyProblem } from './same-rules.mjs';

const BTN = { h: 52, w: 100, fs: 15, fw: '400', radius: 0, bg: 'rgb(255, 255, 255)', color: 'rgb(14, 34, 64)', border: '1px solid rgb(135, 148, 167)', padX: 16, underline: false, pressed: null, disabled: false };
const item = (kind, variant, text, v, where = 'main', cls = 'adm-btn') => ({ kind, variant, text, where, cls, rect: { x: 0, y: 0, w: 10, h: 10 }, v });
const page = (key, items, extra = {}) => ({ key, role: 'manager', width: 360, ok: true, errors: [], items, small: [], scrollW: 360, rings: [{ kind: 'btn', text: 'a', ring: 'outline 2px gold off 2' }], ...extra });
const run = (pages) => checkSame({ pages: Object.fromEntries(pages.map((p, i) => [`${p.key}-${i}`, p])) });

test('같은 모양이면 통과', () => {
  const r = run([page('a', [item('btn', 'secondary', '열어 보기', BTN)]), page('b', [item('btn', 'secondary', '열어 보기', BTN)])]);
  assert.deepEqual(r.fails, []);
  assert.ok(r.checks > 0);
});

test('같은 글자 단추가 한 화면만 작은 단추면 실패([열어 보기] 44px)', () => {
  const r = run([
    page('notices', [item('btn', 'secondary', '열어 보기', BTN)]),
    page('review', [item('btn', 'small', '열어 보기', { ...BTN, h: 44, fs: 14, padX: 12 }, 'main', 'adm-btn adm-btn--small')]),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('같은 글자 단추 [열어 보기]')), r.fails.join('\n'));
});

test('보조 단추 높이가 한 곳만 다르면 실패, 아래 고정 줄 좌우 여백 8px 은 의도된 차이', () => {
  const tall = run([page('a', [item('btn', 'secondary', '센터 변경', { ...BTN, h: 81 })]), page('b', [item('btn', 'secondary', '저장', BTN)])]);
  assert.ok(tall.fails.some((f) => f.startsWith('보조 단추 360')), tall.fails.join('\n'));
  const bar = run([page('a', [item('btn', 'secondary', '미리보기', { ...BTN, padX: 8 }, 'main › 아래 고정 줄')]), page('b', [item('btn', 'secondary', '저장', BTN)])]);
  assert.deepEqual(bar.fails, []);
  const narrow = run([page('a', [item('btn', 'secondary', '여러 줄 붙여넣기', { ...BTN, padX: 8 })]), page('b', [item('btn', 'secondary', '저장', BTN)])]);
  assert.ok(narrow.fails.some((f) => f.startsWith('단추 좌우 여백(secondary)')), narrow.fails.join('\n'));
});

test('창 제목이 구역 제목과 다르면 실패', () => {
  const h2 = { fs: 19, fw: '600', lh: 1.45, ff: 'WEIZ Display', color: 'ink' };
  const r = run([page('a', [item('heading', 'h2(adm-h2)', '이번 주', h2)]), page('b', [item('heading', 'dialog-title', '예약', { ...h2, fs: 18, fw: '500' })])]);
  assert.ok(r.fails.some((f) => f.startsWith('구역 제목(.adm-h2) · 창 제목')), r.fails.join('\n'));
});

test('도움말이 칸 위 · 머리말이 작은 도움말 · 카드 단추 줄이 들어가 있으면 실패', () => {
  const field = { h: 52, fs: 16, border: 'b', radius: 0, padX: 12, bg: 'w', labelAt: 'above', labelFs: 16, labelFw: '500', labelGap: 6, help: [{ cls: 'adm-help', fs: 13, color: 'm', at: 'above', text: '도움말' }], label: '메모' };
  const r = run([
    page('make-from', [item('field', 'textarea', '', field), item('intro', 'adm-help', '설명회·간담회는 글 만들기에서', { fs: 13, color: 'm' }), item('actions', 'adm-card adm-post-card', '수정', { left: 76, fill: 0.7 })]),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('도움말 자리')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('머리말 글자')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('카드 단추 줄 자리')), r.fails.join('\n'));
});

test('포커스 테두리가 두 가지 · 44px 미만 · 가로 스크롤이면 실패', () => {
  const r = run([
    page('a', [], { rings: [{ kind: 'btn', text: '파일', ring: 'outline 2px ink off 2' }], small: [{ text: 'x', w: 30, h: 30 }], scrollW: 400 }),
    page('b', []),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('포커스 테두리')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('44px 미만')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('가로 스크롤')), r.fails.join('\n'));
});

test('켜고 끄는 단추(aria-pressed) · [전화 걸기] · 목록 줄 [공개]는 의도된 차이', () => {
  const r = run([
    page('review-post', [item('btn', 'small', '휴대폰 폭', { ...BTN, h: 44, fs: 14, fw: '500', pressed: 'true', bg: 'ink' }, 'main', 'adm-btn adm-btn--small'), item('btn', 'small', '로그아웃', { ...BTN, h: 44, fs: 14 }, 'main', 'adm-btn adm-btn--small')]),
    page('call-detail', [item('btn', 'primary', '전화 걸기 010', { ...BTN, fs: 17 }), item('btn', 'primary', '저장', BTN)]),
    page('results', [item('btn', 'secondary', '공개', BTN)]),
    page('notice-new', [item('btn', 'primary', '공개', BTN)]),
  ]);
  assert.deepEqual(r.fails, []);
});

test('접힌 칸 여는 글 굵기가 한 곳만 다르면 실패', () => {
  const S = { ...BTN, h: 44, fs: 16, fw: '500', bg: 'none', border: 'none', padX: 0 };
  const r = run([page('login', [item('btn', 'summary', '비밀번호를 잊었습니다', { ...S, fw: '400' }, 'main › details', '')]), page('write', [item('btn', 'summary', '더 넣기', S, 'main › adm-fold', '')])]);
  assert.ok(r.fails.some((f) => f.startsWith('접힌 칸 여는 글')), r.fails.join('\n'));
});

// ── 총괄 결정(재작업 1) ──

test('D1 카드 꼬리표가 제목 아래 · D2 예약 상태 색이 다르면 실패', () => {
  const r = run([
    page('inquiries', [item('cardOrder', 'adm-card', '가짜학생', { badgesFirst: false }), item('status', 'card', '새 예약', { value: 'new', tone: 'base' })]),
    page('detail', [item('status', 'dialog', '예약확정', { value: 'booked', tone: 'adm-badge--on' }), item('cardOrder', 'adm-card', 'x', { badgesFirst: true })]),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('카드 차례(D1)') && f.includes('inquiries')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('예약 상태 꼬리표(D2)') && f.includes('new')), r.fails.join('\n'));
  assert.equal(r.fails.filter((f) => f.includes('detail')).length, 0, r.fails.join('\n'));
});

test('D3 이름표 글자 안 (선택) · 정하지 않은 표시 글자면 실패, 표시 없는 칸도 실패(재작업 2)', () => {
  const F = { h: 52, fs: 16, border: 'b', radius: 0, padX: 12, bg: 'w', labelAt: 'above', labelFs: 16, labelFw: '500', help: [], labelIn: 'field' };
  const r = run([
    page('write', [
      item('field', 'text', '', { ...F, label: '요약(선택)', mark: null, inline: true }),
      item('field', 'text', '', { ...F, label: '설명 선택', mark: '선택', inline: false }),
      item('field', 'text', '', { ...F, label: '제목 (필수)', mark: '(필수)', inline: false }),
      item('field', 'text', '', { ...F, label: '분류', mark: null, inline: false, own: '분류' }),
    ]),
  ]);
  // 요약(선택): 글자 안 표시 + 표시 없음, 설명 선택: 정하지 않은 글자, 분류: 표시 없음
  assert.equal(r.fails.filter((f) => f.startsWith('필수 · 선택 표시(D3)')).length, 4, r.fails.join('\n'));
});

test('D4 단추와 거르기가 한 줄 · 거르기가 단추 줄 위면 실패', () => {
  const r = run([
    page('notices', [item('listOrder', 'page', '', { seq: 'mixed count list' })]),
    page('events', [item('listOrder', 'page', '', { seq: 'filter new count list' })]),
    page('inbox', [item('listOrder', 'page', '', { seq: 'new filter filter count list' })]),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('목록 화면 차례(D4)') && f.includes('notices')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('목록 화면 차례(D4)') && f.includes('events')), r.fails.join('\n'));
  assert.equal(r.fails.filter((f) => !f.startsWith('목록 화면 머리말') && f.includes('inbox')).length, 0, r.fails.join('\n'));
});

test('D7 카드 안 고르는 칸 이름표가 거르기 글자면 실패', () => {
  const F = { h: 52, fs: 16, border: 'b', radius: 0, padX: 12, bg: 'w', labelAt: 'above', help: [], mark: null, inline: false };
  const r = run([page('accounts', [item('field', 'select', '', { ...F, labelFs: 14, labelFw: '400', labelIn: 'card' }), item('field', 'email', '', { ...F, labelFs: 16, labelFw: '500', labelIn: 'field' })])]);
  assert.ok(r.fails.some((f) => f.startsWith('입력 칸 · 카드 안 고르는 칸 이름표(D7)')), r.fails.join('\n'));
});

test('D8 빈 목록 문구: 두 가지 꼴 · 조사 맞춤', () => {
  assert.equal(emptyProblem('아직 예약이 없습니다.'), null);
  assert.equal(emptyProblem('조건에 맞는 공지사항 글이 없습니다.'), null);
  assert.equal(emptyProblem('아직 관리자가 없습니다.'), null);
  assert.equal(emptyProblem('아직 이번 주 일정이 없습니다.'), null);
  // 재작업 2 예외(INTENDED.emptyText)는 검사에서 통과
  const ok = run([page('review', [item('notice', 'adm-notice', '확인을 기다리는 글이 없습니다.', { fs: 16 }, 'main', 'adm-notice adm-notice--empty')])]);
  assert.equal(ok.fails.filter((f) => f.startsWith('빈 목록 문구(D8)')).length, 0, ok.fails.join('\n'));
  assert.match(emptyProblem('등록된 관리자가 없습니다.'), /두 가지 꼴/);
  assert.match(emptyProblem('아직 관리자이 없습니다.'), /조사/);
  assert.match(emptyProblem('고른 조건에 맞는 줄이 없습니다.'), /두 가지 꼴/);
  const r = run([page('accounts', [item('notice', 'adm-notice', '등록된 관리자가 없습니다.', { fs: 16 }, 'main', 'adm-notice adm-notice--empty')])]);
  assert.ok(r.fails.some((f) => f.startsWith('빈 목록 문구(D8)')), r.fails.join('\n'));
});

test('D2 예약 화면에 상태 꼬리표가 없거나 D4 새로 만들기 단추 이름이 다르면 실패', () => {
  const r = run([
    page('inquiries', [item('listOrder', 'page', '', { seq: 'filter count list', newTexts: [] })]),
    page('events', [item('listOrder', 'page', '', { seq: 'new count list', newTexts: ['새 설명회·간담회'] })]),
    page('notices', [item('listOrder', 'page', '', { seq: 'new filter count list', newTexts: ['새 공지사항 쓰기'] })]),
    page('results', [item('listOrder', 'page', '', { seq: 'new filter count list', newTexts: ['새 합격 실적 한 줄 넣기'] })]),
  ]);
  assert.ok(r.fails.some((f) => f.startsWith('예약 상태 꼬리표(D2)') && f.includes('inquiries')), r.fails.join('\n'));
  assert.ok(r.fails.some((f) => f.startsWith('새로 만들기 단추 이름(D4)') && f.includes('새 설명회·간담회]')), r.fails.join('\n'));
  assert.equal(r.fails.filter((f) => !f.startsWith('목록 화면 머리말') && (f.includes('notices') || f.includes('results'))).length, 0, r.fails.join('\n'));
});

test('재작업 2: 목록 머리말 · 빈 목록 건수 줄 · D2 여섯 상태(묶음 SX 불참 포함) · D3 표시 빠짐', () => {
  const list = item('listOrder', 'page', '', { seq: 'filter count list', newTexts: [] });
  const intro = item('intro', 'adm-intro', '머리말', { fs: 16, color: 'c' }, 'main', 'adm-intro');
  const empty = item('notice', 'adm-notice', '아직 공지사항 글이 없습니다.', { fs: 16 }, 'main', 'adm-notice adm-notice--empty');
  const zero = item('notice', 'adm-count', '0건', { fs: 14 }, 'main', 'adm-count');
  const st = (value, at) => item('status', at, '', { value, tone: { new: 'adm-badge--wait', booked: 'adm-badge--on', canceled: 'adm-badge--draft' }[value] ?? 'base' });
  const F = { h: 52, fs: 16, border: 'b', radius: 0, padX: 12, bg: 'w', labelAt: 'above', help: [], inline: false, labelFs: 16, labelFw: '500', labelIn: 'field' };
  const r = run([
    page('notices', [list, empty, zero]),
    page('inquiries', [list, st('new', 'card'), st('done', 'card')]),
    page('inquiry-detail', [st('new', 'dialog')]),
    page('center', [item('field', 'text', '', { ...F, mark: null, own: '주소' }), item('field', 'text', '', { ...F, mark: '(선택)', own: '전화' }), item('field', 'select', '', { ...F, mark: null, own: '상태', labelIn: 'filter' })]),
  ]);
  const has = (s, w) => r.fails.some((f) => f.startsWith(s) && (!w || f.includes(w)));
  assert.ok(has('목록 화면 머리말(D4)', 'notices'), r.fails.join('\n'));
  assert.ok(!has('목록 화면 머리말(D4)', 'inquiries'), '예약함은 INTENDED.noIntro');
  assert.ok(has('빈 목록 건수 줄', '"0건"'), r.fails.join('\n'));
  assert.ok(has('예약 상태 꼬리표(D2) 360: 목록 카드', 'contacted · booked · no_show · canceled'), r.fails.join('\n'));
  assert.ok(has('예약 상태 꼬리표(D2) 360: 상세 창'), r.fails.join('\n'));
  assert.ok(has('필수 · 선택 표시(D3)', '[주소]'), r.fails.join('\n'));
  assert.ok(!has('필수 · 선택 표시(D3)', '[전화]') && !has('필수 · 선택 표시(D3)', '[상태]'), r.fails.join('\n'));
  const fine = run([page('notices', [list, intro, item('notice', 'adm-count', '', { fs: 14 }, 'main', 'adm-count')])]);
  assert.equal(fine.fails.filter((f) => f.startsWith('목록 화면 머리말') || f.startsWith('빈 목록 건수 줄')).length, 0, fine.fails.join('\n'));
});

// ── 오류 장면(2026-12-15 총괄 결정 — 관리자 입력 화면 오류 통일) ──
const OK_FIELD = { label: '제목', err: '제목을 적으세요.', gap: 6, errFs: 16, errBorder: true, inView: true, errInView: true };
const errPage = (error, errs) => ({ key: 'e', role: 'manager', width: 360, ok: true, error, errs: { invalid: [], focus: { onFirst: null, what: 'body' }, boxes: [], toasts: [], vh: 640, ...errs } });
const errRun = (p) => checkErrors({ pages: { e: p } });

test('오류 장면: 칸 바로 아래 16px 오류 글 · 첫 칸 초점 · 화면 안이면 통과', () => {
  const r = errRun(errPage('field', { invalid: [OK_FIELD, { ...OK_FIELD, label: '분류', inView: false, errInView: false }], focus: { onFirst: true, what: 'input 제목' } }));
  assert.deepEqual(r.fails, []);
  assert.ok(r.checks >= 4);
  const server = errRun(errPage('server', { boxes: [{ text: '권한이 없습니다.', inView: true }] }));
  assert.deepEqual(server.fails, []);
});

test('E1 오류 칸에 칸 아래 글이 없거나 멀거나 14px 이면 실패', () => {
  const none = errRun(errPage('field', { invalid: [{ ...OK_FIELD, err: null, gap: null }], focus: { onFirst: true, what: 'input' } }));
  assert.ok(none.fails.some((f) => f.startsWith('칸 아래 오류 글(E1)') && f.includes('없음')), none.fails.join('\n'));
  const far = errRun(errPage('field', { invalid: [{ ...OK_FIELD, gap: 400 }], focus: { onFirst: true, what: 'input' } }));
  assert.ok(far.fails.some((f) => f.includes('바로 아래가 아님')), far.fails.join('\n'));
  const small = errRun(errPage('field', { invalid: [{ ...OK_FIELD, errFs: 14 }], focus: { onFirst: true, what: 'input' } }));
  assert.ok(small.fails.some((f) => f.includes('글자 14px')), small.fails.join('\n'));
  const noInvalid = errRun(errPage('field', {}));
  assert.ok(noInvalid.fails.some((f) => f.startsWith('오류 칸(E1)')), noInvalid.fails.join('\n'));
});

test('E2 초점이 단추에 남거나 첫 오류 글이 화면 밖(고정 줄에 가림)이면 실패', () => {
  const focus = errRun(errPage('field', { invalid: [OK_FIELD], focus: { onFirst: false, what: 'button 저장' } }));
  assert.ok(focus.fails.some((f) => f.startsWith('첫 오류 칸 초점(E2)')), focus.fails.join('\n'));
  const hidden = errRun(errPage('field', { invalid: [{ ...OK_FIELD, errInView: false }], focus: { onFirst: true, what: 'input' } }));
  assert.ok(hidden.fails.some((f) => f.startsWith('첫 오류 칸 보임(E2)') && f.includes('오류 글')), hidden.fails.join('\n'));
});

test('E3 서버 거절이 화면 밖 상자 · 알림 띠로만이면 실패, checkSame 에도 들어간다', () => {
  const toastOnly = errPage('server', { toasts: [{ text: '권한이 없습니다.', tone: 'error' }] });
  const r = errRun(toastOnly);
  assert.ok(r.fails.some((f) => f.startsWith('서버 거절 글(E3)') && f.includes('알림 띠')), r.fails.join('\n'));
  const whole = checkSame({ pages: { e: { ...toastOnly, items: [], small: [], scrollW: 360, rings: [], errors: [] } } });
  assert.ok(whole.fails.some((f) => f.startsWith('서버 거절 글(E3)')), whole.fails.join('\n'));
});

test('E4 오류 상자 · 칸 글 · 알림 띠에 영어 원문이 있으면 실패, https://… 한 낱말은 통과', () => {
  const en = errRun(errPage('server', { boxes: [{ text: '비밀번호를 바꾸지 못했습니다: Password is known to be weak', inView: true }] }));
  assert.ok(en.fails.some((f) => f.startsWith('영어 원문(E4)')), en.fails.join('\n'));
  const toast = errRun(errPage('server', { boxes: [{ text: '저장하지 못했습니다.', inView: true }], toasts: [{ text: 'unknown action', tone: 'error' }] }));
  assert.ok(toast.fails.some((f) => f.startsWith('영어 원문(E4)')), toast.fails.join('\n'));
  const url = errRun(errPage('field', { invalid: [{ ...OK_FIELD, err: '주소를 확인하세요. 인터넷 주소(https://…)만 넣을 수 있습니다.' }], focus: { onFirst: true, what: 'input' } }));
  assert.deepEqual(url.fails, []);
});

test('E5 묶음 상자 글이 칸 오류 글과 똑같으면 실패, 여러 오류 묶음은 통과', () => {
  const same = errRun(errPage('field', { invalid: [OK_FIELD], fieldTexts: [OK_FIELD.err], boxes: [{ text: OK_FIELD.err, inView: true }], focus: { onFirst: true, what: 'input' } }));
  assert.ok(same.fails.some((f) => f.startsWith('같은 글 두 번(E5)')), same.fails.join('\n'));
  const two = { ...OK_FIELD, label: '분류', err: '분류를 고르세요.' };
  const many = errRun(errPage('field', { invalid: [OK_FIELD, two], fieldTexts: [OK_FIELD.err, two.err], boxes: [{ text: `${OK_FIELD.err} ${two.err}`, inView: true }], focus: { onFirst: true, what: 'input' } }));
  assert.deepEqual(many.fails, []);
  const status = errRun(errPage('field', { invalid: [OK_FIELD], fieldTexts: [OK_FIELD.err], statuses: [OK_FIELD.err], focus: { onFirst: true, what: 'input' } }));
  assert.ok(status.fails.some((f) => f.startsWith('같은 글 두 번(E5)')), status.fails.join('\n'));
});

test('E4 한글 없는 영어 한 낱말도 실패 · E7 글 한 번 장면에 칸 글이 여럿이면 실패 · 함께 가리키는 칸은 E1 간격을 보지 않음', () => {
  const one = errRun(errPage('server', { boxes: [{ text: 'Forbidden', inView: true }] }));
  assert.ok(one.fails.some((f) => f.startsWith('영어 원문(E4)')), one.fails.join('\n'));
  const ok = errRun(errPage('server', { boxes: [{ text: '저장할 수 없습니다.', inView: true }] }));
  assert.deepEqual(ok.fails, []);
  const H = '머리 줄의 칸을 모두 채우세요.';
  const cells = [{ ...OK_FIELD, err: H }, { ...OK_FIELD, err: H, gap: 300, shared: true }];
  const many = errRun({ ...errPage('field', { invalid: cells, fieldTexts: [H, H], focus: { onFirst: true, what: 'input' } }), oneMessage: true });
  assert.ok(many.fails.some((f) => f.startsWith('칸 글 한 번(E7)')), many.fails.join('\n'));
  const single = errRun({ ...errPage('field', { invalid: cells, fieldTexts: [H], focus: { onFirst: true, what: 'input' } }), oneMessage: true });
  assert.deepEqual(single.fails, []);
  const hidden = errRun({ ...errPage('field', { invalid: [{ ...cells[0], errCovered: 12 }, cells[1]], fieldTexts: [H], focus: { onFirst: true, what: 'input' } }), oneMessage: true });
  assert.ok(hidden.fails.some((f) => f.includes('고정 줄과 겹침 12px')), hidden.fails.join('\n'));
  const wide = (rowTops) => errRun({ ...errPage('field', { invalid: cells, fieldTexts: [H], focus: { onFirst: true, what: 'input' }, rowTops }), oneMessage: true, width: 1280 });
  assert.ok(wide([[388, 472, 472]]).fails.some((f) => f.startsWith('줄 칸 높이(E9)')), 'E9 어긋남');
  assert.deepEqual(wide([[388, 389, 388], [600, 600, 600]]).fails, []);
  assert.deepEqual(errRun({ ...errPage('field', { invalid: cells, fieldTexts: [H], focus: { onFirst: true, what: 'input' }, rowTops: [[100, 200]] }), oneMessage: true, width: 360 }).fails, [], '360 은 한 줄 한 칸');
  const want = '지금 쓰는 비밀번호와 다른 비밀번호를 정하세요.';
  const generic = errRun({ ...errPage('server', { boxes: [{ text: '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.', inView: true }] }), expect: want });
  assert.ok(generic.fails.some((f) => f.startsWith('기대 글(E8)')), generic.fails.join('\n'));
  const under = errRun({ ...errPage('server', { boxes: [{ text: want, inView: true }], fieldTexts: [want] }), expect: want });
  assert.deepEqual(under.fails.filter((f) => f.startsWith('기대 글')), []);
});

test('E6 고친 뒤 장면: 고친 칸 글이 상자에 남으면 실패, 상자가 없거나 다른 글만 남으면 통과', () => {
  const fixed = (boxes) => errRun({ ...errPage('fixed', { boxes }), gone: '제목' });
  assert.ok(fixed([{ text: '필수 칸을 채우세요: 제목, 일시', inView: true }]).fails.some((f) => f.startsWith('고친 칸 글 남음(E6)')));
  assert.deepEqual(fixed([{ text: '필수 칸을 채우세요: 일시', inView: true }]).fails, []);
  assert.deepEqual(fixed([]).fails, []);
});

test('D4 새로 만들기 단추: 합격 실적 · 입시정보도 "새 ○○ …" 꼴 — 옛 이름(한 줄 넣기 · AI 로 쓰기)은 실패(관리자 점검 F11)', () => {
  const r = run([
    page('results', [item('listOrder', 'page', '', { seq: 'new filter count list', newTexts: ['한 줄 넣기'] })]),
    page('admission', [item('listOrder', 'page', '', { seq: 'new filter count list', newTexts: ['AI 로 쓰기'] })]),
    page('notices', [item('listOrder', 'page', '', { seq: 'new filter count list', newTexts: ['새 입시정보 AI 로 쓰기', '새 합격 실적 여러 줄 붙여넣기'] })]),
  ]);
  const d4 = r.fails.filter((f) => f.startsWith('새로 만들기 단추 이름(D4)'));
  assert.ok(d4.some((f) => f.includes('[한 줄 넣기]')), r.fails.join('\n'));
  assert.ok(d4.some((f) => f.includes('[AI 로 쓰기]')), r.fails.join('\n'));
  assert.ok(!d4.some((f) => f.includes('[새 입시정보 AI 로 쓰기]')), r.fails.join('\n'));
});

test('거르기 줄 자리 · 고르는 칸 첫 줄 · 건수 줄은 어느 화면이나 같다(PR 385 채점 감점 1)', () => {
  const row = (variant, left, right) => item('filterRow', variant, '', { left, right });
  const F = { h: 52, fs: 16, border: 'b', radius: 0, padX: 12, bg: 'w', labelAt: 'above', labelFs: 16, labelFw: '500', labelGap: 6, help: [], label: '센터', mark: '필수', inline: false };
  const pick = (labelIn, first) => item('field', 'select', '', { ...F, labelIn, first });
  const count = (text) => item('notice', 'adm-count', text, {});
  const only = (r) => r.fails.filter((f) => /^(거르기 줄 자리|고르는 칸 첫 줄|건수 줄)/.test(f));
  const bad = only(run([page('inquiries', [row('chips', 524, 0), pick('field', '센터 고르기'), pick('field', '선택')]), page('review', [row('box', 0, 524), pick('filter', '전체 센터')]), page('results', [count('19건 · 공개 17 · 숨김 2건')])]));
  assert.equal(bad.length, 6, bad.join('\n'));
  assert.deepEqual(only(run([page('inquiries', [row('chips', 0, 0), pick('field', '센터를 고르세요'), { ...pick('field', '없음'), v: { ...pick('field', '없음').v, label: '학년 (선택)' } }]), page('review', [row('box', 0, 0), pick('filter', '전체')]), page('results', [count('19건 · 공개 17건 · 숨김 2건'), count('최근 7일 · 총 35건 (30건 표시)'), count('2명'), count('2건 · 기준일 2026. 12. 01. · 마지막으로 고친 때 2026')])])), []);
});

test('D4 찾기 칸은 거르기 상자 안 맨 앞, 대기 꼬리표는 한 가지 색, 목록이 둘인 화면만 차례에서 뺀다(관리자 화면 맞대 보기 1225)', () => {
  const order = (seq, findAt) => item('listOrder', 'page', '', { seq, newTexts: [], findAt });
  const badge = (variant) => item('badge', variant, '승인 대기', { h: 24 });
  const bad = run([page('results', [order('new filter count list', 'outside')]), page('notices', [order('new filter count list', 'later')]), page('accounts', [badge('base')])]);
  assert.equal(bad.fails.filter((f) => f.startsWith('찾기 칸 자리(D4)')).length, 2, bad.fails.join('\n'));
  assert.equal(bad.fails.filter((f) => f.startsWith('대기 꼬리표')).length, 1, bad.fails.join('\n'));
  const two = 'count list filter count list';
  const ok = run([page('results', [order('new filter count list', 'first')]), page('review-edit-list', [order(two, null)]), page('accounts', [badge('adm-badge--wait')])]);
  assert.deepEqual(ok.fails.filter((f) => /^(찾기 칸 자리|대기 꼬리표|목록 화면 차례)/.test(f)), []);
  assert.ok(run([page('notices', [order(two, null)])]).fails.some((f) => f.startsWith('목록 화면 차례(D4)')));
});
