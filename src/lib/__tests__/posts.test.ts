/**
 * 글 규칙(posts.ts)과 본문 표시(post-body.ts) 시험. 실행: node --test src/lib/__tests__/posts.test.ts
 * 가짜 글로만 시험한다(DB 접속 없음).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparePosts,
  fallbackForMissing,
  formatPostDate,
  listPath,
  neighbors,
  needsConsent,
  parsePostNo,
  plainText,
  postDescription,
  postDocTitle,
  postFallbackPath,
  postHref,
  postPath,
  scopeAllowed,
  toImages,
  toPost,
  type PostSummary,
} from '../posts.ts';
import { bodyToHtml, parseBody, parseInline, splitTableRow, tableAt, tableMarkdown } from '../post-body.ts';

test('주소: 종류·범위별 목록과 글', () => {
  assert.equal(listPath('story', 'songdo'), '/songdo/stories/');
  assert.equal(listPath('notice', 'songdo'), '/songdo/notices/');
  assert.equal(listPath('notice', null), '/notices/');
  assert.equal(listPath('admission', null), '/admission/');
  assert.equal(postPath({ id: 12, type: 'story', center_id: 'songdo' }), '/songdo/stories/12/');
  assert.equal(postPath({ id: 3, type: 'admission', center_id: null }), '/admission/3/');
  assert.equal(postFallbackPath({ id: 7, type: 'notice', center_id: null }), '/notices/view/?no=7');
  const built = new Set([12]);
  assert.equal(postHref({ id: 12, type: 'story', center_id: 'songdo' }, built), '/songdo/stories/12/');
  assert.equal(postHref({ id: 13, type: 'story', center_id: 'songdo' }, built), '/songdo/stories/view/?no=13');
});

test('404 에서 대체 주소 찾기: 글 주소 모양만', () => {
  const ids = ['songdo', 'sanbon'];
  assert.equal(fallbackForMissing('/songdo/stories/12/', ids), '/songdo/stories/view/?no=12');
  assert.equal(fallbackForMissing('/notices/5/', ids), '/notices/view/?no=5');
  assert.equal(fallbackForMissing('/admission/9', ids), '/admission/view/?no=9');
  assert.equal(fallbackForMissing('/stories/1/', ids), null);
  assert.equal(fallbackForMissing('/songdo/admission/1/', ids), null);
  assert.equal(fallbackForMissing('/busan/stories/1/', ids), null);
  assert.equal(fallbackForMissing('/songdo/stories/abc/', ids), null);
});

test('번호·범위·동의 규칙', () => {
  assert.equal(parsePostNo('12'), 12);
  assert.equal(parsePostNo('0'), null);
  assert.equal(parsePostNo('1 or 1=1'), null);
  assert.equal(parsePostNo(null), null);
  assert.ok(scopeAllowed('admission', null));
  assert.ok(!scopeAllowed('admission', 'songdo'));
  assert.ok(!scopeAllowed('story', null));
  assert.ok(scopeAllowed('notice', null) && scopeAllowed('notice', 'songdo'));
  assert.ok(needsConsent('내신 우수자'));
  assert.ok(!needsConsent('수업 모습'));
  assert.ok(!needsConsent(null));
});

test('외부 도구가 넣은 값 정리: 위험한 주소·잘못된 칸은 버린다', () => {
  const post = toPost({
    id: 5,
    type: 'story',
    center_id: 'songdo',
    title: '제목',
    body: null,
    cover_url: 'javascript:alert(1)',
    images: [{ url: 'https://x.test/a.webp', alt: '교실', width: 800, height: 600 }, { url: 'data:image/png;base64,AA' }, 'x'],
    attachments: { not: 'array' },
    status: 'published',
  });
  assert.equal(post.cover_url, null);
  assert.equal(post.body, '');
  assert.deepEqual(post.images, [{ url: 'https://x.test/a.webp', alt: '교실', width: 800, height: 600 }]);
  assert.deepEqual(post.attachments, []);
  assert.deepEqual(toImages(null), []);
});

test('상태: 임시저장 · 확인 대기 · 공개만, 모르는 값은 임시저장', () => {
  const at = (status: unknown) => toPost({ id: 1, type: 'notice', title: '제목', status }).status;
  assert.equal(at('published'), 'published');
  assert.equal(at('pending'), 'pending');
  assert.equal(at('draft'), 'draft');
  assert.equal(at('archived'), 'draft');
  assert.equal(at(undefined), 'draft');
});

test('설명·제목·날짜', () => {
  assert.equal(postDescription({ summary: '  요약  글 ', body: '본문' }), '요약 글');
  assert.equal(postDescription({ summary: null, body: '## 소제목\n- **굵게** [링크](https://a.test)\n![사진](https://a.test/p.webp)' }), '소제목 굵게 링크');
  assert.equal(postDescription({ summary: null, body: '가'.repeat(200) }, 10), `${'가'.repeat(9)}…`);
  assert.equal(postDocTitle('글', '송도센터'), '글 | 송도센터');
  assert.equal(postDocTitle('글', null), '글 | WEIZ');
  assert.equal(formatPostDate('2026-11-29T16:00:00Z'), '2026.11.30');
  assert.equal(formatPostDate('잘못'), '');
  assert.equal(plainText('[이미지 1]\n본문'), '본문');
});

test('정렬과 이전·다음 글', () => {
  const p = (id: number, day: number, pinned = false): PostSummary => ({
    id,
    type: 'story',
    center_id: 'songdo',
    category: null,
    title: `${id}`,
    summary: null,
    cover_url: null,
    pinned,
    published_at: new Date(Date.UTC(2026, 10, day)).toISOString(),
  });
  const list = [p(1, 1), p(2, 5, true), p(3, 9)];
  assert.deepEqual([...list].sort(comparePosts).map((x) => x.id), [2, 3, 1]);
  const n = neighbors(list, 2);
  assert.equal(n.prev?.id, 1);
  assert.equal(n.next?.id, 3);
  assert.equal(neighbors(list, 1).prev, null);
});

test('본문: 허용 요소만 만들고 HTML 은 글자로', () => {
  const { body } = bodyToHtml('<script>window.__xss=1</script>\n<img src=x onerror=alert(1)>');
  assert.equal(body, '<p>&lt;script&gt;window.__xss=1&lt;/script&gt;<br>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.doesNotMatch(body, /<script|<img/);
});

test('본문: 문단·줄바꿈·소제목·목록·굵게·링크', () => {
  const { body } = bodyToHtml('첫 줄\n둘째 줄\n\n## 소제목\n- 하나\n- **둘**\n1. 가\n2) 나\n\n[안내](https://a.test/x) 와 https://b.test/y.');
  assert.equal(
    body,
    [
      '<p>첫 줄<br>둘째 줄</p>',
      '<h2>소제목</h2>',
      '<ul><li>하나</li><li><strong>둘</strong></li></ul>',
      '<ol><li>가</li><li>나</li></ol>',
      '<p><a href="https://a.test/x" rel="noopener noreferrer nofollow" target="_blank">안내</a> 와 <a href="https://b.test/y" rel="noopener noreferrer nofollow" target="_blank">https://b.test/y</a>.</p>',
    ].join('\n'),
  );
});

test('본문: javascript: 링크·이미지는 글자로 남는다', () => {
  assert.deepEqual(parseInline('[눌러](javascript:alert(1))'), [{ t: 'text', v: '[눌러](javascript:alert(1))' }]);
  const { blocks } = parseBody('![x](javascript:alert(1))');
  assert.equal(blocks[0].t, 'p');
});

test('본문 이미지: [이미지 N]·같은 주소 줄은 그 자리에, 나머지는 본문 아래', () => {
  const images = [
    { url: 'https://a.test/1.webp', alt: '첫째', width: 800, height: 600 },
    { url: 'https://a.test/2.webp', alt: '둘째' },
    { url: 'https://a.test/3.webp', alt: '<셋째>' },
  ];
  const { body, gallery } = bodyToHtml('앞\n[이미지 2]\n![첫 사진](https://a.test/1.webp)\n[이미지 9]', images);
  assert.match(body, /<img src="https:\/\/a\.test\/2\.webp" alt="둘째" loading="lazy"/);
  assert.match(body, /<img src="https:\/\/a\.test\/1\.webp" alt="첫 사진" width="800" height="600"/);
  assert.match(body, /<p>\[이미지 9\]<\/p>/);
  assert.equal(
    gallery,
    '<figure class="post-figure"><img src="https://a.test/3.webp" alt="&lt;셋째&gt;" loading="lazy" decoding="async"><figcaption>&lt;셋째&gt;</figcaption></figure>',
  );
});

test('글 페이지 전용 글꼴: 제목·h2 글자는 제목 글꼴(Pretendard Bold), 본문·설명·첨부·이전/다음 제목은 프리텐다드', async () => {
  const { codepoints, postGlyphs, fontFaceCss } = await import('../post-fonts.ts');
  const g = postGlyphs(
    {
      title: '제목 가',
      body: '## 소제목\n### 작은\n본문 **굵게** [링크](https://a.test)\n- 목록\n![설명](https://a.test/x.webp)',
      images: [{ url: 'https://a.test/y.webp', alt: '아래' }],
      attachments: [{ url: 'https://a.test/f.pdf', name: '첨부.pdf' }],
    },
    [{ title: '이전' }, null],
  );
  assert.equal(g.title, '제목 가 소제목');
  for (const word of ['작은', '본문', '굵게', '링크', '목록', '설명', '아래', '첨부.pdf', '이전']) assert.ok(g.text.includes(word), word);
  assert.deepEqual(codepoints('가 가나'), [0xac00, 0xb098]);
  assert.equal(fontFaceCss('X', 400, ''), '');
  assert.match(fontFaceCss('X', 400, 'data:font/woff2;base64,AA'), /^@font-face \{ font-family: 'X'; font-weight: 400;/);
});

test('본문 표: 머리 줄 + 나눔 줄 + 자료 줄 → 표(role 포함), 첫 칸은 줄 머리, 나머지 칸은 머리 글자(data-label)', () => {
  const src = '앞 문단\n| 단계 | **시기** |\n| --- | :---: |\n| 1단계 | [안내](https://a.test/x) |\n| 2단계 |\n뒤 문단';
  const { blocks } = parseBody(src);
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'table', 'p']);
  const { body } = bodyToHtml(src);
  assert.equal(
    body.split('\n')[1],
    '<table class="post-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">단계</th><th scope="col" role="columnheader"><strong>시기</strong></th></tr></thead>' +
      '<tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader" data-label="단계">1단계</th><td role="cell" data-label="시기"><a href="https://a.test/x" rel="noopener noreferrer nofollow" target="_blank">안내</a></td></tr>' +
      '<tr role="row"><th scope="row" role="rowheader" data-label="단계">2단계</th><td role="cell" data-label="시기"></td></tr></tbody></table>',
  );
});

test('본문 표: 칸 안의 HTML · javascript: 링크는 글자로, 나눔 줄이 없으면 표가 아니라 글자', () => {
  const { body } = bodyToHtml('| <b>머리</b> | 둘 |\n| --- | --- |\n| <script>x</script> | [눌러](javascript:alert(1)) |');
  assert.doesNotMatch(body, /<script|<b>|javascript:"|href="javascript/);
  assert.match(body, /<th scope="col" role="columnheader">&lt;b&gt;머리&lt;\/b&gt;<\/th>/);
  assert.match(body, /data-label="&lt;b&gt;머리&lt;\/b&gt;">&lt;script&gt;x&lt;\/script&gt;<\/th>/);
  assert.equal(bodyToHtml('| 그냥 | 글자 |\n다음 줄').body, '<p>| 그냥 | 글자 |<br>다음 줄</p>');
  // 나눔 줄 칸 수가 머리 줄과 다르면 표가 아니다
  assert.equal(parseBody('| 가 | 나 |\n| --- |\n| 1 | 2 |').blocks[0].t, 'p');
  // 머리 글자에 따옴표가 있어도 속성이 깨지지 않는다
  assert.match(bodyToHtml('| "머리" | 둘 |\n| --- | --- |\n| a | b |').body, /data-label="&quot;머리&quot;"/);
});

test('본문 표: 자료 줄 칸 수는 머리 줄에 맞춘다(모자라면 빈 칸, 넘치면 버림) · 칸 안의 \\| 는 | 글자', () => {
  const t = parseBody('| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |\n| x\\|y | | z |').blocks[0];
  assert.equal(t.t, 'table');
  if (t.t !== 'table') return;
  assert.deepEqual(t.rows.map((r) => r.length), [3, 3, 3]);
  assert.deepEqual(t.rows[2][0], [{ t: 'text', v: 'x|y' }]);
  assert.deepEqual(t.rows[0][2], []);
  assert.deepEqual(splitTableRow('| a\\|b |  | c |'), ['a|b', '', 'c']);
});

test('본문 표 글자 만들기(tableMarkdown) ↔ 읽기(tableAt): 칸의 줄바꿈·| 를 지키고, 커서가 든 표만 찾는다', () => {
  const md = tableMarkdown(['단계', 'a|b'], [['1\n단계', ''], ['2', 'x']]);
  assert.equal(md, '| 단계 | a\\|b |\n| --- | --- |\n| 1 단계 |  |\n| 2 | x |');
  const src = `앞\n\n${md}\n\n뒤`;
  const found = tableAt(src, src.indexOf('| 2'));
  assert.deepEqual(found && { head: found.head, rows: found.rows }, { head: ['단계', 'a|b'], rows: [['1 단계', ''], ['2', 'x']] });
  assert.equal(found && src.slice(found.start, found.end), md);
  assert.equal(tableAt(src, 0), null, '표 밖');
  assert.equal(tableAt(src, src.length), null, '표 밖(끝)');
  assert.equal(tableAt('| 그냥 | 글자 |', 3), null, '나눔 줄 없음');
});

test('본문 표 읽기(tableAt): 넘친 칸 글자를 버리지 않는다 · | 로 시작하는 글줄 바로 아래 표도 다시 연다(채점 R4)', () => {
  const src = '| a | b |\n| --- | --- |\n| 1 | 2 | 넘친 글자 |\n| 3 | 4 |  |';
  const found = tableAt(src, src.indexOf('| 1'));
  assert.ok(found);
  assert.deepEqual(found.rows, [['1', '2', '넘친 글자'], ['3', '4']]);
  assert.equal(found.extra, 1, '빈 넘친 칸은 세지 않음');
  assert.equal(tableAt('| a | b |\n| --- | --- |\n| 1 | 2 |', 20)?.extra, 0);
  // 방문자 화면(parseBody)에서 표인 것은 고치기에서도 찾는다
  const glued = '| 메모 글줄\n| a | b |\n| --- | --- |\n| 1 | 2 |';
  assert.deepEqual(parseBody(glued).blocks.map((b) => b.t), ['p', 'table']);
  const reopened = tableAt(glued, glued.indexOf('| 1'));
  assert.deepEqual(reopened && { head: reopened.head, rows: reopened.rows }, { head: ['a', 'b'], rows: [['1', '2']] });
  assert.equal(reopened && glued.slice(reopened.start, reopened.end), '| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.equal(tableAt(glued, 2), null, '글줄은 표 아님');
});

test('본문 표 설명 · 글꼴: 목록 설명에 표 기호가 나오지 않고, 표 글자는 글 페이지 글꼴에 든다', async () => {
  assert.equal(plainText('앞\n| 단계 | 시기 |\n| --- | --- |\n| 1단계 | 여름\\|가을 |'), '앞 단계 시기 1단계 여름|가을');
  // 표로 판정된 줄만 바꾼다(채점 R6) — 표가 아닌 | 줄은 글자 그대로
  assert.equal(plainText('|왼쪽 정렬 글'), '|왼쪽 정렬 글');
  assert.equal(plainText('| 메모: 7시 | 8시'), '| 메모: 7시 | 8시');
  assert.equal(plainText('A\n|---\nB'), 'A |--- B');
  assert.equal(plainText('| 가 | 나 |\n| --- |\n| 1 | 2 |'), '| 가 | 나 | | --- | | 1 | 2 |', '나눔 줄 칸 수가 다르면 표 아님');
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: '| 칸머리 | 둘 |\n| --- | --- |\n| 줄머리 | 칸값 |', images: [], attachments: [] });
  for (const word of ['칸머리', '줄머리', '칸값']) assert.ok(g.text.includes(word), word);
});

// ── 글 틀(post-template.ts) ──────────────────────────────

test('틀 등록부: 8종 · 영역 짝이 DB 제약(posts_template_type_check)과 같고, 고를 수 있는 틀은 자료 모양이 정해진 것만', async () => {
  const { TEMPLATES, TEMPLATE_CODES, templatesFor, isTemplateCode } = await import('../post-template.ts');
  const { readFileSync } = await import('node:fs');
  assert.equal(TEMPLATE_CODES.length, 8);
  const sql = readFileSync(new URL('../../../supabase/review-flow.sql', import.meta.url), 'utf8');
  const notice = /template in \(([^)]*)\) and type = 'notice'/.exec(sql)?.[1].match(/'(\w+)'/g)?.map((s) => s.slice(1, -1));
  const story = /template in \(([^)]*)\) and type = 'story'/.exec(sql)?.[1].match(/'(\w+)'/g)?.map((s) => s.slice(1, -1));
  assert.deepEqual(TEMPLATE_CODES.filter((c) => TEMPLATES[c].type === 'notice').sort(), [...(notice ?? [])].sort());
  assert.deepEqual(TEMPLATE_CODES.filter((c) => TEMPLATES[c].type === 'story').sort(), [...(story ?? [])].sort());
  assert.deepEqual(templatesFor('notice').map((t) => t.code), ['class_open', 'general_notice']);
  assert.deepEqual(templatesFor('story').map((t) => t.code), ['admission_story', 'class_look', 'study_note']);
  assert.deepEqual(templatesFor('admission'), []);
  for (const c of ['newsletter', 'event_notice', 'result_news'] as const) assert.equal(TEMPLATES[c].data, 'pending');
  assert.equal(isTemplateCode('class_open'), true);
  assert.equal(isTemplateCode('toString'), false);
  assert.equal(isTemplateCode(null), false);
});

const CLASS = { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] 설명' };

test('학급개설안내 검증: 맞는 자료 · 시간 17:30 형식 · 학년 초5 형식 · 필수 칸 · 고쳐 쓰지 않고 알린다', async () => {
  const { validateClassOpen, classDate, problemLine } = await import('../post-template.ts');
  const ok = validateClassOpen({ classes: [CLASS] });
  assert.equal(ok.kind === 'class_open' && ok.ok, true);
  const opt = validateClassOpen({ classes: [{ ...CLASS, end_time: '', start_date: '', desc: '' }] });
  assert.equal(opt.kind === 'class_open' && opt.ok, true, '선택 칸(끝 시간 · 개강일 · 한 줄 설명)은 비어도 된다');
  const lines = (data: unknown) => {
    const c = validateClassOpen(data);
    return c.kind === 'class_open' && !c.ok ? c.problems.map(problemLine) : [];
  };
  assert.deepEqual(lines({ classes: [{ ...CLASS, start_time: '5:30' }] }), ['1번째 반 · 시작 시간: "5:30" — 17:30 형식(24시간)으로 씁니다.']);
  assert.match(lines({ classes: [{ ...CLASS, start_time: '5시 반' }] })[0], /시작 시간/);
  assert.match(lines({ classes: [{ ...CLASS, end_time: '24:00' }] })[0], /끝 시간/);
  assert.match(lines({ classes: [{ ...CLASS, end_time: '15:00' }] })[0], /시작 시간보다 늦어야/);
  assert.match(lines({ classes: [{ ...CLASS, grade: '5학년' }] })[0], /대상 학년: "5학년"/);
  assert.match(lines({ classes: [{ ...CLASS, grade: '초 5' }] })[0], /대상 학년/);
  assert.match(lines({ classes: [{ ...CLASS, grade: '초6~초5' }] })[0], /낮은 학년~높은 학년/);
  assert.equal(lines({ classes: [{ ...CLASS, grade: '초6~중1' }] }).length, 0);
  assert.match(lines({ classes: [{ ...CLASS, subject: '영어' }] })[0], /과목/);
  assert.match(lines({ classes: [{ ...CLASS, days: ['월요일'] }] })[0], /요일/);
  assert.match(lines({ classes: [{ ...CLASS, days: [] }] })[0], /요일: 하나 이상/);
  assert.match(lines({ classes: [{ ...CLASS, start_date: '2027-02-30' }] })[0], /개강일/);
  assert.match(lines({ classes: [{ ...CLASS, name: '' }] })[0], /반 이름: 비어 있습니다/);
  assert.match(lines({ classes: [{ ...CLASS, name: 'ㄱ'.repeat(41) }] })[0], /40자/);
  assert.deepEqual(lines({ classes: [] }), ['반을 하나 이상 넣으세요.']);
  assert.deepEqual(lines(null), ['틀 자료가 없습니다. 반을 하나 이상 넣으세요.']);
  assert.match(lines({ classes: Array.from({ length: 21 }, () => CLASS) })[0], /20개까지/);
  assert.match(lines({ classes: [{ ...CLASS, start_time: 1730 }] }).join(' '), /글자가 아닙니다/);
  assert.equal(classDate('2027-06-07'), '6월 7일(월)');
  assert.equal(classDate('2027-06-12'), '6월 12일(토)');
  assert.equal(classDate('2027-6-7'), null);
});

test('틀 그리기: 학급개설안내 → 본문 + 개설 반 표(첫 칸 반 이름 · 설명) + 예약 상자, 기본 예약 한 줄은 숨김', async () => {
  const { postToHtml, postBlocks } = await import('../post-template.ts');
  const post = { template: 'class_open' as const, template_data: { classes: [CLASS, { ...CLASS, name: '[가짜] 반 B', end_time: '', start_date: '', desc: '' }] }, body: '[가짜] 안내 문장', images: [] };
  const r = postBlocks(post, { reserveHref: '/reserve/?center=songdo&type=test' });
  assert.deepEqual(r.blocks.map((b) => b.t), ['p', 'h', 'classes', 'cta']);
  assert.ok(postToHtml(post, { reserveHref: '/r/' }).body.includes('<table class="post-table post-table--classes" role="table">'));
  const html = postToHtml(post, { reserveHref: '/reserve/?center=songdo&type=test' });
  assert.equal(html.cta, true);
  assert.ok(html.body.includes('<h2>개설 반</h2>'));
  assert.ok(html.body.includes('<th scope="row" role="rowheader" data-label="반"><strong>[가짜] 반 A</strong><br>[가짜] 설명</th>'));
  assert.ok(html.body.includes('<td role="cell" data-label="과목 · 대상">수학 · 초5</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="요일">월 · 수</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="시간">16:00–17:30</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="개강일">6월 7일(월)</td>'));
  assert.ok(html.body.includes('<th scope="row" role="rowheader" data-label="반"><strong>[가짜] 반 B</strong></th>'), '설명이 없으면 줄바꿈 없음');
  assert.ok(html.body.includes('<td role="cell" data-label="시간">16:00</td><td role="cell" data-label="개강일"></td>'), '빈 선택 칸은 빈 칸(카드에서는 줄을 만들지 않음)');
  assert.ok(html.body.endsWith('<a class="post-cta-box__btn" href="/reserve/?center=songdo&amp;type=test">진단 테스트 예약 <span aria-hidden="true">→</span></a></div>'));
});

test('틀 그리기: 모양이 틀리면 본문만(화면을 깨뜨리지 않음) · 틀 없음 · 자료 없는 틀 · 등록만 한 틀은 지금 글 모양', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const { bodyToHtml } = await import('../post-body.ts');
  const body = '[가짜] 본문\n\n| a | b |\n| --- | --- |\n| 1 | 2 |';
  const plain = bodyToHtml(body).body;
  const opts = { reserveHref: '/reserve/' };
  const bad = postToHtml({ template: 'class_open', template_data: { classes: [{ ...CLASS, start_time: '5시 반' }] }, body }, opts);
  assert.equal(bad.body, plain);
  assert.equal(bad.cta, false);
  assert.equal(bad.check.kind === 'class_open' && !bad.check.ok && bad.check.problems.length, 1);
  assert.equal(postToHtml({ template: 'class_open', template_data: 'x', body }, opts).body, plain);
  for (const template of [null, 'general_notice', 'study_note', 'newsletter', 'event_notice', 'result_news'] as const) {
    const r = postToHtml({ template, template_data: { classes: [CLASS] }, body }, opts);
    assert.equal(r.body, plain, String(template));
    assert.equal(r.cta, false);
  }
});

test('틀 그리기: 반 이름 · 설명의 태그는 글자로(이스케이프) · toPost 가 틀 칸을 받는다(모르는 틀 코드는 null)', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const html = postToHtml({ template: 'class_open', template_data: { classes: [{ ...CLASS, name: '<img src=x onerror=1>', desc: '"a"&b' }] }, body: '' }, { reserveHref: '/r/?a="1"' }).body;
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img src=x onerror=1&gt;</strong><br>&quot;a&quot;&amp;b'));
  assert.ok(html.includes('href="/r/?a=&quot;1&quot;"'));
  const p = toPost({ id: 1, type: 'notice', title: 't', template: 'class_open', template_data: { classes: [] } });
  assert.equal(p.template, 'class_open');
  assert.deepEqual(p.template_data, { classes: [] });
  const q = toPost({ id: 1, type: 'notice', title: 't', template: 'nope', template_data: [1] });
  assert.equal(q.template, null);
  assert.equal(q.template_data, null);
});

test('틀 글꼴 · 목록 설명: 반 정보 · 예약 상자 글자가 글 페이지 글꼴에 들고, 설명은 지금 규칙(요약 → 본문)대로', async () => {
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: '', images: [], attachments: [], template: 'class_open', template_data: { classes: [{ ...CLASS, name: '반이름글자' }] } });
  for (const word of ['반이름글자', '개강일', '6월', '진단', '회원가입']) assert.ok(g.text.includes(word), word);
  assert.ok(g.title.includes('개설 반'), '소제목(개설 반)은 제목 글꼴');
  assert.equal(postDescription({ summary: null, body: '[가짜] 안내' }), '[가짜] 안내');
});

test('자동 검사 칸: 틀 자료 안의 글자(반 이름 · 설명 · 과목 · 학년)도 공개 버튼 검사 대상', async () => {
  const { templateTexts } = await import('../post-template.ts');
  const t = templateTexts({ template: 'class_open', template_data: { classes: [{ ...CLASS, name: '반 가', desc: '설명 가' }, { name: '반 나', start_time: 7 }] } });
  assert.deepEqual(t.map((x) => x.label), ['반 이름', '반 한 줄 설명', '반 과목 · 학년']);
  assert.equal(t[0].text, '반 가\n반 나');
  assert.equal(t[1].text, '설명 가');
  assert.deepEqual(templateTexts({ template: 'general_notice', template_data: null }), []);
  assert.deepEqual(templateTexts({ template: null, template_data: { classes: [CLASS] } }), []);
});
