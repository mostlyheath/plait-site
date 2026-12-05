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
import { renderDiagrams } from './diagrams.mjs';

const repo = 'https://github.com/mostlyheath/plait';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const plait = process.env.PLAIT_DIR ?? join(root, '..', 'plait');
const ref = process.argv[2] ?? 'origin/main';
const out = join(root, 'src', 'content', 'docs');
const imagesOut = join(root, 'public', 'docs', 'images');
const images = new Set();

// The "Use Plait" docs, in sidebar order. Everything else links to GitHub.
// A page with a group sits under that page in the sidebar.
const guide = (name, label) => ({ file: `docs/guide/${name}.md`, slug: name, label, group: 'guide' });
export const pages = [
  { file: 'docs/guide/get-started.md', slug: 'get-started', label: 'Get started' },
  { file: 'docs/GUIDE.md', slug: 'guide', label: 'Guide' },
  guide('install', 'Install and updates'),
  guide('first-launch', 'First launch'),
  guide('machines', 'Machines'),
  guide('threads', 'Projects and threads'),
  guide('models-and-approvals', 'Models and approvals'),
  guide('changes-and-worktrees', 'Changes and worktrees'),
  guide('undo', 'Review and undo'),
  guide('linear', 'Linear'),
  guide('automations', 'Automations'),
  guide('settings', 'Settings'),
  guide('troubleshooting', 'Troubleshooting'),
  { file: 'docs/SHORTCUTS.md', slug: 'shortcuts', label: 'Keyboard shortcuts' },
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
  // Pictures are copied to the site, so a page never depends on GitHub to draw.
  if (resolved.startsWith('docs/images/')) {
    images.add(resolved);
    return `/docs/images/${posix.basename(resolved)}`;
  }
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

const read = new Map();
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
    ...(page.group ? [`group: ${JSON.stringify(page.group)}`] : []),
    `source: ${JSON.stringify(page.file)}`,
    `commit: ${JSON.stringify(commit)}`,
    '---',
    '',
  ].join('\n');
  read.set(page.slug, { front, body });
});
// Diagrams are drawn after every page is read, in one browser session.
const drawn = await renderDiagrams(new Map([...read].map(([slug, page]) => [slug, page.body])));
for (const [slug, page] of read) writeFileSync(join(out, `${slug}.md`), page.front + drawn.get(slug));
rmSync(imagesOut, { recursive: true, force: true });
if (images.size) mkdirSync(imagesOut, { recursive: true });
for (const image of images) {
  const bytes = execFileSync('git', ['-C', plait, 'show', `${commit}:${image}`], { maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(join(imagesOut, posix.basename(image)), bytes);
}
console.log(`Synced ${pages.length} docs and ${images.size} pictures from ${plait} at ${commit.slice(0, 12)} (${ref}).`);
