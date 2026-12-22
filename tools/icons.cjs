const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(), p = await b.newPage();
  for (const s of [180, 192, 512]) { await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<style>body{margin:0}</style><svg width="${s}" height="${s}" viewBox="0 0 100 100" style="display:block"><rect width="100" height="100" fill="#a9432a"/><circle cx="50" cy="52" r="33" fill="#d06a3b"/><circle cx="50" cy="52" r="22" fill="#ffc887"/><path d="M0 62C25 50 45 64 65 60S90 54 100 57V100H0Z" fill="#5d2116"/></svg>`);
    await p.screenshot({ path: `${__dirname}/../icons/icon-${s}.png` }); }
  await b.close(); })();
