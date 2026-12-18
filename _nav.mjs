import { chromium } from "@playwright/test";
const OUT = process.argv[2];
const b = await chromium.launch();
for (const w of [320, 390]) {
  const p = await (await b.newContext({ viewport: { width: w, height: 700 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })).newPage();
  await p.goto("http://localhost:3000/", { waitUntil: "load" });
  await p.waitForTimeout(2200);
  const fit = await p.evaluate(() => {
    const h = document.querySelector("header");
    return { overflow: document.documentElement.scrollWidth > window.innerWidth,
             headerW: Math.round(h.getBoundingClientRect().width),
             contentW: Math.round(h.scrollWidth) };
  });
  console.log(`${w}px  overflow:${fit.overflow}  header ${fit.headerW} content ${fit.contentW}`);
  if (w === 390) {
    await p.screenshot({ path: `${OUT}/nav-closed.png`, clip: { x: 0, y: 0, width: 390, height: 120 } });
    await p.getByRole("button", { name: /Open the menu/ }).click();
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/nav-open2.png`, clip: { x: 0, y: 0, width: 390, height: 500 } });
    console.log("items:", (await p.locator("nav[aria-label='Site'] a").allTextContents()).join(" / "));
  }
  await p.close();
}
await b.close();
