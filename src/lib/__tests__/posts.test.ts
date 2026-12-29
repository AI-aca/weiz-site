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
  postDocTitle,
  postFallbackPath,
  postHref,
  postPath,
  scopeAllowed,
  toImages,
  toPost,
  type PostSummary,
} from '../posts.ts';
import { plainText, postDescription } from '../post-description.ts';
import { toPostEvent } from '../post-event.ts';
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
  assert.ok(!needsConsent('수업 살펴보기'));
  assert.ok(!needsConsent('학습노트'));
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
  // 작은 판(800px) 주소: 있으면 그대로, 주소 꼴이 아니면 버림(계획서 Kc7Lq2Wx9Tn4Rb8 8-4)
  assert.deepEqual(toImages([{ url: 'https://x.test/a.webp', alt: '', thumb: 'https://x.test/a.w800.webp' }, { url: 'https://x.test/b.webp', thumb: 'javascript:alert(1)' }]), [
    { url: 'https://x.test/a.webp', alt: '', width: undefined, height: undefined, thumb: 'https://x.test/a.w800.webp' },
    { url: 'https://x.test/b.webp', alt: '', width: undefined, height: undefined },
  ]);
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
  assert.equal(postDescription({ summary: null, body: '## 소제목\n**굵게** [링크](https://a.test)\n- 목록 [가짜]\n![사진](https://a.test/p.webp)' }), '소제목 굵게 링크');
  assert.equal(postDescription({ summary: null, body: '가'.repeat(200) }, 10), `${'가'.repeat(9)}…`);
  assert.equal(postDocTitle('글', '송도센터'), '글 | 송도센터 | WEIZMANN', '다른 쪽과 같은 꼬리(점검 M8)');
  assert.equal(postDocTitle('글', null), '글 | WEIZMANN');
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
      '<tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader" data-label="단계" data-short="">1단계</th><td role="cell" data-label="시기"><a href="https://a.test/x" rel="noopener noreferrer nofollow" target="_blank">안내</a></td></tr>' +
      '<tr role="row"><th scope="row" role="rowheader" data-label="단계" data-short="">2단계</th><td role="cell" data-label="시기"></td></tr></tbody></table>',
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
  // 설명에는 문장만: | 가 든 줄은 표로 그려지지 않는 줄(나눔 줄이 없거나 칸 수가 다른 것)까지 모두 뺀다(PR 427 채점 — 그 줄에도 이름이 적힌다)
  assert.equal(plainText('앞\n| 단계 | 시기 |\n| --- | --- |\n| 1단계 | 여름\\|가을 |\n뒤'), '앞 뒤');
  assert.equal(plainText('앞\n|왼쪽 정렬 글'), '앞');
  assert.equal(plainText('A\n|---\nB'), 'A B');
  assert.equal(plainText('| 가 | 나 |\n| --- |\n| 1 | 2 |'), '');
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: '| 칸머리 | 둘 |\n| --- | --- |\n| 줄머리 | 칸값 |', images: [], attachments: [] });
  for (const word of ['칸머리', '줄머리', '칸값']) assert.ok(g.text.includes(word), word);
});

// ── 글 틀(post-template.ts) ──────────────────────────────

test('틀 등록부: 9종 · 영역 짝이 DB 제약(posts_template_type_check)과 같고, 고를 수 있는 틀은 자료 모양이 정해진 것만', async () => {
  const { TEMPLATES, TEMPLATE_CODES, templatesFor, isTemplateCode } = await import('../post-template.ts');
  const { readFileSync } = await import('node:fs');
  assert.equal(TEMPLATE_CODES.length, 9);
  // 지금 운영 DB 제약은 supabase/admission-info.sql 묶음 IA(review-flow.sql 묶음 B 8종 + admission ↔ admission_info)
  const sql = readFileSync(new URL('../../../supabase/admission-info.sql', import.meta.url), 'utf8');
  const codes = (type: string) => new RegExp(`template in \\(([^)]*)\\) and type = '${type}'`).exec(sql)?.[1].match(/'(\w+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
  for (const type of ['notice', 'story', 'admission'] as const) {
    assert.deepEqual(TEMPLATE_CODES.filter((c) => TEMPLATES[c].type === type).sort(), codes(type).sort(), type);
  }
  assert.deepEqual(codes('admission'), ['admission_info']);
  // review-flow.sql 묶음 B 의 8종은 그대로(묶음 IA 는 한 줄만 더한다)
  const before = readFileSync(new URL('../../../supabase/review-flow.sql', import.meta.url), 'utf8');
  const old = (type: string) => new RegExp(`template in \\(([^)]*)\\) and type = '${type}'`).exec(before)?.[1].match(/'(\w+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
  assert.deepEqual([...old('notice'), ...old('story')].sort(), TEMPLATE_CODES.filter((c) => c !== 'admission_info').sort());
  assert.deepEqual(templatesFor('notice').map((t) => t.code), ['newsletter', 'class_open', 'event_notice', 'general_notice']);
  // 8단계: 입시정보 틀은 안 A 로 닫음(TEMPLATE_SWITCHES.admissionStoryOpen) — 센터 이야기에서 고를 수 있는 틀은 수업 살펴보기 · 우수 학습노트
  assert.deepEqual(templatesFor('story').map((t) => t.code), ['class_look', 'study_note']);
  assert.equal(TEMPLATES.admission_story.data, 'closed');
  // 입시정보 AI(입시정보 계획서 1-C): 통합 입시정보 영역의 틀은 admission_info 하나
  assert.deepEqual(templatesFor('admission').map((t) => t.code), ['admission_info']);
  assert.equal(TEMPLATES.result_news.data, 'pending');
  // 5단계: 설명회·간담회 틀이 열렸다(입력 화면 src/lib/admin/screens/write.ts, 일정 검증 src/lib/admin/post-event-input.ts)
  assert.equal(TEMPLATES.event_notice.data, 'event_notice');
  assert.equal(TEMPLATES.event_notice.categoryLabel, '설명회·간담회·행사');
  // 원장님 결정 2026-12-14: 학급 안내 → 개강반(틀 코드 class_open 그대로)
  assert.equal(TEMPLATES.class_open.label, '개강반');
  assert.equal(TEMPLATES.class_open.categoryLabel, '개강반');
  assert.equal(TEMPLATES.newsletter.data, 'newsletter');
  assert.equal(isTemplateCode('class_open'), true);
  assert.equal(isTemplateCode('toString'), false);
  assert.equal(isTemplateCode(null), false);
});

const CLASS = { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] 설명' };

test('학급개설안내 검증: 맞는 자료 · 시간 17:30 형식 · 학년 초5 형식 · 필수 칸 · 고쳐 쓰지 않고 알린다', async () => {
  const { validateClassOpen, classDate, problemLine, MAX_CLASSES } = await import('../post-template.ts');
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
  // 한 줄 칸은 단독 CR(\r)도 줄바꿈(요점 상자 틀과 같은 /[\r\n]/, W1 다듬기)
  assert.deepEqual(lines({ classes: [{ ...CLASS, name: '[가짜] 반\rA' }] }), ['1번째 반 · 반 이름: 줄바꿈 없이 한 줄로 씁니다.']);
  assert.deepEqual(lines({ classes: [{ ...CLASS, desc: '[가짜] 설명\r둘째' }] }), ['1번째 반 · 한 줄 설명: 줄바꿈 없이 한 줄로 씁니다.']);
  const { validateEventNotice } = await import('../post-template.ts');
  assert.equal(validateEventNotice({ topics: ['[가짜] 다룰 내용\r둘째 줄'] }).ok, false, '설명회 다루는 내용도 단독 CR 은 줄바꿈');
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
  // 반 한도 40(계획서 Mf8Qz3Lk6Rt2Wn9 P4): 40개는 통과, 41개는 "40개까지"로 막는다(조용히 자르지 않음)
  assert.equal(MAX_CLASSES, 40);
  assert.deepEqual(lines({ classes: Array.from({ length: 40 }, () => CLASS) }), []);
  assert.match(lines({ classes: Array.from({ length: 41 }, () => CLASS) })[0], /40개까지 넣을 수 있습니다\(지금 41개\)/);
  assert.match(lines({ classes: [{ ...CLASS, start_time: 1730 }] }).join(' '), /글자가 아닙니다/);
  assert.equal(classDate('2027-06-07'), '6월 7일(월)');
  assert.equal(classDate('2027-06-12'), '6월 12일(토)');
  assert.equal(classDate('2027-6-7'), null);
});

test('틀 그리기: 반 40개(한도) 글도 표 하나에 40줄을 그린다 — 41개는 표 없이 본문만(조용히 자르지 않음)', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const many = (n: number) => ({ template: 'class_open' as const, template_data: { classes: Array.from({ length: n }, (_, i) => ({ ...CLASS, name: `[가짜] 반 ${i + 1}` })) }, body: '[가짜] 안내 문장', images: [], published_at: '2027-05-01T01:00:00.000Z' });
  const html = postToHtml(many(40), { reserveHref: '/r/' }).body;
  assert.equal(html.split('<table class="post-table post-table--classes"').length - 1, 1);
  assert.equal((html.match(/<tbody[\s\S]*<\/tbody>/)?.[0].match(/<tr role="row">/g) ?? []).length, 40);
  assert.ok(html.includes('[가짜] 반 40'));
  assert.ok(!postToHtml(many(41), { reserveHref: '/r/' }).body.includes('post-table--classes'));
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
  assert.ok(html.body.includes('<td role="cell" data-label="과목 · 대상" data-short="">수학 · 초5</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="요일">월 · 수</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="시간" data-short="">16:00–17:30</td>'));
  assert.ok(html.body.includes('<td role="cell" data-label="개강일" data-short=""><span class="post-day">6월 7일(월)</span></td>'));
  assert.ok(html.body.includes('<th scope="row" role="rowheader" data-label="반"><strong>[가짜] 반 B</strong></th>'), '설명이 없으면 줄바꿈 없음');
  assert.ok(html.body.includes('<td role="cell" data-label="시간" data-short="">16:00</td><td role="cell" data-label="개강일"></td>'), '빈 선택 칸은 빈 칸(카드에서는 줄을 만들지 않음)');
  assert.ok(html.body.endsWith('<a class="post-cta-box__btn" href="/reserve/?center=songdo&amp;type=test">진단 테스트 예약</a></div>'));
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

test('카드 종류 표시: 목록용 틀 이름(posts.ts TEMPLATE_CARD_LABEL)이 글 화면 분류(post-template.ts categoryLabel)와 같다', async () => {
  const { TEMPLATES, categoryLabel } = await import('../post-template.ts');
  const { TEMPLATE_CARD_LABEL, TEMPLATE_CODES, cardLabel, toSummary } = await import('../posts.ts');
  for (const code of TEMPLATE_CODES) {
    assert.equal(TEMPLATE_CARD_LABEL[code], TEMPLATES[code].categoryLabel, code);
    assert.equal(cardLabel({ category: null, template: code }), categoryLabel({ category: null, template: code }), code);
  }
  assert.equal(cardLabel({ category: '센터 이모저모', template: 'class_look' }), '센터 이모저모');
  assert.equal(cardLabel({ category: null }), null);
  // 공지사항은 공지 종류(분류 · 틀 이름 대신): 안내 글은 짝 일정 종류, 모르면 행사, 틀 없는 글은 일반 공지
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'event_notice' }, 'briefing'), '설명회 및 간담회');
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'event_notice' }, 'meeting'), '설명회 및 간담회');
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'event_notice' }, 'other'), '행사');
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'event_notice' }), '행사');
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'class_open' }), '개강반');
  assert.equal(cardLabel({ type: 'notice', category: null, template: null }), '일반 공지');
  assert.equal(cardLabel({ type: 'notice', category: null, template: 'general_notice' }), '일반 공지');
  assert.equal(cardLabel({ type: 'story', category: null, template: 'study_note' }), '학습노트 및 우수일기');
  assert.equal(toSummary({ id: 1, title: 't', template: 'event_notice' }).template, 'event_notice');
  assert.equal(toSummary({ id: 1, title: 't', template: 'nope' }).template, null);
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
  // 주차가 없으면 목록 제목도 "주차별로 묶은"이라 하지 않는다(PR 399 채점)
  assert.ok(!none.includes('주차별로 묶은'), '주차가 없는데 "주차별로 묶은"');
  assert.ok(none.includes('>2월 일정</h2>'));
});

/** PR 413 채점자가 지어낸 표 31가지(머리 · 자료 줄) — 고정 묶음이라 줄이거나 바꾸지 않는다. 이름이 든 표도, 아닌 표도 설명에는 넣지 않는다(PR 427 채점: 머리로 가려내지 않는다) */
const TABLES_413: readonly [string, readonly string[]][] = [
  ['학생명 | 점수', ['김가짜 | 98']],
  ['수상자 | 상', ['김가짜 | 금상']],
  ['수상자명 | 상', ['김가짜 | 금상']],
  ['성함 | 점수', ['김가짜 | 98']],
  ['대상자 | 비고', ['김가짜 | 없음']],
  ['수강생 | 반', ['김가짜 | A']],
  ['응시자 | 점수', ['김가짜 | 98']],
  ['응시생 | 점수', ['김가짜 | 98']],
  ['입상자 | 상', ['김가짜 | 은상']],
  ['명단 | 학교', ['김가짜 | 가짜중']],
  ['합격생 | 학교', ['김가짜 | 가짜고']],
  ['학생/학교 | 점수', ['김가짜 | 98']],
  ['학생·반 | 점수', ['김가짜 | 98']],
  ['No | 학 생', ['1 | 김가짜']],
  ['학생이름 | 점수', ['김가짜 | 98']],
  ['수상 학생 | 상', ['김가짜 | 금상']],
  ...['김OO', '김○○', '김모 군', '김ㅇㅇ', '김0하', '김□하', '김_하', '김-하'].map((n): [string, string[]] => ['구분 | 점수', [`${n} | 98`, '평균 | 90']]),
  ['구분 | 값', ['가로×세로 | 98', '높이 | 90']],
  ['과목 | 값', ['국어×영어 | 98', '수학 | 90']],
  ['구분 | 값', ['가능○ | 1', '불가× | 2']],
  ['합격자 수 | 비고', ['12 | 없음']],
  ['학생 수 | 비고', ['12 | 없음']],
  ['학생 모집 | 비고', ['12 | 없음']],
  ['학년 | 인원', ['중2 | 20명']],
];
const about = (body: string): string => postDescription({ summary: null, body: `[가짜] 안내입니다.\n\n${body}` }).replace('[가짜] 안내입니다.', '').trim();
const tableOf = (head: string, rows: readonly string[]): string => `| ${head} |\n| --- | --- |\n${rows.map((r) => `| ${r} |`).join('\n')}`;

test('검색 · 공유 설명: PR 413 채점의 표 31가지 — 머리가 무엇이든 표는 설명에 나가지 않는다', () => {
  assert.equal(TABLES_413.length, 31);
  for (const [head, rows] of TABLES_413) assert.equal(about(tableOf(head, rows)), '', `${head} / ${rows.join(' ; ')}`);
});

test('검색 · 공유 설명: PR 427 채점이 더 찾은 표 — 가리지 않은 이름 · 나눔 줄이 빠지거나 어긋난 표 · 바깥 | 가 없는 표', () => {
  for (const [head, row] of [
    ['최종 합격자 | 학교', '김가짜 | 가짜고'],
    ['만점자 | 과목', '김가짜 | 수학'],
    ['금상 | 은상', '김가짜 | 이가짜'],
    ['자녀 이름 | 상', '김가짜 | 금상'],
    ['구분 | 명단', '중2 | 김가짜, 이가짜'],
    ['Name | Score', '김가짜 | 98'],
    ['학생 현황 | 반', '김가짜 | A'],
    ['원생 현황 | 반', '김가짜 | A'],
    ['학생 모집 | 반', '김가짜 | A'],
    ['학생 수상 | 상', '김가짜 | 금상'],
    ['구분 | 점수', '김가*나래 | 98'],
    ['대상자 | 시간', '중등 심화반 | 16:00'],
    ['대상자 | 시간', '7세~초3 | 16:00'],
  ]) assert.equal(about(tableOf(head, [row])), '', `${head} / ${row}`);
  for (const body of ['| 이름 | 점수 |\n| 김가짜 | 98 |', '이름 | 점수\n--- | ---\n김가짜 | 98', '| 이름 | 점수 |\n|---|---|---|\n| 김가짜 | 98 |', '  | 이름 | 점수 |\r\n  | 김가짜 | 98 |']) assert.equal(about(body), '', body);
});

test('검색 · 공유 설명: 목록 줄은 기호가 무엇이든 모두 뺀다 — 보통 문장과 소제목은 남는다', () => {
  const marks = ['- ', '* ', '+ ', '-', '– ', '1. ', '2) ', '1)', '3.', '(1) ', '① ', '· ', '·', '• ', '※ ', '■ ', '○ ', '★ ', '✔ ', '🏅 ', '가. ', '나) ', '  - ', '**1. '];
  for (const mark of marks) assert.equal(about(`${mark}김가짜 98점\n${mark}이가짜 97점`), '', mark);
  assert.equal(about('- 김*하 98점\n- 시험은 12월입니다'), '');
  assert.equal(about('- 금상\n  김가짜 98점\n\n끝 문장입니다.'), '끝 문장입니다.', '항목 아래 들여 쓴 줄까지');
  for (const line of ['**굵은** 글과 **또 굵은** 글', '○○중학교 학생이 옵니다.', '-5도까지 내려갑니다.', '3.5점이 올랐습니다.', '12월 30일에 엽니다.', '가나다 순서로 부릅니다.', '월-금 16:00', '김밥 · 물']) assert.equal(about(line), line.replace(/\*\*/g, ''), line);
  assert.equal(about('## 준비물\n- 공책\n그날 봅니다.'), '준비물 그날 봅니다.');
});

test('검색 · 공유 설명: 줄 맨 앞이 정해 두지 않은 기호 + 띄어쓰기여도 목록 줄이다("▲ · → · ⭐ · (가) · ㅇ", PR 427 재채점)', () => {
  for (const mark of ['▲ ', '→ ', '⭐ ', '🎉 ', '⭐️ ', '👨‍🎓 ', '▸ ', '➤ ', '㉠ ', '⑴ ', '❶ ', '(가) ', '(가)', 'ㅇ ', '~ ', '> ', '  ▲ ', '**▲ '])
    assert.equal(about(`${mark}김가짜 98점\n${mark}이가짜 97점`), '', mark);
  for (const line of ['"배움"이 먼저입니다.', '“배움”이 먼저입니다.', '(예약은 전화로 받습니다)', '[안내] 문을 엽니다.', '<안내> 문을 엽니다.', '「배움」을 엽니다.', '… 그리고 봄이 옵니다.', '#가짜 태그', '+82 번호로 겁니다.', '~까지 받습니다.', '(가짜) 안내입니다.'])
    assert.equal(about(line), line);
});

