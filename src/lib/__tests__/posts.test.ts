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
import { bodyToHtml, parseBody, parseInline } from '../post-body.ts';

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
