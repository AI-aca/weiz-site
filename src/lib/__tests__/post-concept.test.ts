/**
 * [참고] 개념 상자(수업 살펴보기 P2, src/lib/post-concept.ts) 시험.
 * 손으로 쓴 글(본문 `## [참고] …` + `### 용어 뜻 · 원리 · 생활 속 예`)과 AI 글(template_data.concept, 서버 함수 ai-write conceptData 모양)이
 * 같은 상자가 되는지, 다른 글 종류(학습노트 · 센터 이모저모 · 공지 · 입시정보)는 본문 그대로인지, 빌드 HTML = 브라우저 DOM 인지.
 * 실행: node --test src/lib/__tests__/post-concept.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONCEPT_OPEN, conceptShown, conceptTexts, validateConcept } from '../post-concept.ts';
import { factsSaveData, postBlocks, postToHtml, renderPost, templateTexts, validateClassLook } from '../post-template.ts';
import { postGlyphs } from '../post-fonts.ts';

const opts = { reserveHref: '/reserve/' };

/** 운영 [샘플] 글 6번과 같은 짜임(글자는 [가짜]) */
const HAND = [
  '[가짜] 도입 문단입니다.',
  '',
  '[가짜] 마무리 문단입니다.',
  '',
  '## [참고] 상태 변화란?',
  '',
  '### 용어 뜻',
  '[가짜] 물질이 모습을 바꾸는 것을 상태 변화라고 합니다.',
  '',
  '### 원리',
  '[가짜] 받은 열이 알갱이 사이의 힘을 끊는 데 쓰입니다.',
  '',
  '### 생활 속 예',
  '- [가짜] 땀이 마르면 시원합니다.',
  '- [가짜] 얼음 음료가 차갑게 유지됩니다.',
].join('\n');

/** 같은 글자를 AI 글 모양으로(선생님이 확인한 것 — 확인 전 AI [참고]는 방문자 화면에 그리지 않는다) */
const AI_CONCEPT = {
  title: '상태 변화란?',
  definition: '[가짜] 물질이 모습을 바꾸는 것을 상태 변화라고 합니다.',
  principle: '[가짜] 받은 열이 알갱이 사이의 힘을 끊는 데 쓰입니다.',
  examples: ['[가짜] 땀이 마르면 시원합니다.', '[가짜] 얼음 음료가 차갑게 유지됩니다.'],
  ai: true,
  checked_by_teacher: true,
};
const AI_BODY = '[가짜] 도입 문단입니다.\n\n[가짜] 마무리 문단입니다.';

const look = (body: string, template_data: unknown = null) =>
  ({ type: 'story' as const, category: '수업 살펴보기', template: 'class_look' as const, template_data: template_data as never, body, images: [] });

const BOX =
  '<section class="post-concept"><h2 class="post-concept__title"><span class="post-concept__tag">참고</span>상태 변화란?</h2>' +
  '<details class="post-concept__more"><summary class="post-concept__toggle">용어 뜻 · 원리 · 생활 속 예</summary><div class="post-concept__body">' +
  '<h3 class="post-concept__h">용어 뜻</h3><p>[가짜] 물질이 모습을 바꾸는 것을 상태 변화라고 합니다.</p>' +
  '<h3 class="post-concept__h">원리</h3><p>[가짜] 받은 열이 알갱이 사이의 힘을 끊는 데 쓰입니다.</p>' +
  '<h3 class="post-concept__h">생활 속 예</h3><ul><li>[가짜] 땀이 마르면 시원합니다.</li><li>[가짜] 얼음 음료가 차갑게 유지됩니다.</li></ul>' +
  '</div></details></section>';

test('손으로 쓴 글: 본문 [참고] 소제목부터 끝까지가 상자 하나(제목 · 칸 이름 · 문단 · 목록), 본문에는 [참고] 글자가 남지 않는다', () => {
  const r = postToHtml(look(HAND), opts);
  assert.equal(r.body, '<p>[가짜] 도입 문단입니다.</p>\n<p>[가짜] 마무리 문단입니다.</p>\n' + BOX);
  assert.equal(CONCEPT_OPEN, false, '기본은 접음(계획서 2-3)');
});

