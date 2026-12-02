// Run against a local game with Playwright and Chrome installed:
// node scripts/check-bacora-shield.cjs http://127.0.0.1:5188
const assert = require("node:assert/strict");
const { chromium, devices } = require("playwright");

async function checkShield(browser, url, device, viewport, reducedMotion) {
  const page = await browser.newPage({ ...devices[device], viewport, reducedMotion });
  try {
    await page.addInitScript(() => localStorage.setItem("hardcore-analytics-choice-v1", "limited"));
    await page.goto(url);
    const card = page.locator("[data-fighter=bacora]");
    for (let attempt = 0; attempt < 8; attempt++) {
      await card.tap();
      if (await card.evaluate(el => el.classList.contains("selected-p1"))) break;
      await page.waitForTimeout(150);
    }
    const training = page.locator(".training-menu-button");
    if (!await training.isVisible()) await page.getByRole("button", { name: "Ir a los modos de juego" }).tap();
    await training.tap();
    const arena = page.locator("#game.phase-fight");
    await arena.locator(".fighter.bacora:not(.cpu)").waitFor();

    const [result] = await Promise.all([
      arena.evaluate(async el => {
        const hero = el.querySelector(".fighter:not(.cpu)");
        const rival = el.querySelector(".fighter.cpu");
        const phases = new Set();
        let landed = false;
        const deadline = performance.now() + 4000;
        while (performance.now() < deadline) {
          await new Promise(resolve => requestAnimationFrame(resolve));
          if (!hero.classList.contains("shield")) {
            if (phases.size) break;
            continue;
          }
          const phase = hero.className.match(/pose-phase-(\d)/)[1];
          phases.add(phase);
          const released = ["1", "2", "3"].includes(phase);
          const sprite = getComputedStyle(hero.querySelector(".fighter-art"));
          const projectile = el.querySelector(".fx-shield .fx-unit");
          const style = getComputedStyle(projectile);
          const visible = style.visibility === "visible" && Number(style.opacity) > 0;
          if (released !== visible || released !== sprite.backgroundImage.includes("bacora-release-shield")) {
            throw Error("Shield ownership does not match the body in phase " + phase);
          }
          if (released && !projectile.querySelector("img").naturalWidth) throw Error("Missing shield image");
          landed ||= rival.classList.contains("hit");
        }
        return { phases: [...phases], landed };
      }),
      arena.locator(".touch-special-one").first().tap(),
    ]);
    assert.deepEqual(result.phases, ["0", "1", "2", "3", "4"]);
    assert.ok(result.landed);
    console.log(device, reducedMotion, "shield released, landed and caught");
  } finally {
    await page.close();
  }
}

(async () => {
  const url = process.argv[2] || "http://127.0.0.1:5188";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await checkShield(browser, url, "iPhone 13", { width: 844, height: 390 }, "reduce");
    await checkShield(browser, url, "Pixel 7", { width: 915, height: 412 }, "no-preference");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
