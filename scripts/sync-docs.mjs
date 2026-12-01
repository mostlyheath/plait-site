// Copies Plait's user docs from a plait checkout into src/content/docs.
//
//   node scripts/sync-docs.mjs [ref]      (default ref: origin/main)
//   PLAIT_DIR=/path/to/plait node scripts/sync-docs.mjs
//
// The files are read with `git show <ref>:<path>`, so the site publishes a
// committed revision, never uncommitted work, and each page records the commit
// it came from. Commit the result so the site's history shows what was live.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = 'https://github.com/mostlyheath/plait';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const plait = process.env.PLAIT_DIR ?? join(root, '..', 'plait');
const ref = process.argv[2] ?? 'origin/main';
const out = join(root, 'src', 'content', 'docs');

// The "Use Plait" docs, in sidebar order. Everything else links to GitHub.
export const pages = [
  { file: 'docs/GUIDE.md', slug: 'guide', label: 'Guide' },
  { file: 'docs/SHORTCUTS.md', slug: 'shortcuts', label: 'Keyboard shortcuts' },
  { file: 'docs/AUTOMATIONS.md', slug: 'automations', label: 'Automations' },
  { file: 'docs/REMOTE.md', slug: 'remote', label: 'Remote hosts' },
  { file: 'docs/WALKTHROUGH.md', slug: 'how-it-works', label: 'How Plait works' },
];
const bySource = new Map(pages.map((p) => [p.file, p.slug]));

const git = (...args) => execFileSync('git', ['-C', plait, ...args], { encoding: 'utf8' });

// Points a Markdown link target at the published page, or at GitHub.
function rewrite(target, from) {
  if (/^([a-z]+:|#|\/)/i.test(target)) return target;
  const [path, hash] = target.split('#');
  const resolved = posix.normalize(posix.join(posix.dirname(from), path));
  if (resolved.startsWith('..')) throw new Error(`${from}: link leaves the repository: ${target}`);
  const slug = bySource.get(resolved);
  const base = slug ? `/docs/${slug}` : `${repo}/blob/main/${resolved}`;
  return hash ? `${base}#${hash}` : base;
}

// Rewrites inline links outside code fences and code spans.
function rewriteLinks(text, from) {
  let fenced = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line
        .split(/(`[^`]*`)/)
        .map((part, i) => (i % 2 ? part : part.replace(/\]\(([^)\s]+)\)/g, (_, t) => `](${rewrite(t, from)})`)))
        .join('');
    })
    .join('\n');
}

const commit = git('rev-parse', '--verify', `${ref}^{commit}`).trim();
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.md')) rmSync(join(out, f));

pages.forEach((page, order) => {
  const source = git('show', `${commit}:${page.file}`);
  const match = source.match(/^# (.+)\n/);
  if (!match) throw new Error(`${page.file}: expected a "# Title" first line`);
  const body = rewriteLinks(source.slice(match[0].length).replace(/^\n+/, ''), page.file);
  const front = [
    '---',
    `title: ${JSON.stringify(match[1].trim())}`,
    `label: ${JSON.stringify(page.label)}`,
    `order: ${order}`,
    `source: ${JSON.stringify(page.file)}`,
    `commit: ${JSON.stringify(commit)}`,
    '---',
    '',
  ].join('\n');
  writeFileSync(join(out, `${page.slug}.md`), front + body);
});
console.log(`Synced ${pages.length} docs from ${plait} at ${commit.slice(0, 12)} (${ref}).`);