test('AI 글(template_data.concept)과 손으로 쓴 글은 같은 상자 — 같은 글자면 같은 마크업', () => {
  const ai = postToHtml(look(AI_BODY, { lesson: '[가짜] 수업 한 줄', concept: AI_CONCEPT }), opts);
  const hand = postToHtml(look(HAND, { lesson: '[가짜] 수업 한 줄' }), opts);
  assert.equal(ai.body, hand.body);
  assert.ok(ai.body.includes(BOX));
  // 요점 상자 자료가 없어도(운영 글 6번처럼 photo_checks 만) 상자는 그린다
  assert.ok(postToHtml(look(AI_BODY, { photo_checks: [], concept: AI_CONCEPT }), opts).body.endsWith(BOX));
});

test('끝 막이(P5): 확인 전 AI [참고](ai: true · checked_by_teacher 없음)는 방문자 화면에 그리지 않는다 — 손으로 쓴 [참고] · 확인한 AI [참고] · ai 표시 없는 자료는 그린다', () => {
  const unchecked: Record<string, unknown> = { ...AI_CONCEPT };
  delete unchecked.checked_by_teacher;
  const hidden = postToHtml(look(AI_BODY, { lesson: 'x', concept: unchecked }), opts).body;
  assert.ok(!hidden.includes('post-concept'), '확인 전 AI 글');
  assert.ok(!postToHtml(look(AI_BODY, { lesson: 'x', concept: { ...unchecked, checked_by_teacher: false } }), opts).body.includes('post-concept'));
  // 확인 전 AI 글이어도 본문에 손으로 쓴 [참고]는 그대로
  const hand = postToHtml(look(HAND, { lesson: 'x', concept: unchecked }), opts).body;
  assert.ok(hand.includes(BOX) && hand.split('class="post-concept"').length === 2, '손으로 쓴 상자 하나만');
  assert.ok(postToHtml(look(AI_BODY, { lesson: 'x', concept: AI_CONCEPT }), opts).body.includes(BOX), '확인한 AI 글');
  const plain: Record<string, unknown> = { ...unchecked };
  delete plain.ai;
  assert.ok(postToHtml(look(AI_BODY, { lesson: 'x', concept: plain }), opts).body.includes(BOX), 'ai 표시가 없으면 그린다');
  assert.equal(conceptShown({ ai: true }), false);
  assert.equal(conceptShown({ ai: true, checked_by_teacher: true }), true);
  assert.equal(conceptShown({}), true);
});

test('상자 자리: 요점 상자 · 본문 · "수업에서 한 일" 뒤, 예약 상자 앞(본문 아래 사진이 있으면 예약 상자는 글 끝)', () => {
  const data = { lesson: '[가짜] 수업 한 줄', activities: ['[가짜] 한 일'], concept: AI_CONCEPT };
  const kinds = (bs: ReturnType<typeof postBlocks>['blocks']) =>
    bs.map((b) => (b.t === 'facts' ? (b.node.attrs?.class ?? '').split(' ')[0] : b.t === 'h' ? `h${b.level}` : b.t));
  assert.deepEqual(kinds(postBlocks(look(AI_BODY, data), opts).blocks), ['post-facts', 'p', 'p', 'h2', 'list', 'post-concept', 'cta']);
  const withPhoto = postBlocks({ ...look(AI_BODY, data), images: [{ url: 'https://x.test/a.webp', alt: '[가짜] 사진' }] }, opts);
  assert.deepEqual(kinds(withPhoto.blocks), ['post-facts', 'p', 'p', 'h2', 'list', 'post-concept']);
  assert.deepEqual(withPhoto.tail.map((b) => b.t), ['cta']);
});

