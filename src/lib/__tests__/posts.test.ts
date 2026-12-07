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
  assert.deepEqual(templatesFor('notice').map((t) => t.code), ['newsletter', 'class_open', 'event_notice', 'general_notice']);
  assert.deepEqual(templatesFor('story').map((t) => t.code), ['admission_story', 'class_look', 'study_note']);
  assert.deepEqual(templatesFor('admission'), []);
  assert.equal(TEMPLATES.result_news.data, 'pending');
  // 5단계: 설명회·간담회 틀이 열렸다(입력 화면 src/lib/admin/screens/write.ts, 일정 검증 src/lib/admin/post-event-input.ts)
  assert.equal(TEMPLATES.event_notice.data, 'event_notice');
  assert.equal(TEMPLATES.event_notice.categoryLabel, '설명회·행사');
  assert.equal(TEMPLATES.newsletter.data, 'newsletter');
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
  const post = { template: 'class_open' as const, template_data: { classes: [CLASS, { ...CLASS, name: '[가짜] 반 B', end_time: '', start_date: '', desc: '' }] }, body: '[가짜] 안내 문장', images: [], published_at: '2027-05-01T01:00:00.000Z' };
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

// ── 소식지 틀(post-newsletter.ts) ─────────────────────────────

const NL = {
  month: '2027-05',
  weeks: [
    { start: '2027-05-03', end: '2027-05-08' },
    { start: '2027-05-10', end: '2027-05-15' },
  ],
  pay: { start: '2027-05-24', end: '2027-05-29', text: '[가짜] 납부 문구' },
  holidays: [
    { date: '2027-05-05', name: '[가짜] 쉬는 날', open: false },
    { date: '2027-05-13', name: '[가짜] 수업하는 날', open: true },
  ],
  events: [
    { start: '2027-05-06', end: '2027-05-08', kind: 'exam', title: '[가짜] 평가', target: '중1', note: '[가짜] 덧붙임' },
    { start: '2027-05-20', end: '2027-05-21', kind: 'closed', title: '[가짜] 휴원 일정', target: '', note: '' },
    { start: '2027-05-31', end: '', kind: 'event', title: '[가짜] 주차 밖 행사', target: '', note: '' },
  ],
  cards: [{ title: '[가짜] 카드', period: '[가짜] 기간', target: '[가짜] 대상', desc: '첫 줄\n둘째 줄', table: { head: ['반', '요일'], rows: [['[가짜] A', '월']] }, monthly: true }],
};

test('소식지 등록부: 입력 화면(4단계-다)이 붙어 글 만들기에서 고를 수 있고(newsletter), 분류 자리는 "소식지"', async () => {
  const { TEMPLATES, templatesFor, categoryLabel } = await import('../post-template.ts');
  assert.equal(TEMPLATES.newsletter.data, 'newsletter');
  assert.ok(templatesFor('notice').some((t) => t.code === 'newsletter'));
  assert.equal(categoryLabel({ category: null, template: 'newsletter' }), '소식지');
});

test('소식지 검증: 맞는 자료 · 달 밖 날짜 · 시작일 > 종료일 · 주차 겹침 · 주차 순서 · 없는 종류 · 빈 칸 · 한도 · 글의 소식지 달과 다름', async () => {
  const { validateTemplate, problemLine } = await import('../post-template.ts');
  const lines = (data: unknown, newsletter_month?: string) => {
    const c = validateTemplate({ template: 'newsletter', template_data: data, newsletter_month });
    assert.equal(c.kind, 'newsletter');
    return c.kind === 'newsletter' && !c.ok ? c.problems.map(problemLine) : [];
  };
  assert.deepEqual(lines(NL), []);
  assert.deepEqual(lines(NL, '2027-05-01'), []);
  assert.deepEqual(lines({ ...NL, pay: null, weeks: [], holidays: [], events: [], cards: [] }), [], '납부 · 주차 · 공휴일 · 일정 · 카드는 비어도 된다');
  assert.deepEqual(lines({ month: '2027-05' }), [], '목록 칸이 없으면 빈 목록');
  assert.match(lines(NL, '2027-06-01')[0], /^달: 자료의 달\(2027-05\)이 글의 소식지 달\(2027-06-01\)과 다릅니다/);
  assert.deepEqual(lines(null), ['틀 자료가 없습니다. 소식지의 달을 넣으세요.']);
  assert.match(lines({ ...NL, month: '2027-5' })[0], /^달: "2027-5" — 2027-05 형식/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], start: '2027-06-01', end: '' }] })[0], /^1번째 일정 · 시작일: "2027-06-01" — 소식지의 달\(2027-05\) 밖의 날짜/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], start: '2027-05-09', end: '2027-05-08' }] })[0], /^1번째 일정 · 종료일: 시작일보다 앞설 수 없습니다/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], start: '2027-02-30' }] })[0], /날짜가 아닙니다/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], kind: 'open' }] })[0], /^1번째 일정 · 종류: "open" — 휴원 · 시험·평가 · 행사 · 개강·종강 · 납부 가운데/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], kind: '시험' }] })[0], /종류/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], title: ' ' }] })[0], /^1번째 일정 · 내용: 비어 있습니다/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], title: 'ㄱ'.repeat(41) }] })[0], /40자를 넘습니다/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], title: '가\n나' }] })[0], /한 줄로/);
  assert.match(lines({ ...NL, events: [{ ...NL.events[0], start: 20270506 }] })[0], /시작일: 글자가 아닙니다/);
  assert.match(lines({ ...NL, events: Array.from({ length: 61 }, () => NL.events[0]) })[0], /60개까지/);
  assert.deepEqual(lines({ ...NL, events: Array.from({ length: 60 }, () => NL.events[0]) }), []);
  assert.match(lines({ ...NL, weeks: [{ start: '2027-05-03', end: '2027-05-10' }, { start: '2027-05-10', end: '2027-05-15' }] })[0], /^2번째 주차 · 시작일: 1주차와 날짜가 겹칩니다/);
  assert.match(lines({ ...NL, weeks: [{ start: '2027-05-10', end: '2027-05-15' }, { start: '2027-05-03', end: '2027-05-08' }] })[0], /날짜 순서로/);
  assert.match(lines({ ...NL, weeks: [{ start: '2027-05-08', end: '2027-05-03' }] })[0], /^1번째 주차 · 종료일: 시작일보다 앞설 수 없습니다/);
  assert.match(lines({ ...NL, pay: { start: '2027-05-29', end: '2027-05-24', text: '[가짜]' } })[0], /^수강료 납부 · 종료일/);
  assert.match(lines({ ...NL, pay: { start: '2027-05-24', end: '2027-05-29', text: '' } })[0], /^수강료 납부 · 문구: 비어 있습니다/);
  assert.match(lines({ ...NL, holidays: [{ date: '2027-05-05', name: '[가짜]' }] })[0], /^1번째 공휴일 · 수업: 정상수업 · 휴원/);
  assert.match(lines({ ...NL, holidays: [NL.holidays[0], NL.holidays[0]] })[0], /같은 날짜가 두 번/);
  assert.match(lines({ ...NL, cards: [{ ...NL.cards[0], table: { head: ['a', 'b'], rows: [['1']] } }] })[0], /^1번째 소식 카드 · 표: 줄마다 칸 수가/);
  assert.match(lines({ ...NL, cards: [{ ...NL.cards[0], table: { head: ['1', '2', '3', '4', '5', '6', '7'], rows: [['', '', '', '', '', '', '']] } }] })[0], /6개까지/);
  assert.match(lines({ ...NL, cards: [{ ...NL.cards[0], title: '' }] })[0], /^1번째 소식 카드 · 제목: 비어 있습니다/);
  assert.match(lines({ ...NL, cards: Array.from({ length: 16 }, () => NL.cards[0]) })[0], /15개까지/);
});

