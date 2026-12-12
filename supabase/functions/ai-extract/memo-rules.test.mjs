/**
 * memo-rules.ts(서버 복사본)가 원본 src/lib/admin/memo-parse.ts 와 같은지 본다(PR #112 재작업 막음 4 — 화면 규칙과 100% 같게).
 * 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DAYS } from '../../../src/lib/post-template.ts';
import { NL_KIND_ORDER, NL_KINDS } from '../../../src/lib/post-newsletter.ts';
import * as copy from './memo-rules.ts';
import * as orig from '../../../src/lib/admin/memo-parse.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const MARK = '// ── 원본 src/lib/admin/memo-parse.ts 29행부터 그대로 ──\n';
const ORIG_FROM = 29;

test('memo-rules.ts 의 표시 줄 뒤 글자는 원본 memo-parse.ts 29행부터 끝까지와 같다(줄바꿈 차이만 같게 본다)', async () => {
  const c = lf(await readFile(path.join(here, 'memo-rules.ts'), 'utf8'));
  const o = lf(await readFile(path.join(root, 'src/lib/admin/memo-parse.ts'), 'utf8'));
  const at = c.indexOf(MARK);
  assert.ok(at > 0, '표시 줄이 있어야 한다');
  const body = c.slice(at + MARK.length);
  const src = o.split('\n').slice(ORIG_FROM - 1).join('\n');
  assert.equal(body, src, '원본을 고쳤으면 memo-rules.ts 도 같게 맞추세요');
  // 원본 28행까지는 머리 주석 · import 뿐(옮기지 않은 줄에 코드가 없다)
  const head = o.split('\n').slice(0, ORIG_FROM - 1);
  for (const line of head) assert.ok(/^(?:\/\*\*|\s\*|\s\*\/|import\s|$)/.test(line), `원본 머리에 코드 줄: ${line}`);
});

test('memo-rules.ts 머리에 적은 값은 원본이 가져오는 값과 같다(DAYS · NlKind)', async () => {
  const c = lf(await readFile(path.join(here, 'memo-rules.ts'), 'utf8'));
  const days = /const DAYS = \[([^\]]*)\] as const;/.exec(c);
  assert.ok(days);
  assert.deepEqual(JSON.parse(`[${days[1].replace(/'/g, '"')}]`), [...DAYS]);
  const nl = /type NlKind = ([^;]*);/.exec(c);
  assert.ok(nl);
  const kinds = nl[1].split('|').map((x) => x.trim().replace(/'/g, ''));
  assert.deepEqual([...kinds].sort(), [...NL_KIND_ORDER].sort());
  assert.deepEqual([...kinds].sort(), Object.keys(NL_KINDS).sort());
  // 원본 import 목록이 바뀌면(새 의존) 이 머리도 다시 봐야 한다
  const o = lf(await readFile(path.join(root, 'src/lib/admin/memo-parse.ts'), 'utf8'));
  const imports = o.split('\n').filter((l) => l.startsWith('import '));
  assert.deepEqual(imports, [
    "import { AI_INPUT_LIMITS } from '../ai-guard.ts';",
    "import { formatKoDate } from '../tone.ts';",
    "import { DAYS, type ClassRow } from '../post-template.ts';",
    "import type { NlKind } from '../post-newsletter.ts';",
    "import { emailPattern, phonePattern } from '../privacy-patterns.ts';",
  ]);
});

test('memo-rules.ts 와 원본은 같은 이름을 내보내고, 같은 메모를 같게 읽는다', () => {
  assert.deepEqual(Object.keys(copy).sort(), Object.keys(orig).sort());
  const base = '2026-12-12';
  const memos = [
    '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시',
    '[가짜] 중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤',
    '[가짜] 예비중1 월~금 오후 2시~4시 2027년 1월 4일~8일 장소: 3층 강의실 정원 20명',
    '[가짜] 과학고 입시 설명회 1/2 할인 내신 평균 1.5등급 금일 휴원 안내 중1 역사반',
  ];
  for (const m of memos) {
    assert.deepEqual(copy.readMemo(m, { base }), orig.readMemo(m, { base }), m);
    assert.deepEqual(copy.readClasses(m, { base }), orig.readClasses(m, { base }), m);
  }
});