test('개념 카드: 비교(compare — 부제 · 왼쪽 · 오른쪽 · 결론 띠) · 흐름(flow — 번호 목록) 마크업, 모양이 틀린 카드는 빼고 상자는 그린다', () => {
  const compare = postToHtml(look(AI_BODY, { lesson: 'x', concept: { ...AI_CONCEPT, card: { kind: 'compare', subtitle: '부제', left: { label: '직렬', line: '어두워짐' }, right: { label: '병렬', line: '그대로' }, band: '띠' } } }), opts).body;
  assert.ok(
    compare.includes(
      '</h2><div class="post-concept__card post-concept__card--compare"><p class="post-concept__sub">부제</p><div class="post-concept__pair">' +
        '<div class="post-concept__cell"><p class="post-concept__label">직렬</p><p class="post-concept__line">어두워짐</p></div>' +
        '<div class="post-concept__cell"><p class="post-concept__label">병렬</p><p class="post-concept__line">그대로</p></div></div>' +
        '<p class="post-concept__band">띠</p></div><details',
    ),
    compare,
  );
  const steps = [1, 2, 3].map((i) => ({ label: `칸${i}`, line: `줄${i}` }));
  const flow = postToHtml(look(AI_BODY, { lesson: 'x', concept: { ...AI_CONCEPT, card: { kind: 'flow', steps, band: '띠' } } }), opts).body;
  assert.match(flow, /<ol class="post-concept__steps"><li class="post-concept__cell"><p class="post-concept__label">칸1<\/p><p class="post-concept__line">줄1<\/p><\/li><li/);
  for (const bad of [{ kind: 'compare', left: { label: 'a', line: 'b' } }, { kind: 'flow', steps: steps.slice(0, 1), band: '' }, { kind: 'picture' }, 'x']) {
    const html = postToHtml(look(AI_BODY, { lesson: 'x', concept: { ...AI_CONCEPT, card: bad } }), opts).body;
    assert.ok(html.includes(BOX), `틀린 카드 ${JSON.stringify(bad)} 는 빼고 상자는 그대로`);
  }
});

test('template_data.concept 검사: 제목이 없거나 보일 것이 없으면 상자 없음(요점 상자 · 본문은 그대로), 글자는 이스케이프', () => {
  for (const bad of [null, 'x', [], {}, { title: '' }, { title: '제목만' }, { ...AI_CONCEPT, title: 3 }]) {
    assert.equal(validateConcept(bad), null, JSON.stringify(bad));
    const html = postToHtml(look(AI_BODY, { lesson: '[가짜] 수업 한 줄', concept: bad }), opts).body;
    assert.ok(!html.includes('post-concept'), JSON.stringify(bad));
    assert.match(html, /^<section class="post-facts"/, '요점 상자는 그대로');
  }
  const html = postToHtml(look(AI_BODY, { lesson: 'x', concept: { ...AI_CONCEPT, title: '<b>꺾쇠</b> & "따옴표"' } }), opts).body;
  assert.ok(html.includes('<span class="post-concept__tag">참고</span>&lt;b&gt;꺾쇠&lt;/b&gt; &amp; "따옴표"</h2>'), html);
  // 저장 값: 맞는 concept 는 남기고(정리한 모양), 틀린 concept 는 열쇠째 버린다(요점 상자 자료는 저장)
  assert.deepEqual(factsSaveData('class_look', { lesson: 'x', concept: { ...AI_CONCEPT, extra: 1 } }), {
    lesson: 'x', subject: '', grade: '', activities: [], concept: validateConcept(AI_CONCEPT),
  });
  assert.deepEqual(factsSaveData('class_look', { lesson: 'x', concept: { title: '' } }), { lesson: 'x', subject: '', grade: '', activities: [] });
  assert.equal(validateClassLook({ lesson: 'x' }).data?.concept, undefined);
});

test('공개 전 검사 글자(templateTexts): 수업 살펴보기 concept 칸 글자를 낸다 — 열쇠가 없으면 지금 목록 그대로', () => {
  const card = { kind: 'compare', left: { label: '왼', line: '왼줄' }, right: { label: '오', line: '오줄' }, band: '띠' };
  const texts = templateTexts({ template: 'class_look', template_data: { lesson: 'x', concept: { ...AI_CONCEPT, card } } as never });
  assert.deepEqual(texts.slice(-5), conceptTexts({ ...AI_CONCEPT, card }));
  assert.deepEqual(texts.find((t) => t.label === '개념 카드')?.text, '왼\n왼줄\n오\n오줄\n띠');
  const plain = templateTexts({ template: 'class_look', template_data: { lesson: 'x' } as never });
  assert.ok(!plain.some((t) => t.label === '참고 제목'));
});

