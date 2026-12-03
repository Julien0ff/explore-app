// Rend les SVG de marque en PNG (Playwright/Chromium).
// node branding/render.cjs  →  branding/out/*.png, puis `npx tauri icon branding/out/icon-1024.png`
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'out');
const font = fs.readFileSync(require.resolve('@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2')).toString('base64');
const fontCss = `@font-face{font-family:'Schibsted Grotesk';src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:400 900}`;
fs.mkdirSync(out, { recursive: true });
const jobs = [
  ['icon.svg', 'icon-1024.png', 1024, 1024],
  ['mark.svg', 'mark-512.png', 512, 512],
  ['installer-sidebar.svg', 'installer-sidebar.png', 164, 314],
  ['installer-header.svg', 'installer-header.png', 150, 57],
  ['dmg-background.svg', 'dmg-background.png', 660, 400],
  ['dmg-background.svg', 'dmg-background@2x.png', 1320, 800],
  ['og.svg', 'og.png', 1200, 630],
  ['splash.svg', 'splash-2732.png', 2732, 2732],
];
(async () => {
  const browser = await chromium.launch();
  for (const [src, dest, w, h] of jobs) {
    const file = path.join(__dirname, src);
    if (!fs.existsSync(file)) continue;
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const svg = fs.readFileSync(file, 'utf8');
    await page.setContent(`<style>${fontCss}html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${h}px}</style>${svg}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, dest), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
