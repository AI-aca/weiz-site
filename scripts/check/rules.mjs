/**
 * stylelint·eslint 로 표현하기 어려운 저장소 규칙(AGENTS.md)을 검사한다.
 * 각 규칙은 (상대 경로, 파일 내용) → 위반 목록 을 돌려주는 순수 함수라서 selftest.mjs 가 예시 코드로 시험한다.
 * 오류 문구는 "왜 금지인지 + 무엇으로 고칠지"를 담는다.
 */
import path from 'node:path';
import { BANNED_PHRASES, blankCourseLevel, NOTABLE_HEADING, NOTE_HEADING_RE } from '../../src/lib/content-rules.ts';
import { PROMPT_MARKER } from '../../supabase/functions/_shared/prompt-marker.ts';
import { checkRemovedFeatures, isRemovedFeaturesTarget } from './removed-features.mjs';
import { checkEventNames, isEventNamesTarget } from './event-names.mjs';
import { checkInvokeSignal, checkSupabaseTimeout, isInvokeTarget } from './fetch-timeout.mjs';
import { findExaggeration } from '../../src/lib/tone.ts';

/** banned-phrases 가 보지 않는 목록 파일(금지 · 과장 낱말을 그대로 적은 곳) */
const BANNED_LIST_FILES = new Set(['src/lib/content-rules.ts', 'src/lib/tone.ts', 'src/lib/__tests__/tone.test.mjs']);

/** @typedef {{ line: number, message: string }} Finding */
/** @typedef {{ id: string, scope: 'src' | 'both', applies: (file: string) => boolean, check: (file: string, text: string) => Finding[] }} Rule */

const CODE_EXT = /\.(astro|ts|tsx|js|mjs|cjs)$/;
const MARKUP_EXT = /\.(astro|html)$/;
const TEXT_EXT = /\.(astro|html|ts|tsx|js|mjs|cjs|css|json|md|txt|xml|svg|webmanifest)$/;

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

/** 줄 번호가 유지되도록 구간을 공백으로 지운다(줄바꿈은 남긴다). */
function blank(text, start, end) {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, ' ') + text.slice(end);
}

/** .astro/.html 에서 프런트매터·<script>·<style> 을 지워 마크업만 남긴다. */
export function markupOnly(file, text) {
  let out = text;
  if (file.endsWith('.astro')) {
    const fm = /^\s*---\r?\n[\s\S]*?\r?\n---/.exec(out);
    if (fm) out = blank(out, fm.index, fm.index + fm[0].length);
  }
  for (const re of [/<script\b[\s\S]*?<\/script>/gi, /<style\b[\s\S]*?<\/style>/gi]) {
    let m;
    while ((m = re.exec(out))) out = blank(out, m.index, m.index + m[0].length);
  }
  return out;
}

/** 속성 값 목록: name="v" | name='v' | name={expr}(중괄호 균형 맞춤). */
export function attributes(markup, names) {
  const result = [];
  const re = new RegExp(`(?<![\\w-])(${names.join('|')})\\s*=\\s*`, 'gi');
  let m;
  while ((m = re.exec(markup))) {
    const start = re.lastIndex;
    const open = markup[start];
    let value = null;
    let end = start;
    if (open === '"' || open === "'") {
      end = markup.indexOf(open, start + 1);
      if (end < 0) continue;
      value = markup.slice(start + 1, end);
    } else if (open === '{') {
      let depth = 0;
      for (end = start; end < markup.length; end += 1) {
        if (markup[end] === '{') depth += 1;
        else if (markup[end] === '}' && --depth === 0) break;
      }
      value = markup.slice(start + 1, end);
    }
    if (value !== null) result.push({ name: m[1].toLowerCase(), value, index: start, expression: open === '{' });
    re.lastIndex = end + 1;
  }
  return result;
}

const HEX = /#[0-9a-fA-F]{3,8}\b/;
// 숫자 뒤 또는 템플릿 값(${…}) 뒤에 붙은 rem
const REM = /(?:\d|\})rem\b/;
const COLOR_FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\s*\(/i;
const COLOR_REASON =
  '본사 CI 수령 시 src/styles/tokens.css 의 값만 바꿔 전체 색을 바꾸기 위해서입니다. var(--c-…) 토큰(SVG 는 currentColor)을 쓰세요.';

/** 줄을 유지하며 지운다(줄바꿈은 남김) */
const spaces = (s) => s.replace(/[^\n]/g, ' ');
/** 문장이 끊기는 태그(블록 · 목록 · 표 · 단추 · 링크). 이 태그 자리는 문장 끝(。)으로 바꿔 서로 다른 칸의 글이 한 문장으로 붙지 않게 한다 */
const BREAK_TAG = /^<\/?(?:p|div|li|ul|ol|dl|dt|dd|h[1-6]|section|article|header|footer|nav|main|aside|figure|figcaption|table|thead|tbody|tr|td|th|caption|br|hr|button|a|label|option|summary|details|blockquote|title)\b/i;

/**
 * 빌드된 HTML 에서 방문자가 읽는 글자만 남긴다(줄 유지). script · style · 주석 · 태그(속성 포함)는 지운다 — CSS · 코드 · 주석 · 속성 값은 보지 않는다(src/lib/tone.ts 머리, 총괄 결정).
 * 문장이 끊기는 태그 자리는 첫 글자를 。로 둔다(성과 100% 판단이 다른 칸 글과 섞이지 않게).
 */
export function visibleHtmlText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, spaces)
    .replace(/<style\b[\s\S]*?<\/style>/gi, spaces)
    .replace(/<!--[\s\S]*?-->/g, spaces)
    .replace(/<[^>]*>/g, (tag) => (BREAK_TAG.test(tag) ? `。${spaces(tag.slice(1))}` : spaces(tag)));
}