test('검색 · 공유 설명: 기호로 시작해도 보통 문장이면 남는다 — 같은 기호가 이어지거나 문장이 아니면 목록(PR 434 채점)', () => {
  for (const line of ['(가)반은 3시에 시작합니다', '(나)반 수업은 4시입니다.', '△ ABC 를 그립니다', '√ 2 를 배웁니다', '☎ 번호로 전화 주세요', '😊 안녕하세요, 와이즈만입니다', '⭐️ 새 학기를 시작해요!'])
    assert.equal(about(line), line);
  assert.equal(about('😊 안녕하세요, 와이즈만입니다.\n\n☎ 번호로 전화 주세요.'), '😊 안녕하세요, 와이즈만입니다. ☎ 번호로 전화 주세요.', '기호가 서로 다르면 문장 둘');
  // 이름이 새지 않게: 문장이 아닌 줄은 한 줄뿐이어도, 문장이어도 같은 기호(차례 글자는 서로 달라도)가 이어지면 뺀다
  for (const body of ['▲ 김가짜 98점', '(가)김가짜 98점', '⭐ 김가짜, 이가짜', '🎉 축하합니다 김가짜', '▲ 김가짜가 상을 받았습니다\n▲ 이가짜가 상을 받았습니다', '⭐ 김가짜가 붙었습니다\n\n⭐ 이가짜 98점', '(가) 김가짜가 붙었습니다\n(나) 이가짜가 붙었습니다', '㉠ 김가짜가 붙었습니다\n㉡ 이가짜가 붙었습니다', '▲ 김가짜 98점\n  금상을 받았습니다'])
    assert.equal(about(body), '', body);
  assert.equal(about('- 김가짜가 상을 받았습니다'), '', '정해 둔 목록 기호는 문장이어도');
});

test('검색 · 공유 설명: "(가)반"은 문장일 때만 남고, 기호를 단 이름 문장이 여러 줄이면 사이에 다른 줄이 끼어도 뺀다(PR 438 채점)', () => {
  // 이름 · 점수 줄
  for (const body of ['(가)반 김가짜 98점\n(나)반 이가짜 95점', '(가)반 김가짜', '(가)반의 김가짜', '(가)반 (김가짜)', '**(가)반 김가짜 98점**']) assert.equal(about(body), '', body);
  // 반 안내 문장은 이어져도 남는다
  for (const line of ['(가)반은 3시에 시작합니다', '(나)반 수업은 4시입니다.']) assert.equal(about(line), line);
  assert.equal(about('(가)반은 3시에 시작합니다.\n(나)반은 5시에 시작합니다.'), '(가)반은 3시에 시작합니다. (나)반은 5시에 시작합니다.');
  // 사이에 다른 줄 · 줄마다 다른 기호 · 옆에 "-" 목록
  assert.equal(about('▲ 김가짜가 붙었습니다\n국제중 합격\n▲ 이가짜가 붙었습니다'), '국제중 합격');
  assert.equal(about('▲ 김가짜가 붙었습니다\n국제중 합격\n\n과학고 합격\n▲ 이가짜가 붙었습니다'), '국제중 합격 과학고 합격');
  for (const body of ['⭐ 김가짜가 붙었습니다\n🌟 이가짜가 붙었습니다', '▲ 김가짜가 붙었습니다\n- 이가짜 98점', '- 이가짜 98점\n▲ 김가짜가 붙었습니다']) assert.equal(about(body), '', body);
  // 하나뿐이거나 빈 줄로 떨어진 다른 기호의 문장은 그대로
  assert.equal(about('△ ABC 를 그립니다\n보통 문장입니다.'), '△ ABC 를 그립니다 보통 문장입니다.');
  assert.equal(about('😊 안녕하세요, 와이즈만입니다.\n\n☎ 번호로 전화 주세요.'), '😊 안녕하세요, 와이즈만입니다. ☎ 번호로 전화 주세요.');
});

test('검색 · 공유 설명: 짝 일정이 있는 글은 요약이 비면 일시 · 장소 · 대상으로 만든다 — 적힌 칸만, 일정이 없으면 전과 같다', () => {
  const body = '■ 일시: [가짜] 1월 16일\n■ 장소: [가짜] 강당\n많은 참석 바랍니다.';
  const raw = { id: 'e', kind: 'briefing', title: '[가짜]', event_at: '2099-01-16T01:30:00Z', location: '[가짜] 강당', target: '[가짜] 학부모', target_grades: ['중1', '중2'] };
  const of = (over: Record<string, unknown>, summary: string | null = null) => postDescription({ summary, body, event: toPostEvent({ ...raw, ...over }) });
  assert.equal(of({}), '일시 2099년 1월 16일(금) 10:30 · 장소 [가짜] 강당 · 대상 중1~중2 [가짜] 학부모');
  assert.equal(of({ location: null, target: ' ', target_grades: [] }), '일시 2099년 1월 16일(금) 10:30');
  assert.equal(of({}, '[가짜] 적은 요약'), '[가짜] 적은 요약', '사람이 적은 요약이 먼저');
  assert.equal(postDescription({ summary: null, body, event: null }), '많은 참석 바랍니다.');
});

test('검색 · 공유 설명: 표 · 목록뿐인 글은 빈 글(쪽이 "이름 — 제목"으로 대신함), 여러 줄로 적은 요약에서도 표 · 목록 줄은 뺀다', () => {
  assert.equal(postDescription({ summary: null, body: `- 김가짜 98점\n\n${tableOf('최종 합격자 | 학교', ['김가짜 | 가짜고'])}` }), '');
  assert.equal(postDescription({ summary: '[가짜] 요약\n- 김가짜 98점\n| 김가짜 | 98 |', body: '본문' }), '[가짜] 요약');
  assert.equal(postDescription({ summary: '- 김가짜 98점\n- 이가짜 97점', body: '[가짜] 본문' }), '[가짜] 본문');
  assert.equal(postDescription({ summary: '1. 한 줄 요약 | 그대로', body: '본문' }), '1. 한 줄 요약 | 그대로');
});

test('검색 · 공유 설명: 접는 명단은 제목만 남긴다 — 기호(:::)와 학생 줄이 설명 · RSS 에 나오지 않는다(공유 걷기 2026-12-26)', () => {
  const roster = '::: 명단 펼침: [가짜] 중2 우수자 · 2명\n| 이름 | 점수 |\n| --- | --- |\n| 가*하 | 100 |\n| 나*하 | 98 |\n:::';
  assert.equal(plainText(`첫 문장\n${roster}\n끝 문장`), '첫 문장 [가짜] 중2 우수자 · 2명 끝 문장');
  assert.equal(postDescription({ summary: null, body: roster }), '[가짜] 중2 우수자 · 2명');
  // 명단 모양이 아니면(닫는 줄 없음) 여는 줄은 글자 그대로, 표는 뺀다
  assert.equal(plainText(roster.slice(0, -4)), '::: 명단 펼침: [가짜] 중2 우수자 · 2명');
});

test('본문 표: 짧은 숫자 칸만 줄을 나누지 않게 표시하고, 모두 묶으면 글 폭을 넘을 표는 표시하지 않는다(PR 399 채점)', async () => {
  const { tableHtml } = await import('../post-body.ts');
  const c = (v: string) => [{ t: 'text' as const, v }];
  const table = (rows: string[][]) => tableHtml({ t: 'table', head: rows[0].map((_, i) => c(`머리${i + 1}`)), rows: rows.map((r) => r.map(c)) });
  const html = table([['1', '16:00~17:30', '20명', '가나다라마바사아자차카타파하 3단원까지 정리합니다', '[가짜]']]);
  assert.match(html, /<th [^>]*data-num="" data-short="">1<\/th>/);
  assert.match(html, /data-short="">16:00~17:30</);
  assert.match(html, /data-short="">20명</);
  assert.equal((html.match(/data-short/g) ?? []).length, 3, '긴 글 · 숫자 없는 칸은 그대로');
  assert.ok(!table([Array.from({ length: 7 }, () => '16:00~17:30')]).includes('data-short'), '숫자 칸이 많아 넘칠 표');
  // 시간 칸 셋 + 날짜 · 인원 · 교실이 든 7칸 표도 한 줄(실제 폭 768 화면에서 넘침 0 — PR 404 재채점). 전에는 글자 폭을 크게 어림해 묶지 않았다
  const three = table([['1', '16:00~17:30', '18:00~19:30', '20:00~21:30', '20명', '가짜 강사', '공책 · 자']]);
  assert.equal((three.match(/data-short="">\d\d:\d\d~/g) ?? []).length, 3, '시간 칸 셋');
  const four = table([['가람반', '16:00~17:30', '16:00~17:30', '16:00~17:30', '16:00~17:30', '가짜 강사', '없음']]);
  assert.equal((four.match(/data-short/g) ?? []).length, 4, '시간 칸 넷');
});

