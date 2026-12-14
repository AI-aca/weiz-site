/**
 * route-map.json 의 시험 이름 대조 — 채점(score.mjs findTests)은 기록된 시험 이름이 route-map 의 test 로 "시작하는지"로 찾는다.
 * 시험 이름을 바꾸고 route-map 을 고치지 않으면 채점이 "시험을 찾지 못함"을 실패로 세어 F3 "권한 시험 실패(위반 의심)" 같은
 * 잘못된 표시가 나온다(예: admin-mock "센터 정보:" → "센터 정보 360px: …"). 브라우저를 띄우지 않고 시험 파일의 글자만 읽어 대조한다.
 *
 * 대조 방법: run 마다 collect.mjs STEPS 의 시험 파일과 그 파일이 부르는 상대 경로 파일을 읽어
 *   - 이름: scenario · test · it · describe 의 첫 인자(바로 쓴 문자열 · 템플릿)
 *   - 자리값: 같은 파일들의 모든 문자열 값과 숫자
 * 를 모으고, route-map 의 test 가 어떤 이름의 앞부분과 맞는지 본다. 템플릿의 ${…} 자리는 자리값 가운데 하나로 채운다
 * (예: `센터 정보 ${w}px:` 는 WIDTHS 의 360 으로 "센터 정보 360px:". 틀 이름이 '학급개설안내' → '개강반' 으로 바뀌면 옛 이름은 맞지 않는다).
 *   node --test scripts/quality/route-map.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { STEPS } from './collect.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 템플릿 ${…} 자리 표시(이름 글자에 나오지 않는 글자) */
export const HOLE = '\u0000';
/** 시험 이름을 받는 부름 바로 뒤(첫 인자 자리) */
const NAME_CALL = /(?:^|[^\w.$])(?:scenario|test|it|describe)(?:\.(?:only|skip|todo))?\s*\(\s*$/;

/**
 * 소스 글에서 시험 이름과 자리값을 뽑는다. 순수 함수.
 * @returns {{ names: string[], values: string[] }} names 의 ${…} 는 HOLE 한 글자
 */
export function scan(src) {
  const names = [];
  const values = new Set();
  let i = 0;
  const n = src.length;
  const readQuoted = (q) => {
    let s = '';
    i += 1;
    while (i < n && src[i] !== q && src[i] !== '\n') {
      if (src[i] === '\\') {
        s += src[i + 1] ?? '';
        i += 2;
      } else {
        s += src[i];
        i += 1;
      }
    }
    i += 1;
    values.add(s);
    return s;
  };
  const readTemplate = () => {
    let s = '';
    i += 1;
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') {
        s += src[i + 1] ?? '';
        i += 2;
      } else if (src[i] === '$' && src[i + 1] === '{') {
        // ${ … } 를 건너뛴다(안의 문자열 · 템플릿은 자리값으로 모은다)
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          const c = src[i];
          if (c === '`') readTemplate();
          else if (c === "'" || c === '"') readQuoted(c);
          else {
            if (c === '{') depth += 1;
            else if (c === '}') depth -= 1;
            i += 1;
          }
        }
        s += HOLE;
      } else {
        s += src[i];
        i += 1;
      }
    }
    i += 1;
    if (!s.includes(HOLE)) values.add(s);
    return s;
  };
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i += 1;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (c === '`' || c === "'" || c === '"') {
      const named = NAME_CALL.test(src.slice(Math.max(0, i - 40), i));
      const lit = c === '`' ? readTemplate() : readQuoted(c);
      if (named && lit) names.push(lit);
    } else {
      i += 1;
    }
  }
  for (const m of src.matchAll(/\b\d+\b/g)) values.add(m[0]);
  values.delete('');
  return { names, values: [...values] };
}

/** 이름(HOLE 포함) name 의 자리를 values 로 채운 이름 가운데 prefix 로 시작하는 것이 있는가. 순수 함수 */
export function canStartWith(name, prefix, values = []) {
  const parts = name.split(HOLE);
  const fit = (p, k) => {
    const part = parts[k];
    if (p.length <= part.length) return part.startsWith(p);
    if (!p.startsWith(part) || k === parts.length - 1) return false;
    const rest = p.slice(part.length);
    // 자리값 안에서 prefix 가 끝나거나, 자리값 뒤로 이어서 맞는다
    return values.some((v) => v.startsWith(rest) || (rest.startsWith(v) && fit(rest.slice(v.length), k + 1)));
  };
  return fit(prefix, 0);
}

/** 시험 파일과 그 파일이 부르는 상대 경로 파일(저장소 안) */
export function sourceFiles(entry, root = ROOT) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:from\s+|import\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const next = path.resolve(path.dirname(file), m[1]);
      if (next.startsWith(root) && !next.includes(`${path.sep}node_modules${path.sep}`)) visit(next);
    }
  };
  visit(path.resolve(root, entry));
  return [...seen];
}

