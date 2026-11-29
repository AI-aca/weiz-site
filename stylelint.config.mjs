/**
 * CSS 규칙 검사(npm run check:style). AGENTS.md 의 글 규칙을 기계 검사로 강제한다.
 * 오류 문구는 "왜 금지인지 + 무엇으로 고칠지"를 담는다.
 * .astro 의 style="…" 속성도 postcss-html 로 함께 검사한다. style={식}·SVG fill/stroke 는 scripts/check/rules.mjs 가 맡는다.
 */

const COLOR_REASON =
  '본사 CI 수령 시 src/styles/tokens.css 의 값만 바꿔 전체 색을 바꾸기 위해서입니다. var(--c-…) 토큰을 쓰고, 투명도는 color-mix(in srgb, var(--c-…) 40%, transparent)로 만드세요.';

/** @type {import('stylelint').Config} */
export default {
  overrides: [
    {
      files: ['**/*.astro', '**/*.html'],
      customSyntax: 'postcss-html',
    },
    {
      // 색 값의 유일한 출처. 여기서만 색을 직접 쓴다.
      files: ['src/styles/tokens.css'],
      rules: {
        'color-no-hex': null,
        'color-named': null,
        'function-disallowed-list': null,
      },
    },
  ],
  rules: {
    'color-no-hex': [
      true,
      { message: `hex 색상은 컴포넌트에 쓸 수 없습니다. ${COLOR_REASON}` },
    ],
    'color-named': [
      'never',
      { message: `색 이름(red, white 등)은 쓸 수 없습니다. ${COLOR_REASON}` },
    ],
    'function-disallowed-list': [
      ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch'],
      { message: `색 함수로 색을 직접 만들 수 없습니다. ${COLOR_REASON}` },
    ],
    'unit-disallowed-list': [
      ['rem'],
      {
        message:
          'rem 단위는 쓸 수 없습니다. 저장소 소유자 규칙으로 크기는 px 로 통일합니다. px 값이나 tokens.css 의 크기 변수(--fs-…)를 쓰세요.',
      },
    ],
    'media-feature-name-disallowed-list': [
      ['max-width', 'max-device-width'],
      {
        message:
          'max-width 미디어쿼리는 쓸 수 없습니다. 360px 모바일을 기본으로 쓰고 넓은 화면만 덧붙이는 구조(docs/09)를 지키기 위해서입니다. 모바일 값을 기본 규칙에 두고 @media (min-width: 768px) / (min-width: 1024px)로 넓히세요.',
      },
    ],
    'media-feature-range-notation': [
      'prefix',
      {
        message:
          '범위 표기(width < 768px 등)는 쓸 수 없습니다. 최대 폭 조건이 숨어 들어오는 것을 막기 위해서입니다. @media (min-width: …) 형식을 쓰세요.',
      },
    ],
  },
  ignoreFiles: ['dist/**', 'node_modules/**', 'design/**'],
};
