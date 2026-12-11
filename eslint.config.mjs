/**
 * 코드 규칙 검사(npm run check:lint). AGENTS.md 의 글 규칙 중 코드 구조로 판단할 수 있는 것을 강제한다.
 * 오류 문구는 "왜 금지인지 + 무엇으로 고칠지"를 담는다.
 */
import astro from 'eslint-plugin-astro';
import tseslint from 'typescript-eslint';

// 방문자 제출 표. 수강신청(course_applications)은 원장님 결정(2026-11-30)으로 쓰지 않는다.
const PUBLIC_SUBMIT_TABLES = '/^(inquiries)$/';

const insertThenSelect = (path) =>
  `CallExpression[callee.property.name="select"][callee.object.callee.property.name="insert"][${path}.arguments.0.value=${PUBLIC_SUBMIT_TABLES}]`;

export default [
  {
    // public/admin/vendor: 같이 둔 남의 파일(받은 그대로 — 고치지 않으므로 검사하지 않음, 그 폴더 README.md)
    ignores: ['dist/**', 'node_modules/**', '.astro/**', 'reports/**', 'design/**', 'scripts/check/fixtures/**', 'public/admin/vendor/**'],
  },
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts,astro}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@supabase/supabase-js',
              importNames: ['createClient'],
              message:
                'createClient 는 src/lib/supabase.ts 에서만 부를 수 있습니다. 클라이언트가 여러 개 생기면 키·세션 설정이 갈라지기 때문입니다. src/lib/supabase.ts 의 getSupabase()를 쓰세요.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          // supabase.from('inquiries').insert(row).select()
          selector: insertThenSelect('callee.object.callee.object'),
          message:
            'inquiries 에 .insert() 뒤 .select() 를 붙일 수 없습니다. 방문자(anon)는 조회 권한이 없어 제출 자체가 실패합니다(docs/07). .insert(row) 만 호출하고 결과는 error 여부로 판단하세요.',
        },
      ],
    },
  },
  {
    files: ['src/lib/supabase.ts'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
];