/** route-map 의 모든 { where, run, test } (경로 flows + site 시험) */
export function flowsOf(map) {
  const list = [];
  for (const [name, r] of Object.entries(map.routes ?? {})) for (const f of r.flows ?? []) list.push({ where: `routes.${name}`, ...f });
  for (const [key, arr] of Object.entries(map.site ?? {})) if (Array.isArray(arr)) for (const f of arr) list.push({ where: `site.${key}`, ...f });
  return list;
}

/** 찾지 못한 { where, run, test } 목록. byRun: run → { names, values } */
export function missingFlows(map, byRun) {
  return flowsOf(map).filter((f) => {
    const r = byRun[f.run];
    return !r || !r.names.some((name) => canStartWith(name, f.test, r.values));
  });
}

test('이름 · 자리값 뽑기와 앞부분 대조(자가 시험)', () => {
  const src = [
    "const WIDTHS = [360, 1280]; const TPL = [{ label: '개강반' }, { label: '일반 공지' }];",
    "scenario('센터 정보 360px: 자기 센터만', f); // scenario('주석 안')",
    'for (const w of WIDTHS) await scenario(`입시정보 AI ${w}px: 접힌 칸`, f);',
    'for (const t of TPL) scenario(`글 만들기 ${w}px 운영실 · ${t.label}: 틀 고르기`, f);',
    "test(\"a\\\"b\", f); assert.ok(x, '센터 정보: 단언 글'); t.test('하위 시험', f);",
  ].join('\n');
  const { names, values } = scan(src);
  assert.deepEqual(names, ['센터 정보 360px: 자기 센터만', `입시정보 AI ${HOLE}px: 접힌 칸`, `글 만들기 ${HOLE}px 운영실 · ${HOLE}: 틀 고르기`, 'a"b']);
  for (const v of ['360', '1280', '개강반', '일반 공지', '센터 정보: 단언 글']) assert.ok(values.includes(v), v);
  const ok = (i, p) => canStartWith(names[i], p, values);
  assert.ok(ok(0, '센터 정보 360px:'));
  assert.ok(!ok(0, '센터 정보:'), '바뀐 이름(센터 정보:)을 찾았다고 함');
  assert.ok(ok(1, '입시정보 AI 1280px:'));
  assert.ok(ok(1, '입시정보 AI 12'), '자리값 중간에서 끝나는 앞부분');
  assert.ok(!ok(1, '입시정보 AI 768px:'), '파일에 없는 폭');
  assert.ok(!ok(1, '입시정보 AI 1280px 원장님:'));
  assert.ok(ok(2, '글 만들기 360px 운영실 · 개강반:'));
  assert.ok(!ok(2, '글 만들기 360px 운영실 · 학급개설안내:'), '바뀐 틀 이름(학급개설안내)을 찾았다고 함');
  const map = { routes: { a: { flows: [{ run: 'x', test: '센터 정보 360px:' }] } }, site: { permissionTests: [{ run: 'x', test: '센터 정보:' }, { run: 'y', test: '아무' }] } };
  assert.deepEqual(
    missingFlows(map, { x: { names, values } }).map((f) => `${f.where} ${f.test}`),
    ['site.permissionTests 센터 정보:', 'site.permissionTests 아무'],
  );
});

test('route-map.json 의 시험 이름이 모두 실제 시험 이름과 맞음', () => {
  const map = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'quality', 'route-map.json'), 'utf8'));
  const byRun = {};
  for (const run of new Set(flowsOf(map).map((f) => f.run))) {
    const step = STEPS.find((s) => s.id === run);
    assert.ok(step, `route-map 의 run "${run}" 이 collect.mjs STEPS 에 없음`);
    const entries = step.cmd.filter((a) => /\.(mjs|ts|js)$/.test(a) && !a.startsWith('scripts/'));
    assert.ok(entries.length, `run "${run}" 의 시험 파일을 STEPS 에서 찾지 못함: ${step.cmd.join(' ')}`);
    const scans = entries.flatMap((e) => sourceFiles(e)).map((f) => scan(readFileSync(f, 'utf8')));
    byRun[run] = { names: scans.flatMap((s) => s.names), values: [...new Set(scans.flatMap((s) => s.values))] };
  }
  assert.deepEqual(
    missingFlows(map, byRun).map((f) => `${f.where}: ${f.run} "${f.test}"`),
    [],
    '시험 이름이 바뀌었으면 scripts/quality/route-map.json 의 test 를 지금 이름의 앞부분으로 고친다',
  );
});
