/**
 * 관리자 화면 맞대 보기 1225: 같은 일은 화면마다 같은 쉬운 말로 — 소스의 글자 상수(주석 빼고)에 정한 말과 다른 낱말 · 개발 낱말이 없는지 본다.
 * 화면을 열지 않으므로 드물게 나오는 글(서버 준비 전 · 연결 실패 등)까지 본다. 보이는 모양은 scripts/admin-audit/same.e2e.mjs 가 본다.
 * 실행: node --test src/lib/admin/__tests__/plain-words.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { headRequest, requestText } from '../requester.ts';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** 쓰지 않는 말 → 쓰는 말. except: 그 파일은 까닭이 있어 뺀다 */
const RULES: { bad: RegExp; use: string; except?: Record<string, string> }[] = [
  { bad: /입력(하세요|해 주세요|해야)/, use: '적으세요(날짜 · 목록은 고르세요)' },
  { bad: /선택(하세요|해 주세요)/, use: '고르세요' },
  { bad: /미리 보기/, use: '미리보기' },
  { bad: /새로고침|새로 고침 (한|해)|새로 고쳐 (보|확인)/, use: '새로 고침 · 새로 고침하세요' },
  { bad: /삭제/, use: '지우기 · 지움', except: { 'src/lib/admin/logs.ts': '활동 로그의 작업 이름 — 같은 줄에 보이는 DB 기록 글("글 삭제: …", supabase/audit-logs.sql)과 같은 말' } },
  { bad: /초기화/, use: '조건 지우기' },
  { bad: /역할/, use: '권한' },
  { bad: /상세/, use: '자세히', except: { 'src/lib/admin/label-words.ts': '자료 글의 칸 이름을 알아보는 낱말 목록 — 화면에 보이지 않는다' } },
  { bad: /다시 해 (보|주)|다시 시도해 (보|주)|잠시 후/, use: '(잠시 뒤) 다시 시도하세요' },
  { bad: /전체 센터|(센터|학년|과목|방식|시간) 고르기$/, use: '거르기의 첫 줄은 "전체", 넣는 칸의 첫 줄은 "○○를 고르세요"' },
  { bad: /카테고리/, use: '구분 · 분류' },
  { bad: /검토 요청|반려|비공개|통합 관리자|업로드|에러/, use: '확인 요청 · 돌려보내기 · 내리기(숨기기) · 총괄 관리자 · 올리기 · 오류' },
  { bad: /\$\{[^}]*\} (요청|보냄|입력)$/, use: '이름을 앞에: "요청 2026. 12. 06. 14:10"' },
  // 개발 낱말
  { bad: /Supabase|PUBLIC_|함수|배포(되지| 여부)|빌드|(^|[^A-Za-z])DB([^A-Za-z]|$)|적용 전|표가 아직|정수|서버 설정|스키마/, use: '쉬운 말(서버에 아직 없습니다 · 사이트 다시 만들기 · 숫자 …)' },
  { bad: /\((서버 )?[A-Za-z]+[_-][A-Za-z_-]+\)/, use: '코드 이름을 괄호로 붙이지 않는다' },
];

/** 소스 하나의 글자 상수(한글이 든 것). 끼워 넣는 글(`${…}`)은 소스 꼴 그대로 */
function texts(file: string, source: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node): void => {
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) && /[가-힣]/.test(n.getText())) {
      out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, text: n.getText().slice(1, -1) });
    }
    if (ts.isTemplateExpression(n)) n.templateSpans.forEach((s) => visit(s.expression));
    else ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function problems(file: string, source: string): string[] {
  return texts(file, source).flatMap(({ line, text }) =>
    RULES.filter((r) => r.bad.test(text) && !r.except?.[file]).map((r) => `${file}:${line} "${text.slice(0, 60)}" → ${r.use}`),
  );
}

test('규칙 자가 확인: 정한 말은 지나가고 다른 말은 걸린다', () => {
  const at = (s: string) => problems('x.ts', s).length;
  assert.equal(at("const a = '제목을 적으세요.'; // 제목을 입력하세요"), 0, '주석은 보지 않는다');
  assert.equal(at("const a = '제목을 입력하세요.';"), 1);
  assert.equal(at("const a = '학년을 선택해 주세요.';"), 1);
  assert.equal(at('const a = `${when} 요청`;'), 1);
  assert.equal(at('const a = `요청 ${when}`;'), 0);
  assert.equal(at("const a = '아직 서버에 없습니다(ai-write).';"), 1);
  assert.equal(at("const a = '틀은 아직 열지 않았습니다(AI_WRITE_TEMPLATES).';"), 1);
  assert.equal(at("const a = '화면을 새로 고침하세요.';"), 0);
  // PR 385 채점: 이 말들로 되돌려도 지나갔다
  assert.equal(at("const a = '상세';"), 1);
  assert.equal(at("const a = '자세히';"), 0);
  for (const s of ['잠시 뒤 다시 해 보세요.', '다른 앱을 닫고 다시 해 주세요.', '잠시 뒤 다시 시도해 주세요.', '잠시 후 다시 시도하세요.', '목록을 새로 고쳐 확인하세요.', '전체 센터', '센터 고르기']) assert.equal(at(`const a = '${s}';`), 1, s);
  for (const s of ['잠시 뒤 다시 시도하세요.', '다시 시도', '다시 시도해 3명을 바꿨습니다.', '센터를 고르세요']) assert.equal(at(`const a = '${s}';`), 0, s);
});

test('관리자 화면 소스: 같은 일은 같은 말로 · 개발 낱말 없음', () => {
  const dir = path.join(ROOT, 'src/lib/admin');
  const files = (readdirSync(dir, { recursive: true }) as string[])
    .map((f) => `src/lib/admin/${f.replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('.ts') && !f.includes('__tests__'));
  assert.ok(files.length > 50, `소스 ${files.length}개만 찾음`);
  assert.deepEqual(files.flatMap((f) => problems(f, readFileSync(path.join(ROOT, f), 'utf8'))), []);
});

test('요청 시각은 어느 화면이나 이름을 앞에', () => {
  assert.equal(requestText('staff', 'T'), '요청 T · 센터 관리자');
  assert.equal(headRequest('staff', 'T'), '센터 관리자 · 요청 T');
});