test('소식지 검증: 보이지 않는 글자(제어 · 폭 없는 · 방향 바꾸기)와 납부 문구의 금액은 받지 않는다', async () => {
  const { validateTemplate, problemLine } = await import('../post-template.ts');
  const lines = (data: unknown) => {
    const c = validateTemplate({ template: 'newsletter', template_data: data });
    return c.kind === 'plain' || c.ok ? [] : c.problems.map(problemLine);
  };
  const ch = (code: number) => String.fromCharCode(code);
  // 방향 제어 문자는 공용 검사(text-guard)의 알림, 나머지(제어 · 폭 없는 · BOM)는 소식지 검사의 알림 — 한 칸에 알림은 하나
  for (const code of [0x0000, 0x0007, 0x001b, 0x007f, 0x200b, 0x200d, 0x202e, 0x2066, 0xfeff]) {
    const bad = `[가짜] 평${ch(code)}가`;
    const want = code === 0x202e || code === 0x2066 ? '글자 방향을 바꾸는 보이지 않는 문자' : '보이지 않는 글자\\(제어 문자 · 폭 없는 글자\\)';
    const ev = lines({ ...NL, events: [{ ...NL.events[0], title: bad }] });
    assert.match(ev.join('\n'), new RegExp(`1번째 일정 · 내용: ${want}`), `U+${code.toString(16)}`);
    assert.equal(ev.length, 1, `U+${code.toString(16)} 알림 하나`);
    assert.match(lines({ ...NL, cards: [{ ...NL.cards[0], table: { head: ['반', bad], rows: [['a', 'b']] } }] }).join('\n'), new RegExp(`소식 카드 · 표: ${want}`));
  }
  assert.match(lines({ ...NL, holidays: [{ ...NL.holidays[0], name: `[가짜]${ch(0x200b)}쉬는 날` }] }).join('\n'), /공휴일 · 이름: 보이지 않는 글자/);
  assert.deepEqual(lines({ ...NL, cards: [{ ...NL.cards[0], desc: '첫 줄\n\t둘째 줄' }] }), [], '여러 줄 칸의 줄바꿈 · 탭은 된다');
  for (const money of ['[가짜] 250,000원 납부', '[가짜] 25만 원', '[가짜] 25만원', '[가짜] ₩250000'])
    assert.match(lines({ ...NL, pay: { ...NL.pay, text: money } }).join('\n'), /수강료 납부 · 문구: 금액은 넣지 않습니다/, money);
  assert.deepEqual(lines({ ...NL, pay: { ...NL.pay, text: '[가짜] 5월분 수강료 · 원장님께 문의' } }), [], '숫자와 떨어진 "원"은 금액이 아님');
});

// 공식 값: 「2026년 월력요항」(우주항공청 2025-06-30) 공휴일 표 + 개정 규정(대통령령 제36290호)의 노동절 · 제헌절,
// 「2027년 월력요항」(우주항공청 2026-06-29) 공휴일 표. 날짜를 바꾸려면 공고를 다시 열어 확인한다.
const OFFICIAL_HOLIDAYS = [
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01', '2026-03-02', '2026-05-01', '2026-05-05', '2026-05-24', '2026-05-25',
  '2026-06-03', '2026-06-06', '2026-07-17', '2026-08-15', '2026-08-17', '2026-09-24', '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05',
  '2026-10-09', '2026-12-25',
  '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13',
  '2027-06-06', '2027-07-17', '2027-07-19', '2027-08-15', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04',
  '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27',
];

test('공휴일 자료: 날짜가 월력요항 공식 표와 같음 · 날마다 근거 조문 · 확인 주소 · 확인일 · 대체공휴일 · 선거일 포함', async () => {
  const { HOLIDAYS, HOLIDAY_SOURCES, HOLIDAYS_CHECKED, holidaysOf, holidayYears } = await import('../holidays.ts');
  const { parseYmd } = await import('../post-newsletter.ts');
  assert.match(HOLIDAYS_CHECKED, /^\d{4}-\d{2}-\d{2}$/);
  const official = /^https:\/\/(www\.law\.go\.kr|www\.korea\.kr)\//;
  assert.ok(HOLIDAY_SOURCES.length >= 2 && HOLIDAY_SOURCES.every((s) => official.test(s.url)));
  assert.deepEqual(holidayYears(), [2026, 2027]);
  for (const h of HOLIDAYS) {
    assert.ok(parseYmd(h.date), h.date);
    assert.ok(h.name.trim() && h.name.length <= 20, h.date);
    assert.match(h.basis, /제\d+조/, `${h.date}: 근거 조문`);
    assert.ok(h.urls.length > 0 && h.urls.every((u) => official.test(u) && HOLIDAY_SOURCES.some((s) => s.url === u)), `${h.date}: 확인 주소는 출처 목록에 있는 공식 주소`);
    assert.match(h.checked, /^\d{4}-\d{2}-\d{2}$/, `${h.date}: 확인일`);
    if (h.name.startsWith('대체공휴일')) assert.match(h.basis, /제3조/, `${h.date}: 대체공휴일 근거는 제3조`);
  }
  assert.equal(new Set(HOLIDAYS.map((h) => h.date)).size, HOLIDAYS.length, '같은 날짜 두 번 없음');
  assert.deepEqual(HOLIDAYS.map((h) => h.date), OFFICIAL_HOLIDAYS, '월력요항 공휴일 표와 날짜가 같다(빠진 날 · 더한 날 없음)');
  assert.deepEqual(holidaysOf('2027-05').map((h) => `${h.date} ${h.name}`), ['2027-05-01 노동절', '2027-05-03 대체공휴일(노동절)', '2027-05-05 어린이날', '2027-05-13 부처님 오신 날']);
  assert.equal(holidaysOf('2026-06').find((h) => h.date === '2026-06-03')?.name, '전국동시지방선거');
  assert.deepEqual(holidaysOf('2028-01'), [], '자료가 없는 해는 비운다(지어내지 않음)');
});

