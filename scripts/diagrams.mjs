// Turns ```mermaid blocks into inline SVG when the docs sync.
//
// The site ships no JavaScript for diagrams: each block is drawn once here,
// in headless Chromium with the pinned mermaid build, for the dark and the
// light palette. The page shows the one matching the reader's colour scheme.
// Labels are measured in IBM Plex Sans, the font the page draws them in, so
// they fit their boxes.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const mermaidBundle = require.resolve('mermaid/dist/mermaid.min.js');
const font = (weight) =>
  readFileSync(require.resolve(`@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${weight}-normal.woff2`)).toString('base64');

// The site's own tokens (src/styles/global.css), so a diagram reads as part of the page.
const palettes = {
  dark: { background: '#171a24', panel: '#1f2330', raised: '#272c3b', edge: '#4a5270', strong: '#e9ecf4', text: '#cdd2df', accent: '#74cde2', note: '#2b2a22' },
  light: { background: '#f7f7f5', panel: '#ffffff', raised: '#f0f0ec', edge: '#b9bbb3', strong: '#16181c', text: '#2b2e33', accent: '#2f62b8', note: '#fbf6e6' },
};

function config(p) {
  return {
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    // Plain SVG text: HTML labels would take the page's paragraph styles and reflow.
    htmlLabels: false,
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
    flowchart: { htmlLabels: false, curve: 'basis', padding: 22, nodeSpacing: 40, rankSpacing: 52, wrappingWidth: 480, subGraphTitleMargin: { top: 6, bottom: 14 } },
    sequence: { mirrorActors: false, useMaxWidth: true },
    themeVariables: {
      fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
      fontSize: '15px',
      background: p.background,
      primaryColor: p.panel,
      primaryBorderColor: p.edge,
      primaryTextColor: p.strong,
      secondaryColor: p.raised,
      tertiaryColor: p.raised,
      clusterBkg: p.raised,
      clusterBorder: p.edge,
      lineColor: p.accent,
      textColor: p.text,
      edgeLabelBackground: p.background,
      actorBkg: p.panel,
      actorBorder: p.edge,
      actorTextColor: p.strong,
      actorLineColor: p.edge,
      signalColor: p.text,
      signalTextColor: p.text,
      labelBoxBkgColor: p.raised,
      labelBoxBorderColor: p.edge,
      labelTextColor: p.strong,
      loopTextColor: p.text,
      noteBkgColor: p.note,
      noteBorderColor: p.edge,
      noteTextColor: p.strong,
      activationBkgColor: p.raised,
      activationBorderColor: p.edge,
    },
  };
}

// Mermaid's own accessible title, if the block declares one, becomes the label.
function title(source) {
  return source.match(/^\s*accTitle:\s*(.+)$/m)?.[1].trim() ?? 'Diagram';
}

async function draw(page, source, scheme, id) {
  return page.evaluate(
    async ({ source, settings, id }) => {
      window.mermaid.initialize(settings);
      const { svg } = await window.mermaid.render(id, source);
      return svg;
    },
    { source, settings: config(palettes[scheme]), id },
  );
}

// Replaces every mermaid fence in each body. `bodies` maps a name to Markdown.
export async function renderDiagrams(bodies) {
  const fence = /^```mermaid\n([\s\S]*?)^```$/gm;
  const pending = [...bodies.values()].some((body) => body.includes('```mermaid\n'));
  if (!pending) return bodies;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<style>@font-face{font-family:'IBM Plex Sans';font-weight:400;src:url(data:font/woff2;base64,${font(400)}) format('woff2')}` +
        `@font-face{font-family:'IBM Plex Sans';font-weight:500;src:url(data:font/woff2;base64,${font(500)}) format('woff2')}</style>`,
    );
    await page.addScriptTag({ path: mermaidBundle });
    await page.evaluate(() => document.fonts.load("15px 'IBM Plex Sans'"));
    const result = new Map();
    let count = 0;
    for (const [name, body] of bodies) {
      let out = '';
      let last = 0;
      for (const match of body.matchAll(fence)) {
        const source = match[1];
        count += 1;
        const [dark, light] = [
          await draw(page, source, 'dark', `diagram-${count}-dark`),
          await draw(page, source, 'light', `diagram-${count}-light`),
        ];
        // One line, so Markdown passes it through as a single HTML block.
        const figure =
          `<figure class="diagram" role="img" aria-label="${title(source).replace(/"/g, '&quot;')}">` +
          `<div class="diagram-dark">${dark.replace(/\n/g, ' ')}</div>` +
          `<div class="diagram-light">${light.replace(/\n/g, ' ')}</div></figure>`;
        out += body.slice(last, match.index) + figure;
        last = match.index + match[0].length;
      }
      result.set(name, out + body.slice(last));
    }
    return result;
  } finally {
    await browser.close();
  }
}