/**
 * 빌드된 글 화면의 문항 메모 자리에서만 교재 단계 이름을 빈칸으로 바꾼다(content-rules.ts blankCourseLevel — 수신 · 공개 버튼과 같은 예외, 총괄 결정 2026-12-29).
 * 자리: "눈여겨볼 문항" 소제목 아래 "N번 · 난이도 …" 소제목 바로 뒤 문단 · 목록, 접는 문항표(post-qtable)의 다섯째 칸. 글자 자리는 그대로다.
 */
export function blankExamNotesHtml(html) {
  return html
    .split(/(?=<h2[\s>])/)
    .map((part) =>
      part.startsWith(`<h2>${NOTABLE_HEADING}</h2>`)
        ? part.replace(/<h3>([^<]*)<\/h3>((?:\s*<(p|ul|ol)>[\s\S]*?<\/\3>)+)/g, (all, head, note) => (NOTE_HEADING_RE.test(head) ? all.slice(0, all.length - note.length) + blankCourseLevel(note) : all))
        : part,
    )
    .join('')
    .replace(/<table class="post-qtable"[\s\S]*?<\/table>/g, (table) =>
      table.replace(/(<tr role="row"><th scope="row"[^>]*>[^<]*<\/th>(?:<td role="cell">[^<]*<\/td>){3}<td role="cell">)([^<]*)/g, (_all, before, note) => before + blankCourseLevel(note)),
    );
}

/** JSON 의 글자 값만 남긴다(열쇠 · 숫자 · 기호는 지움, 줄 유지). 값과 값 사이는 。로 끊는다 */
export function jsonStringValues(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '"') {
      out += text[i] === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
    const isKey = /^\s*:/.test(text.slice(j + 1, j + 40));
    const body = text.slice(i + 1, j);
    out += isKey ? ` ${spaces(body)} ` : `。${body} `;
    i = j + 1;
  }
  return out;
}

/** @type {Rule[]} */
/** 화면 글자에 남은 조사 괄호(은(는) · 이(가) · 을(를) · 와(과) · (으)로 · (이)라 와 거꾸로 쓴 꼴) */
const JOSA_PAREN_RE = /은\(는\)|는\(은\)|이\(가\)|가\(이\)|을\(를\)|를\(을\)|와\(과\)|과\(와\)|\(으\)로|\(이\)라/g;
/**
 * josa-paren 이 보지 않는 파일과 까닭(지금 코드의 남긴 곳).
 * - src/lib/josa.ts: 조사 도우미 자체 — 받침을 알 수 없는 글자(영문 등) 뒤에만 괄호 꼴을 돌려준다.
 */