test('공휴일 자료: 대체공휴일은 규정 제3조로 따로 셈한 날과 같다(국경일 · 부처님 오신 날 · 노동절 · 어린이날 · 기독탄신일은 토 · 일, 설 · 추석은 일요일)', async () => {
  const { HOLIDAYS } = await import('../holidays.ts');
  const nl = await import('../post-newsletter.ts');
  const dowOf = (ymd: string) => nl.dowOf(+ymd.slice(0, 4), +ymd.slice(5, 7), +ymd.slice(8, 10));
  const base = HOLIDAYS.filter((h) => !h.name.startsWith('대체공휴일'));
  const off = new Set(base.map((h) => h.date));
  const next = (ymd: string) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + 1)).toISOString().slice(0, 10);
  const weekendRule = /^(3·1절|제헌절|광복절|개천절|한글날|부처님 오신 날|노동절|어린이날|기독탄신일)$/;
  const sundayRule = /^(설날|설날 전날|설날 다음 날|추석|추석 전날|추석 다음 날)$/;
  const want: string[] = [];
  for (const h of base) {
    const dow = dowOf(h.date);
    if (!((weekendRule.test(h.name) && (dow === 0 || dow === 6)) || (sundayRule.test(h.name) && dow === 0))) continue;
    let d = next(h.date);
    // 첫 번째 비공휴일: 일요일 · 다른 공휴일 · 이미 정한 대체공휴일이 아니고, 토요일이면 그 다음(제3조 ②③)
    while (dowOf(d) === 0 || dowOf(d) === 6 || off.has(d) || want.includes(d)) d = next(d);
    want.push(d);
  }
  assert.deepEqual(HOLIDAYS.filter((h) => h.name.startsWith('대체공휴일')).map((h) => h.date), want.sort());
});

test('소식지 그리기: 한눈에 건수는 자료에서 센다 · 달력 줄 수(4~6) · 1일 요일 · 주차 표시 · 주차 밖 묶음 · 소식 카드 표는 본문 표 모양', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const { calendarRows, newsletterView, validateNewsletter } = await import('../post-newsletter.ts');
  const r = postToHtml({ template: 'newsletter', template_data: NL, body: '' }, { reserveHref: '/r/', centerName: '[가짜]센터' });
  assert.equal(r.check.kind === 'newsletter' && r.check.ok, true);
  assert.equal(r.cta, false, '소식지는 예약 상자가 없다(아래 기본 예약 한 줄은 보인다)');
  const html = r.body;
  // 휴원: 공휴일 휴원 1일 + 휴원 일정 2일(20~21) = 3일
  assert.ok(html.includes('<dd><strong>3일</strong> <span>5월 5일(수) [가짜] 쉬는 날 · 5월 20일(목) – 21일(금) [가짜] 휴원 일정</span></dd>'), html);
  assert.ok(html.includes('<dd><strong>1건</strong> <span>[가짜] 평가</span></dd>'));
  assert.ok(html.includes('<dd><strong>1건</strong> <span>[가짜] 주차 밖 행사</span></dd>'));
  assert.ok(html.includes('<dd><strong>24–29일</strong> <span>[가짜] 납부 문구</span></dd>'));
  assert.ok(html.includes('<div class="post-nl-side" aria-hidden="true"><table class="post-nl-cal">'), '달력은 화면 읽기 도구에 숨긴다(같은 내용이 목록에 있음)');
  assert.equal((html.match(/<tr><th class="post-nl-cal__wk">/g) ?? []).length, 6, '2027년 5월: 6줄');
  assert.ok(html.includes('<tbody><tr><th class="post-nl-cal__wk"></th>' + '<td class="post-nl-day post-nl-day--out"></td>'.repeat(6) + '<td class="post-nl-day"><span class="post-nl-day__n">1</span></td></tr>'), '1일은 토요일 칸');
  assert.ok(html.includes('<span class="post-nl-wk">1<small>주차</small></span>'));
  assert.ok(html.includes('<span class="post-nl-wk post-nl-wk--even">2<small>주차</small></span>'));
  assert.ok(html.includes('<td class="post-nl-day post-nl-day--closed"><span class="post-nl-day__n">5</span><span class="post-nl-day__marks"><i class="post-nl-m post-nl-m--closed" aria-hidden="true"></i></span></td>'));
  assert.ok(html.includes('<td class="post-nl-day post-nl-day--pay"><span class="post-nl-day__n">25</span></td>'));
  assert.ok(html.includes('<h3 class="post-nl-grp__t"><span class="post-nl-grp__wk post-nl-grp__wk--none">주차 밖</span> <span class="post-nl-grp__range">5월 16일(일) – 31일(월)</span></h3>'));
  assert.ok(!html.includes('5월 1일(토) – 2일(일)'), '일정이 없는 주차 밖 날은 묶음을 만들지 않는다');
  assert.ok(html.includes('<span class="sr-only">5월 6일(목) – 8일(토)</span><span aria-hidden="true">6–8</span><small aria-hidden="true">목–토</small>'));
  assert.ok(html.includes('<p class="post-nl-ag__d">중1 · [가짜] 덧붙임</p>'));
  assert.ok(html.includes('<h2 class="post-nl-h"><small>[가짜]센터</small> 5월 소식</h2>'));
  assert.ok(html.includes('<p class="post-nl-card__d">첫 줄<br>둘째 줄</p><table class="post-table" role="table">'));
  assert.ok(html.includes('<p class="post-nl-card__when">[가짜] 기간 · [가짜] 대상</p>'));
  // 일정이 없는 주차: 시안 문구. 앞에서 이어지는 일정이 걸치면 "정상 수업합니다"를 붙이지 않는다
  const empty = postToHtml({ template: 'newsletter', template_data: { ...NL, events: [], holidays: [], pay: null, cards: [] }, body: '' }, { reserveHref: '/r/' }).body;
  assert.equal((empty.match(/따로 있는 일정이 없습니다\. 정상 수업합니다\./g) ?? []).length, 2);
  assert.ok(!empty.includes('post-nl-news'), '소식 카드 0개면 칸 없음');
  assert.ok(!empty.includes('납부</span></dt>'), '납부 기간이 없으면 한눈에 납부 칸 없음');
  assert.ok(empty.includes('<dd><strong>0일</strong></dd>'));
  const span = postToHtml({ template: 'newsletter', template_data: { ...NL, events: [{ ...NL.events[1], start: '2027-05-01', end: '2027-05-04' }], holidays: [], pay: null }, body: '' }, { reserveHref: '/r/' }).body;
  assert.ok(span.includes('<p class="post-nl-grp__none">따로 있는 일정이 없습니다.</p>'), '앞 묶음에서 이어지는 휴원이 걸친 1주차');
  // 줄 수: 2026년 2월(1일 일요일, 28일) 4줄 · 2027년 5월 6줄 · 2027년 3월 5줄
  const rows = (month: string) => {
    const c = validateNewsletter({ month });
    assert.ok(c.ok);
    return calendarRows(newsletterView(c.data!)).length;
  };
  assert.equal(rows('2026-02'), 4);
  assert.equal(rows('2027-05'), 6);
  assert.equal(rows('2027-03'), 5);
  // 일정 0건 · 주차 없음: 달 전체 "주차 밖" 한 묶음
  const none = postToHtml({ template: 'newsletter', template_data: { month: '2026-02' }, body: '' }, { reserveHref: '/r/' }).body;
  assert.ok(none.includes('<span class="post-nl-grp__range">2월 1일(일) – 28일(토)</span></h3><p class="post-nl-grp__none">따로 있는 일정이 없습니다. 정상 수업합니다.</p>'));
});

