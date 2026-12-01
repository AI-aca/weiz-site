// 시안별 색 대비(WCAG 2.x) 계산. node design/proposals/tones/contrast.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => Object.fromEntries([...readFileSync(f, 'utf8').matchAll(/--(c-[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return ((x + 0.05) / (y + 0.05)).toFixed(2); };
const PAIRS = [['c-ink', 'c-bg'], ['c-body', 'c-bg'], ['c-muted', 'c-bg'], ['c-muted', 'c-bg-alt'], ['c-accent', 'c-bg'], ['c-accent', 'c-bg-alt'], ['c-on-dark', 'c-ink'], ['c-on-dark-muted', 'c-ink'], ['c-accent-soft', 'c-ink'], ['c-on-dark-note', 'c-ink'], ['c-on-dark', 'c-accent'], ['c-surface', 'c-bg'], ['c-input-border', 'c-surface']];
const sets = { now: read(path.join(HERE, '../../../src/styles/tokens.css')) };
for (const v of ['V1', 'V2', 'V3', 'V4']) sets[v] = read(path.join(HERE, 'css', `${v}.css`));
console.log('| 조합 | ' + Object.keys(sets).join(' | ') + ' |');
console.log('|---|' + Object.keys(sets).map(() => '---').join('|') + '|');
for (const [f, b] of PAIRS) console.log(`| \`${f}\` / \`${b}\` | ` + Object.values(sets).map((s) => cr(s[f], s[b])).join(' | ') + ' |');
