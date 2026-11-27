// headless check of a running build: renders, share links round-trip, tabs work, no console errors
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const ORIGIN = process.env.SIM_URL ?? "http://localhost:4173/";
const OUT = new URL("../screens/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER ?? "/usr/bin/brave" });
const results = [];
const check = (ok, msg) => { results.push(`${ok ? "ok  " : "FAIL"} ${msg}`); console.log(results.at(-1)); };

async function open(url, scheme = "light") {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, colorScheme: scheme });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForSelector(".tile .value", { timeout: 20000 });
  return { page, errors };
}

const { page, errors } = await open(ORIGIN);
const tiles = await page.$$eval(".tile", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
check(tiles.length >= 8 && tiles.some((t) => /jETH net APR −?\d/i.test(t)), `overview tiles render (${tiles.length})`);
check((await page.locator('select[aria-label="deployment"]').inputValue()) === "mainnet" && /state @ [\d,]+ \(live\)/.test(await page.locator("header").innerText()), "mainnet live state loads automatically");
await page.screenshot({ path: `${OUT}overview-light.png`, fullPage: true });

// load a preset, let the url settle, reopen the link in a fresh page
await page.selectOption("header select[aria-label=presets]", "disc100");
await page.waitForTimeout(800);
const url = page.url();
check(/#s=\d+[zj]/.test(url), `config lands in the url (${url.length} chars)`);
const before = await page.$eval(".tiles", (e) => e.innerText);
const again = await open(url);
const after = await again.page.$eval(".tiles", (e) => e.innerText);
check(before === after, "share link restores the same results");

for (const tab of ["Simulation", "Explore & optimize", "Compare A / B", "Model & assumptions"]) {
  await again.page.click(`nav.tabs button:has-text("${tab}")`);
  await again.page.waitForTimeout(600);
  await again.page.screenshot({ path: `${OUT}${tab.split(" ")[0].toLowerCase()}-light.png`, fullPage: true });
}
// monte carlo with the exact wasm pool math, 20 paths
const sim = await open(ORIGIN);
await sim.page.fill(".panelbar .search", "paths");
await sim.page.fill(".row:has-text('Paths') input.numin", "20");
await sim.page.fill(".panelbar .search", "pool math");
await sim.page.selectOption(".row:has-text('Pool math') select", "exact");
await sim.page.click('nav.tabs button:has-text("Simulation")');
const wasmResponse = sim.page.waitForResponse((r) => r.url().endsWith(".wasm"), { timeout: 60000 }).catch(() => null);
await sim.page.click('button:has-text("run 20 paths")');
await sim.page.waitForSelector('.tile:has-text("jETH APR")', { timeout: 180000 });
const simTiles = await sim.page.$$eval(".tile", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
check(simTiles.some((t) => /jETH APR \(in GIGAETH\) −?\d/i.test(t)), `monte carlo finishes (${simTiles.length} tiles)`);
const w = await wasmResponse;
check(!!w && /application\/wasm/.test(w.headers()["content-type"] ?? ""), `wasm served as application/wasm (${w ? w.headers()["content-type"] : "not loaded"})`);
await sim.page.screenshot({ path: `${OUT}simulation-run.png`, fullPage: true });
// a finished search survives changing the search settings afterwards
const opt = await open(ORIGIN);
await opt.page.click('nav.tabs button:has-text("Explore & optimize")');
await opt.page.click('button:has-text("search 8 settings")');
await opt.page.waitForSelector('h3:has-text("Best found")', { timeout: 120000 });
await opt.page.getByLabel("Solver cut", { exact: true }).check();
await opt.page.waitForTimeout(300);
check(opt.errors.length === 0 && (await opt.page.locator("h3:has-text('Best found')").count()) === 1, `optimizer results survive a settings change${opt.errors.length ? `: ${opt.errors[0]}` : ""}`);
// a legacy comparison link: its default B keeps the start its era implied, and the rewritten url versions it
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const legacyErrors = [];
  page.on("pageerror", (e) => legacyErrors.push(String(e)));
  const v1 = "1j" + Buffer.from(JSON.stringify({ pf: 2 })).toString("base64url");
  await page.goto(`${ORIGIN}#s=${v1}&b=0&t=compare`, { waitUntil: "networkidle" });
  await page.waitForSelector("h2:has-text('Settings that differ')", { timeout: 20000 });
  const startRow = page.locator("tr").filter({ has: page.locator("td").filter({ hasText: /^Start from$/ }) });
  check((await startRow.count()) === 0, "a legacy comparison link keeps both scenarios' start");
  await page.waitForTimeout(800);
  const b = new URLSearchParams(new URL(page.url()).hash.slice(1)).get("b");
  check(!!b && b !== "0" && /^\d+[zj]/.test(b), `scenario B is written as a versioned token (${b})`);
  check(legacyErrors.length === 0, `legacy link loads without errors${legacyErrors.length ? `: ${legacyErrors[0]}` : ""}`);
  // and the other direction: an omitted (default) A beside a version-1 B
  await page.goto(`${ORIGIN}#b=${v1}&t=compare`, { waitUntil: "networkidle" });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("h2:has-text('Settings that differ')", { timeout: 20000 });
  const startA = page.locator("tr").filter({ has: page.locator("td").filter({ hasText: /^Start from$/ }) });
  check((await startA.count()) === 0, "a legacy comparison with a default A keeps both scenarios' start");
  await page.waitForTimeout(800);
  const s = new URLSearchParams(new URL(page.url()).hash.slice(1)).get("s");
  check(!!s && /^\d+[zj]/.test(s), `scenario A is written as a versioned token in a comparison (${s})`);
  await page.close();
}
// refresh mainnet state after the automatic initial load
const live = await open(ORIGIN);
await live.page.click('button:has-text("load live state")');
await live.page.click(".popover button.primary");
const banner = await live.page.waitForSelector('.banner:has-text("live state from")', { timeout: 30000 }).catch(() => null);
check(!!banner, `live state loads in the browser${banner ? `: ${(await banner.innerText()).slice(0, 120)}` : ""}`);
check(/\(live\)/.test(await live.page.$eval("header", (e) => e.innerText)), "header shows the live block");
// the url follows the state after a 300 ms debounce
await live.page.waitForFunction(() => /#s=\d+[zj]/.test(location.href), null, { timeout: 5000 }).catch(() => {});
check(/#s=\d+[zj]/.test(live.page.url()), "live state lands in the share link");
await live.page.screenshot({ path: `${OUT}overview-live.png`, fullPage: true });
// mainnet's jBTC launch preset switches the proposal's vault on beside jETH
const launch = await open(ORIGIN);
await launch.page.selectOption("header select[aria-label=presets]", "jbtc");
await launch.page.waitForTimeout(800);
const launchTiles = await launch.page.$$eval(".tile", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
check((await launch.page.$eval("header select[aria-label=deployment]", (e) => e.value)) === "mainnet" && launchTiles.some((t) => /jETH net APR −?\d/i.test(t)) && launchTiles.some((t) => /jBTC net APR −?\d/i.test(t)), `mainnet's jBTC launch shows both vaults (${launchTiles.length} tiles)`);
// lark 0: the deployment switch shows mainnet's jETH and the launched jBTC, its link reopens there, and its live state loads
const l0 = await open(ORIGIN);
await l0.page.selectOption("header select[aria-label=deployment]", "lark0");
await l0.page.waitForTimeout(800);
const l0Tiles = await l0.page.$$eval(".tile", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
check(l0Tiles.some((t) => /jETH net APR −?\d/i.test(t)) && l0Tiles.some((t) => /jBTC net APR −?\d/i.test(t)) && l0Tiles.some((t) => /Lark 0 hole now/i.test(t)), `lark 0 shows jETH and jBTC (${l0Tiles.length} tiles)`);
const l0Url = l0.page.url();
check(/#s=\d+[zj]/.test(l0Url), "lark 0 lands in the url");
const l0Again = await open(l0Url);
const l0Same = (await l0Again.page.$eval("header select[aria-label=deployment]", (e) => e.value)) === "lark0" &&
  (await l0Again.page.$eval(".tiles", (e) => e.innerText)) === (await l0.page.$eval(".tiles", (e) => e.innerText));
check(l0Same, "a lark 0 link reopens on lark 0 with the same results");
await l0.page.click('button:has-text("load live state")');
await l0.page.click(".popover button.primary");
const l0Banner = await l0.page.waitForSelector('.banner:has-text("live state from Lark 0")', { timeout: 30000 }).catch(() => null);
check(!!l0Banner, `lark 0 live state loads in the browser${l0Banner ? `: ${(await l0Banner.innerText()).slice(0, 120)}` : ""}`);
check((await l0.page.$eval("header select[aria-label=deployment]", (e) => e.value)) === "lark0" && /state @ [\d,]+ \(live\)/.test(await l0.page.$eval("header", (e) => e.innerText)), "header shows lark 0's live block");
await l0.page.screenshot({ path: `${OUT}overview-lark0.png`, fullPage: true });
const dark = await open(ORIGIN, "dark");
await dark.page.screenshot({ path: `${OUT}overview-dark.png`, fullPage: true });
const wasm = await page.evaluate(async () => {
  const r = await fetch(new URL("./", location.href));
  return r.ok;
});
check(wasm, "index served");
const allErrors = [...errors, ...again.errors, ...dark.errors, ...sim.errors, ...live.errors, ...opt.errors, ...launch.errors, ...l0.errors, ...l0Again.errors];
check(allErrors.length === 0, `no console errors${allErrors.length ? `: ${allErrors.slice(0, 3).join(" | ")}` : ""}`);
await browser.close();
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