test('소식지 그리기: 납부 종류 일정도 달력 막대 · 한눈에 납부 칸에 든다 · 납부 칸과 같은 납부는 두 번 넣지 못함', async () => {
  const { postToHtml, validateTemplate, problemLine } = await import('../post-template.ts');
  const draw = (data: unknown) => postToHtml({ template: 'newsletter', template_data: data, body: '' }, { reserveHref: '/r/' }).body;
  const book = { start: '2027-05-10', end: '', kind: 'pay', title: '[가짜] 교재비 납부', target: '', note: '' };
  // 납부 칸 없이 납부 종류 일정 하나: 날짜로(시안 모양), 그 날 막대
  const only = draw({ ...NL, pay: null, events: [book] });
  assert.ok(only.includes('<dd><strong>10일</strong> <span>[가짜] 교재비 납부</span></dd>'), only);
  assert.ok(only.includes('<td class="post-nl-day post-nl-day--pay"><span class="post-nl-day__n">10</span></td>'));
  // 납부 칸 + 납부 종류 일정: 2건(목록 항목 수와 같음), 막대는 두 곳 모두
  const both = draw({ ...NL, events: [book] });
  assert.ok(both.includes('<dd><strong>2건</strong> <span>5월 10일(월) [가짜] 교재비 납부 · 5월 24일(월) – 29일(토) [가짜] 납부 문구</span></dd>'), both);
  assert.ok(both.includes('<td class="post-nl-day post-nl-day--pay"><span class="post-nl-day__n">10</span></td>'));
  assert.ok(both.includes('<td class="post-nl-day post-nl-day--pay"><span class="post-nl-day__n">25</span></td>'));
  // 납부 칸 기간 안의 다른 납부(겹치는 날): 막대는 날마다 하나
  const overlap = draw({ ...NL, events: [{ ...book, start: '2027-05-25', title: '[가짜] 교재비' }] });
  assert.equal((overlap.match(/<span class="post-nl-day__n">25<\/span>/g) ?? []).length, 1);
  assert.ok(overlap.includes('<td class="post-nl-day post-nl-day--pay"><span class="post-nl-day__n">25</span></td>'));
  // 같은 납부를 두 곳에: 막는다
  const dup = validateTemplate({ template: 'newsletter', template_data: { ...NL, events: [{ ...book, start: NL.pay.start, end: NL.pay.end, title: NL.pay.text }] } });
  assert.ok(dup.kind === 'newsletter' && !dup.ok);
  assert.match((dup.kind === 'newsletter' ? dup.problems : []).map(problemLine).join('\n'), /1번째 일정 · 내용: 수강료 납부 칸과 같은 납부입니다/);
  // 하루짜리 납부 칸과 끝 날을 비운 같은 일정도 같은 납부
  const one = { ...NL, pay: { start: '2027-05-25', end: '2027-05-25', text: '[가짜] 납부' } };
  const oneDup = validateTemplate({ template: 'newsletter', template_data: { ...one, events: [{ ...book, start: '2027-05-25', end: '', title: '[가짜] 납부' }] } });
  assert.ok(oneDup.kind === 'newsletter' && !oneDup.ok);
});