export const JOSA_PAREN_SKIP = new Set(['src/lib/josa.ts']);
/** 화면 · 서버가 돌려주는 글자를 담는 코드 파일(시험 · 서버 함수용 복사본 _shared 는 뺀다 — 원본 src/lib 을 본다) */
export function isJosaParenTarget(f) {
  if (JOSA_PAREN_SKIP.has(f)) return false;
  if (/(^|\/)(tests|__tests__)\//.test(f) || /\.(test|e2e|spec)\.[a-z]+$/.test(f)) return false;
  if (f.startsWith('supabase/functions/_shared/')) return false;
  return (/^src\//.test(f) && /\.(astro|ts|tsx|js|mjs|json|html)$/.test(f)) || (/^supabase\/functions\//.test(f) && /\.(ts|js|mjs)$/.test(f));
}
/** 관리자 화면 옛 역할 이름(admin-role-names) — 원장(님) · 운영실 · 실장 */
const ADMIN_OLD_ROLE_RE = /원장|운영실|실장/g;
/**
 * 관리자 화면에 글자가 나오는 코드(시험 빼고):
 *   - 관리자 화면 코드 src/lib/admin · src/components/admin · src/pages/admin
 *   - 관리자 화면에도 글이 나오는 공용 파일 ADMIN_COPY_SHARED(글 틀 사진 도움말 · 공개 전 검사 금지 문구 글)
 *   - 서버 함수가 관리자 화면에 돌려주는 글(supabase/functions, _shared 복사본은 원본 src/lib 을 본다). 빼는 것: AI 지시문 prompt.ts(글 결과에 영향 —
 *     옛 이름을 그대로 둔다, Item 131) · 가짜 AI 응답 fake.ts(가짜 자료 속 사람 직함).
 */
export const ADMIN_COPY_SHARED = new Set(['src/lib/post-template.ts', 'src/lib/content-rules.ts']);
export function isAdminCopyTarget(f) {
  if (/(^|\/)(tests|__tests__)\//.test(f) || /\.(test|e2e|spec)\.[a-z]+$/.test(f)) return false;
  if (ADMIN_COPY_SHARED.has(f)) return true;
  if (/^supabase\/functions\//.test(f)) return !f.startsWith('supabase/functions/_shared/') && !/\/(prompt|fake)\.ts$/.test(f) && /\.(ts|js|mjs)$/.test(f);
  return /^src\/(lib\/admin|components\/admin|pages\/admin)\//.test(f) && /\.(astro|ts|tsx|js|mjs)$/.test(f);
}
/** 주석을 지운 줄(// 줄 · 블록 주석 · HTML 주석). 줄 수는 그대로. 문자열 안의 "://" 는 주석으로 보지 않는다 */
export function withoutComments(text) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  out = out
    .split('\n')
    .map((line) => {
      const t = line.trimStart();
      if (t.startsWith('//')) return '';
      const at = line.search(/(^|[\s;,){}])\/\/(?!\/)/);
      return at >= 0 && !/[:'"`]\/\/$/.test(line.slice(0, at + 3)) ? line.slice(0, at + 1) : line;
    })
    .join('\n');
  return out;
}

export const rules = [
  {
    id: 'inline-color-unit',
    scope: 'src',
    applies: (f) => f.startsWith('src/') && MARKUP_EXT.test(f),
    check(file, text) {
      const findings = [];
      const markup = markupOnly(file, text);
      const colorAttrs = ['style', 'fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color', 'bgcolor'];
      for (const attr of attributes(markup, colorAttrs)) {
        // 따옴표로 쓴 style 속성은 stylelint(postcss-html)가 검사한다. 여기서는 {식} 형태만 본다.
        if (attr.name === 'style' && !attr.expression) continue;
        const line = lineOf(markup, attr.index);
        if (HEX.test(attr.value)) {
          findings.push({ line, message: `${attr.name} 속성에 hex 색상을 쓸 수 없습니다. ${COLOR_REASON}` });
        } else if (COLOR_FN.test(attr.value)) {
          findings.push({ line, message: `${attr.name} 속성에 색 함수(rgb 등)를 쓸 수 없습니다. ${COLOR_REASON}` });
        }
        if (attr.name === 'style' && REM.test(attr.value)) {
          findings.push({
            line,
            message: 'style 속성에 rem 단위를 쓸 수 없습니다. 저장소 소유자 규칙으로 크기는 px 로 통일합니다. px 값을 쓰세요.',
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'script-style-color',
    scope: 'src',
    applies: (f) => f.startsWith('src/') && CODE_EXT.test(f),
    check(_file, text) {
      const findings = [];
      text.split('\n').forEach((lineText, i) => {
        if (/\.style\b/.test(lineText) && (HEX.test(lineText) || COLOR_FN.test(lineText))) {
          findings.push({ line: i + 1, message: `스크립트로 넣는 스타일에 색을 직접 쓸 수 없습니다. ${COLOR_REASON}` });
        }
        if (/\.style\b/.test(lineText) && REM.test(lineText)) {
          findings.push({ line: i + 1, message: '스크립트로 넣는 스타일에 rem 단위를 쓸 수 없습니다. px 를 쓰세요.' });
        }
      });
      return findings;
    },
  },
  {
    id: 'media-max-width-script',
    scope: 'src',
    applies: (f) => f.startsWith('src/') && CODE_EXT.test(f),
    check(_file, text) {
      const findings = [];
      const re = /matchMedia\(\s*[`'"][^`'"]*(max-width|width\s*<)/g;
      let m;
      while ((m = re.exec(text))) {
        findings.push({
          line: lineOf(text, m.index),
          message:
            'matchMedia 에 max-width 조건을 쓸 수 없습니다. 모바일 기본 + min-width 확장 구조(docs/09)를 지키기 위해서입니다. (min-width: 1024px) 처럼 넓은 화면 조건으로 뒤집어 쓰세요.',
        });
      }
      return findings;
    },
  },
  {
    id: 'viewport-zoom',
    scope: 'both',
    applies: (f) => (f.startsWith('src/') && TEXT_EXT.test(f)) || (f.startsWith('dist/') && /\.html$/.test(f)),
    check(_file, text) {
      const findings = [];
      const re = /user-scalable\s*=\s*(no|0)|maximum-scale/gi;
      let m;
      while ((m = re.exec(text))) {
        findings.push({
          line: lineOf(text, m.index),
          message: `viewport 에 "${m[0]}" 를 쓸 수 없습니다. 핀치 확대를 막으면 저시력 사용자가 글을 읽지 못합니다(docs/09). width=device-width, initial-scale=1, viewport-fit=cover 만 쓰세요.`,
        });
      }
      return findings;
    },
  },
  {
    id: 'no-service-role',
    scope: 'both',
    applies: (f) => /^(src|public|dist)\//.test(f) && TEXT_EXT.test(f),
    check(_file, text) {
      const findings = [];
      const re = /service[_-]?role/gi;
      let m;
      while ((m = re.exec(text))) {
        findings.push({
          line: lineOf(text, m.index),
          message:
            '"service_role" 이 프런트엔드 파일에 있습니다. 이 키는 RLS 를 우회하므로 브라우저나 공개 저장소에 들어가면 DB 전체가 노출됩니다. anon key(PUBLIC_SUPABASE_ANON_KEY)만 쓰고, 관리 작업은 Supabase Edge Function 으로 옮기세요. 설명 주석이라도 단어를 빼 주세요(검사가 구분하지 못합니다).',
        });
      }
      return findings;
    },
  },
  {
    id: 'area-imports',
    scope: 'src',
    applies: (f) => f.startsWith('src/') && CODE_EXT.test(f),
    check(file, text) {
      const findings = [];
      for (const { spec, index } of importSpecifiers(text)) {
        const target = resolveSpecifier(file, spec);
        if (!target) continue;
        const problem = areaViolation(file, target);
        if (problem) findings.push({ line: lineOf(text, index), message: `"${spec}" ${problem}` });
      }
      return findings;
    },
  },
  {
    id: 'banned-phrases',
    scope: 'both',
    // 목록 파일 자체(src/lib/content-rules.ts)는 금지 문구를 담고 있으므로 뺀다.
    // 말투 기준의 과장 낱말 목록(src/lib/tone.ts)과 그 시험도 낱말을 그대로 적으므로 뺀다(총괄 결정 2026-12-10, docs/19 8절).
    applies: (f) =>
      (f.startsWith('src/') && TEXT_EXT.test(f) && !BANNED_LIST_FILES.has(f)) ||
      (f.startsWith('dist/') && /\.(html|js)$/.test(f)),
    check(file, source) {
      const findings = [];
      const text = file.startsWith('dist/') && file.endsWith('.html') ? blankExamNotesHtml(source) : source;
      for (const phrase of BANNED_PHRASES) {
        phrase.re.lastIndex = 0;
        let m;
        while ((m = phrase.re.exec(text))) {
          findings.push({ line: lineOf(text, m.index), message: `"${m[0]}" — ${phrase.why} ${BANNED_DEV_NOTE[phrase.id]}` });
        }
      }
      return findings;
    },
  },
  {
    // 과장 · 단정 낱말(src/lib/tone.ts EXAGGERATION_WORDS 14종 + 성과 낱말과 같은 문장의 100%) — 하네스 고도화 2차 7번, docs/19 8절 뒤 작업.
    // 방문자가 읽는 글자만 본다: 빌드된 방문자 페이지(dist/**/*.html, 관리자 /admin/ 제외)의 보이는 글자와 자료 파일(src/data/*.json)의 글자 값.
    id: 'visible-exaggeration',
    scope: 'both',
    applies: (f) => (f.startsWith('dist/') && f.endsWith('.html') && !f.startsWith('dist/admin/')) || /^src\/data\/[^/]+\.json$/.test(f),
    check(file, text) {
      const body = file.endsWith('.json') ? jsonStringValues(text) : visibleHtmlText(blankExamNotesHtml(text));
      return findExaggeration(body).map((h) => ({
        line: lineOf(body, h.index),
        message: `"${h.match}" — ${h.why} 고칠 곳: ${file.startsWith('dist/') ? '이 페이지를 만드는 src 의 글자 · 자료' : '이 자료 파일의 글자 값'}.`,
      }));
    },
  },
  {
    id: 'trailing-slash',
    scope: 'src',
    applies: (f) => f.startsWith('src/') && CODE_EXT.test(f),
    check(_file, source) {
      const findings = [];
      const re = /(?<![\w-])href(?:\s*=\s*|\s*:\s*)(?:\{\s*)?(["'`])(\/[^"'`]*)/g;
      let m;
      while ((m = re.exec(source))) {
        const raw = m[2];
        const quote = m[1];
        let candidate = raw;
        if (quote === '`') {
          const dyn = raw.indexOf('${');
          if (dyn >= 0) {
            const beforeDyn = raw.slice(0, dyn);
            if (!/[?#]/.test(beforeDyn)) continue;
            candidate = beforeDyn;
          }
        }
        const pathPart = candidate.split(/[?#]/)[0];
        if (pathPart === '' || pathPart === '/' || pathPart.startsWith('//')) continue;
        const last = pathPart.split('/').pop() ?? '';
        if (pathPart.endsWith('/') || last.includes('.')) continue;
        findings.push({
          line: lineOf(source, m.index),
          message: `내부 링크 "${candidate}" 끝에 슬래시가 없습니다. 끝 슬래시 정책(docs/02: trailingSlash "always")과 다르면 GitHub Pages 에서 한 번 더 이동(301)하고 미리보기에서는 404 가 납니다. "${pathPart}/" 로 쓰세요.`,
        });
      }
      return findings;
    },
  },
  {
    // supabase/review-flow.sql 묶음 C: 방문자(anon)는 posts 를 칸 단위로만 읽는다(돌려보낸 사유 등 내부 칸 제외).
    id: 'posts-select-star',
    scope: 'src',
    applies: (f) =>
      f.startsWith('src/') &&
      CODE_EXT.test(f) &&
      !/^src\/(lib|components|pages)\/admin\//.test(f),
    check(_file, text) {
      const findings = [];
      // from('posts') 뒤 select('*'), select('*, …'), select() — 사이 줄바꿈·공백 허용
      const re = /\.from\(\s*(['"`])posts\1\s*\)\s*\.select\(\s*(?:(['"`])\s*\*[^'"`]*\2\s*)?\)/g;
      let m;
      while ((m = re.exec(text))) {
        findings.push({
          line: lineOf(text, m.index),
          message:
            '방문자 코드에서 posts 를 칸 지정 없이(select("*") 또는 select()) 읽습니다. 방문자는 posts 의 공개용 칸만 읽을 수 있어(supabase/review-flow.sql 묶음 C, docs/07) 권한 오류(42501)로 글이 안 보입니다. src/lib/posts.ts 의 POST_COLUMNS · POST_LIST_COLUMNS 처럼 칸을 적어 읽으세요.',
        });
      }
      return findings;
    },
  },
  {
    // supabase/event-notice.sql 묶음 5F: 방문자(anon)는 events 를 칸 단위로만 읽는다(확인 기록 · 마감한 사람 칸 제외).
    id: 'events-select-star',
    scope: 'src',
    applies: (f) =>
      f.startsWith('src/') &&
      CODE_EXT.test(f) &&
      !/^src\/(lib|components|pages)\/admin\//.test(f),
    check(_file, text) {
      const findings = [];
      // from('events') 뒤 select('*'), select('*, …'), select() — 사이 줄바꿈·공백 허용
      const re = /\.from\(\s*(['"`])events\1\s*\)\s*\.select\(\s*(?:(['"`])\s*\*[^'"`]*\2\s*)?\)/g;
      let m;
      while ((m = re.exec(text))) {
        findings.push({
          line: lineOf(text, m.index),
          message:
            '방문자 코드에서 events 를 칸 지정 없이(select("*") 또는 select()) 읽습니다. 방문자는 events 의 공개용 칸만 읽을 수 있어(supabase/event-notice.sql 묶음 5F, docs/07) 권한 오류(42501)로 설명회가 안 보입니다. src/components/hub/hub-data.ts 의 EVENT_COLUMNS 처럼 칸을 적어 읽으세요.',
        });
      }
      return findings;
    },
  },
  {
    // 원장님 결정(2026-12-07): 정원은 운영실만 본다 → 방문자(anon) 권한에서 events.capacity 를 회수한다(event-notice.sql 묶음 5F-2).
    // 방문자 코드가 이 칸을 읽거나 보이면 5F-2 뒤 권한 오류(42501)로 설명회가 안 보인다. 주석 · 시험 파일은 보지 않는다.
    id: 'events-capacity-visitor',
    scope: 'src',
    applies: (f) =>
      f.startsWith('src/') &&
      CODE_EXT.test(f) &&
      !/^src\/(lib|components|pages)\/admin\//.test(f) &&
      !/(^|\/)(tests|__tests__)\//.test(f),
    check(_file, text) {
      const findings = [];
      // 줄 번호를 지키며 주석(/* … */ · // …)을 지운다. 문자열 안의 // 는 주소(https://)뿐이라 그 뒤를 지워도 capacity 를 놓치지 않는다.
      let code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
      code = code.replace(/(^|[^:'"`])\/\/[^\n]*/g, (c, pre) => pre + c.slice(pre.length).replace(/./g, ' '));
      const re = /\bcapacity\b/g;
      let m;
      while ((m = re.exec(code))) {
        findings.push({
          line: lineOf(code, m.index),
          message:
            '방문자 코드에서 정원(events.capacity)을 읽거나 보입니다. 정원은 운영실만 보고(원장님 결정 2026-12-07) 방문자 권한에서 회수되므로(supabase/event-notice.sql 묶음 5F-2) 권한 오류(42501)로 설명회가 안 보입니다. 정원 칸을 빼고 src/lib/post-event.ts 의 EVENT_PUBLIC_COLUMNS 칸만 읽으세요.',
        });
      }
      return findings;
    },
  },
  {
    // 원장님 결정(2026-12-08): 합격 실적 실명은 DB 에 저장하되 방문자 쪽에는 읽는 길이 없어야 한다(supabase/result-entries.sql 9B).
    // 방문자 코드(관리자 폴더 · 시험 밖)에서 privateNamePaths 가 찾는 길(실명 함수 이름 · 실적 칸 목록 속 실명 칸 · 실적 표를 다루는 파일의 실명 칸)을
    // 막는다. 주석도 본다. 관리자 읽기 · 쓰기는 src/lib/admin/result-entries.ts. 빌드 결과는 scripts/check/private-names.mjs 가 같은 함수로 본다.
    id: 'result-private-visitor',
    scope: 'src',
    applies: (f) =>
      f.startsWith('src/') &&
      CODE_EXT.test(f) &&
      !/^src\/(lib|components|pages)\/admin\//.test(f) &&
      !/(^|\/)(tests|__tests__)\//.test(f),
    check(_file, text) {
      const findings = privateNamePaths(text).map((f) => ({ line: lineOf(text, f.index), message: `방문자 코드에 ${f.why}. ${PRIVATE_NAME_REASON}` }));
      const star = /\.from\(\s*(['"`])(result_entries|result_settings)\1\s*\)\s*\.select\(\s*(?:(['"`])\s*\*[^'"`]*\3\s*)?\)/g;
      for (const m of text.matchAll(star)) {
        findings.push({
          line: lineOf(text, m.index),
          message: `방문자 코드에서 ${m[2]} 를 칸 지정 없이(select("*") 또는 select()) 읽습니다. 방문자는 공개 칸만 읽을 수 있어(supabase/result-entries.sql 9B · 9C) 권한 오류(42501)로 실적이 안 보입니다. src/lib/results.ts 의 ENTRY_PUBLIC_COLUMNS · SETTINGS_PUBLIC_COLUMNS 로 읽으세요.`,
        });
      }
      return findings;
    },
  },
  {
    // Item 156(원장님 승인 2026-12-17): 글 조회수는 관리자만 본다. 표 post_views 는 방문자(anon) 권한이 없고(supabase/post-views.sql 묶음 PV),
    // 방문자 코드는 함수 increment_post_view 로 올리기만 한다(src/lib/post-views.ts). 방문자 코드(관리자 폴더 · 시험 밖)가 표를 읽으면
    // 권한 오류(42501)이고, 조회수를 방문자 화면에 보이려는 것이다. 관리자 읽기는 src/lib/admin/post-views.ts.
    id: 'post-views-visitor',
    scope: 'src',
    applies: (f) =>
      f.startsWith('src/') &&
      CODE_EXT.test(f) &&
      !/^src\/(lib|components|pages)\/admin\//.test(f) &&
      !/(^|\/)(tests|__tests__)\//.test(f),
    check(_file, text) {
      const findings = [];
      for (const m of text.matchAll(/\.from\(\s*(['"`])post_views\1\s*\)/g)) {
        findings.push({
          line: lineOf(text, m.index),
          message:
            '방문자 코드에서 조회수 표(post_views)를 읽습니다. 조회수는 관리자만 보고(Item 156, 원장님 결정 2026-12-17) 방문자 권한이 없어(supabase/post-views.sql 묶음 PV) 권한 오류(42501)입니다. 방문자 열람은 src/lib/post-views.ts 의 recordPostView(함수 increment_post_view)로 올리기만 하고, 조회수 읽기는 src/lib/admin/post-views.ts 에서만 하세요.',
        });
      }
      return findings;
    },
  },
  {
    // 글 자동화 7단계(계획서 1-I): AI 글쓰기 프롬프트는 서버 함수(supabase/functions/ai-write)에만 있어야 한다.
    // 프롬프트 첫 줄의 표시 글자(supabase/functions/_shared/prompt-marker.ts)가 화면 코드 · 빌드 결과에 나오면 프롬프트가 브라우저에 실린 것이다.
    id: 'ai-prompt-marker',
    scope: 'both',
    applies: (f) => (/^(src|public)\//.test(f) && TEXT_EXT.test(f)) || (f.startsWith('dist/') && /\.(html|js|mjs|css|json|txt|xml|map)$/.test(f)),
    check(_file, text) {
      const findings = [];
      for (let at = text.indexOf(PROMPT_MARKER); at >= 0; at = text.indexOf(PROMPT_MARKER, at + PROMPT_MARKER.length)) {
        findings.push({
          line: lineOf(text, at),
          message:
            'AI 글쓰기 프롬프트 표시 글자(supabase/functions/_shared/prompt-marker.ts 의 PROMPT_MARKER)가 있습니다. 프롬프트가 화면 코드나 빌드 결과(브라우저가 받는 파일)에 실렸습니다. 프롬프트는 서버 함수 supabase/functions/ai-write 에만 두고, 화면 코드(src)는 그 폴더와 _shared/prompt-marker.ts 를 import 하지 마세요(계획서 1-I). 표시 글자를 지워서 피하지 마세요.',
        });
      }
      return findings;
    },
  },
  {
    // 조사 괄호(관리자 작은 고침 2, 2026-12-17): 화면 · 오류 · 서버가 돌려주는 글자에 "은(는)" 같은 괄호 꼴을 쓰지 않는다.
    // 값이 바뀌는 낱말 뒤에는 src/lib/josa.ts(iGa · eulReul · eunNeun · euroRo)로 받침에 맞는 조사를 고른다. 주석 · 시험 · 문서는 보지 않는다.
    id: 'josa-paren',
    scope: 'src',
    applies: isJosaParenTarget,
    check(_file, text) {
      const body = withoutComments(text);
      const findings = [];
      JOSA_PAREN_RE.lastIndex = 0;
      let m;
      while ((m = JOSA_PAREN_RE.exec(body))) {
        findings.push({ line: lineOf(body, m.index), message: `"${m[0]}" — 화면 글자에 조사 괄호를 쓰지 않습니다. 값 뒤의 조사는 src/lib/josa.ts(iGa · eulReul · eunNeun · euroRo)로 받침에 맞게 고르고, 고정 낱말 뒤에는 맞는 조사 하나만 쓰세요. 꼭 남겨야 하면 scripts/check/rules.mjs JOSA_PAREN_SKIP 에 까닭과 함께 넣습니다.` });
      }
      return findings;
    },
  },
  {
    // 관리자 화면 역할 이름(관리자 점검 F1, 2026-12-17): 화면 글자는 머리글 · 메뉴와 같은 "총괄 관리자" · "센터 관리자"만 쓴다.
    // 옛 이름(원장님 · 운영실 · 실장)이 코드 글자(주석 빼고)에 다시 들어오면 실패. 시험 · 주석은 보지 않는다.
    // 서버 함수(supabase/functions — AI 지시문 prompt.ts · 가짜 응답 fake.ts 빼고)와 관리자 화면에도 나오는 공용 파일(ADMIN_COPY_SHARED)도 본다(Item 131 후속).
    // DB 트리거 · 함수가 돌려주는 글자(supabase/*.sql)는 이 검사 밖이다 — supabase/role-names.sql(묶음 RN)이 바꾸고 시험한다.
    id: 'admin-role-names',
    scope: 'src',
    applies: isAdminCopyTarget,
    check(_file, text) {
      const body = withoutComments(text);
      const findings = [];
      ADMIN_OLD_ROLE_RE.lastIndex = 0;
      let m;
      while ((m = ADMIN_OLD_ROLE_RE.exec(body))) {
        findings.push({
          line: lineOf(body, m.index),
          message: `"${m[0]}" — 관리자 화면 글자에 옛 역할 이름을 쓰지 않습니다. 머리글 · 메뉴(src/lib/admin/boot.ts)와 같게 "총괄 관리자"(owner) · "센터 관리자"(manager)로 쓰고, 조사는 받침 없는 낱말에 맞춥니다(가 · 는 · 를 · 에게). 사람 이름 칸 예시라면 직함 대신 이름 꼴(예: 홍길동)로 씁니다.`,
        });
      }
      return findings;
    },
  },
  {
    // 연결 시간 제한(2026-12-17): 공통 10초가 서버 함수에 다시 걸리면 실패. scripts/check/fetch-timeout.mjs
    id: 'supabase-timeout',
    scope: 'src',
    applies: (f) => f === 'src/lib/supabase.ts',
    check: checkSupabaseTimeout,
  },
  {
    // 서버 함수 부르기에는 부르는 쪽 제한(signal)과 늦음 안내. scripts/check/fetch-timeout.mjs
    id: 'fn-invoke-signal',
    scope: 'src',
    applies: isInvokeTarget,
    check: checkInvokeSignal,
  },
  {
    // 없앤 기능 낱말(카카오톡 상담 · 수강신청 · 수강후기 · 시간표 · 내신분석 칸): 문서(HANDOFF · AGENTS · docs) · 코드 문자열 · 빌드된 화면. scripts/check/removed-features.mjs
    id: 'removed-features',
    scope: 'both',
    applies: isRemovedFeaturesTarget,
    check: checkRemovedFeatures,
  },
  {
    // 일정 묶음 이름 하나("설명회·간담회·행사", 줄여 "일정") — 코드 문자열(관리자 포함) · 빌드된 화면. 화면 통일 가6, scripts/check/event-names.mjs
    id: 'event-names',
    scope: 'both',
    applies: isEventNamesTarget,
    check: checkEventNames,
  },
  {
    // 로고 자리: 머리 · 관리자 머리 = 원 + W(<Logo mark>), 바닥 = 전체 로고(mark 없음). 원장님 결정 2026-12-15. 아이콘은 scripts/logo.mjs 가 원 + W 로 만든다.
    id: 'logo-placement',
    scope: 'src',
    applies: (f) => Object.hasOwn(LOGO_PLACES, f),
    check(file, text) {
      const want = LOGO_PLACES[file];
      const tags = [...markupOnly(file, text).matchAll(/<Logo\b[^>]*>/g)];
      const why =
        '원장님 결정(2026-12-15): 작은 자리(머리 · 관리자 머리 · 탭 · 홈 화면 아이콘)는 옆 글자를 뺀 원 + W, 맨 아래 바닥은 옆 글자까지 있는 전체 로고입니다(src/components/common/Logo.astro).';
      if (tags.length === 0) return [{ line: 1, message: `${file} 에 <Logo> 가 없습니다. 로고는 common/Logo.astro 로 넣어야 자리별 판(원 + W / 전체)이 지켜집니다. ${why}` }];
      const findings = [];
      for (const m of tags) {
        const hasMark = /\smark(?=[\s/>=])/.test(m[0]);
        if (want === 'mark' && !hasMark) findings.push({ line: lineOf(text, m.index), message: `머리 로고는 원 + W 입니다. <Logo tone="light" mark /> 처럼 mark 를 붙이세요. ${why}` });
        if (want === 'full' && hasMark) findings.push({ line: lineOf(text, m.index), message: `바닥 로고는 전체 로고입니다. mark 를 빼세요(<Logo tone="dark" />). ${why}` });
      }
      return findings;
    },
  },
];

/** 로고 자리별 판: mark = 원 + W, full = 옆 글자까지 있는 전체 로고(logo-placement) */
const LOGO_PLACES = {
  'src/components/common/SiteHeader.astro': 'mark',
  'src/components/common/CenterHeader.astro': 'mark',
  'src/components/admin/AdminLayout.astro': 'mark',
  'src/components/common/Footer.astro': 'full',
};

/**
 * 합격 실적 실명을 읽는 길(방문자 코드 · 빌드 결과에 나오면 안 된다). 돌려줌: [{ index, why }](앞에서부터).
 * student_name 은 예약 신청(inquiries) 칸 이름이기도 해서(src/lib/booking.ts) 이름만으로는 막지 않는다. 막는 것:
 *   ① 실명 읽기 함수 이름 result_entries_private — 어디서든.
 *   ② 실적 줄에만 있는 칸(masked_name · center_ids · institution · year_before · is_priority · is_early · origin_school)과 student_name 이
 *      한 글자열(따옴표 · 백틱 한 쌍) 안에 함께 있음 — 실적 칸 목록에 실명 칸을 넣은 것.
 *   ③ 파일(조각)이 실적 표 이름(result_entries · result_settings · result_entry_totals)을 쓰면서 student_name 을 씀.
 *      단 예약 신청 표 이름(inquiries)도 함께 쓰는 파일(여러 페이지 스크립트를 묶은 조각 등)은 ③을 보지 않고 ① · ②만 본다.
 */
export function privateNamePaths(text) {
  const out = [];
  for (const m of text.matchAll(/\bresult_entries_private\b/g)) out.push({ index: m.index, why: '실명 읽기 함수 이름 "result_entries_private" 이 있습니다' });
  const entryCol = /\b(masked_name|center_ids|institution|year_before|is_priority|is_early|origin_school)\b/;
  // 따옴표 글자열은 한 줄, 백틱은 여러 줄까지(600자 안)
  const literal = /(["'])((?:(?!\1)[^\\\n]|\\.){0,600}?)\1|(`)((?:[^`\\]|\\.){0,600}?)`/g;
  for (const raw of text.matchAll(literal)) {
    const m = { index: raw.index, 0: raw[0], 2: raw[2] ?? raw[4] ?? '' };
    if (/\bstudent_name\b/.test(m[2]) && entryCol.test(m[2])) out.push({ index: m.index, why: '실적 칸 목록에 실명 칸 "student_name" 이 있습니다', end: m.index + m[0].length });
  }
  if (/\bresult_(entries|settings|entry_totals)\b/.test(text) && !/\binquiries\b/.test(text)) {
    for (const m of text.matchAll(/\bstudent_name\b/g)) {
      if (!out.some((o) => o.end && o.index <= m.index && m.index < o.end)) out.push({ index: m.index, why: '실적 표를 다루는 코드에 실명 칸 "student_name" 이 있습니다' });
    }
  }
  return out.sort((a, b) => a.index - b.index).map(({ index, why }) => ({ index, why }));
}
export const PRIVATE_NAME_REASON =
  '합격 실적 실명은 방문자에게 읽는 길이 없어야 합니다(원장님 결정 2026-12-08, supabase/result-entries.sql 9B: 실명 칸은 누구도 표에서 못 읽고 관리자는 함수로만). ' +
  '방문자 코드는 src/lib/results.ts 의 공개 칸(ENTRY_PUBLIC_COLUMNS · masked_name)만 쓰고, 실명 읽기 · 쓰기는 관리자 전용 src/lib/admin/result-entries.ts 에 두세요. 설명 주석이라도 이름을 빼 주세요(검사가 구분하지 못합니다).';

// ── 금지 문구 ─────────────────────────────────────────────
// 목록(BANNED_PHRASES)은 src/lib/content-rules.ts 한 곳에 있다. 관리자 화면의 공개 버튼 자동 검사도 같은 목록을 쓴다(설계안 T9).
// 목록의 why 는 관리자 화면에 그대로 보이므로 선생님이 읽을 말만 둔다. 검사 출력에만 덧붙이는 개발자용 글(근거 문서 · 규칙 파일 경로)은 여기 —
// 브라우저 번들(content-rules.ts)에 실리지 않게 이 파일에 둔다(Item 131 후속).
/** @type {Readonly<Record<import("../../src/lib/content-rules.ts").BannedPhrase["id"], string>>} */
export const BANNED_DEV_NOTE = {
  removed: '근거: docs/11 6절.',
  exaggeration: '근거: docs/11 6절.',
  superlative: '근거: docs/11 4절. 근거 자료로 예외를 둘 때는 총괄 관리자 확인 뒤 이 규칙(src/lib/content-rules.ts)을 고치는 PR 로 등록합니다.',
};

// ── 영역 간 import ────────────────────────────────────────

export function importSpecifiers(text) {
  const out = [];
  const re =
    /(?:\bimport\s+(?:type\s+)?(?:[\w*{}\s,]+?\s+from\s+)?|\bexport\s+(?:type\s+)?[\w*{}\s,]+?\s+from\s+|\bimport\s*\(\s*)(["'])([^"'\n]+)\1/g;
  let m;
  while ((m = re.exec(text))) out.push({ spec: m[2], index: m.index });
  return out;
}

/** 저장소 기준 상대 경로(posix)로 바꾼다. 패키지 import 는 null. */
export function resolveSpecifier(file, spec) {
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  if (spec.startsWith('/src/')) return spec.slice(1);
  if (spec.startsWith('src/')) return spec;
  return null;
}

const AREAS = ['hub', 'center', 'forms', 'admin'];

function areaOf(file) {
  const m = /^src\/components\/([^/]+)\//.exec(file);
  if (m && AREAS.includes(m[1])) return m[1];
  if (/^src\/lib\/admin\//.test(file)) return 'admin';
  return null;
}

/** forms 의 공개 컴포넌트 = src/components/forms/ 바로 아래 파일. 하위 폴더는 forms 내부용. */
function isPublicForms(target) {
  return /^src\/components\/forms\/[^/]+$/.test(target);
}

function areaViolation(file, target) {
  const from = areaOf(file);
  const to = areaOf(target);
  if (!to || from === to) return null;

  const fix =
    '공용으로 쓸 것은 src/components/common 또는 src/lib 에 두세요(공용 파일 변경은 PR 설명에 이유를 적고 별도 커밋).';

  if (to === 'forms' && (from === 'hub' || from === 'center' || (!from && file.startsWith('src/pages/')))) {
    if (isPublicForms(target)) return null;
    return `는 forms 내부 파일입니다. 다른 영역은 src/components/forms/ 바로 아래의 공개 컴포넌트(예: BookingForm.astro)만 import 할 수 있습니다. 내부 구현이 바뀌어도 다른 작업이 깨지지 않게 하기 위해서입니다.`;
  }

  if (!from) {
    if (file.startsWith('src/pages/')) {
      if (to === 'admin' && !file.startsWith('src/pages/admin/')) {
        return `는 관리자 영역입니다. 방문자 페이지에 관리자 코드가 섞이면 관리자 기능이 공개 번들에 실립니다. 관리자 코드는 src/pages/admin/** 에서만 쓰세요.`;
      }
      return null;
    }
    return `는 ${to} 영역 파일입니다. 공용 코드(layouts·components/common·lib)가 특정 영역에 기대면 병렬 작업끼리 엉킵니다. 영역 컴포넌트는 페이지에서 조립하세요.`;
  }

  return `는 ${to} 영역 파일이라 ${from} 영역에서 import 할 수 없습니다. 작업(T1~T5)별 폴더가 서로 기대지 않아야 병렬 작업이 충돌하지 않습니다(AGENTS.md 3절). ${fix}`;
}