test('소식지 그리기: 공휴일 이름이 날짜 글자와 같으면("1월 1일" — 법령 이름 그대로) 일정 · 한눈에 칸에 날짜를 두 번 적지 않고 "공휴일"', async () => {
  const { postToHtml } = await import('../post-template.ts');
  const { holidayShownName } = await import('../post-newsletter.ts');
  const { holidaysOf } = await import('../holidays.ts');
  // 자료 이름은 그대로 둔다(규정 제2조 제3호 이름이 "1월 1일")
  assert.equal(holidaysOf('2027-01')[0].name, '1월 1일');
  assert.equal(holidayShownName({ date: '2027-01-01', name: '1월 1일' }), '공휴일');
  assert.equal(holidayShownName({ date: '2027-01-01', name: '1월1일' }), '공휴일');
  // 다른 이름 · 다른 날짜 글자는 그대로
  assert.equal(holidayShownName({ date: '2027-02-07', name: '설날' }), '설날');
  assert.equal(holidayShownName({ date: '2027-01-02', name: '1월 1일' }), '1월 1일');
  const data = { month: '2027-01', weeks: [], pay: null, holidays: [{ date: '2027-01-01', name: '1월 1일', open: false }], events: [], cards: [] };
  const html = postToHtml({ template: 'newsletter', template_data: data, body: '' }, { reserveHref: '/r/', centerName: '[가짜]센터' }).body;
  const text = html.replace(/<[^>]+>/g, ' ');
  assert.ok(!/1월 1일\(금\)\s+1월 1일/.test(text), text);
  assert.ok(!/1–1\s+금\s+[^ ]*\s*1월 1일/.test(text), text);
  assert.ok(html.includes('<p class="post-nl-ag__t">공휴일</p>'), html);
  assert.ok(html.includes('1월 1일(금) 공휴일'), '한눈에 휴원 칸: 날짜 한 번 + 공휴일');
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
  // 일정 상자 CSS 는 일정 상세 쪽과 함께 쓰는 event-box.css(화면 통일 가2)
  const evCss = readFileSync(new URL('../../components/posts/event-box.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const whenSel = ':is(.post-body, .ev-box-host)[class] .post-ev__facts dd.post-ev__when {';
  const at = evCss.indexOf(whenSel);
  assert.ok(at >= 0, '.post-ev__facts dd.post-ev__when');
  const when = evCss.slice(at, evCss.indexOf('}', at));
  for (const want of [/font-family: 'WEIZ Post Title'/, /font-size: 17px/, /font-weight: 600/]) assert.match(when, want);
  // 시안 19px 는 360 부터 — 320 은 17px(다른 해 · 다른 날 범위의 날짜 한 덩어리가 칸보다 넓어 날짜 가운데서 강제로 끊기지 않게, 채점 #144)
  const wide = evCss.slice(evCss.indexOf('@media (min-width: 360px)', at));
  assert.match(wide.slice(0, wide.indexOf('}')), /\.post-ev__facts dd\.post-ev__when \{\s*font-size: 19px/);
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
  assert.ok(html('2027-05-01T01:00:00.000Z').includes('<td role="cell" data-label="개강일"><span class="post-day">2020년 1월 1일(수)</span></td>'));
  assert.ok(html('2020-01-01T01:00:00.000Z').includes('<td role="cell" data-label="개강일" data-short=""><span class="post-day">1월 1일(수)</span></td>'));
});

test('준비 중 틀 판정(templateReady · templateBlockText): 실적 소식만 준비 중(설명회·간담회는 5단계에서 열림), 틀 없는 글 · 소식지는 쓸 수 있음, 모르는 값은 막음', async () => {
  const { TEMPLATE_CODES, templateReady, templateBlockText, templatesFor } = await import('../post-template.ts');
  assert.deepEqual(TEMPLATE_CODES.filter((c) => !templateReady(c)), ['result_news', 'admission_story']);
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
  assert.equal(newsletterSummary(onlyAuto as never, '송도센터'), '송도센터 2027년 2월 소식지', '없는 일정을 0건이라고 적지 않는다');
  assert.equal(newsletterSummary(onlyAuto as never, null), '2027년 2월 소식지');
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

test('일정 표시: 사이트 날짜 표기 하나(NOTATION · formatKoDate) — 24시간 · 올해가 아니면 연도 · 자정 · 정오 · 해 바뀜 · 끝 없음 · 다른 날 · 마감', async () => {
  const { toPostEvent, eventWhen, eventWhenText, plainWhen, applyUntilText, eventStateText, eventNoteText, EVENT_KIND_LABEL, eventReserveHref } = await import('../post-event.ts');
  const { formatKoDate, NOTATION } = await import('../tone.ts');
  const e = toPostEvent(EV)!;
  const IN_2027 = '2027-03-01T00:00:00Z';
  const IN_2026 = '2026-12-15T00:00:00Z';
  const w = (ev: Parameters<typeof eventWhenText>[0], now: string) => plainWhen(eventWhenText(ev, now));
  // 같은 날 범위 · 끝 없음 · 올해(연도 생략)
  assert.equal(w(e, IN_2027), '5월 15일(토) 10:30–12:00');
  assert.equal(w({ ...e, ends_at: null }, IN_2027), '5월 15일(토) 10:30');
  // 올해가 아니면 연도(어디서나 같은 규칙 — 상세 eventWhen 도 같다)
  assert.equal(w(e, IN_2026), '2027년 5월 15일(토) 10:30–12:00');
  assert.equal(plainWhen(eventWhen(e, IN_2026)), w(e, IN_2026));
  // 다른 날 끝 · 해 바뀜
  assert.equal(w({ ...e, ends_at: '2027-05-16T03:00:00Z' }, IN_2027), '5월 15일(토) 10:30 – 5월 16일(일) 12:00');
  assert.equal(w({ event_at: '2027-12-31T14:00:00Z', ends_at: '2028-01-01T01:00:00Z' }, IN_2027), '12월 31일(금) 23:00 – 2028년 1월 1일(토) 10:00');
  // 자정 · 정오 · 한국 날짜(UTC 15:00 = 다음 날 00:00)
  assert.equal(w({ event_at: '2027-01-15T15:05:00Z', ends_at: null }, IN_2027), '1월 16일(토) 00:05', '자정');
  assert.equal(w({ event_at: '2027-01-16T03:00:00Z', ends_at: '2027-01-16T04:30:00Z' }, IN_2027), '1월 16일(토) 12:00–13:30', '정오');
  assert.equal(w({ event_at: '2027-01-16T05:00:00Z', ends_at: '2027-01-16T06:30:00Z' }, IN_2027), '1월 16일(토) 14:00–15:30');
  // 사이트 날짜 표기 하나(tone.ts formatKoDate)와 같은 글자 — 시작 · 끝 · 지금을 여러 조합으로 대조(첫 화면 용량 때문에 같은 규칙을 post-event 에 따로 둠)
  const starts = ['2026-12-31T14:30:00Z', '2026-12-31T15:00:00Z', '2027-01-15T15:00:00Z', '2027-05-15T01:30:00Z', '2027-06-30T23:59:00Z', '2028-02-29T03:00:00Z'];
  const offsets = [null, -60, 0, 1, 90, 9 * 60 + 29, 24 * 60, 3 * 24 * 60 + 5, 400 * 24 * 60];
  const nows = [IN_2026, IN_2027, '2028-07-01T00:00:00Z', '2026-12-31T15:00:00Z'];
  let compared = 0;
  for (const event_at of starts) {
    for (const off of offsets) {
      const ends_at = off === null ? null : new Date(Date.parse(event_at) + off * 60_000).toISOString();
      for (const now of nows) {
        assert.equal(w({ event_at, ends_at }, now), formatKoDate(event_at, { end: ends_at, time: true, now }), `${event_at} ~ ${ends_at} (지금 ${now})`);
        compared += 1;
      }
    }
  }
  assert.equal(compared, starts.length * offsets.length * nows.length);
  // 마감 글자도 formatKoDate 와 같은 날짜 · 시각
  for (const now of nows) {
    assert.equal(plainWhen(applyUntilText({ apply_until: '2027-05-15T01:30:00Z' }, now)!), `${formatKoDate('2027-05-15T01:30:00Z', { now })} 마감`);
    assert.equal(plainWhen(applyUntilText({ apply_until: '2027-05-13T14:59:00Z' }, now)!), `${formatKoDate('2027-05-13T14:59:00Z', { time: false, now })} 마감`);
  }
  assert.equal(NOTATION.timeRange, '10:30–12:00');
  // 오전 · 오후 글자는 방문자 일정 표기에 없다
  assert.doesNotMatch(eventWhenText({ event_at: '2027-01-16T05:00:00Z', ends_at: '2027-01-16T06:30:00Z' }), /오전|오후/);
  // 줄바꿈 묶음: 날짜 안 · 같은 날 범위 줄표 앞뒤는 끊기지 않고(U+00A0 · U+2060), 날짜와 시각 사이 · 다른 날 범위 "–" 뒤는 끊을 수 있다(보통 빈칸, "–" 앞은 U+00A0)
  assert.equal(eventWhenText({ event_at: '2027-01-16T05:00:00Z', ends_at: '2027-01-16T06:30:00Z' }, IN_2026), '2027년 1월\u00a016일\u2060(토) 14:00\u2060–\u206015:30');
  assert.equal(eventWhenText({ ...e, ends_at: '2027-05-16T03:00:00Z' }, IN_2027), '5월\u00a015일\u2060(토) 10:30\u00a0– 5월\u00a016일\u2060(일) 12:00', '다른 날 범위는 "–" 뒤에서만 끊김(줄이 "–"로 시작하지 않음)');
  // 월 · 일 · 요일 덩어리("1월 1일(금)") 안에는 줄바꿈 자리가 없다: 끊을 수 있는 보통 빈칸으로 나누면 월일은 한 조각이고("년" 뒤는 끊길 수 있음 — #147 재작업 1),
  // 조각 안의 빈칸은 U+00A0, "일"과 "(요일)" 사이는 U+2060 (채점 #144 남은 것 — 320 · 360 에서 "1월 1일 / (금)" 으로 끊김)
  const longRange = eventWhenText({ event_at: '2099-12-31T14:00:00Z', ends_at: '2100-01-01T01:00:00Z' }, IN_2026);
  assert.deepEqual(longRange.split(' '), ['2099년', '12월\u00a031일\u2060(목)', '23:00\u00a0–', '2100년', '1월\u00a01일\u2060(금)', '10:00']);
  for (const chunk of longRange.split(' ').filter((c) => c.includes('월'))) assert.match(chunk, /^\d{1,2}월\u00a0\d{1,2}일\u2060\([일월화수목금토]\)$/);
  assert.equal(plainWhen(longRange), '2099년 12월 31일(목) 23:00 – 2100년 1월 1일(금) 10:00');
  assert.match(applyUntilText({ apply_until: '2100-01-01T14:59:00Z' }, IN_2026)!, /^2100년 1월\u00a01일\u2060\(금\) 마감$/);
  // 마감: 23:59 는 날짜만, 아니면 시각까지(24시간)
  assert.equal(plainWhen(applyUntilText(e, IN_2027)!), '5월 13일(목) 마감');
  // 마감 줄 연도(화면 통일 점검 2026-12-19 B-4, 총괄 결정 — 예전 2026-12-15 "일정과 같은 해면 생략"을 바꿈):
  //   마감일의 해가 일정 시작일의 해와 다르거나 올해가 아니면 연도를 붙인다. 둘 다 같은 올해일 때만 생략.
  assert.equal(plainWhen(applyUntilText(e, IN_2026)!), '2027년 5월 13일(목) 마감', '일정과 같은 해라도 올해가 아니면 연도');
  const thisYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date()));
  assert.equal(plainWhen(eventStateText(e, 'open')), `신청 받는 중 · ${thisYear === 2027 ? '' : '2027년 '}5월 13일(목) 마감`, '보는 해 기준');
  // 해가 다르면(일정 2027년 1월 3일, 마감 2026년 12월 30일) 보는 해와 상관없이 연도
  const cross = { event_at: '2027-01-03T05:00:00Z', apply_until: '2026-12-30T14:59:00Z' };
  assert.equal(plainWhen(applyUntilText(cross, IN_2026)!), '2026년 12월 30일(수) 마감', '일정과 해가 다르면 올해라도 연도');
  assert.equal(plainWhen(applyUntilText(cross, IN_2027)!), '2026년 12월 30일(수) 마감');
  // 시작일을 모르면 보는 해 기준
  assert.equal(plainWhen(applyUntilText({ apply_until: e.apply_until }, IN_2026)!), '2027년 5월 13일(목) 마감');
  assert.equal(plainWhen(applyUntilText({ apply_until: '2027-05-15T01:30:00Z' }, IN_2027)!), '5월 15일(토) 10:30 마감');
  assert.equal(applyUntilText({ apply_until: null }), null);
  assert.equal(eventStateText(e, 'open'), `신청\u00a0받는\u00a0중\u00a0· ${thisYear === 2027 ? '' : '2027년 '}5월\u00a013일\u2060(목) 마감`, '시각 없는 마감은 날짜 덩어리 뒤에서 끊길 수 있음(좁은 칸에서 "마/감" 접힘 방지, #147)');
  assert.equal(eventStateText({ ...e, apply_until: '2027-05-15T01:30:00Z' }, 'open'), `신청\u00a0받는\u00a0중\u00a0· ${thisYear === 2027 ? '' : '2027년 '}5월\u00a015일\u2060(토) 10:30\u00a0마감`);
  assert.equal(eventStateText({ apply_until: null }, 'open'), '신청 받는 중');
  // 해가 붙은 마감 날짜만 떼어 묶는다(글자 그대로) — 해가 없으면 하나
  const { splitYearDate } = await import('../post-event.ts');
  const y99 = eventStateText({ apply_until: '2099-12-30T01:30:00.000Z' }, 'open');
  assert.deepEqual(splitYearDate(y99).map(plainWhen), ['신청 받는 중 · ', '2099년 12월 30일(수)', ' 10:30 마감']);
  assert.equal(splitYearDate(y99).join(''), y99);
  assert.deepEqual(splitYearDate('신청 마감'), ['신청 마감']);
  assert.equal(eventStateText(e, 'closed'), '신청 마감');
  assert.equal(eventStateText(e, 'past'), '끝난 행사입니다');
  assert.equal(eventNoteText({ kind: 'briefing' }, 'past'), '이 설명회는 끝났습니다. 다음 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.');
  assert.equal(eventNoteText(e, 'open'), null);
  // 바로 아래 일정 목록 링크가 있는 칸(일정 상세)은 첫 문장만(PR #279 채점 권고 3)
  assert.equal(eventNoteText({ kind: 'briefing' }, 'past', true), '이 설명회는 끝났습니다.');
  assert.equal(eventNoteText(e, 'closed', true), '신청이 마감되었습니다.');
  assert.equal(eventNoteText(e, 'open', true), null);
  assert.deepEqual(EVENT_KIND_LABEL, { briefing: '설명회', meeting: '간담회', other: '행사' });
  assert.equal(eventReserveHref(e), `/reserve/?type=event&event=${EV.id}&center=songdo`);
  assert.equal(eventReserveHref({ ...e, center_id: null }), `/reserve/?type=event&event=${EV.id}`);
});

test('설명회 대상 학년 범위 묶기 · 재원생 안내 · 학년 불일치 알림 · 미적용 DB 오류 판별(Item 165)', async () => {
  const {
    formatTargetGrades,
    eventTargetText,
    enrolledNoticeText,
    gradeMismatchNotice,
    isMissingEventTargetColumn,
    toPostEvent,
  } = await import('../post-event.ts');
  const { eventBoxNode, evHtml } = await import('../post-event-box.ts');
  assert.equal(formatTargetGrades([]), '');
  assert.equal(formatTargetGrades(['초5']), '초5');
  assert.equal(formatTargetGrades(['중1', '초5', '초6', '초5']), '초5~중1');
  assert.equal(formatTargetGrades(['초5', '초6', '중2', '중3', '고2']), '초5~초6, 중2~중3, 고2');
  assert.equal(eventTargetText({ target_grades: ['초5', '초6', '중1'], target: '학부모' }), '초5~중1 학부모');
  assert.equal(eventTargetText({ target_grades: ['중1', '중2'], target: '중1~중2 학부모' }), '중1~중2 학부모');
  // 재채점 고칠 것 #3: 표기가 달라도 같은 학년이면 덧붙이는 말만(중복 "중1~중2 중1~2 학부모" 금지)
  assert.equal(eventTargetText({ target_grades: ['중1', '중2'], target: '중1~2 학부모' }), '중1~2 학부모');
  assert.equal(eventTargetText({ target_grades: ['중1', '중2'], target: '중1, 중2 학부모' }), '중1, 중2 학부모');
  assert.equal(eventTargetText({ target_grades: ['초5', '초6', '중1'], target: '초5-중1 학부모' }), '초5-중1 학부모');
  // 다른 학년이면 둘 다(덧붙이는 말이 학년 일부만 적었을 때도)
  assert.equal(eventTargetText({ target_grades: ['중1', '중2'], target: '중1 학부모' }), '중1~중2 중1 학부모');
  assert.equal(eventTargetText({ target_grades: ['초5'], target: '고1 학부모' }), '초5 고1 학부모');
  assert.equal(eventTargetText({ target_grades: ['초5', '초6', '중1'], target: null }), '초5~중1');
  assert.equal(eventTargetText({ target_grades: [], target: '학부모' }), '학부모');
  assert.equal(eventTargetText({ target_grades: [], target: '  ' }), null);

  assert.equal(enrolledNoticeText('briefing'), '재원생 중심의 설명회입니다');
  assert.equal(enrolledNoticeText('meeting'), '재원생 중심의 간담회입니다');
  assert.equal(enrolledNoticeText('other'), '재원생 중심의 행사입니다');

  assert.equal(
    gradeMismatchNotice({ kind: 'briefing', target_grades: ['초5', '초6', '중1'] }, '초4'),
    '이 설명회는 초5~중1 대상이지만, 다른 학년도 예약하실 수 있습니다.',
  );
  assert.equal(
    gradeMismatchNotice({ kind: 'meeting', target_grades: ['중1', '중2'] }, '초6'),
    '이 간담회는 중1~중2 대상이지만, 다른 학년도 예약하실 수 있습니다.',
  );
  assert.equal(
    gradeMismatchNotice({ kind: 'other', target_grades: ['고1'] }, '중3'),
    '이 행사는 고1 대상이지만, 다른 학년도 예약하실 수 있습니다.',
  );
  assert.equal(gradeMismatchNotice({ kind: 'briefing', target_grades: ['초5', '초6', '중1'] }, '초6'), null);
  assert.equal(gradeMismatchNotice({ kind: 'briefing', target_grades: [] }, '초4'), null);
  assert.equal(gradeMismatchNotice({ kind: 'briefing', target_grades: ['초5'] }, ''), null);

  assert.equal(isMissingEventTargetColumn({ code: '42703', message: 'column events.target_grades does not exist' }), true);
  assert.equal(isMissingEventTargetColumn({ code: 'PGRST204', message: "Could not find the 'enrolled_only' column" }), true);
  assert.equal(isMissingEventTargetColumn({ code: '42501', message: 'permission denied for table events' }), true);
  assert.equal(isMissingEventTargetColumn({ code: '500', message: 'internal error' }), false);

  const ev = toPostEvent({ ...EV, kind: 'briefing', target: '학부모', target_grades: ['초5', '초6', '중1'], enrolled_only: true })!;
  const html = evHtml(eventBoxNode(ev, 'open'));
  assert.ok(html.includes('post-ev__enrolled">재원생 대상</span>'), html);
  assert.ok(html.includes('post-ev__enrolled-note">재원생 중심의 설명회입니다</p>'), html);
  assert.ok(html.includes('<dt>대상</dt><dd>초5~중1 학부모</dd>'), html);
});

test('안내 글 그리기: 일정 상자 맨 위 · 다루는 내용 · 신청 중이면 예약은 상자에만, 끝나면 아래 일정 링크 · 정원 없음 · 틀린 다루는 내용은 그 목록만 뺀다', async () => {
  const { postBlocks, postToHtml, validateEventNotice, templateTexts, categoryLabel } = await import('../post-template.ts');
  const { toPostEvent } = await import('../post-event.ts');
  const event = toPostEvent(EV);
  const post = { template: 'event_notice' as const, template_data: { topics: ['[가짜] 하나', '[가짜] <둘>'] }, body: '[가짜] 안내 문장', event };
  const open = postToHtml(post, { reserveHref: '/reserve/', now: Date.parse('2027-05-01T00:00:00Z') });
  assert.equal(open.cta, true);
  assert.match(open.body, /^<section class="post-ev post-ev--open" data-ev="box" aria-label="간담회 안내">/);
  assert.ok(open.body.includes('<h2>다루는 내용</h2>'));
  assert.ok(open.body.includes('&lt;둘&gt;'));
  assert.equal(open.body.split('참석 예약</a>').length - 1, 1, '[참석 예약]은 일정 상자에만 한 번');
  assert.ok(!open.body.includes('data-ev="end"') && !open.body.includes('post-cta-box'), open.body);
  assert.ok(!/정원|20/.test(open.body.replace(/2027|aaaaaaaa-0000-4000-8000-000000000001/g, '')), '정원 숫자 없음');
  const past = postToHtml(post, { reserveHref: '/reserve/', now: Date.parse('2027-06-01T00:00:00Z') });
  // 끝 링크는 일정의 센터가 아니라 그리는 화면으로 고른다: 센터 화면(evCenter)이면 통합 일정이라도 그 센터 공지사항, 통합 화면이면 전체 일정표(원장님 결정 2026-12-24)
  assert.ok(past.body.includes('post-ev--past') && past.body.includes('<p class="post-ev-link" data-ev="end"><a href="/events/">'), past.body);
  for (const center_id of ['songdo', null]) {
    const inCenter = postToHtml({ ...post, event: { ...event!, center_id } }, { reserveHref: '/reserve/', now: Date.parse('2027-06-01T00:00:00Z'), evCenter: 'songdo' });
    assert.ok(inCenter.body.includes('<p class="post-ev-link" data-ev="end"><a href="/songdo/notices/">공지사항 전체 보기'), inCenter.body);
    assert.ok(!inCenter.body.includes('/events/'), '센터 화면에는 통합 일정표 링크가 없다');
  }
  const hubPast = postToHtml({ ...post, event: { ...event!, center_id: null } }, { reserveHref: '/reserve/', now: Date.parse('2027-06-01T00:00:00Z') });
  assert.ok(hubPast.body.includes('<p class="post-ev-link" data-ev="end"><a href="/events/">'), hubPast.body);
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
  assert.deepEqual(bad.blocks.map((b) => b.t), ['event', 'p'], '틀린 다루는 내용은 목록만 뺀다');
  assert.deepEqual(templateTexts(post), [{ label: '다루는 내용', text: '[가짜] 하나\n[가짜] <둘>' }]);
  assert.equal(categoryLabel({ category: null, template: 'event_notice' }), '설명회·간담회·행사');
});

test('일정 상자 글자(글 전용 작은 글꼴, 채점 stage5 재작업 0): 굵기별로 모든 상태의 글자 · 정원 없음', async () => {
  const { toPostEvent, eventWhen, eventGlyphs, EVENT_GONE_STATE, EVENT_GONE_NOTE } = await import('../post-event.ts');
  const { eventBoxNode, eventEndNode, evHtml } = await import('../post-event-box.ts');
  const e = toPostEvent({ ...EV, location: '[가짜] 세미나실', target: '[가짜] 중1 학부모', capacity: 20 })!;
  const g = eventGlyphs(e);
  const all = `${g.text} ${g.medium} ${g.bold}`;
  // 세 상태로 그린 상자 · 아래 칸의 글자는 모두 어느 한 굵기에 든다
  for (const state of ['open', 'closed', 'past'] as const) {
    const visible = `${evHtml(eventBoxNode(e, state))}${((end) => (end ? evHtml(end) : ''))(eventEndNode(state))}`.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
    for (const ch of visible.replace(/\s/g, '')) assert.ok(all.includes(ch), `${state}: ${ch} 가 글꼴 글자에 없음`);
  }
  for (const ch of `${EVENT_GONE_STATE}${EVENT_GONE_NOTE}`.replace(/\s/g, '')) assert.ok(all.includes(ch), `공개 끝남: ${ch}`);
  assert.ok(g.medium.includes('[가짜] 세미나실') && g.bold.includes('간담회'));
  assert.ok(g.bold.includes(eventWhen(e)), '일시 글자(줄바꿈 묶음 포함)가 굵은 글꼴 조각에 있다');
  assert.ok(!/20명|정원/.test(all));
});

// ── 글 자동화 8단계: 요점 상자 틀(일반 공지 · 수업 살펴보기 · 우수 학습노트) · 입시정보 닫기 · 분류 ──────────

const NOTICE = {
  kind: '휴원',
  start_date: '2027-06-07',
  end_date: '2027-06-09',
  start_time: '09:00',
  end_time: '18:00',
  target: '[가짜] 전체 반',
  place: '[가짜] 송도센터 <본관> & 별관',
  todos: ['[가짜] 할 일 하나', '[가짜] "할 일" 둘'],
};
const LOOK = { lesson: '[가짜] 도형의 넓이를 직접 재 본 수업', subject: '수학', grade: '초5~초6', activities: ['[가짜] 한 일 하나', '[가짜] 한 일 둘'] };
const NOTE = { strength: '[가짜] 개념마다 색을 나눠 한눈에 보입니다', subject: '과학', unit: '[가짜] 물질의 상태 변화', practice: ['[가짜] 따라 하기'] };
const IMG = { url: 'https://example.com/fake-1.png', alt: '[가짜] 가린 사진', width: 800, height: 600 };
const IMGS = [IMG, { ...IMG, url: 'https://example.com/fake-2.png', alt: '' }, { ...IMG, url: 'https://example.com/fake-3.png', alt: '[가짜] <셋> & "넷"' }];

/**
 * 시험용 작은 DOM(document.createElement · createTextNode · setAttribute · className · textContent · append 만) — 직렬화는 브라우저 innerHTML 과 같은 규칙
 * (글자 & < > 이스케이프, 속성 & < > " ' 이스케이프, img 처럼 빈 요소는 닫는 태그 없음). 실제 브라우저 비교는 posts.e2e.mjs 세 그리기 길 시험.
 */
type FakeNode = { tag: string; attrs: [string, string][]; kids: FakeNode[]; text?: string };
const VOID = new Set(['img', 'br']);
function fakeDoc() {
  const mk = (tag: string): FakeNode & Record<string, unknown> => {
    const node: FakeNode & Record<string, unknown> = { tag, attrs: [], kids: [] };
    node.setAttribute = (k: string, v: string) => {
      const i = node.attrs.findIndex(([x]) => x === k);
      if (i >= 0) node.attrs[i] = [k, v];
      else node.attrs.push([k, v]);
    };
    node.append = (...c: FakeNode[]) => node.kids.push(...c);
    node.appendChild = (c: FakeNode) => (node.kids.push(c), c);
    Object.defineProperty(node, 'textContent', { set: (v: string) => (node.kids = [{ tag: '#text', attrs: [], kids: [], text: v }]) });
    Object.defineProperty(node, 'className', { set: (v: string) => (node.setAttribute as (k: string, v: string) => void)('class', v) });
    for (const k of ['src', 'alt', 'loading', 'decoding']) {
      Object.defineProperty(node, k, { set: (v: string) => (node.setAttribute as (k: string, v: string) => void)(k, v) });
    }
    for (const k of ['width', 'height']) {
      Object.defineProperty(node, k, { set: (v: number) => (node.setAttribute as (k: string, v: string) => void)(k, String(v)) });
    }
    return node;
  };
  return { createElement: mk, createTextNode: (text: string) => ({ tag: '#text', attrs: [], kids: [], text }) } as unknown as Document;
}
const esc = (s: string, attr = false) => s.replace(attr ? /[&<>"']/g : /[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function serialize(n: FakeNode): string {
  if (n.tag === '#text') return esc(n.text ?? '');
  const open = `<${n.tag}${n.attrs.map(([k, v]) => ` ${k}="${esc(v, true)}"`).join('')}>`;
  return VOID.has(n.tag) ? open : `${open}${n.kids.map(serialize).join('')}</${n.tag}>`;
}
/** 본문 블록(post-body.ts)은 글자 속 따옴표도 &quot; 로 쓰고 브라우저는 그대로 두므로 따옴표 표기만 맞춰 비교한다 */
const quotes = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'");

test('8단계 등록부: 분류 이름 · 입시정보 닫기(안 A) · 사진 규칙 · 자료 칸 목록(필수는 한 줄씩, 얼굴 가리기 계획서 1-H)', async () => {
  const m = await import('../post-template.ts');
  const { TEMPLATES, TEMPLATE_SWITCHES, templateReady, templateBlockText, templateClosedText, templatePhotos, templatePhotoHelp, templateMinPhotos, categoryLabel, FACTS_FIELDS, FACTS_TEMPLATES } = m;
  assert.equal(TEMPLATES.general_notice.categoryLabel, '일반 공지');
  assert.equal(TEMPLATES.class_look.categoryLabel, '수업 살펴보기');
  assert.equal(TEMPLATES.study_note.categoryLabel, '학습노트 및 우수일기');
  assert.equal(TEMPLATES.admission_story.categoryLabel, '입시정보');
  assert.equal(categoryLabel({ category: null, template: 'class_look' }), '수업 살펴보기');
  // 분류 칩 · 기본 정물에 틀 분류 이름이 있다
  const { STORY_CATEGORIES } = await import('../posts.ts');
  // 원장님 결정 2026-12-14: 학습노트 → 학습노트 및 우수일기, 센터 이모저모 추가, 행사는 공지 종류로(센터 이야기 분류에서 뺌)
  assert.deepEqual(STORY_CATEGORIES, ['내신분석', '내신 우수자', '수업 살펴보기', '학습노트 및 우수일기', '센터 이모저모']);
  assert.ok(!STORY_CATEGORIES.includes('행사'));
  // W-HUB 수신(whub-ingest)이 쓰는 이름은 그대로
  for (const c of ['내신분석', '내신 우수자']) assert.ok(STORY_CATEGORIES.includes(c), c);
  for (const c of [TEMPLATES.class_look.categoryLabel, TEMPLATES.study_note.categoryLabel]) assert.ok(STORY_CATEGORIES.includes(c!), String(c));
  // images.ts postDefaultImage 가 읽는 표(images.ts 는 JSON import 라 node --test 로 직접 부르지 않는다)
  const { readFileSync } = await import('node:fs');
  const visuals = JSON.parse(readFileSync(new URL('../../data/visuals.json', import.meta.url), 'utf8'));
  // 분류 → 사진 종류 → 사진 세 장(원장님 지시 2026-12-16 · 2026-12-17, 고르는 시험은 notice-photo.test.ts)
  assert.equal(visuals.postDefaults.categories['수업 살펴보기'], 'class');
  assert.equal(visuals.postDefaults.categories['학습노트 및 우수일기'], 'note');
  assert.equal(visuals.postDefaults.categories['센터 이모저모'], 'daily');
  assert.equal(visuals.postDefaults.categories['행사'], undefined, '행사는 센터 이야기 분류가 아님');
  for (const c of STORY_CATEGORIES) assert.equal(visuals.postDefaults.storyPhotos[visuals.postDefaults.categories[c]]?.length, 3, `분류 ${c} 의 기본 사진 세 장`);
  assert.equal(visuals.postDefaults.categories['수업 모습'], undefined, '수업 모습은 수업 살펴보기로 합침');
  // 입시정보 닫기: 한 스위치로 판정(저장 · 확인 요청 · 공개 길이 모두 templateReady 하나)
  assert.equal(TEMPLATE_SWITCHES.admissionStoryOpen, false);
  assert.equal(templateReady('admission_story'), false);
  assert.equal(templateClosedText('admission_story'), '입시정보는 총괄 관리자가 통합으로 씁니다. 센터 이야기 화면에 자동으로 이어집니다.');
  assert.equal(templateClosedText('result_news'), null, '준비 중 틀은 닫은 틀이 아님');
  assert.match(templateBlockText('admission_story')!, /^입시정보 틀은 닫혀 있어 저장 · 확인 요청 · 공개할 수 없습니다\. 입시정보는 총괄 관리자가/);
  // 사진(원장님 결정 2026-12-09 저녁 · 1-H): 세 틀 모두 사진 칸. 수업 살펴보기 · 우수 학습노트는 1장 이상(막는 관문은 관리자 화면 몫)
  assert.deepEqual(TEMPLATE_SWITCHES.noPhotos, []);
  for (const c of ['class_look', 'study_note', 'general_notice', 'class_open'] as const) assert.equal(templatePhotos(c), true, c);
  assert.equal(templatePhotos(null), true);
  // 2장 이상 있어야 하는 틀은 필요한 장 수를 맨 앞에(관리자 점검 1218 N3)
  assert.equal(templatePhotoHelp('class_look'), '사진이 3장 이상 필요합니다(12장까지). 학생 얼굴이 보이지 않게 가린 수업 사진만 올립니다. 총괄 관리자가 공개 전에 확인합니다.');
  assert.equal(templatePhotoHelp('study_note'), '학생 이름 · 학교가 보이지 않게 가린 노트 사진만 올립니다. 총괄 관리자가 공개 전에 확인합니다.');
  assert.equal(templatePhotoHelp('general_notice'), '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.');
  assert.equal(templatePhotoHelp('class_open'), null);
  assert.deepEqual((['class_look', 'study_note', 'general_notice', 'newsletter', null] as const).map(templateMinPhotos), [3, 1, 0, 0, 0]);
  // 수업 살펴보기는 12장까지(계획서 Kc7Lq2Wx9Tn4Rb8 2-2), 그 밖은 한도 없음
  assert.deepEqual(((['class_look', 'study_note', 'general_notice', null] as const).map(m.templateMaxPhotos)), [12, null, null, null]);
  // 자료 칸 목록의 열쇠 = 자료 모양의 열쇠(입력 화면 · AI 요청이 이 목록을 기준으로 한다)
  assert.deepEqual([...FACTS_TEMPLATES], ['general_notice', 'class_look', 'study_note']);
  assert.deepEqual(FACTS_FIELDS.general_notice.map((f) => f.key), ['kind', 'start_date', 'end_date', 'start_time', 'end_time', 'target', 'place', 'todos']);
  assert.deepEqual(FACTS_FIELDS.class_look.map((f) => f.key), ['lesson', 'subject', 'grade', 'activities']);
  assert.deepEqual(FACTS_FIELDS.study_note.map((f) => f.key), ['strength', 'subject', 'unit', 'practice']);
  // 핵심만 넣어도 되게(1-H): 필수는 "어떤 수업이었나요?" · "이 노트의 좋은 점" 한 줄씩. 칸 이름은 물음 꼴
  assert.deepEqual(FACTS_TEMPLATES.flatMap((c) => FACTS_FIELDS[c].filter((f) => f.required).map((f) => `${c}.${f.key}`)), ['class_look.lesson', 'study_note.strength']);
  for (const c of ['class_look', 'study_note'] as const) for (const f of FACTS_FIELDS[c]) assert.match(f.label, /\?$/, `${c}.${f.key} 칸 이름은 물음 꼴`);
  assert.equal(FACTS_FIELDS.class_look[0].label, '어떤 수업이었나요?');
  assert.equal(FACTS_FIELDS.class_look[0].max, 60);
  assert.equal(FACTS_FIELDS.study_note[0].max, 60);
  for (const c of FACTS_TEMPLATES) {
    assert.equal(TEMPLATES[c].fields, FACTS_FIELDS[c]);
    assert.equal(TEMPLATES[c].data, 'none', '입력 칸이 붙기 전까지 본문 필수 판정(관리자 write.ts)을 지키려고 none');
    assert.equal(templateReady(c), true, c);
    for (const f of FACTS_FIELDS[c]) assert.ok(f.format.length > 0, `${c}.${f.key} 도움말 한 줄`);
  }
  assert.deepEqual(FACTS_FIELDS.general_notice.find((f) => f.key === 'todos')!.list, { min: 0, max: 3 });
  assert.deepEqual(FACTS_FIELDS.class_look.find((f) => f.key === 'activities')!.list, { min: 0, max: 6 });
  assert.deepEqual(FACTS_FIELDS.study_note.find((f) => f.key === 'practice')!.list, { min: 0, max: 4 });
  assert.equal(m.validateFacts('class_open', {}), null);
});

test('8단계 검증: 일반 공지 — 모든 칸 선택 · 날짜 · 시간 순서 · 글자 한도 · 할 일 3줄', async () => {
  const { validateGeneralNotice, validateFacts, problemLine } = await import('../post-template.ts');
  const ok = validateGeneralNotice(NOTICE);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data, NOTICE);
  assert.deepEqual(validateFacts('general_notice', NOTICE), ok);
  const empty = { kind: '', start_date: '', end_date: '', start_time: '', end_time: '', target: '', place: '', todos: [] };
  assert.deepEqual(validateGeneralNotice(null).data, empty, '자료가 없어도 된다(본문만 쓴 공지)');
  assert.deepEqual(validateGeneralNotice({}).data, empty);
  const lines = (v: unknown) => {
    const r = validateGeneralNotice(v);
    return r.ok ? [] : r.problems.map(problemLine);
  };
  assert.deepEqual(lines([]), ['틀 자료가 객체가 아닙니다.']);
  assert.deepEqual(lines({ kind: '급한 공지' }), ['알림 종류: "급한 공지" — 휴원 · 일정 변경 · 행사 · 안내 · 그 밖 가운데 하나여야 합니다.']);
  assert.deepEqual(lines({ start_date: '2027-02-30' }), ['날짜: "2027-02-30" — 날짜가 아닙니다.']);
  assert.deepEqual(lines({ end_date: '2027-06-09' }), ['끝나는 날: 날짜를 먼저 넣으세요.']);
  assert.deepEqual(lines({ start_date: '2027-06-09', end_date: '2027-06-07' }), ['끝나는 날: 날짜와 같거나 뒤여야 합니다.']);
  assert.deepEqual(lines({ start_time: '9시' }), ['시간: "9시" — 17:30 형식(24시간)으로 씁니다.']);
  assert.deepEqual(lines({ end_time: '18:00' }), ['끝나는 시간: 시간을 먼저 넣으세요.']);
  assert.deepEqual(lines({ start_time: '18:00', end_time: '18:00' }), ['끝나는 시간: 시간보다 늦어야 합니다.']);
  assert.deepEqual(lines({ target: 'ㄱ'.repeat(41) }), ['대상: 40자를 넘습니다(41자).']);
  assert.deepEqual(lines({ place: 3 }), ['장소: 글자가 아닙니다.']);
  assert.deepEqual(lines({ place: '​' }), ['장소: 보이지 않는 글자만 있습니다.']);
  assert.deepEqual(lines({ place: '‮뒤집기' }), ['장소: 글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.']);
  assert.deepEqual(lines({ todos: ['a', 'b', 'c', 'd'] }), ['학부모님이 할 일: 3줄까지 넣을 수 있습니다(지금 4줄).']);
  assert.deepEqual(lines({ todos: ['  ', 'ㄱ'.repeat(61), 'a\nb'] }), [
    '1번째 학부모님이 할 일: 비어 있습니다.',
    '2번째 학부모님이 할 일: 60자를 넘습니다(61자).',
    '3번째 학부모님이 할 일: 줄바꿈 없이 한 줄로 씁니다.',
  ]);
  assert.deepEqual(lines({ todos: [4] }), ['1번째 학부모님이 할 일: 글자가 아닙니다.']);
  assert.deepEqual(lines({ target: 'a\rb', todos: ['c\rd'] }), ['대상: 줄바꿈 없이 한 줄로 씁니다.', '1번째 학부모님이 할 일: 줄바꿈 없이 한 줄로 씁니다.'], '단독 CR 도 줄바꿈');
  assert.deepEqual(lines({ todos: 'x' }), ['학부모님이 할 일: 목록이 아닙니다.']);
  assert.deepEqual(lines({ kind: ' 안내 ', target: ' [가짜] 대상 ' }), [], '앞뒤 띄어쓰기는 빼고 본다');
});

test('8단계 검증: 수업 살펴보기 · 우수 학습노트 — 필수 한 줄(60자) · 과목 · 학년 형식 · 목록 줄 수 · 모르는 열쇠(photo_checks)는 통과하되 결과에서 버림', async () => {
  const { validateClassLook, validateStudyNote, validateFacts, problemLine } = await import('../post-template.ts');
  assert.deepEqual(validateClassLook(LOOK).data, LOOK);
  assert.deepEqual(validateStudyNote(NOTE).data, NOTE);
  assert.deepEqual(validateClassLook({ lesson: '[가짜] 수업' }).data, { lesson: '[가짜] 수업', subject: '', grade: '', activities: [] }, '필수 한 줄만 넣어도 된다');
  assert.deepEqual(validateStudyNote({ strength: '[가짜] 좋은 점' }).data, { strength: '[가짜] 좋은 점', subject: '', unit: '', practice: [] });
  // 나중에 더해질 열쇠(얼굴 가리기 계획서 M4 photo_checks 등)가 있어도 검사는 깨지지 않고, 그 값을 자료에 옮기지도 않는다
  const extra = { photo_checks: [{ url: 'https://example.com/fake-1.png', faces: 2, boxes: [[1, 2, 3, 4]], auto: true, none: false }], future: 3 };
  assert.deepEqual(validateClassLook({ ...LOOK, ...extra }).data, LOOK);
  assert.deepEqual(validateStudyNote({ ...NOTE, ...extra }).data, NOTE);
  assert.equal(validateFacts('general_notice', { ...NOTICE, ...extra })!.ok, true);
  const look = (v: unknown) => {
    const r = validateClassLook(v);
    return r.ok ? [] : r.problems.map(problemLine);
  };
  const note = (v: unknown) => {
    const r = validateStudyNote(v);
    return r.ok ? [] : r.problems.map(problemLine);
  };
  assert.deepEqual(look(null), ['어떤 수업이었나요?: 비어 있습니다.']);
  assert.deepEqual(note({}), ['이 노트의 좋은 점은 무엇인가요?: 비어 있습니다.']);
  assert.deepEqual(note({ strength: '   ' }), ['이 노트의 좋은 점은 무엇인가요?: 비어 있습니다.']);
  assert.deepEqual(look('x'), ['틀 자료가 객체가 아닙니다.']);
  assert.deepEqual(look({ ...LOOK, lesson: 'ㄱ'.repeat(60) }), [], '60자는 된다');
  assert.deepEqual(look({ ...LOOK, lesson: 'ㄱ'.repeat(61) }), ['어떤 수업이었나요?: 60자를 넘습니다(61자).']);
  assert.deepEqual(look({ ...LOOK, lesson: 'a\nb' }), ['어떤 수업이었나요?: 줄바꿈 없이 한 줄로 씁니다.']);
  assert.deepEqual(note({ ...NOTE, strength: 'ㄱ'.repeat(61) }), ['이 노트의 좋은 점은 무엇인가요?: 60자를 넘습니다(61자).']);
  assert.deepEqual(look({ ...LOOK, subject: '영어' }), ['어떤 과목인가요?: "영어" — 수학 · 과학 가운데 하나여야 합니다.']);
  assert.deepEqual(look({ ...LOOK, grade: '5학년' }), ['어느 학년 수업인가요?: "5학년" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.']);
  assert.deepEqual(look({ ...LOOK, grade: '중1~초6' }), ['어느 학년 수업인가요?: "중1~초6" — 범위는 낮은 학년~높은 학년 순서로 씁니다.']);
  assert.deepEqual(look({ ...LOOK, activities: Array(7).fill('a') }), ['수업에서 무엇을 했나요?: 6줄까지 넣을 수 있습니다(지금 7줄).']);
  assert.deepEqual(look({ ...LOOK, activities: [1] }), ['1번째 수업에서 무엇을 했나요?: 글자가 아닙니다.']);
  assert.deepEqual(note({ ...NOTE, unit: 'ㄱ'.repeat(41) }), ['어느 단원인가요?: 40자를 넘습니다(41자).']);
  assert.deepEqual(note({ ...NOTE, practice: Array(5).fill('a') }), ['집에서 어떻게 따라 해 볼 수 있나요?: 4줄까지 넣을 수 있습니다(지금 5줄).']);
  // 한 줄 칸은 단독 CR(\r)도 줄바꿈으로 본다(PR #91 채점 문제 4)
  assert.deepEqual(look({ ...LOOK, lesson: 'a\rb' }), ['어떤 수업이었나요?: 줄바꿈 없이 한 줄로 씁니다.']);
  assert.deepEqual(look({ ...LOOK, activities: ['a\rb'] }), ['1번째 수업에서 무엇을 했나요?: 줄바꿈 없이 한 줄로 씁니다.']);
});

test('8단계 더 전할 말(note)은 틀 자료가 아니다: template_data 에 넣어도 저장 · 그리기 · 공개 검사 칸에 남지 않는다(PR #91 채점 문제 1)', async () => {
  const { CLASS_LOOK_FIELDS, STUDY_NOTE_FIELDS, GENERAL_NOTICE_FIELDS, FACTS_FIELDS, validateFacts, factsSaveData, postToHtml, templateTexts } = await import('../post-template.ts');
  const memo = '[가짜] 운영실 메모 — 밖에 보이면 안 되는 글';
  // 세 틀 모두 같은 구조: 칸 목록에 note 없음
  for (const fields of [CLASS_LOOK_FIELDS, STUDY_NOTE_FIELDS, GENERAL_NOTICE_FIELDS, ...Object.values(FACTS_FIELDS)]) {
    assert.ok(!fields.some((f) => f.key === 'note' || f.label.includes('더 전할')), fields.map((f) => f.key).join(','));
  }
  for (const [template, data] of [
    ['general_notice', NOTICE],
    ['class_look', LOOK],
    ['study_note', NOTE],
  ] as const) {
    const withNote = { ...data, note: memo };
    const check = validateFacts(template, withNote)!;
    assert.equal(check.ok, true, `${template}: note 가 와도 검사는 통과`);
    assert.ok(!('note' in (check.data as object)), `${template}: 검사 결과에 note 없음`);
    const saved = factsSaveData(template, withNote);
    assert.deepEqual(saved, data, `${template}: 저장할 자료는 아는 칸만`);
    assert.ok(!JSON.stringify(saved).includes(memo), `${template}: 저장할 자료에 메모 글자 없음`);
    const html = postToHtml({ template, template_data: withNote, body: '[가짜] 본문', images: [IMG] }, { reserveHref: '/r/' });
    assert.ok(![html.body, html.gallery, html.tail].join('').includes(memo), `${template}: 그린 화면에 메모 없음`);
    assert.ok(!templateTexts({ template, template_data: withNote }).some((x) => x.text.includes(memo)), `${template}: 칸 글자 목록에 메모 없음`);
  }
  assert.equal(factsSaveData('class_look', { note: memo }), null, '검사에 걸리면 저장할 자료 없음');
  // 넣은 값이 하나도 없으면 null(세 틀 모두 — 본문만 쓴 글은 template_data 를 비운다, 재채점 작음 1)
  for (const template of ['general_notice', 'class_look', 'study_note'] as const) {
    for (const v of [null, {}, { note: memo }]) assert.equal(factsSaveData(template, v), null, `${template} ${JSON.stringify(v)}`);
  }
  assert.equal(factsSaveData('general_notice', { target: '  ', todos: [], place: '' }), null, '띄어쓰기만 · 빈 목록도 빈 값');
  assert.deepEqual(factsSaveData('general_notice', { kind: '휴원' }), { kind: '휴원', start_date: '', end_date: '', start_time: '', end_time: '', target: '', place: '', todos: [] }, '하나라도 넣으면 모든 칸을 담는다');
  assert.equal(factsSaveData('class_open', LOOK), null, '요점 상자 틀이 아니면 null');
});

test('8단계 그리기: 일반 공지 — 요점 상자 + 본문 + 확인해 주세요 · 빈 칸은 줄 · 상자를 뺀다 · 틀리면 본문만', async () => {
  const { postBlocks, postToHtml } = await import('../post-template.ts');
  const { bodyToHtml } = await import('../post-body.ts');
  const opts = { reserveHref: '/reserve/?center=songdo&type=test' };
  const at = '2027-05-01T01:00:00.000Z';
  const gn = postBlocks({ template: 'general_notice', template_data: NOTICE, body: '[가짜] 안내', images: [IMG], published_at: at }, opts);
  assert.deepEqual(gn.blocks.map((b) => b.t), ['facts', 'p', 'h', 'list']);
  assert.equal(gn.cta, false, '일반 공지는 예약 상자 없음(기본 예약 한 줄)');
  assert.equal(gn.gallery.length, 1, '일반 공지 사진은 지금처럼 본문 아래');
  assert.equal(
    postToHtml({ template: 'general_notice', template_data: NOTICE, body: '', published_at: at }, opts).body,
    '<section class="post-facts" aria-label="알림 한눈에"><p class="post-facts__head"><span class="post-facts__badge">휴원</span><span class="post-facts__title">알림 한눈에</span></p>' +
      '<dl class="post-facts__list"><div><dt>날짜</dt><dd><span class="post-day">6월 7일(월) ~</span> <span class="post-day">6월 9일(수)</span></dd></div><div><dt>시간</dt><dd>09:00–18:00</dd></div>' +
      '<div><dt>대상</dt><dd>[가짜] 전체 반</dd></div><div><dt>장소</dt><dd>[가짜] 송도센터 &lt;본관&gt; &amp; 별관</dd></div></dl></section>\n' +
      '<h2>확인해 주세요</h2>\n<ul><li>[가짜] 할 일 하나</li><li>[가짜] &quot;할 일&quot; 둘</li></ul>',
  );
  // 연도: 공개 연도와 다르거나 공개 전이면 붙인다(학급개설안내 개강일과 같은 규칙) · 같은 날이면 하나 · 끝 시간 없으면 시작만
  const one = postToHtml({ template: 'general_notice', template_data: { start_date: '2027-06-07', end_date: '2027-06-07', start_time: '09:00' }, body: '' }, opts).body;
  assert.equal(
    one,
    '<section class="post-facts" aria-label="알림 한눈에"><p class="post-facts__head"><span class="post-facts__title">알림 한눈에</span></p>' +
      '<dl class="post-facts__list"><div><dt>날짜</dt><dd><span class="post-day">2027년 6월 7일(월)</span></dd></div><div><dt>시간</dt><dd>09:00</dd></div></dl></section>',
    '알림 종류가 비면 배지 없음',
  );
  const bare = postToHtml({ template: 'general_notice', template_data: { kind: '그 밖' }, body: '' }, opts).body;
  assert.equal(bare, '<p class="post-facts-tag"><span class="post-facts__badge">그 밖</span></p>', '알림 종류만 있으면 상자 · 제목 없이 배지 한 줄(W1 다듬기)');
  assert.deepEqual(
    postBlocks({ template: 'general_notice', template_data: { kind: '휴원' }, body: '[가짜] 본문' }, opts).blocks.map((b) => b.t),
    ['facts', 'p'],
    '배지 줄은 본문 위',
  );
  const plain = bodyToHtml('[가짜] 본문').body;
  for (const data of [null, {}, { target: '  ', todos: [] }]) {
    assert.equal(postToHtml({ template: 'general_notice', template_data: data, body: '[가짜] 본문' }, opts).body, plain, `빈 자료는 상자 없이 본문만: ${JSON.stringify(data)}`);
  }
  for (const [template, data] of [
    ['general_notice', { kind: '안내', start_time: '아침' }],
    ['class_look', { ...LOOK, lesson: '' }],
    ['study_note', 'x'],
    ['study_note', null],
  ] as const) {
    const r = postToHtml({ template, template_data: data, body: '[가짜] 본문' }, opts);
    assert.equal(r.body, plain, `틀린 자료는 본문만: ${template} ${JSON.stringify(data)}`);
    assert.equal(r.cta, false);
  }
});

test('8단계 그리기: 수업 살펴보기 · 우수 학습노트 — 요점 상자 + 본문 + 번호 목록 + (사진) + 예약 상자 한 번 · 사진이 있으면 예약 상자는 글 끝(tail) · 빈 칸은 줄째', async () => {
  const { postBlocks, postToHtml } = await import('../post-template.ts');
  const opts = { reserveHref: '/reserve/?center=songdo&type=test' };
  const at = '2027-05-01T01:00:00.000Z';
  const cl = postBlocks({ template: 'class_look', template_data: LOOK, body: '[가짜] 안내', images: IMGS, published_at: at }, opts);
  assert.deepEqual(cl.blocks.map((b) => b.t), ['facts', 'p', 'h', 'list'], '사진이 있으면 본문에 예약 상자 없음');
  assert.deepEqual(cl.tail.map((b) => b.t), ['cta'], '예약 상자는 사진 칸 뒤(글 끝) 한 번');
  assert.equal(cl.cta, true);
  assert.deepEqual(cl.gallery, IMGS, '사진은 지금처럼 본문 아래(사진 묶음은 얼굴 가리기 계획서 M4 몫)');
  assert.deepEqual(cl.blocks.flatMap((b) => (b.t === 'list' ? [b.ordered] : [])), [true], '한 일은 번호 목록');
  const sn = postBlocks({ template: 'study_note', template_data: { ...NOTE, practice: [] }, body: '', images: [IMG], published_at: at }, opts);
  assert.deepEqual(sn.blocks.map((b) => b.t), ['facts'], '빈 목록은 소제목도 빼고, 빈 본문도 괜찮다');
  assert.deepEqual(sn.tail.map((b) => b.t), ['cta']);
  // 핵심만 · 사진 없음: 필수 한 줄만 → 요점 상자(한 줄) + 본문 + 예약 상자(본문 끝, tail 없음)
  const bare = postBlocks({ template: 'class_look', template_data: { lesson: '[가짜] 수업' }, body: '[가짜] 안내', published_at: at }, opts);
  assert.deepEqual(bare.blocks.map((b) => b.t), ['facts', 'p', 'cta']);
  assert.deepEqual(bare.tail, []);
  // 사진을 모두 본문 안에 놓으면(본문 아래 사진 없음) 예약 상자는 본문 끝
  const inBody = postBlocks({ template: 'study_note', template_data: NOTE, body: '[이미지 1]', images: [IMG], published_at: at }, opts);
  assert.deepEqual([inBody.blocks.at(-1)!.t, inBody.tail.length, inBody.gallery.length], ['cta', 0, 0]);
  // 다른 틀은 tail 을 쓰지 않는다
  for (const template of ['general_notice', 'class_open', 'newsletter', 'event_notice', null] as const) {
    assert.deepEqual(postBlocks({ template, template_data: null, body: '[가짜] 본문', images: [IMG] }, opts).tail, [], String(template));
  }
  // 본문에 넣은 사진([이미지 1])은 그 자리, 나머지는 본문 아래(지금 규칙 그대로)
  const placed = postBlocks({ template: 'class_look', template_data: LOOK, body: '[가짜] 위\n\n[이미지 1]', images: IMGS, published_at: at }, opts);
  assert.equal(placed.blocks.filter((b) => b.t === 'img').length, 1);
  assert.deepEqual(placed.gallery.map((i) => i.url), [IMGS[1].url, IMGS[2].url]);
  assert.deepEqual(placed.tail.map((b) => b.t), ['cta']);

  const look = postToHtml({ template: 'class_look', template_data: { ...LOOK, grade: '' }, body: '', images: [IMG], published_at: at }, opts);
  assert.equal(
    look.body,
    '<section class="post-facts" aria-label="수업 한눈에"><p class="post-facts__head"><span class="post-facts__title">수업 한눈에</span></p>' +
      '<dl class="post-facts__list"><div><dt>과목</dt><dd>수학</dd></div><div><dt>수업</dt><dd>[가짜] 도형의 넓이를 직접 재 본 수업</dd></div></dl></section>\n' +
      '<h2>수업에서 한 일</h2>\n<ol><li>[가짜] 한 일 하나</li><li>[가짜] 한 일 둘</li></ol>',
    '빈 학년 줄은 뺀다 · 사진이 있어 예약 상자는 본문에 없다',
  );
  assert.equal(
    look.tail,
    '<div class="post-cta-box"><div class="post-cta-box__text"><p class="post-cta-box__t">진단 테스트 예약</p><p class="post-cta-box__d">반을 정하기 전에 지금 수준을 먼저 확인해 보시면 좋아요. 회원가입 없이도 예약하실 수 있어요.</p></div>' +
      '<a class="post-cta-box__btn" href="/reserve/?center=songdo&amp;type=test">진단 테스트 예약</a></div>',
    '예약 상자는 글 끝 칸(tail)',
  );
  assert.ok(look.gallery.includes('<figure class="post-figure"><img src="https://example.com/fake-1.png"'), '사진은 본문 아래 사진 칸');
  const note = postToHtml({ template: 'study_note', template_data: NOTE, body: '', published_at: at }, opts).body;
  assert.ok(note.includes('<dt>과목</dt><dd>과학</dd></div><div><dt>단원</dt><dd>[가짜] 물질의 상태 변화</dd></div><div><dt>좋은 점</dt><dd>[가짜] 개념마다 색을 나눠 한눈에 보입니다</dd>'), note);
  assert.ok(note.includes('<h2>집에서 따라 해 보기</h2>\n<ol><li>[가짜] 따라 하기</li></ol>'));
});

test('8단계 두 출력(HTML 문자열 · DOM) 같은 마크업 — 세 틀 · 값 1개 · 이스케이프', async () => {
  const { postBlocks, postBlocksToHtml, postBlocksDom } = await import('../post-template.ts');
  const opts = { reserveHref: '/reserve/?center=songdo&type=test' };
  const doc = fakeDoc();
  for (const [template, data] of [
    ['general_notice', NOTICE],
    ['general_notice', { ...NOTICE, kind: '', target: '[가짜] <꺾쇠> & "따옴표"', todos: [] }],
    ['class_look', { ...LOOK, lesson: '[가짜] <꺾쇠> & "따옴표"' }],
    ['class_look', { lesson: '[가짜] 한 줄' }],
    ['study_note', NOTE],
    ['study_note', { strength: "[가짜] 'a' & b" }],
  ] as const) {
    const r = postBlocks({ template, template_data: data, body: '[가짜] 안내 & <b>', images: IMGS, published_at: '2027-05-01T01:00:00.000Z' }, opts);
    const fromDom = postBlocksDom(doc, r.blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
    assert.equal(quotes(fromDom), quotes(postBlocksToHtml(r.blocks)), template);
    const tailDom = postBlocksDom(doc, r.tail).map((n) => serialize(n as unknown as FakeNode)).join('\n');
    assert.equal(quotes(tailDom), quotes(postBlocksToHtml(r.tail)), `${template} 글 끝 칸`);
  }
});

test('8단계 공개 버튼 검사 · 글꼴: 요점 상자 틀 자료의 글자도 검사 · 글 전용 글꼴에 든다(글 끝 예약 상자 글자 포함)', async () => {
  const { templateTexts } = await import('../post-template.ts');
  assert.deepEqual(templateTexts({ template: 'general_notice', template_data: { ...NOTICE, todos: ['[가짜] 할 일', '  '] } }), [
    { label: '알림 종류', text: '휴원' },
    { label: '날짜', text: '2027-06-07' },
    { label: '끝나는 날', text: '2027-06-09' },
    { label: '시간', text: '09:00' },
    { label: '끝나는 시간', text: '18:00' },
    { label: '대상', text: '[가짜] 전체 반' },
    { label: '장소', text: '[가짜] 송도센터 <본관> & 별관' },
    { label: '학부모님이 할 일', text: '[가짜] 할 일' },
  ]);
  assert.deepEqual(templateTexts({ template: 'class_look', template_data: { ...LOOK, activities: ['[가짜] 한 일', '  '], photo_checks: [] } }), [
    { label: '어떤 수업이었나요?', text: '[가짜] 도형의 넓이를 직접 재 본 수업' },
    { label: '어떤 과목인가요?', text: '수학' },
    { label: '어느 학년 수업인가요?', text: '초5~초6' },
    { label: '수업에서 무엇을 했나요?', text: '[가짜] 한 일' },
  ]);
  const g = templateTexts({ template: 'general_notice', template_data: { kind: 3, todos: 'x', place: '[가짜] 곳' } });
  assert.equal(g.length, 8, '모양이 틀려도 칸은 모두 낸다');
  assert.equal(g.find((x) => x.label === '장소')!.text, '[가짜] 곳');
  assert.deepEqual(templateTexts({ template: 'study_note', template_data: null }), [], '자료 없음(본문만 쓴 글)');
  const { postGlyphs } = await import('../post-fonts.ts');
  const f = postGlyphs({ title: '제목', body: '', images: [IMG], attachments: [], template: 'study_note', template_data: { ...NOTE, unit: '단원글자' } });
  for (const word of ['학습노트', '한눈에', '단원글자', '좋은 점', '따라', '진단', '가린 사진']) assert.ok(f.text.includes(word), word);
  for (const word of ['학습노트 한눈에', '집에서 따라 해 보기']) assert.ok(f.title.includes(word), `제목 글꼴: ${word}`);
});

test('공지 종류(원장님 결정 2026-12-14 · 2026-12-17 합침): 소식지 · 설명회 및 간담회 · 개강반 · 행사 · 일반 공지 — 안내 글은 짝 일정 종류로, 모르면 행사', async () => {
  const { NOTICE_KINDS, NOTICE_KIND_TEMPLATES, POST_LIST_COLUMNS, noticeKind, noticeKindLabel, normalizeNoticeKind, toSummary } = await import('../posts.ts');
  assert.deepEqual(NOTICE_KINDS.map((k) => k.label), ['소식지', '설명회 및 간담회', '개강반', '행사', '일반 공지']);
  assert.deepEqual(NOTICE_KINDS.map((k) => k.key), ['newsletter', 'briefing', 'class', 'event', 'general']);
  assert.deepEqual(NOTICE_KINDS.find((k) => k.key === 'briefing')?.eventKinds, ['briefing', 'meeting']);
  assert.deepEqual(NOTICE_KINDS.find((k) => k.key === 'event')?.eventKinds, ['other']);
  // 예전 간담회 주소 ?kind=meeting 은 설명회 및 간담회로, 모르는 값 · 빈 값은 전체(null)
  assert.equal(normalizeNoticeKind('meeting'), 'briefing');
  for (const k of NOTICE_KINDS) assert.equal(normalizeNoticeKind(k.key), k.key);
  for (const bad of [null, undefined, '', 'other', 'nope', 'constructor', '__proto__', 'toString']) assert.equal(normalizeNoticeKind(bad), null, String(bad));
  assert.deepEqual(NOTICE_KIND_TEMPLATES, ['newsletter', 'event_notice', 'class_open']);
  // 예전 주소 열쇠(?kind=event · newsletter · class · general)는 그대로 있는 열쇠다
  for (const old of ['event', 'newsletter', 'class', 'general']) assert.ok(NOTICE_KINDS.some((k) => k.key === old), old);
  for (const k of NOTICE_KINDS) assert.equal(noticeKindLabel(k.key), k.label);
  assert.equal(noticeKind({ template: 'event_notice' }, 'briefing'), 'briefing');
  assert.equal(noticeKind({ template: 'event_notice' }, 'meeting'), 'briefing', '간담회 짝 일정도 설명회 및 간담회');
  assert.equal(noticeKind({ template: 'event_notice' }, 'other'), 'event');
  assert.equal(noticeKind({ template: 'event_notice' }, 'nope'), 'event');
  assert.equal(noticeKind({ template: 'event_notice' }, null), 'event');
  assert.equal(noticeKind({ template: 'event_notice' }), 'event');
  assert.equal(noticeKind({ template: 'newsletter' }, 'briefing'), 'newsletter', '안내 글이 아니면 일정 종류를 보지 않는다');
  assert.equal(noticeKind({ template: 'newsletter' }), 'newsletter');
  assert.equal(noticeKind({ template: 'class_open' }), 'class');
  assert.equal(noticeKind({ template: 'general_notice' }), 'general');
  assert.equal(noticeKind({ template: null }), 'general');
  assert.equal(noticeKind({}), 'general');
  assert.ok(POST_LIST_COLUMNS.split(',').includes('event_id'));
  assert.equal(toSummary({ id: 1, title: 't', event_id: 'aaaaaaaa-0000-4000-8000-000000000231' }).event_id, 'aaaaaaaa-0000-4000-8000-000000000231');
  assert.equal(toSummary({ id: 1, title: 't' }).event_id, null);
});

test('바로 보기 창 주소(modal-path.ts): 정적 글 · 설명회 상세 · 예약(값 검사) · 다른 출처 · 대체 주소 · 엉뚱한 값은 창으로 열지 않음', async () => {
  const g = globalThis as { location?: unknown };
  const saved = g.location;
  g.location = new URL('https://weiz.test/songdo/notices/');
  try {
    const { modalPath, modalKind } = await import('../../components/posts/modal-path.ts');
    const at = (s: string) => modalPath(new URL(s, 'https://weiz.test/'));
    const EV = 'aaaaaaaa-0000-4000-8000-000000000231';
    assert.equal(at('/songdo/notices/12/'), '/songdo/notices/12/');
    assert.equal(at('/notices/3/'), '/notices/3/');
    assert.equal(at(`/events/${EV}/`), `/events/${EV}/`);
    assert.equal(modalKind(`/events/${EV}/`), 'event');
    assert.equal(at(`/reserve/?center=songdo&type=event&event=${EV}`), `/reserve/?type=event&event=${EV}&center=songdo`);
    assert.equal(modalKind('/reserve/?type=test'), 'reserve');
    assert.equal(at('/reserve/?type=test&center=songdo'), '/reserve/?type=test&center=songdo');
    assert.equal(at('/reserve/?type=consult'), '/reserve/?type=consult');
    for (const bad of [
      'https://evil.test/notices/3/',
      '//evil.test/notices/3/',
      '/notices/view/?no=3',
      '/events/?id=x',
      '/events/not-a-uuid/',
      '/songdo/notices/abc/',
      '/reserve/',
      '/reserve/?type=event',
      '/reserve/?type=event&event=x',
      '/reserve/?type=test&event=' + EV,
      '/reserve/?type=nope',
      '/reserve/?type=test&center=SONGDO',
      '/reserve/?type=test&x=1',
      '/reserve/?type=test#reserve',
      'javascript:alert(1)',
    ]) {
      assert.equal(at(bad), null, bad);
    }
  } finally {
    g.location = saved;
  }
});

// ── 통합 입시정보 틀(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-D · 1-J W-B) ──────

const ADM_AT = '2027-03-01T01:00:00.000Z';
const ADM_SCHED = { label: '[가짜] 원서 접수', start_date: '2027-04-01', end_date: '2027-04-03', time: '09:00', note: '[가짜] 온라인 접수' };
const ADM = {
  topic: '[가짜] 2027학년도 과학고 전형 정리',
  schools: ['[가짜] 경기북과학고', '[가짜] 인천과학고'],
  schedules: [ADM_SCHED, { label: '[가짜] 1단계 발표', start_date: '2027-04-20', end_date: '2027-04-20', time: '', note: '' }],
  points: ['[가짜] 1단계 서류 평가', '[가짜] 2단계 출석 면담'],
  source_name: '[가짜] 모집 요강',
  source_url: 'https://example.com/a?b=1&c=2',
};
const ADM_MIN = { topic: '[가짜] 주제 한 줄', schools: [], schedules: [], points: [], source_name: '', source_url: '' };
const ADM_OPTS = { reserveHref: '/reserve/?type=test' };
const ADM_CTA =
  '<div class="post-cta-box"><div class="post-cta-box__text"><p class="post-cta-box__t">진단 테스트 예약</p><p class="post-cta-box__d">반을 정하기 전에 지금 수준을 먼저 확인해 보시면 좋습니다. 회원가입 없이도 예약하실 수 있습니다.</p></div>' +
  '<a class="post-cta-box__btn" href="/reserve/?type=test">진단 테스트 예약</a></div>';
const ADM_NOTE = '<p class="post-adm-note">※ 일정은 학교 발표에 따라 바뀔 수 있으니, 지원 전에 학교 모집 요강 원문을 꼭 확인해 주세요.</p>';
/** 빈 상자 · 빈 목록 · 빈 제목 · 빈 줄이 마크업에 남지 않았는가(1-D "빈 상자 · 빈 줄 없음") */
function assertNoEmpty(html: string, what: string): void {
  for (const re of [/<dl[^>]*><\/dl>/, /<ul[^>]*><\/ul>/, /<ol[^>]*><\/ol>/, /<h2[^>]*><\/h2>/, /<p[^>]*><\/p>/, /<dd[^>]*><\/dd>/, /<li[^>]*><\/li>/, /<section[^>]*><\/section>/]) {
    assert.doesNotMatch(html, re, `${what}: ${re}`);
  }
}

test('입시정보 등록부: 9번째 틀 · 영역 admission · 분류 이름 · 사진 도움말 · 칸(필수는 주제 하나) · 한도가 서버 함수와 같다', async () => {
  const m = await import('../post-template.ts');
  const { TEMPLATES, TEMPLATE_PHOTOS, ADMISSION_INFO_FIELDS, ADMISSION_SCHEDULE_FIELDS, ADMISSION_INFO_LIMITS, templateReady, templatePhotos, templatePhotoHelp, templateMinPhotos, templateBlockText, categoryLabel } = m;
  const { TEMPLATE_CARD_LABEL, cardLabel, scopeAllowed, ADMISSION_CATEGORIES } = await import('../posts.ts');
  const def = TEMPLATES.admission_info;
  assert.deepEqual([def.code, def.label, def.type, def.categoryLabel, def.data], ['admission_info', '입시정보', 'admission', '입시정보', 'admission_info']);
  assert.equal(TEMPLATE_CARD_LABEL.admission_info, def.categoryLabel, '카드 분류 이름 = 등록부 분류 이름');
  for (const c of Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]) assert.equal(TEMPLATE_CARD_LABEL[c], TEMPLATES[c].categoryLabel, c);
  assert.equal(cardLabel({ category: '과학고', template: 'admission_info' }), '과학고', '글의 분류가 먼저');
  assert.equal(cardLabel({ category: null, template: 'admission_info' }), '입시정보');
  assert.equal(categoryLabel({ category: null, template: 'admission_info' }), '입시정보');
  assert.equal(scopeAllowed('admission', null), true);
  assert.equal(scopeAllowed('admission', 'songdo'), false, '통합 글만(posts_scope_check)');
  assert.deepEqual(ADMISSION_CATEGORIES, ['영재학교', '과학고', '영재교육원', '일반']);
  assert.equal(templateReady('admission_info'), true);
  assert.equal(templateBlockText('admission_info'), null);
  assert.equal(templatePhotos('admission_info'), true, '사진 칸은 지금 입시정보와 같이 둔다');
  assert.equal(templatePhotoHelp('admission_info'), '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.');
  assert.deepEqual(TEMPLATE_PHOTOS.admission_info, { help: '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.', minPhotos: 0 });
  assert.equal(templateMinPhotos('admission_info'), 0);
  assert.equal(def.fields, ADMISSION_INFO_FIELDS);
  assert.deepEqual(ADMISSION_INFO_FIELDS.map((f) => f.key), ['topic', 'schools', 'schedules', 'points', 'source_name', 'source_url']);
  assert.deepEqual(ADMISSION_INFO_FIELDS.filter((f) => f.required).map((f) => f.key), ['topic'], '필수는 두 칸(분류 = posts.category, 주제)');
  assert.equal(ADMISSION_INFO_FIELDS[0].label, '어떤 내용인가요?');
  assert.deepEqual(ADMISSION_SCHEDULE_FIELDS.map((f) => f.key), ['label', 'start_date', 'end_date', 'time', 'note']);
  assert.deepEqual(ADMISSION_SCHEDULE_FIELDS.filter((f) => f.required).map((f) => f.key), ['label'], '일정 줄의 필수는 "무엇"');
  for (const f of [...ADMISSION_INFO_FIELDS, ...ADMISSION_SCHEDULE_FIELDS]) assert.ok(f.format.length > 0, `${f.key} 도움말 한 줄`);
  // 한도: 서버 함수(ai-write request.ts ADMISSION_LIMITS)와 같은 값 — 파일 글자에서 읽어 맞춘다(서버 모듈은 Deno 용 import 를 쓴다)
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../supabase/functions/ai-write/request.ts', import.meta.url), 'utf8');
  const block = /export const ADMISSION_LIMITS = \{([\s\S]*?)\} as const;/.exec(src)?.[1] ?? '';
  const server = Object.fromEntries([...block.matchAll(/(\w+): (\d+),/g)].map((x) => [x[1], Number(x[2])]));
  assert.deepEqual(server, { topic: 60, school: 40, schools: 10, scheduleLabel: 40, scheduleNote: 40, schedules: 10, point: 60, points: 6, reference: 2500 });
  for (const k of ['topic', 'school', 'schools', 'scheduleLabel', 'scheduleNote', 'schedules', 'point', 'points'] as const) assert.equal(ADMISSION_INFO_LIMITS[k], server[k], k);
});

test('입시정보 검증: 주제만으로 통과 · 한도 · 일정 날짜 순서 · 시간 형식 · "무엇" 빈 줄 · 출처는 https 만 · 모르는 열쇠는 버림', async () => {
  const { validateAdmissionInfo, validateTemplate, problemLine } = await import('../post-template.ts');
  const ok = validateAdmissionInfo(ADM);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data, ADM);
  assert.deepEqual(validateTemplate({ template: 'admission_info', template_data: ADM }), ok, 'validateTemplate 가 같은 검사를 부른다(관리자 저장 관문)');
  assert.deepEqual(validateAdmissionInfo({ topic: ' [가짜] 주제 한 줄 ' }).data, ADM_MIN, '주제만(최소) — 빈 칸은 빈 글자 · 빈 목록');
  assert.deepEqual(validateAdmissionInfo({ ...ADM, reference: '[가짜] 참고 자료', memo: '[가짜] 메모' }).data, ADM, '참고 자료 · 메모는 방문자 칸에 남지 않는다');
  const lines = (v: unknown) => {
    const c = validateAdmissionInfo(v);
    return c.ok ? [] : c.problems.map(problemLine);
  };
  assert.deepEqual(lines(null), ['어떤 내용인가요?: 비어 있습니다.']);
  assert.deepEqual(lines('x'), ['틀 자료가 객체가 아닙니다.']);
  assert.deepEqual(lines({ topic: '가'.repeat(61) }), ['어떤 내용인가요?: 60자를 넘습니다(61자).']);
  assert.deepEqual(lines({ topic: '가'.repeat(60) }), []);
  assert.deepEqual(lines({ topic: '[가짜] 줄\n바꿈' }), ['어떤 내용인가요?: 줄바꿈 없이 한 줄로 씁니다.']);
  assert.deepEqual(lines({ ...ADM, schools: Array(11).fill('[가짜] 학교') }), ['어느 학교 이야기인가요?: 10줄까지 넣을 수 있습니다(지금 11줄).']);
  assert.deepEqual(lines({ ...ADM, schools: ['가'.repeat(41)] }), ['1번째 어느 학교 이야기인가요?: 40자를 넘습니다(41자).']);
  assert.deepEqual(lines({ ...ADM, schools: ['가'.repeat(40)] }), [], '띄어쓰기 없는 40자 이름은 통과(화면은 overflow-wrap)');
  assert.deepEqual(lines({ ...ADM, schools: ['  '] }), ['1번째 어느 학교 이야기인가요?: 비어 있습니다.'], '빈 칸은 저장 전에 버린다(admissionSaveData)');
  assert.deepEqual(lines({ ...ADM, schools: '[가짜] 학교' }), ['어느 학교 이야기인가요?: 목록이 아닙니다.']);
  assert.deepEqual(lines({ ...ADM, points: Array(7).fill('[가짜] 요점') }), ['꼭 들어갈 요점: 6줄까지 넣을 수 있습니다(지금 7줄).']);
  assert.deepEqual(lines({ ...ADM, points: ['가'.repeat(61)] }), ['1번째 꼭 들어갈 요점: 60자를 넘습니다(61자).']);
  // 일정 줄
  const sched = (row: Record<string, unknown>) => lines({ ...ADM, schedules: [{ ...ADM_SCHED, ...row }] });
  assert.deepEqual(sched({ label: '' }), ['1번째 일정 · 무엇: 무엇을 적어 주세요.'], '날짜만 있는 줄은 "무엇"을 채우라고 알린다');
  assert.deepEqual(sched({ label: '가'.repeat(41) }), ['1번째 일정 · 무엇: 40자를 넘습니다(41자).']);
  assert.deepEqual(sched({ note: '가'.repeat(41) }), ['1번째 일정 · 덧붙임: 40자를 넘습니다(41자).']);
  assert.deepEqual(sched({ start_date: '2027-02-30' }), ['1번째 일정 · 날짜: "2027-02-30" — 날짜가 아닙니다.']);
  assert.deepEqual(sched({ end_date: '2027-03-31' }), ['1번째 일정 · 끝 날: 날짜와 같거나 뒤여야 합니다.']);
  assert.deepEqual(sched({ start_date: '' }), ['1번째 일정 · 끝 날: 날짜를 먼저 넣으세요.']);
  assert.deepEqual(sched({ end_date: '2027-04-01' }), [], '끝 날 = 날짜는 통과(한 날짜로 그린다)');
  assert.deepEqual(sched({ time: '9시' }), ['1번째 일정 · 시간: "9시" — 17:30 형식(24시간)으로 씁니다.']);
  assert.deepEqual(sched({ label: 3 }), ['1번째 일정 · 무엇: 글자가 아닙니다.', '1번째 일정 · 무엇: 무엇을 적어 주세요.']);
  assert.deepEqual(sched({ start_date: '', end_date: '', time: '', note: '' }), [], '날짜 · 시간 · 덧붙임은 모두 선택');
  assert.deepEqual(lines({ ...ADM, schedules: [null] }), ['1번째 일정: 일정 줄이 객체가 아닙니다.']);
  assert.deepEqual(lines({ ...ADM, schedules: Array(11).fill(ADM_SCHED) }), ['일정: 10줄까지 넣을 수 있습니다(지금 11줄).']);
  assert.deepEqual(lines({ ...ADM, schedules: Array(10).fill(ADM_SCHED) }), []);
  // 출처: https 만(http · javascript · data 막음), 주소만 있고 이름이 없으면 알림
  for (const url of ['http://example.com/a', 'javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', '//example.com', 'https://', 'https://exa mple.com']) {
    assert.deepEqual(lines({ ...ADM, source_url: url }), ['출처 주소: https:// 로 시작하는 주소만 넣을 수 있습니다.'], url);
  }
  assert.deepEqual(lines({ ...ADM, source_name: '', source_url: 'https://example.com' }), ['출처 주소: 출처 이름을 먼저 넣으세요.']);
  assert.deepEqual(lines({ ...ADM, source_url: `https://example.com/${'a'.repeat(490)}` }), ['출처 주소: 500자를 넘습니다(510자).']);
  assert.deepEqual(lines({ ...ADM, source_url: '' }), [], '이름만 있는 출처는 통과(글자만 그린다)');
  assert.deepEqual(lines({ ...ADM, source_name: '가'.repeat(61) }), ['출처: 60자를 넘습니다(61자).']);
  assert.deepEqual(lines({ ...ADM, topic: '​' }), ['어떤 내용인가요?: 보이지 않는 글자만 있습니다.']);
});

test('입시정보 저장 값(admissionSaveData): 빈 칸 · 전부 빈 일정 줄은 버리고 아는 칸만 · 검사에 걸리면 null', async () => {
  const { admissionSaveData } = await import('../post-template.ts');
  assert.deepEqual(admissionSaveData({ ...ADM, reference: '[가짜] 참고', memo: '[가짜] 메모' }), ADM);
  assert.deepEqual(
    admissionSaveData({
      topic: '[가짜] 주제 한 줄',
      schools: ['', '  ', '[가짜] 학교'],
      points: [' '],
      schedules: [{ label: '', start_date: '', end_date: '', time: '', note: '' }, {}, { label: '[가짜] 접수' }],
    }),
    { ...ADM_MIN, schools: ['[가짜] 학교'], schedules: [{ label: '[가짜] 접수', start_date: '', end_date: '', time: '', note: '' }] },
  );
  assert.equal(admissionSaveData({ topic: '[가짜] 주제', schedules: [{ label: '', start_date: '2027-04-01' }] }), null, '날짜만 있는 줄은 버리지 않고 알린다');
  assert.equal(admissionSaveData(null), null);
  assert.equal(admissionSaveData({ topic: '' }), null);
  assert.equal(admissionSaveData({ ...ADM, source_url: 'http://example.com' }), null);
});

test('입시정보 그리기 순서(1-D): 요점 상자 → 주요 일정 · 카드 · 안내 줄 → 본문 → 전형 한눈에 → 출처 → 예약 상자', async () => {
  const { postBlocks, postToHtml } = await import('../post-template.ts');
  const body = '## [가짜] 소제목\n\n[가짜] 단락';
  const r = postBlocks({ template: 'admission_info', template_data: ADM, body, published_at: ADM_AT }, ADM_OPTS);
  assert.deepEqual(r.blocks.map((b) => b.t), ['facts', 'h', 'admission', 'admission', 'h', 'p', 'h', 'list', 'admission', 'cta']);
  assert.equal(r.cta, true, '예약 상자를 그렸다(글 아래 기본 예약 한 줄은 숨는다)');
  assert.deepEqual(r.tail, []);
  const html = postToHtml({ template: 'admission_info', template_data: ADM, body, published_at: ADM_AT }, ADM_OPTS).body;
  assert.equal(
    html,
    [
      '<section class="post-facts post-adm-facts" aria-label="입시 한눈에"><p class="post-facts__head"><span class="post-facts__title">입시 한눈에</span></p>' +
        '<dl class="post-facts__list"><div><dt>대상 학교</dt><dd>[가짜] 경기북과학고 · [가짜] 인천과학고</dd></div></dl></section>',
      '<h2>주요 일정</h2>',
      '<ul class="post-adm-dates"><li class="post-adm-date"><p class="post-adm-date__t">[가짜] 원서 접수</p><p class="post-adm-date__when">4월 1일(목) ~ 4월 3일(토) · 09:00</p>' +
        '<p class="post-adm-date__note">[가짜] 온라인 접수</p></li><li class="post-adm-date"><p class="post-adm-date__t">[가짜] 1단계 발표</p><p class="post-adm-date__when">4월 20일(화)</p></li></ul>',
      ADM_NOTE,
      '<h2>[가짜] 소제목</h2>',
      '<p>[가짜] 단락</p>',
      '<h2>전형 한눈에</h2>',
      '<ul><li>[가짜] 1단계 서류 평가</li><li>[가짜] 2단계 출석 면담</li></ul>',
      '<p class="post-adm-source">출처: <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">[가짜] 모집 요강<span class="sr-only"> (새 창)</span></a></p>',
      ADM_CTA,
    ].join('\n'),
  );
  assertNoEmpty(html, '표준');
  // 본문 아래 사진이 있으면 예약 상자는 사진 칸 뒤(글 끝 tail) 한 번
  const g = postBlocks({ template: 'admission_info', template_data: ADM, body, images: [IMG], published_at: ADM_AT }, ADM_OPTS);
  assert.deepEqual([g.blocks.at(-1)!.t, g.tail.map((b) => b.t), g.gallery.length], ['admission', ['cta'], 1]);
});

test('입시정보 빈칸 · 경계 표(1-D) — 줄마다: 빈 상자 · 빈 목록 · 빈 제목 0', async () => {
  const { postBlocks, postToHtml, admissionWhenText } = await import('../post-template.ts');
  const { bodyToHtml } = await import('../post-body.ts');
  const html = (data: unknown, body = '[가짜] 본문', published_at: string | null = ADM_AT) => postToHtml({ template: 'admission_info', template_data: data, body, published_at }, ADM_OPTS).body;
  const kinds = (data: unknown, body = '[가짜] 본문') => postBlocks({ template: 'admission_info', template_data: data, body, published_at: ADM_AT }, ADM_OPTS).blocks.map((b) => b.t);
  const plain = bodyToHtml('[가짜] 본문').body;

  // 학교 0개 → 요점 상자 전체를 그리지 않음
  const noSchool = html({ ...ADM, schools: [] });
  assert.doesNotMatch(noSchool, /post-facts|대상 학교|입시 한눈에/);
  // 학교 1개 → 한 줄
  assert.ok(html({ ...ADM, schools: ['[가짜] 경기북과학고'] }).startsWith('<section class="post-facts post-adm-facts" aria-label="입시 한눈에"><p class="post-facts__head"><span class="post-facts__title">입시 한눈에</span></p><dl class="post-facts__list"><div><dt>대상 학교</dt><dd>[가짜] 경기북과학고</dd></div></dl></section>\n'));
  // 학교 여러 개 → " · " 로 잇는다(줄바꿈 규칙은 CSS — keep-all 은 post-adm-facts)
  const many = html({ ...ADM, schools: ['가'.repeat(40), '[가짜] 나', '[가짜] 다'] });
  assert.ok(many.includes(`<dd>${'가'.repeat(40)} · [가짜] 나 · [가짜] 다</dd>`), many);
  // 일정 0줄 → "주요 일정" 제목 · 카드 · 안내 줄 모두 없음
  const noSched = html({ ...ADM, schedules: [] });
  assert.doesNotMatch(noSched, /주요 일정|post-adm-dates|post-adm-note|바뀔 수 있습니다/);
  // 일정 1줄 → 제목 + 카드 1장 + 안내 줄
  const one = html({ ...ADM_MIN, schedules: [{ ...ADM_SCHED, end_date: '', time: '', note: '' }] });
  assert.equal(
    one,
    '<h2>주요 일정</h2>\n<ul class="post-adm-dates"><li class="post-adm-date"><p class="post-adm-date__t">[가짜] 원서 접수</p><p class="post-adm-date__when">4월 1일(목)</p></li></ul>\n' +
      `${ADM_NOTE}\n<p>[가짜] 본문</p>\n${ADM_CTA}`,
    '시간 · 덧붙임 없음 → 그 줄만 빠짐(빈 칸 · 빈 구분선 없음)',
  );
  // 일정 10줄 → 카드 10장, 넣은 순서
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...ADM_SCHED, label: `[가짜] 단계 ${10 - i}` }));
  const tenHtml = html({ ...ADM, schedules: ten });
  assert.equal(tenHtml.match(/<li class="post-adm-date">/g)?.length, 10);
  assert.deepEqual([...tenHtml.matchAll(/post-adm-date__t">([^<]*)</g)].map((x) => x[1]), ten.map((s) => s.label));
  // 날짜 표기: classDate 규칙(공개 연도와 다르면 · 공개 전이면 연도) · 끝 날 = 날짜면 한 날짜 · 요일 계산
  assert.equal(admissionWhenText(ADM_SCHED, 2027), '4월 1일(목) ~ 4월 3일(토) · 09:00');
  assert.equal(admissionWhenText({ ...ADM_SCHED, end_date: '2027-04-01' }, 2027), '4월 1일(목) · 09:00');
  assert.equal(admissionWhenText({ start_date: '2028-01-03', end_date: '', time: '' }, 2027), '2028년 1월 3일(월)');
  assert.equal(admissionWhenText({ ...ADM_SCHED, time: '' }, null), '2027년 4월 1일(목) ~ 2027년 4월 3일(토)', '공개 전(미리보기)은 연도를 붙인다');
  assert.equal(admissionWhenText({ start_date: '', end_date: '', time: '14:00' }, 2027), '14:00', '날짜 없이 시간만');
  assert.equal(admissionWhenText({ start_date: '', end_date: '', time: '' }, 2027), '');
  const labelOnly = html({ ...ADM_MIN, schedules: [{ label: '[가짜] 합격자 발표' }] });
  assert.ok(labelOnly.includes('<li class="post-adm-date"><p class="post-adm-date__t">[가짜] 합격자 발표</p></li>'), '날짜 · 시간 · 덧붙임이 모두 없으면 "무엇" 한 줄만');
  // 요점 0줄 → "전형 한눈에" 제목 · 목록 없음
  assert.doesNotMatch(html({ ...ADM, points: [] }), /전형 한눈에/);
  assert.deepEqual(postBlocks({ template: 'admission_info', template_data: ADM, body: '', published_at: ADM_AT }, ADM_OPTS).blocks.flatMap((b) => (b.t === 'list' ? [b.ordered] : [])), [false], '전형 한눈에는 점 목록');
  // 출처 없음 → 줄 없음 · 이름만 → 글자만(링크 없음)
  assert.doesNotMatch(html({ ...ADM, source_name: '', source_url: '' }), /post-adm-source|출처/);
  assert.ok(html({ ...ADM, source_url: '' }).includes('<p class="post-adm-source">출처: [가짜] 모집 요강</p>'));
  assert.doesNotMatch(html({ ...ADM, source_url: '' }), /post-adm-source">[^\n]*<a /, '이름만 있는 출처 줄에 링크 없음');
  // 최소(분류 · 주제만) → 본문 → 예약 상자
  assert.deepEqual(kinds(ADM_MIN), ['p', 'cta']);
  assert.deepEqual(kinds({ topic: '[가짜] 주제' }, ''), ['cta'], '본문이 비어도 예약 상자만');
  assert.equal(html(ADM_MIN), `${plain}\n${ADM_CTA}`);
  // 틀 자료 파손 → 틀 요소 없이 본문만(예약 상자도 그리지 않아 글 아래 기본 예약 한 줄이 보인다)
  for (const bad of [null, 'x', [], {}, { ...ADM, topic: '' }, { ...ADM, source_url: 'javascript:alert(1)' }, { ...ADM, schedules: [{ label: '' }] }, { ...ADM, schools: 'x' }]) {
    const r = postToHtml({ template: 'admission_info', template_data: bad, body: '[가짜] 본문', published_at: ADM_AT }, ADM_OPTS);
    assert.equal(r.body, plain, `본문만: ${JSON.stringify(bad)}`);
    assert.equal(r.cta, false);
    assert.equal(r.tail, '');
  }
  // 모든 경계 조합에서 빈 요소 0
  for (const data of [ADM, ADM_MIN, { ...ADM, schools: [] }, { ...ADM, schedules: [] }, { ...ADM, points: [] }, { ...ADM, source_name: '', source_url: '' }, { ...ADM_MIN, schedules: [{ label: '[가짜] 단계' }] }]) {
    for (const body of ['', '[가짜] 본문', '## [가짜] 소제목\n\n[가짜] 단락']) assertNoEmpty(html(data, body), `${JSON.stringify(data)} / ${body}`);
  }
  // 그리기에서도 https 가 아닌 주소는 링크로 두지 않는다(검증을 거치지 않은 마크업 나무 직접 호출)
  const { admSourceNode, admHtml, safeSourceUrl } = await import('../post-admission.ts');
  assert.equal(admHtml(admSourceNode('[가짜] 이름', 'javascript:alert(1)')!), '<p class="post-adm-source">출처: [가짜] 이름</p>');
  assert.equal(admSourceNode('  ', 'https://example.com'), null);
  assert.equal(safeSourceUrl('HTTPS://Example.com/가'), 'https://example.com/%EA%B0%80');
  assert.equal(safeSourceUrl('http://example.com'), null);
});

test('입시정보 두 출력(HTML 문자열 · DOM) 같은 마크업 — 경계 벌 · 이스케이프 · 글 끝 칸', async () => {
  const { postBlocks, postBlocksToHtml, postBlocksDom } = await import('../post-template.ts');
  const doc = fakeDoc();
  const tricky = {
    ...ADM,
    schools: ['[가짜] <학교> & "따옴표"', "[가짜] 'a'"],
    schedules: [{ ...ADM_SCHED, label: '[가짜] <접수> & 확인', note: '[가짜] (온라인) · 방문 ~ "현장"' }],
    points: ['[가짜] <b>굵게</b> & 요점'],
    source_name: '[가짜] "요강" <원문>',
    source_url: 'https://example.com/?q="x"&y=<z>',
  };
  for (const [what, data, images] of [
    ['최소', ADM_MIN, []],
    ['값 1개', { ...ADM, schools: ['[가짜] 학교'], schedules: [ADM_SCHED], points: ['[가짜] 요점'] }, []],
    ['최대', { ...ADM, schools: Array(10).fill('가'.repeat(40)), schedules: Array(10).fill(ADM_SCHED), points: Array(6).fill('가'.repeat(60)) }, []],
    ['이스케이프', tricky, IMGS],
    ['파손', { topic: '' }, IMGS],
  ] as const) {
    const r = postBlocks({ template: 'admission_info', template_data: data, body: '## [가짜] 소제목 & <b>\n\n[가짜] 단락', images, published_at: ADM_AT }, ADM_OPTS);
    const fromDom = postBlocksDom(doc, r.blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
    assert.equal(quotes(fromDom), quotes(postBlocksToHtml(r.blocks)), what);
    const tailDom = postBlocksDom(doc, r.tail).map((n) => serialize(n as unknown as FakeNode)).join('\n');
    assert.equal(quotes(tailDom), quotes(postBlocksToHtml(r.tail)), `${what} 글 끝 칸`);
  }
  // 틀 요소 마크업(post-admission.ts)은 따옴표 표기까지 innerHTML 과 글자 그대로 같다
  const r = postBlocks({ template: 'admission_info', template_data: tricky, body: '', published_at: ADM_AT }, ADM_OPTS);
  const own = r.blocks.filter((b) => b.t === 'admission' || b.t === 'facts');
  assert.equal(postBlocksDom(doc, own).map((n) => serialize(n as unknown as FakeNode)).join('\n'), postBlocksToHtml(own));
  assert.ok(postBlocksToHtml(own).includes('href="https://example.com/?q=%22x%22&amp;y=%3Cz%3E"'), '주소는 URL 로 고친 값(따옴표 · 꺾쇠가 속성을 깨지 않음)');
});

test('입시정보 공개 버튼 검사(templateTexts) · 글 전용 글꼴(postGlyphs): 틀 자료 글자 · 고정 글자가 모두 든다', async () => {
  const { templateTexts } = await import('../post-template.ts');
  assert.deepEqual(templateTexts({ template: 'admission_info', template_data: { ...ADM, schools: [...ADM.schools, '  '], reference: '[가짜] 참고' } }), [
    { label: '어떤 내용인가요?', text: '[가짜] 2027학년도 과학고 전형 정리' },
    { label: '대상 학교', text: '[가짜] 경기북과학고\n[가짜] 인천과학고' },
    { label: '일정', text: '[가짜] 원서 접수\n[가짜] 1단계 발표' },
    { label: '일정 날짜 · 시간', text: '2027-04-01 2027-04-03 09:00\n2027-04-20 2027-04-20' },
    { label: '일정 덧붙임', text: '[가짜] 온라인 접수' },
    { label: '전형 요점', text: '[가짜] 1단계 서류 평가\n[가짜] 2단계 출석 면담' },
    { label: '출처', text: '[가짜] 모집 요강' },
  ]);
  const broken = templateTexts({ template: 'admission_info', template_data: { topic: 3, schools: 'x', schedules: [null, { label: '[가짜] 줄' }], source_name: '[가짜] 곳' } });
  assert.equal(broken.length, 7, '모양이 틀려도 칸은 모두 낸다');
  assert.equal(broken.find((x) => x.label === '일정')!.text, '[가짜] 줄');
  assert.equal(broken.find((x) => x.label === '출처')!.text, '[가짜] 곳');
  assert.deepEqual(templateTexts({ template: 'admission_info', template_data: null }), []);
  const { postGlyphs } = await import('../post-fonts.ts');
  const f = postGlyphs({ title: '제목', body: '## 소제목글자\n\n단락글자', images: [], attachments: [], template: 'admission_info', template_data: { ...ADM, source_name: '출처이름' } });
  for (const word of ['입시 한눈에', '대상 학교', '경기북과학고', '원서 접수', '4월 1일(목)', '온라인 접수', '바뀔 수 있으니', '전형 한눈에', '출처:', '출처이름', '(새 창)', '진단 테스트 예약', '단락글자']) {
    assert.ok(f.text.includes(word), `본문 글꼴: ${word}`);
  }
  for (const word of ['주요 일정', '전형 한눈에', '소제목글자', '입시 한눈에', '원서 접수', '진단 테스트 예약']) assert.ok(f.title.includes(word), `제목 글꼴: ${word}`);
  // 파손 자료는 그리지 않으므로 글꼴에도 넣지 않는다
  const none = postGlyphs({ title: '제목', body: '본문', images: [], attachments: [], template: 'admission_info', template_data: { ...ADM, topic: '' } });
  assert.doesNotMatch(none.text, /주요 일정|경기북과학고/);
});

// ── 자료로 만들기 W-I: 정리 그림(핵심 요점 points 0~3 · 주요 일정 띠 timeline 0~10, post-visuals.ts) ──────────

const PTS = ['[가짜] 요점 하나', '[가짜] <요점> & "둘"', '[가짜] 요점 셋'];
const TL = [
  { date: '2027-03-02', label: '[가짜] 새 학기 개강' },
  { date: '2027-03-10', end_date: '2027-03-12', label: '[가짜] <설명회> & "상담"' },
];

test('W-I 검증: points 0 · 1 · 3줄 통과, 4줄 · 61자 · 빈 줄 · 줄바꿈 · 보이지 않는 글자 · 방향 제어 · 글자 아님 거절', async () => {
  const { validateFacts } = await import('../post-template.ts');
  const { validateVisuals } = await import('../post-visuals.ts');
  const ok = (v: unknown) => validateVisuals({ points: v }, []);
  const bad = (v: unknown) => {
    const p: unknown[] = [];
    validateVisuals({ points: v }, p as never);
    return p.length;
  };
  assert.deepEqual(ok(undefined), {}, '열쇠 없음 = 빈 목록(열쇠째 뺀다)');
  assert.deepEqual(ok(null), {});
  assert.deepEqual(ok([]), {});
  assert.deepEqual(ok(['  [가짜] 하나  ']), { points: ['[가짜] 하나'] });
  assert.deepEqual(ok(PTS), { points: PTS });
  assert.deepEqual(ok(['가'.repeat(60)]), { points: ['가'.repeat(60)] }, '60자 통과');
  for (const v of [[...PTS, '[가짜] 넷'], ['가'.repeat(61)], [''], ['  '], ['a\nb'], ['a\rb'], ['​'], ['a‮b'], [3], 'x', { a: 1 }]) {
    assert.ok(bad(v) > 0, `거절: ${JSON.stringify(v)}`);
  }
  // 요점 상자 틀 검사에 붙어 있다: 걸리면 틀 검사 전체가 실패(→ 본문만 그림)
  for (const t of ['general_notice', 'class_look', 'study_note'] as const) {
    const base = t === 'general_notice' ? NOTICE : t === 'class_look' ? LOOK : NOTE;
    assert.equal(validateFacts(t, { ...base, points: PTS })!.ok, true, t);
    assert.equal(validateFacts(t, { ...base, points: [...PTS, 'x'] })!.ok, false, `${t} 4줄`);
    assert.deepEqual(validateFacts(t, base)!.data, base, `${t}: 열쇠가 없으면 결과 모양도 그대로`);
  }
});

test('W-I 검증: timeline 0 · 1 · 10건 통과, 11건 · 41자 · 잘못된 날짜 · end_date < date · 빈 제목 · 모양 틀림 거절', async () => {
  const { validateVisuals } = await import('../post-visuals.ts');
  const run = (v: unknown) => {
    const p: { row: number | null; item?: string; field: string | null; message: string }[] = [];
    const out = validateVisuals({ timeline: v }, p);
    return { out, p };
  };
  assert.deepEqual(run(undefined).out, {});
  assert.deepEqual(run([]).out, {});
  assert.deepEqual(run(TL).out, { timeline: TL });
  assert.deepEqual(run([{ date: '2027-03-02', end_date: '', label: ' [가짜] 한 건 ' }]).out, { timeline: [{ date: '2027-03-02', label: '[가짜] 한 건' }] }, '빈 끝나는 날은 열쇠째 뺀다');
  const ten = Array.from({ length: 10 }, (_, i) => ({ date: `2027-04-${String(i + 1).padStart(2, '0')}`, label: `[가짜] 일정 ${i + 1}` }));
  assert.equal(run(ten).p.length, 0, '10건 통과');
  assert.equal(run([{ date: '2027-01-01', label: '가'.repeat(40) }]).p.length, 0, '40자 통과');
  for (const v of [
    [...ten, { date: '2027-05-01', label: '[가짜] 열한째' }],
    [{ date: '2027-01-01', label: '가'.repeat(41) }],
    [{ date: '2027-02-30', label: '[가짜] 없는 날' }],
    [{ date: '2027-3-2', label: '[가짜] 모양' }],
    [{ date: '', label: '[가짜] 날짜 없음' }],
    [{ date: '2027-03-12', end_date: '2027-03-10', label: '[가짜] 거꾸로' }],
    [{ date: '2027-03-12', end_date: '2027-13-01', label: '[가짜] 끝 틀림' }],
    [{ date: '2027-03-12', label: '' }],
    [{ date: '2027-03-12', label: 'a\nb' }],
    [{ date: '2027-03-12', label: 7 }],
    [null],
    ['2027-03-12'],
    'x',
  ]) {
    assert.ok(run(v).p.length > 0, `거절: ${JSON.stringify(v).slice(0, 60)}`);
  }
  assert.deepEqual(run([{ date: '2027-02-30', label: '[가짜] 없는 날' }]).p[0], { row: 1, item: '주요 일정', field: '날짜', message: '"2027-02-30" — 날짜가 아닙니다.' });
});

test('W-I 그리기: 요점 상자 → 핵심 요점 → 주요 일정 → 본문 순서 · 빈 목록은 상자째 생략 · 틀리면 본문만(빈 상자 · 빈 ul · 빈 ol 0)', async () => {
  const { postBlocks, postToHtml } = await import('../post-template.ts');
  const { bodyToHtml } = await import('../post-body.ts');
  const opts = { reserveHref: '/reserve/?center=songdo&type=test' };
  const at = '2027-05-01T01:00:00.000Z';
  const r = postBlocks({ template: 'general_notice', template_data: { ...NOTICE, points: PTS, timeline: TL }, body: '[가짜] 안내', published_at: at }, opts);
  assert.deepEqual(r.blocks.map((b) => b.t), ['facts', 'facts', 'facts', 'p', 'h', 'list']);
  const html = postToHtml({ template: 'general_notice', template_data: { points: PTS.slice(0, 1), timeline: TL }, body: '' }, opts).body;
  assert.equal(
    html,
    '<section class="post-facts" aria-label="핵심 요점"><p class="post-facts__head"><span class="post-facts__title">핵심 요점</span></p>' +
      '<ul class="post-facts__pts"><li>[가짜] 요점 하나</li></ul></section>\n' +
      '<section class="post-facts" aria-label="주요 일정"><p class="post-facts__head"><span class="post-facts__title">주요 일정</span></p>' +
      '<ol class="post-tl"><li class="post-tl__i"><span class="post-tl__d">2027년 3월 2일(화)</span><span class="post-tl__t">[가짜] 새 학기 개강</span></li>' +
      '<li class="post-tl__i"><span class="post-tl__d">2027년 3월 10일(수) ~ 2027년 3월 12일(금)</span><span class="post-tl__t">[가짜] &lt;설명회&gt; &amp; "상담"</span></li></ol></section>',
    '기존 사실 상자가 비면 정리 그림만 · 공개 전이면 연도를 붙인다',
  );
  const same = postToHtml({ template: 'general_notice', template_data: { timeline: TL }, body: '', published_at: at }, opts).body;
  assert.match(same, /<span class="post-tl__d">3월 2일\(화\)<\/span>/, '공개 연도와 같으면 연도 없음');
  // 수업 살펴보기 · 우수 학습노트도 같은 자리(요점 상자 뒤 · 본문 앞), 예약 상자 규칙은 그대로
  const cl = postBlocks({ template: 'class_look', template_data: { ...LOOK, points: PTS }, body: '[가짜] 안내', published_at: at }, opts);
  assert.deepEqual(cl.blocks.map((b) => b.t), ['facts', 'facts', 'p', 'h', 'list', 'cta']);
  const sn = postBlocks({ template: 'study_note', template_data: { ...NOTE, timeline: TL }, body: '', published_at: at }, opts);
  assert.deepEqual(sn.blocks.map((b) => b.t), ['facts', 'facts', 'h', 'list', 'cta']);
  // 빈 목록: 상자째 없음
  for (const data of [{ ...NOTICE, points: [], timeline: [] }, { ...NOTICE, points: null, timeline: null }]) {
    const h = postToHtml({ template: 'general_notice', template_data: data, body: '[가짜] 본문', published_at: at }, opts).body;
    assert.doesNotMatch(h, /핵심 요점|주요 일정|post-facts__pts|post-tl/);
  }
  // 경계 밖 · 파손: 본문만
  const plain = bodyToHtml('[가짜] 본문').body;
  for (const data of [
    { points: [...PTS, '[가짜] 넷'] },
    { timeline: Array.from({ length: 11 }, () => TL[0]) },
    { timeline: [{ date: '2027-02-30', label: '[가짜] 없는 날' }] },
    { timeline: [{ date: '2027-03-12', end_date: '2027-03-10', label: '[가짜] 거꾸로' }] },
    { points: 'x' },
    { timeline: { date: '2027-03-02' } },
    '{"points":[',
    ['[가짜] 배열'],
  ]) {
    const h = postToHtml({ template: 'general_notice', template_data: data, body: '[가짜] 본문' }, opts);
    assert.equal(h.body, plain, `본문만: ${JSON.stringify(data).slice(0, 60)}`);
    assert.doesNotMatch(h.body, /<ul[^>]*><\/ul>|<ol[^>]*><\/ol>|post-facts/);
  }
  // 열쇠가 없는 기존 글은 W-I 전과 같은 마크업
  assert.doesNotMatch(postToHtml({ template: 'general_notice', template_data: NOTICE, body: '[가짜] 본문', published_at: at }, opts).body, /post-facts__pts|post-tl/);
});

test('W-I 저장 값(factsSaveData): 비면 열쇠 생략(기존 JSON 모양) · 채우면 함께 저장 · 정리 그림만 넣어도 저장', async () => {
  const { factsSaveData } = await import('../post-template.ts');
  assert.deepEqual(factsSaveData('general_notice', { ...NOTICE, points: [], timeline: [] }), NOTICE);
  assert.ok(!('points' in factsSaveData('class_look', { ...LOOK, points: null })!), 'null 도 열쇠 생략');
  assert.deepEqual(factsSaveData('study_note', { ...NOTE, points: PTS, timeline: TL }), { ...NOTE, points: PTS, timeline: TL });
  assert.deepEqual(factsSaveData('general_notice', { points: PTS.slice(0, 1) }), {
    kind: '', start_date: '', end_date: '', start_time: '', end_time: '', target: '', place: '', todos: [], points: PTS.slice(0, 1),
  });
  assert.equal(factsSaveData('general_notice', { points: [...PTS, 'x'] }), null, '걸리면 저장할 자료 없음');
});

test('W-I 두 출력(HTML 문자열 · DOM) 같은 마크업 — 요점 1 · 3줄 · 일정 1 · 10건 · 이스케이프 · 긴 낱말', async () => {
  const { postBlocks, postBlocksToHtml, postBlocksDom } = await import('../post-template.ts');
  const opts = { reserveHref: '/reserve/?center=songdo&type=test' };
  const doc = fakeDoc();
  const ten = Array.from({ length: 10 }, (_, i) => ({ date: `2027-04-${String(i + 1).padStart(2, '0')}`, label: `[가짜] 일정 ${i + 1}` }));
  for (const [template, data] of [
    ['general_notice', { points: PTS.slice(0, 1) }],
    ['general_notice', { ...NOTICE, points: PTS, timeline: TL }],
    ['class_look', { ...LOOK, timeline: ten }],
    ['study_note', { ...NOTE, points: ["[가짜] 'a' & b"], timeline: [{ date: '2027-01-01', label: '가'.repeat(40) }] }],
  ] as const) {
    const r = postBlocks({ template, template_data: data, body: '[가짜] 안내 & <b>', images: IMGS, published_at: '2027-05-01T01:00:00.000Z' }, opts);
    const fromDom = postBlocksDom(doc, r.blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
    assert.equal(quotes(fromDom), quotes(postBlocksToHtml(r.blocks)), template);
  }
});

test('W-I 공개 버튼 검사 · 글꼴: templateTexts 가 요점 · 일정 · 날짜를 내고(열쇠 있을 때만) · postGlyphs 가 두 글꼴에 넣는다', async () => {
  const { templateTexts } = await import('../post-template.ts');
  const base = templateTexts({ template: 'general_notice', template_data: NOTICE });
  assert.ok(!base.some((x) => x.label === '핵심 요점' || x.label === '주요 일정'), '열쇠가 없는 기존 글의 칸 목록은 그대로');
  const t = templateTexts({ template: 'class_look', template_data: { ...LOOK, points: ['[가짜] [자리표시] 요점', '  '], timeline: [...TL, null, { label: 3 }] } });
  assert.deepEqual(t.slice(-3), [
    { label: '핵심 요점', text: '[가짜] [자리표시] 요점' },
    { label: '주요 일정', text: '[가짜] 새 학기 개강\n[가짜] <설명회> & "상담"' },
    { label: '주요 일정 날짜', text: '2027-03-02\n2027-03-10 2027-03-12' },
  ]);
  const broken = templateTexts({ template: 'study_note', template_data: { ...NOTE, points: 'x', timeline: 'y' } });
  assert.deepEqual(broken.slice(-3).map((x) => x.text), ['', '', ''], '모양이 틀려도 칸은 낸다');
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: '본문', images: [], attachments: [], template: 'general_notice', template_data: { points: ['요점글자'], timeline: [{ date: '2027-03-02', label: '일정글자' }] } });
  for (const word of ['핵심 요점', '요점글자', '주요 일정', '일정글자', '3월 2일(화)']) {
    assert.ok(g.text.includes(word), `본문 글꼴: ${word}`);
    assert.ok(g.title.includes(word), `제목 글꼴: ${word}`);
  }
  const none = postGlyphs({ title: '제목', body: '본문', images: [], attachments: [], template: 'general_notice', template_data: { points: ['요점글자', 'a', 'b', 'c'] } });
  assert.doesNotMatch(none.text, /요점글자|핵심 요점/, '그리지 않는 자료는 글꼴에도 넣지 않는다');
});

// ── 접는 명단(post-body.ts roster — W-HUB 내신 우수자 명단) ─────────────────

const ROSTER_SRC = [
  '앞 문단',
  '',
  '::: 명단 펼침: 중1 · 2명',
  '| 이름 | 학교 | 학년 | 점수 |',
  '| --- | --- | --- | --- |',
  '| 가O진 | 가짜중학교 | 중1 | 100 |',
  '| 나OO윤 | <b>가짜</b> \\| 분교 | 중1 | 95.5 |',
  ':::',
  '',
  '::: 명단: 고등 · 1명',
  '| 이름 | 학교 | 학년 | 점수 |',
  '| --- | --- | --- | --- |',
  '| 다O | 가짜고등학교 | 고2 | 90 |',
  ':::',
  '뒤 문단',
].join('\n');

test('접는 명단: 여는 줄 + 표 + 닫는 줄 → <details>(펼침 표시) · 촘촘한 표(th scope=row), 칸 글자는 이스케이프', () => {
  const { blocks } = parseBody(ROSTER_SRC);
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'roster', 'roster', 'p']);
  const [, a, b] = blocks;
  assert.ok(a.t === 'roster' && b.t === 'roster');
  if (a.t !== 'roster' || b.t !== 'roster') return;
  assert.equal(a.open, true);
  assert.equal(b.open, false);
  assert.equal(a.table.rows.length, 2);
  const { body } = bodyToHtml(ROSTER_SRC);
  const html = body.split('\n');
  assert.equal(
    html[1],
    '<details class="post-roster" open=""><summary class="post-roster__head">중1 · 2명</summary><div class="post-roster__box"><table class="post-roster__table">' +
      '<thead><tr><th scope="col">이름</th><th scope="col">학교</th><th scope="col">학년</th><th scope="col">점수</th></tr></thead>' +
      '<tbody><tr><th scope="row">가O진</th><td>가짜중학교</td><td>중1</td><td>100</td></tr>' +
      '<tr><th scope="row">나OO윤</th><td>&lt;b&gt;가짜&lt;/b&gt; | 분교</td><td>중1</td><td>95.5</td></tr></tbody></table></div></details>',
  );
  assert.ok(html[2].startsWith('<details class="post-roster"><summary class="post-roster__head">고등 · 1명</summary>'));
});

test('접는 명단: 모양이 맞지 않으면 여는 줄 · 닫는 줄은 글자, 표는 보통 표(닫는 줄 없음 · 표 아님 · 칸 5개 · 사이 빈 줄)', () => {
  const types = (src: string) => parseBody(src).blocks.map((b) => b.t);
  const table = '| 이름 | 학교 |\n| --- | --- |\n| 가O | 가짜중학교 |';
  assert.deepEqual(types(`::: 명단: 묶음\n${table}`), ['p', 'table']);
  assert.deepEqual(types(`::: 명단: 묶음\n${table}\n뒤`), ['p', 'table', 'p']);
  assert.deepEqual(types('::: 명단: 묶음\n그냥 글\n:::'), ['p']);
  assert.deepEqual(types(`::: 명단: 묶음\n\n${table}\n:::`), ['p', 'table', 'p']);
  assert.deepEqual(types('::: 명단: 다섯\n| a | b | c | d | e |\n| --- | --- | --- | --- | --- |\n| 1 | 2 | 3 | 4 | 5 |\n:::'), ['p', 'table', 'p']);
  assert.deepEqual(types('::: 명단: 하나\n| a |\n| --- |\n| 1 |\n:::'), ['p', 'table', 'p']);
  assert.deepEqual(types(`::: 명단:\n${table}\n:::`), ['p', 'table', 'p'], '제목 없음');
  assert.deepEqual(types(`::: 명단: 묶음\n${table}\n:::`), ['roster']);
});

test('접는 명단: 칸 · 제목의 마크다운 · 링크 · 맨 주소는 글자 그대로(굵게 · 기울임 · 링크 없음) — 빌드 HTML 과 브라우저 DOM 같음', async () => {
  const src = [
    '::: 명단 펼침: **중1** · [2명](https://fake.invalid)',
    '| 이름 | 학교 | 학년 | 점수 |',
    '| --- | --- | --- | --- |',
    '| 가O | **굵은**중학교 | *중1* | 99 |',
    '| 나O | [가짜중학교](https://fake.invalid/a) | 중1 | https://fake.invalid/b |',
    ':::',
    '',
    '바깥 **굵게** 는 그대로',
  ].join('\n');
  const html = bodyToHtml(src).body;
  const roster = html.split('\n')[0];
  for (const tag of ['<strong', '<em', '<a ', 'href=']) assert.equal(roster.includes(tag), false, `${tag} ${roster}`);
  assert.ok(roster.includes('<summary class="post-roster__head">**중1** · [2명](https://fake.invalid)</summary>'), roster);
  assert.ok(roster.includes('<td>**굵은**중학교</td><td>*중1*</td>'), roster);
  assert.ok(roster.includes('<td>[가짜중학교](https://fake.invalid/a)</td><td>중1</td><td>https://fake.invalid/b</td>'), roster);
  assert.ok(html.includes('<strong>굵게</strong>'), '명단 밖 본문은 보통 규칙');
  const { blocksDom } = await import('../post-body.ts');
  const fromDom = blocksDom(fakeDoc(), parseBody(src).blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
  assert.equal(quotes(fromDom), quotes(html));
});

test('접는 명단: 빌드 HTML 과 브라우저 DOM 이 같은 마크업, 글꼴에 이름 · 학교 · 제목 글자가 든다', async () => {
  const { blocksDom } = await import('../post-body.ts');
  const { blocks } = parseBody(ROSTER_SRC);
  const doc = fakeDoc();
  const fromDom = blocksDom(doc, blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
  assert.equal(quotes(fromDom), quotes(bodyToHtml(ROSTER_SRC).body));
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: ROSTER_SRC, images: [], attachments: [] });
  for (const word of ['가O진', '가짜고등학교', '95.5']) assert.ok(g.text.includes(word), word);
  assert.ok(g.title.includes('중1 · 2명'), '묶음 제목은 제목 글꼴');
});

// ── 접는 문항표(post-body.ts questions — W-HUB 내신분석) ───────────────────

test('접는 문항표: 여는 줄 + 4~5칸 표 + 닫는 줄 → 늘 접힌 상자 안 문항 표, 칸은 글자 그대로 — 빌드 HTML 과 브라우저 DOM 같음', async () => {
  const src = [
    '::: 문항표: 전체 2문항 보기',
    '| 번호 | 난이도 | 유형 | 단원 | 메모 |',
    '| --- | --- | --- | --- | --- |',
    '| 1 | 하 | 일반/교과 | **함수** \\| 활용 | <b>메모</b> https://fake.invalid/a |',
    '| 2 | 상 | 융합 | 도형 |  |',
    ':::',
  ].join('\n');
  const html = bodyToHtml(src).body;
  assert.equal(
    html,
    '<details class="post-roster"><summary class="post-roster__head">전체 2문항 보기</summary><div class="post-roster__box"><table class="post-qtable" role="table">' +
      '<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">번호</th><th scope="col" role="columnheader">난이도</th><th scope="col" role="columnheader">유형</th><th scope="col" role="columnheader">단원</th><th scope="col" role="columnheader">메모</th></tr></thead>' +
      '<tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader">1</th><td role="cell">하</td><td role="cell">일반/교과</td><td role="cell">**함수** | 활용</td><td role="cell">&lt;b&gt;메모&lt;/b&gt; https://fake.invalid/a</td></tr>' +
      '<tr role="row"><th scope="row" role="rowheader">2</th><td role="cell">상</td><td role="cell">융합</td><td role="cell">도형</td><td role="cell"></td></tr></tbody></table></div></details>',
  );
  const { blocksDom } = await import('../post-body.ts');
  const fromDom = blocksDom(fakeDoc(), parseBody(src).blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n');
  assert.equal(quotes(fromDom), quotes(html));
  const { postGlyphs } = await import('../post-fonts.ts');
  const g = postGlyphs({ title: '제목', body: src, images: [], attachments: [] });
  assert.ok(g.title.includes('전체 2문항 보기') && g.text.includes('융합'));
  // 검색 · 공유 설명에는 누르는 말 · 기호가 나오지 않는다
  assert.equal(plainText(`첫 문장\n${src}\n끝 문장`), '첫 문장 끝 문장');
});

test('접는 문항표: 번호가 글인 문항이 있을 때만 번호 칸을 넓히는 이름이 붙고, 빈 칸도 자리를 지킨다', async () => {
  const src = (no: string) => `::: 문항표: 전체 1문항 보기\n| 번호 | 난이도 | 유형 | 단원 |\n| --- | --- | --- | --- |\n| ${no} |  | 융합 | 도형 |\n:::`;
  assert.ok(bodyToHtml(src('1')).body.includes('<table class="post-qtable" role="table">'));
  const named = bodyToHtml(src('서답형 1')).body;
  assert.ok(named.includes('<table class="post-qtable post-qtable--named" role="table">'));
  assert.ok(named.includes('<th scope="row" role="rowheader">서답형 1</th><td role="cell"></td><td role="cell">융합</td>'));
  const { blocksDom } = await import('../post-body.ts');
  assert.equal(quotes(blocksDom(fakeDoc(), parseBody(src('서답형 1')).blocks).map((n) => serialize(n as unknown as FakeNode)).join('\n')), quotes(named));
});

test('접는 문항표: 모양이 맞지 않으면(닫는 줄 없음 · 3칸 · 6칸 · 제목 없음) 여는 줄은 글자, 표는 보통 표', () => {
  const types = (src: string) => parseBody(src).blocks.map((b) => b.t);
  const table = (n: number) => ['a', '---', '1'].map((c) => `|${` ${c} |`.repeat(n)}`).join('\n');
  assert.deepEqual(types(`::: 문항표: 묶음\n${table(5)}\n:::`), ['questions']);
  assert.deepEqual(types(`::: 문항표: 묶음\n${table(4)}\n:::`), ['questions']);
  assert.deepEqual(types(`::: 문항표: 묶음\n${table(5)}`), ['p', 'table']);
  assert.deepEqual(types(`::: 문항표: 묶음\n${table(3)}\n:::`), ['p', 'table', 'p']);
  assert.deepEqual(types(`::: 문항표: 묶음\n${table(6)}\n:::`), ['p', 'table', 'p']);
  assert.deepEqual(types(`::: 문항표:\n${table(5)}\n:::`), ['p', 'table', 'p']);
});

test('방문자 고정 안내 문구: 공지 갈래 말투(부드러운 합니다체)로 막힘 · 반말 · 되풀이 없음(docs/19 0-3)', async () => {
  const { toneCheck } = await import('../tone.ts');
  const { EVENT_GONE_NOTE, eventNoteText, gradeMismatchNotice } = await import('../post-event.ts');
  const { RESERVE_CTA } = await import('../post-template.ts');
  const { ADM_TEXT } = await import('../post-admission.ts');
  const texts = [
    EVENT_GONE_NOTE,
    RESERVE_CTA.text,
    ADM_TEXT.change.replace(/^※ /, ''),
    eventNoteText({ kind: 'briefing' }, 'past'),
    gradeMismatchNotice({ kind: 'briefing', target_grades: ['초5', '초6', '중1'] }, '초4'),
  ];
  for (const t of texts.map((x) => x ?? '')) {
    assert.ok(t, '문구가 있다');
    const hits = toneCheck({ title: '', body: t }, { genre: 'notice' }).hits;
    assert.deepEqual(hits.filter((h) => h.level === 'block').map((h) => h.rule), [], t);
    // 기계적으로 읽히던 꼴: 명령만 하는 "~해 주세요." 맺음 · "그래도" 덧붙임 · 짧은 사실 문장 "~확인합니다."
    assert.ok(!/그래도 예약|수준을 확인합니다|신청해 주세요\./.test(t), t);
  }
  assert.match(ADM_TEXT.change, /바뀔 수 있으니, /);
});