test('다른 글 종류는 본문 그대로: 학습노트 · 센터 이모저모 · 틀 없는 글 · 공지 · 입시정보의 `## [참고]` 는 소제목으로 남는다', () => {
  const cases = [
    { type: 'story' as const, category: '학습노트 및 우수일기', template: 'study_note' as const, template_data: { strength: 'x', concept: AI_CONCEPT } },
    { type: 'story' as const, category: '센터 이모저모', template: null, template_data: null },
    { type: 'story' as const, category: '내신분석', template: null, template_data: { concept: AI_CONCEPT } },
    { type: 'notice' as const, category: null, template: 'general_notice' as const, template_data: { kind: '안내', concept: AI_CONCEPT } },
    { type: 'notice' as const, category: null, template: null, template_data: null },
    { type: 'admission' as const, category: null, template: null, template_data: null },
  ];
  for (const c of cases) {
    const html = postToHtml({ ...c, body: HAND, images: [] } as never, opts).body;
    assert.ok(!html.includes('post-concept'), `${c.type} ${c.category}`);
    assert.ok(html.includes('<h2>[참고] 상태 변화란?</h2>') && html.includes('<h3>용어 뜻</h3>'), `${c.type} ${c.category}: ${html}`);
  }
  // 틀 없는 센터 이야기라도 분류가 "수업 살펴보기"면 상자
  assert.ok(postToHtml({ type: 'story', category: '수업 살펴보기', template: null, template_data: null, body: HAND, images: [] }, opts).body.endsWith(BOX));
});