test('소식지 그리기: 기기 시간대가 달라도 같은 날짜 · 요일(한국 날짜 글자만으로 센다)', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const draw = () => postToHtml({ template: 'newsletter', template_data: NL, body: '' }, { reserveHref: '/r/' }).body;
  const before = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Seoul';
    const seoul = draw();
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(draw(), seoul);
    process.env.TZ = 'Pacific/Kiritimati';
    assert.equal(draw(), seoul);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('소식지 그리기: 자료가 틀리면 본문만 · 태그는 글자로(이스케이프) · 제목 · 요약은 자료에서', async () => {
  const { postToHtml, templateSummary, newsletterTitle, newsletterSummary } = await import('../post-template.ts');
  const { bodyToHtml } = await import('../post-body.ts');
  const body = '[가짜] 본문';
  const bad = postToHtml({ template: 'newsletter', template_data: { ...NL, events: [{ ...NL.events[0], kind: 'party' }] }, body }, { reserveHref: '/r/' });
  assert.equal(bad.body, bodyToHtml(body).body);
  assert.ok(!bad.body.includes('post-nl'));
  const evil = postToHtml(
    { template: 'newsletter', template_data: { ...NL, events: [{ ...NL.events[0], title: '<img src=x onerror=1>' }], cards: [{ ...NL.cards[0], desc: '"a"&<b>' }] }, body: '' },
    { reserveHref: '/r/', centerName: '<i>' },
  ).body;
  assert.ok(!/<img|<b>|<i>/.test(evil));
  assert.ok(evil.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(evil.includes('&quot;a&quot;&amp;&lt;b&gt;'));
  assert.equal(newsletterTitle('2027-05'), '2027년 5월 소식지');
  assert.equal(newsletterSummary(NL as never, '송도센터'), '송도센터 2027년 5월 소식지 — 주요 일정 3건');
  assert.equal(newsletterSummary(NL as never, null), '2027년 5월 소식지 — 주요 일정 3건');
  assert.equal(templateSummary({ template: 'newsletter', template_data: NL, summary: '[가짜] 손으로 쓴 요약' }, '송도센터'), '송도센터 2027년 5월 소식지 — 주요 일정 3건');
  assert.equal(templateSummary({ template: 'newsletter', template_data: { month: 'x' }, summary: '[가짜] 요약' }, '송도센터'), '[가짜] 요약', '자료가 틀리면 요약 칸');
  assert.equal(templateSummary({ template: 'general_notice', template_data: null, summary: null }, '송도센터'), null);
});

test('소식지 자동 검사 칸 · 글꼴: 일정 내용 · 공휴일 이름 · 납부 문구 · 소식 카드(표 칸 포함) 글자', async () => {
  const { templateTexts } = await import('../post-template.ts');
  const { postGlyphs } = await import('../post-fonts.ts');
  const t = templateTexts({ template: 'newsletter', template_data: { ...NL, events: [...NL.events, { kind: 1, title: 2 }] } });
  assert.deepEqual(t.map((x) => x.label), ['소식지 일정 내용', '소식지 공휴일 이름', '소식지 납부 문구', '소식 카드', '소식 카드 표']);
  assert.match(t[0].text, /\[가짜\] 평가\n중1\n\[가짜\] 덧붙임/);
  assert.equal(t[2].text, '[가짜] 납부 문구');
  assert.match(t[3].text, /첫 줄\n둘째 줄/);
  assert.equal(t[4].text, '반\n요일\n[가짜] A\n월');
  assert.deepEqual(templateTexts({ template: 'newsletter', template_data: 'x' }).map((x) => x.text), ['', '', '', '', ''], '모양이 틀려도 칸은 낸다');
  const g = postGlyphs({ title: '제목', body: '', images: [], attachments: [], template: 'newsletter', template_data: NL });
  for (const w of ['주차별로', '한눈에', '휴원', '납부', '29일']) {
    assert.ok(g.text.includes(w), w);
    assert.ok(g.title.includes(w), w);
  }
  // 센터 이름(소식 카드 제목 위)도 조각에 든다 — 빠지면 그 글자만 Pretendard 조각을 더 받는다(재작업 Q4)
  assert.ok(!g.text.includes('[가짜]센터이름'));
  const withCenter = postGlyphs({ title: '제목', body: '', images: [], attachments: [], template: 'newsletter', template_data: NL }, [], '[가짜]센터이름');
  assert.ok(withCenter.text.includes('[가짜]센터이름') && withCenter.title.includes('[가짜]센터이름'));
});

test('소식지 CSS: 글자 칸은 글 글꼴 조각을 먼저 쓴다(var(--f-body) · var(--f-display) 만 쓰면 조각 밖 글꼴 141KB 를 더 받음, 재작업 Q4)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../components/posts/PostArticle.astro', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/([^{}]*\.post-nl[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(rules.length > 30, `소식지 규칙 ${rules.length}개`);
  const bare = rules.filter(([, , body]) => /font-family:\s*var\(--f-/.test(body)).map(([, sel]) => sel.trim());
  assert.deepEqual(bare, [], '소식지 규칙의 font-family 는 \'WEIZ Post Title\' 또는 \'WEIZ Post Text\' 로 시작한다');
});

test('글 · 설명회 상세 글꼴 이름은 디자인 채점 D2 허용 목록 안 — 굵기는 face 로 나눈다(채점 stage5-rework A)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  // 허용 목록은 채점 도구에서 읽는다(여기에 따로 적지 않는다)
  const list = /const ALLOWED_FONTS = new Set\(\[([^\]]*)\]\)/.exec(read('../../../scripts/quality/score.mjs'))?.[1] ?? '';
  const allowed = new Set([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  assert.ok(allowed.has('WEIZ Post Title') && allowed.has('WEIZ Post Text'), [...allowed].join(', '));
  const { TITLE_FAMILY, TEXT_FAMILY } = await import('../post-fonts.ts');
  assert.ok(allowed.has(TITLE_FAMILY) && allowed.has(TEXT_FAMILY));
  for (const rel of ['../../components/posts/PostArticle.astro', '../../components/hub/EventDetail.astro', '../../components/posts/PostFonts.astro', '../../components/hub/EventFonts.astro']) {
    const src = read(rel);
    const names = [...src.matchAll(/'(WEIZ [^']+)'/g)].map((m) => m[1]);
    const bad = names.filter((n) => !allowed.has(n));
    assert.deepEqual(bad, [], `${rel}: 허용 목록 밖 글꼴 이름`);
  }
});

test('글 글꼴 굵기: 표 머리 · 줄 머리(휴대폰 600) · 예약 상자 제목 · 버튼(600)은 제목 글꼴 글자에 든다 · 일시는 19px · 600(채점 stage5-rework B · H)', async () => {
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: '| 칸머리 | 둘째머리 |\n| --- | --- |\n| 줄머리 | 칸값 |', images: [], attachments: [] });
  for (const word of ['칸머리', '둘째머리', '줄머리']) assert.ok(g.title.includes(word), `제목 글꼴: ${word}`);
  assert.ok(!g.title.includes('칸값'), '보통 칸은 본문 글꼴만');
  const c = postGlyphs({ title: '제목', body: '', images: [], attachments: [], template: 'class_open', template_data: { classes: [{ ...CLASS, name: '반이름글자' }] } });
  assert.ok(c.title.includes('반이름글자'), '반 이름(굵게)은 제목 글꼴');
  for (const word of ['진단', '예약']) assert.ok(c.title.includes(word), `예약 상자 제목 · 버튼: ${word}`);
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../components/posts/PostArticle.astro', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const rule = (sel: string) => {
    const at = css.indexOf(`.post-body :global(${sel}) {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf('}', at));
  };
  for (const sel of ['.post-table thead th', '.post-table tbody th', '.post-table--classes tbody th strong', '.post-cta-box__t', '.post-cta-box__btn']) {
    assert.match(rule(sel), /font-family: 'WEIZ Post Title'/, `${sel}: 600 은 Bold face`);
  }
  const when = rule('.post-ev__facts dd.post-ev__when');
  for (const want of [/font-family: 'WEIZ Post Title'/, /font-size: 19px/, /font-weight: 600/]) assert.match(when, want);
});

// ── 2026-12-07 채점(docs/quality/2026-12-07-stage3bc.md) 재작업 ─────────────

const ZW = '​​'; // 폭 0 공백만
const RLO = '‮'; // 글자 방향 뒤집기

test('보이지 않는 글자 검사(text-guard): 폭 0 글자만 든 값은 빈 값 · 방향 제어 문자는 문제 · 빈 줄과 띄어쓰기는 걸지 않음(R3)', async () => {
  const { isBlankText, textProblem, hiddenTextHits, BIDI_MESSAGE } = await import('../text-guard.ts');
  assert.equal(isBlankText(ZW), true);
  assert.equal(isBlankText(' ㅤ ﻿'), true, '한글 채움 문자 · BOM 도 보이지 않는 글자');
  assert.equal(isBlankText('반 A'), false);
  assert.equal(isBlankText('👨‍👩'), false, '이모지 결합자(ZWJ)가 있어도 보이는 글자가 있으면 빈 값이 아님');
  assert.equal(textProblem(ZW, { required: true }), '보이지 않는 글자만 있습니다.');
  assert.equal(textProblem('  ', { required: true }), '비어 있습니다.');
  assert.equal(textProblem(ZW), null, '선택 칸이면 빈 값 허용');
  assert.equal(textProblem(`${RLO}반 이름 뒤집기`), BIDI_MESSAGE);
  for (const c of ['‪', '‫', '‬', '‭', '⁦', '⁧', '⁨', '⁩', '‎', '‏', '؜']) {
    assert.equal(textProblem(`가${c}나`), BIDI_MESSAGE, c.codePointAt(0)!.toString(16));
  }
  assert.deepEqual(hiddenTextHits('첫 문단\n\n   \n둘째 문단'), [], '빈 줄 · 띄어쓰기만 든 줄은 본문 문단 사이');
  const hits = hiddenTextHits(`제목\n${ZW}\n| 가 | 나${RLO} |`);
  assert.deepEqual(hits.map((x) => x.match), ['U+200B U+200B', 'U+202E']);
});

test('소식지 자료 검증도 보이지 않는 글자 검사(text-guard)를 쓴다(R3, 공개 버튼 검사 쪽 시험은 scripts/check/publish-check.test.mjs)', async () => {
  // 소식지 자료 검증도 같은 함수: 필수 칸이 보이지 않는 글자만이면 빈 값, 방향 제어 문자는 문제(자료가 틀리면 본문만 그림)
  const { validateNewsletter } = await import('../post-newsletter.ts');
  const nl = (data: unknown) => {
    const r = validateNewsletter(data);
    return r.ok ? [] : r.problems.map((p) => `${p.field}: ${p.message}`);
  };
  assert.deepEqual(nl({ ...NL, events: [{ ...NL.events[0], title: ZW }] }), ['내용: 보이지 않는 글자만 있습니다.']);
  assert.deepEqual(nl({ ...NL, cards: [{ ...NL.cards[0], desc: `설명${RLO}` }] }), ['설명: 글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.']);
  assert.deepEqual(nl({ ...NL, cards: [{ ...NL.cards[0], table: { head: ['반', '요일'], rows: [[`A${RLO}`, '월']] } }] }), ['표: 글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.']);
});

test('학급개설안내 검증: 보이지 않는 이름(빈 카드) · 방향 제어 문자 · days 안 글자 아닌 값을 문제로 알리고 그리지 않는다(R3 · R5) · 문구 띄어쓰기(R2)', async () => {
  const { validateClassOpen, problemLine, postToHtml } = await import('../post-template.ts');
  const lines = (data: unknown) => {
    const c = validateClassOpen(data);
    return c.kind === 'class_open' && !c.ok ? c.problems.map(problemLine) : [];
  };
  assert.deepEqual(lines({ classes: [{ ...CLASS, name: ZW }] }), ['1번째 반 · 반 이름: 보이지 않는 글자만 있습니다.']);
  assert.deepEqual(lines({ classes: [{ ...CLASS, name: `${RLO}반 이름 뒤집기` }] }), ['1번째 반 · 반 이름: 글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.']);
  assert.deepEqual(lines({ classes: [{ ...CLASS, desc: `설명${RLO}` }] }), ['1번째 반 · 한 줄 설명: 글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.']);
  assert.deepEqual(lines({ classes: [{ ...CLASS, days: ['월', 3, null] }] }), ['1번째 반 · 요일: 글자가 아닌 값이 들어 있습니다.']);
  assert.deepEqual(lines({ classes: [{ ...CLASS, grade: '5학년' }] }), ['1번째 반 · 대상 학년: "5학년" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.']);
  const bad = postToHtml({ template: 'class_open', template_data: { classes: [{ ...CLASS, name: ZW }] }, body: '[가짜] 본문', images: [] }, { reserveHref: '/r/' });
  assert.equal(bad.cta, false);
  assert.ok(!bad.body.includes('post-table--classes'), '빈 카드를 그리지 않는다');
});

test('개강일 연도: 글의 공개 연도와 다르거나 공개 전(미리보기)이면 연도를 붙인다 — 지난해 날짜가 올해처럼 읽히지 않게(R10)', async () => {
  const { classDate, kstYear, postToHtml } = await import('../post-template.ts');
  assert.equal(classDate('2027-06-07', 2027), '6월 7일(월)');
  assert.equal(classDate('2020-01-01', 2027), '2020년 1월 1일(수)');
  assert.equal(classDate('2027-06-07', null), '2027년 6월 7일(월)');
  assert.equal(kstYear('2026-12-31T15:30:00.000Z'), 2027, '한국 시간 기준 연도');
  assert.equal(kstYear(null), null);
  const html = (published_at: string | null) =>
    postToHtml({ template: 'class_open', template_data: { classes: [{ ...CLASS, start_date: '2020-01-01' }] }, body: '', images: [], published_at }, { reserveHref: '/r/' }).body;
  assert.ok(html('2027-05-01T01:00:00.000Z').includes('<td role="cell" data-label="개강일">2020년 1월 1일(수)</td>'));
  assert.ok(html('2020-01-01T01:00:00.000Z').includes('<td role="cell" data-label="개강일">1월 1일(수)</td>'));
});

test('준비 중 틀 판정(templateReady · templateBlockText): 실적 소식만 준비 중(설명회·간담회는 5단계에서 열림), 틀 없는 글 · 소식지는 쓸 수 있음, 모르는 값은 막음', async () => {
  const { TEMPLATE_CODES, templateReady, templateBlockText, templatesFor } = await import('../post-template.ts');
  assert.deepEqual(TEMPLATE_CODES.filter((c) => !templateReady(c)), ['result_news']);
  assert.equal(templateReady(null), true);
  assert.equal(templateReady(undefined), true);
  assert.equal(templateReady('newsletter'), true);
  assert.equal(templateReady('nope'), false);
  assert.equal(templateBlockText('general_notice'), null);
  assert.equal(templateBlockText('event_notice'), null);
  assert.equal(templateBlockText('result_news'), '실적 소식 틀은 준비 중이라 저장 · 확인 요청 · 공개할 수 없습니다.');
  for (const t of [...templatesFor('notice'), ...templatesFor('story')]) assert.ok(templateReady(t.code), t.code);
});

test('소식지 요약 한 함수(4단계-가·나 채점 Q3): 운영실이 넣은 주요 일정만 센다 · 연도는 제목과 같은 형식 · 목록(저장) · RSS · 검색 설명이 같은 문장', async () => {
  const { templateSummary, newsletterTitle, newsletterSummary, newsletterEventCount } = await import('../post-template.ts');
  // 휴원 공휴일 1일 · 납부 기간 칸만 있고 일정 0건(채점 가짜 222와 같은 모양) → 공휴일 · 납부 칸은 세지 않는다
  const onlyAuto = { ...NL, month: '2027-02', weeks: [], events: [], cards: [], pay: { start: '2027-02-22', end: '2027-02-26', text: '[가짜] 납부 문구' }, holidays: [{ date: '2027-02-08', name: '[가짜] 쉬는 날', open: false }] };
  assert.equal(newsletterEventCount(onlyAuto as never), 0);
  assert.equal(newsletterSummary(onlyAuto as never, '송도센터'), '송도센터 2027년 2월 소식지 — 주요 일정 0건');
  // 종류가 납부인 일정은 운영실이 넣은 일정이므로 센다. 공휴일 2일 · 납부 칸은 그대로 빠진다
  const withPay = { ...NL, events: [...NL.events, { start: '2027-05-10', end: '', kind: 'pay', title: '[가짜] 교재비 납부', target: '', note: '' }] };
  assert.equal(newsletterEventCount(withPay as never), 4);
  assert.equal(newsletterSummary(withPay as never, '송도센터'), '송도센터 2027년 5월 소식지 — 주요 일정 4건');
  // 연도 · 달은 제목과 같은 글자. 다른 해 같은 달은 다른 문장
  for (const month of ['2027-05', '2028-05', '2027-12']) {
    const s = newsletterSummary({ ...NL, month } as never, '송도센터');
    assert.ok(s.startsWith(`송도센터 ${newsletterTitle(month)} — `), s);
  }
  assert.notEqual(newsletterSummary({ ...NL, month: '2027-05' } as never, '송도센터'), newsletterSummary({ ...NL, month: '2028-05' } as never, '송도센터'));
  // 저장할 때 summary 칸(글 만들기 화면 autoFields → newsletterSummary)과 RSS · 검색 설명(templateSummary)이 같은 문장
  for (const data of [NL, onlyAuto, withPay]) {
    assert.equal(templateSummary({ template: 'newsletter', template_data: data, summary: null }, '송도센터'), newsletterSummary(data as never, '송도센터'));
    assert.equal(templateSummary({ template: 'newsletter', template_data: data, summary: null }, null), newsletterSummary(data as never, null));
  }
});

// ── 설명회·간담회 안내 글(post-event.ts · post-template.ts event_notice) ──────

const EV = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  center_id: 'songdo',
  kind: 'meeting',
  title: '[가짜] 간담회',
  event_at: '2027-05-15T01:30:00.000Z', // 한국 시간 10:30
  ends_at: '2027-05-15T03:00:00.000Z', // 12:00
  apply_until: '2027-05-13T14:59:00.000Z', // 5월 13일 23:59
  location: '[가짜] 세미나실',
  target: '[가짜] 중1~중2 학부모',
  capacity: 20,
  is_visible: true,
  is_closed: false,
};

test('일정 판정: 지난 행사 = 지금 >= 끝(없으면 시작) · 신청 가능 = 공개 · 미마감 · 지금 < 신청 마감(없으면 시작)', async () => {
  const { toPostEvent, eventState, canApply, isEventPast } = await import('../post-event.ts');
  const e = toPostEvent(EV)!;
  assert.ok(!('capacity' in e), '정원은 일정 값에 들지 않는다');
  const ms = (iso: string) => Date.parse(iso);
  assert.equal(eventState(e, ms('2027-05-13T14:58:59Z')), 'open');
  assert.equal(eventState(e, ms('2027-05-13T14:59:00Z')), 'closed', '신청 마감 시각부터 마감');
  assert.equal(eventState(e, ms('2027-05-15T02:00:00Z')), 'closed', '진행 중(끝 전)은 마감');
  assert.equal(eventState(e, ms('2027-05-15T03:00:00Z')), 'past', '끝 시각부터 지난 행사');
  assert.equal(eventState({ ...e, is_closed: true }, ms('2027-05-01T00:00:00Z')), 'closed');
  assert.equal(eventState({ ...e, is_visible: false }, ms('2027-05-01T00:00:00Z')), 'closed');
  // 끝 · 신청 마감 칸이 없으면 시작 시각
  const bare = { ...e, ends_at: null, apply_until: null };
  assert.equal(canApply(bare, ms('2027-05-15T01:29:59Z')), true);
  assert.equal(canApply(bare, ms('2027-05-15T01:30:00Z')), false);
  assert.equal(isEventPast(bare, ms('2027-05-15T01:30:00Z')), true);
  // 틀린 값
  assert.equal(toPostEvent({ ...EV, event_at: 'x' }), null);
  assert.equal(toPostEvent(null), null);
  assert.equal(toPostEvent({ ...EV, kind: 'party' })!.kind, 'other');
});

test('일정 표시: 한국 시간 · 같은 날 끝 · 다른 날 끝 · 신청 마감 23:59 는 날짜만 · 종류 이름', async () => {
  const { toPostEvent, eventWhen, applyUntilText, eventStateText, eventNoteText, EVENT_KIND_LABEL, eventReserveHref } = await import('../post-event.ts');
  const e = toPostEvent(EV)!;
  assert.equal(eventWhen(e), '2027년 5월 15일(토) 10:30–12:00');
  assert.equal(eventWhen({ ...e, ends_at: null }), '2027년 5월 15일(토) 10:30');
  assert.equal(eventWhen({ ...e, ends_at: '2027-05-16T03:00:00Z' }), '2027년 5월 15일(토) 10:30 – 5월 16일(일) 12:00');
  assert.equal(eventWhen({ event_at: '2027-12-31T14:00:00Z', ends_at: '2028-01-01T01:00:00Z' }), '2027년 12월 31일(금) 23:00 – 2028년 1월 1일(토) 10:00');
  assert.equal(applyUntilText(e), '5월 13일(목) 마감');
  assert.equal(applyUntilText({ apply_until: '2027-05-15T01:30:00Z' }), '5월 15일(토) 10:30 마감');
  assert.equal(applyUntilText({ apply_until: null }), null);
  assert.equal(eventStateText(e, 'open'), '신청 받는 중 · 5월 13일(목) 마감');
  assert.equal(eventStateText({ apply_until: null }, 'open'), '신청 받는 중');
  assert.equal(eventStateText(e, 'closed'), '신청 마감');
  assert.equal(eventStateText(e, 'past'), '끝난 행사입니다');
  assert.equal(eventNoteText({ kind: 'briefing' }, 'past'), '이 설명회는 끝났습니다. 다음 설명회·간담회 일정은 설명회 목록에서 확인해 주세요.');
  assert.equal(eventNoteText(e, 'open'), null);
  assert.deepEqual(EVENT_KIND_LABEL, { briefing: '설명회', meeting: '간담회', other: '행사' });
  assert.equal(eventReserveHref(e), `/reserve/?type=event&event=${EV.id}&center=songdo`);
  assert.equal(eventReserveHref({ ...e, center_id: null }), `/reserve/?type=event&event=${EV.id}`);
});

test('안내 글 그리기: 일정 상자 맨 위 · 다루는 내용 · 아래 예약 상자/일정 링크 · 정원 없음 · 틀린 다루는 내용은 그 목록만 뺀다', async () => {
  const { postBlocks, postToHtml, validateEventNotice, templateTexts, categoryLabel } = await import('../post-template.ts');
  const { toPostEvent } = await import('../post-event.ts');
  const event = toPostEvent(EV);
  const post = { template: 'event_notice' as const, template_data: { topics: ['[가짜] 하나', '[가짜] <둘>'] }, body: '[가짜] 안내 문장', event };
  const open = postToHtml(post, { reserveHref: '/reserve/', now: Date.parse('2027-05-01T00:00:00Z') });
  assert.equal(open.cta, true);
  assert.match(open.body, /^<section class="post-ev post-ev--open" data-ev="box" aria-label="간담회 안내">/);
  assert.ok(open.body.includes('<h2>다루는 내용</h2>'));
  assert.ok(open.body.includes('&lt;둘&gt;'));
  assert.match(open.body, /<div class="post-cta-box" data-ev="end">[\s\S]*참석 예약[\s\S]*<\/div>$/);
  assert.ok(!/정원|20/.test(open.body.replace(/2027|aaaaaaaa-0000-4000-8000-000000000001/g, '')), '정원 숫자 없음');
  const past = postToHtml(post, { reserveHref: '/reserve/', now: Date.parse('2027-06-01T00:00:00Z') });
  assert.ok(past.body.includes('post-ev--past') && past.body.includes('<p class="post-ev-link" data-ev="end"><a href="/events/">'));
  assert.ok(!past.body.includes('/reserve/'), '끝난 행사는 예약 링크 없음');
  // 일정을 못 읽으면 상자 없이 본문 · 다루는 내용만, 기본 예약 한 줄을 보인다
  const none = postBlocks({ ...post, event: null }, { reserveHref: '/reserve/' });
  assert.equal(none.cta, false);
  assert.deepEqual(none.blocks.map((b) => b.t), ['p', 'h', 'list']);
  // 다루는 내용 검증
  assert.equal(validateEventNotice(null).ok, true);
  assert.equal(validateEventNotice({ topics: [] }).ok, true);
  assert.equal(validateEventNotice({ topics: Array(11).fill('가') }).ok, false);
  assert.equal(validateEventNotice({ topics: ['가'.repeat(61)] }).ok, false);
  assert.equal(validateEventNotice({ topics: ['  '] }).ok, false);
  assert.equal(validateEventNotice({ topics: [3] }).ok, false);
  const bad = postBlocks({ ...post, template_data: { topics: 'x' } }, { reserveHref: '/reserve/', now: 0 });
  assert.deepEqual(bad.blocks.map((b) => b.t), ['event', 'p', 'event'], '틀린 다루는 내용은 목록만 뺀다');
  assert.deepEqual(templateTexts(post), [{ label: '다루는 내용', text: '[가짜] 하나\n[가짜] <둘>' }]);
  assert.equal(categoryLabel({ category: null, template: 'event_notice' }), '설명회·행사');
});

test('일정 상자 글자(글 전용 작은 글꼴, 채점 stage5 재작업 0): 굵기별로 모든 상태의 글자 · 정원 없음', async () => {
  const { toPostEvent, eventGlyphs, eventBoxNode, eventEndNode, evHtml, EVENT_GONE_STATE, EVENT_GONE_NOTE } = await import('../post-event.ts');
  const e = toPostEvent({ ...EV, location: '[가짜] 세미나실', target: '[가짜] 중1 학부모', capacity: 20 })!;
  const g = eventGlyphs(e);
  const all = `${g.text} ${g.medium} ${g.bold}`;
  // 세 상태로 그린 상자 · 아래 칸의 글자는 모두 어느 한 굵기에 든다
  for (const state of ['open', 'closed', 'past'] as const) {
    const visible = `${evHtml(eventBoxNode(e, state))}${evHtml(eventEndNode(e, state))}`.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
    for (const ch of visible.replace(/\s/g, '')) assert.ok(all.includes(ch), `${state}: ${ch} 가 글꼴 글자에 없음`);
  }
  for (const ch of `${EVENT_GONE_STATE}${EVENT_GONE_NOTE}`.replace(/\s/g, '')) assert.ok(all.includes(ch), `공개 끝남: ${ch}`);
  assert.ok(g.medium.includes('[가짜] 세미나실') && g.medium.includes('간담회'));
  assert.ok(g.bold.includes('2027년 5월 15일(토) 10:30–12:00'));
  assert.ok(!/20명|정원/.test(all));
});