test('손으로 쓴 글 경계: 같은 높이 소제목에서 끝 · 그림 줄에서 끝 · 소제목 없는 문단 · 굵게/링크/줄바꿈 · [참고] 두 번', () => {
  const kinds = (body: string) => postBlocks(look(body), opts).blocks.map((b) => (b.t === 'facts' ? 'box' : b.t));
  assert.deepEqual(kinds('## [참고] 가란?\n문단\n\n## 다음 소제목\n뒤 문단'), ['h', 'p', 'box']);
  assert.deepEqual(kinds('### [참고] 가란?\n문단\n\n## 위 소제목'), ['h', 'box']);
  // 상자 안에 그림 · 표는 넣지 않는다(그 줄부터 본문)
  const withImg = postBlocks({ ...look('## [참고] 가란?\n문단\n\n![설명](https://x.test/a.webp)'), images: [{ url: 'https://x.test/a.webp', alt: '설명' }] }, opts);
  assert.deepEqual(withImg.blocks.map((b) => b.t), ['img', 'facts']);
  const rich = postToHtml(look('## [참고]: 가란?\n**굵게** 와 [링크](https://example.com/a)\n둘째 줄'), opts).body;
  assert.ok(
    rich.includes(
      '<h2 class="post-concept__title"><span class="post-concept__tag">참고</span>가란?</h2><details class="post-concept__more"><summary class="post-concept__toggle">자세히 보기</summary>' +
        '<div class="post-concept__body"><p><strong>굵게</strong> 와 <a href="https://example.com/a" rel="noopener noreferrer nofollow" target="_blank">링크</a><br>둘째 줄</p></div>',
    ),
    rich,
  );
  assert.equal((postToHtml(look('## [참고] 하나\n가\n\n## [참고] 둘\n나'), opts).body.match(/post-concept"/g) ?? []).length, 2);
  // 제목 없이 [참고] 만: 배지만
  assert.match(postToHtml(look('## [참고]\n가'), opts).body, /<span class="post-concept__tag">참고<\/span><\/h2>/);
  // 소제목 안 [참고] 가 아닌 글(문단 "[참고] …")은 그대로
  assert.equal(postToHtml(look('[참고] 문단 글'), opts).body, '<p>[참고] 문단 글</p>');
});

test('두 출력 같은 마크업: postToHtml(빌드) = renderPost(대체 주소 · 미리보기) — 손으로 쓴 글 · 비교 카드 · 흐름 카드 · 줄바꿈 · 링크', () => {
  const card = { kind: 'flow', steps: [1, 2, 3, 4].map((i) => ({ label: `칸${i}`, line: `줄 <${i}>` })), band: '띠 & 끝' };
  const posts = [
    look(HAND),
    look(AI_BODY, { lesson: 'x', activities: ['한 일'], concept: { ...AI_CONCEPT, card: { kind: 'compare', left: { label: 'a', line: 'b' }, right: { label: 'c', line: 'd' }, band: 'e' } } }),
    look('## [참고] 가\n**굵게**\n둘째 줄 [링크](https://example.com/"q")', { photo_checks: [], concept: { ...AI_CONCEPT, card } }),
  ];
  for (const post of posts) {
    const built = postToHtml(post, opts);
    const doc = fakeDoc();
    const body = doc.createElement('div');
    renderPost(body, null, post, opts);
    assert.equal((body as unknown as FakeNode).kids.map(serialize).join('\n'), built.body);
  }
});

test('글꼴 조각 글자(postGlyphs): 상자 제목 · 칸 이름 · 카드 글자가 제목 · 본문 글꼴 모두에 든다(틀 없는 수업 살펴보기 글도)', () => {
  const g = postGlyphs({ title: 't', type: 'story', category: '수업 살펴보기', template: null, template_data: null, body: HAND, images: [], attachments: [] } as never);
  for (const ch of ['참', '고', '뜻', '땀']) assert.ok(g.title.includes(ch) && g.text.includes(ch), ch);
  const ai = postGlyphs({ title: 't', template: 'class_look', template_data: { lesson: 'x', concept: { ...AI_CONCEPT, card: { kind: 'compare', left: { label: '갑', line: '을' }, right: { label: '병', line: '정' }, band: '무' } } }, body: '', images: [], attachments: [] } as never);
  for (const ch of ['갑', '을', '병', '정', '무', '땀']) assert.ok(ai.title.includes(ch) && ai.text.includes(ch), ch);
});

// ── 시험용 작은 DOM(post-bundle.test.ts 와 같은 모양) ──────────
type FakeNode = { tag: string; attrs: [string, string][]; kids: FakeNode[]; text?: string };
function fakeDoc() {
  const mk = (tag: string): FakeNode & Record<string, unknown> => {
    const node: FakeNode & Record<string, unknown> = { tag, attrs: [], kids: [] };
    const set = (k: string, v: string) => {
      const i = node.attrs.findIndex(([x]) => x === k);
      if (i >= 0) node.attrs[i] = [k, v];
      else node.attrs.push([k, v]);
    };
    node.setAttribute = set;
    node.append = (...c: FakeNode[]) => node.kids.push(...c);
    node.replaceChildren = (...c: FakeNode[]) => (node.kids = c);
    Object.defineProperty(node, 'textContent', { set: (v: string) => (node.kids = [{ tag: '#text', attrs: [], kids: [], text: v }]) });
    Object.defineProperty(node, 'className', { set: (v: string) => set('class', v) });
    return node;
  };
  const doc: Record<string, unknown> = { createTextNode: (text: string) => ({ tag: '#text', attrs: [], kids: [], text }) };
  doc.createElement = (tag: string) => Object.assign(mk(tag), { ownerDocument: doc });
  return doc as unknown as Document;
}
const esc = (s: string, attr = false) => s.replace(attr ? /[&<>"']/g : /[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function serialize(n: FakeNode): string {
  if (n.tag === '#text') return esc(n.text ?? '');
  const open = `<${n.tag}${n.attrs.map(([k, v]) => ` ${k}="${esc(v, true)}"`).join('')}>`;
  return n.tag === 'br' ? open : `${open}${n.kids.map(serialize).join('')}</${n.tag}>`;
}
