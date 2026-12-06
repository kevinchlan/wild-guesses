import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { QUESTIONS } from "../js/questions.js";
import * as game from "../js/game.js";
import { buildFeedbackPayload, FEEDBACK_SUBJECT, feedbackMailto } from "../js/feedback.js";
import { FEEDBACK_ENDPOINT } from "../js/config.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function logic() {
  const counts = game.assertBank(QUESTIONS);
  assert.equal(Object.values(counts).reduce((sum, n) => sum + n, 0), QUESTIONS.length);
  assert.ok(QUESTIONS.length >= 36);

  const rounds = game.pickShow(QUESTIONS, mulberry32(6));
  assert.equal(rounds.length, 6);
  assert.deepEqual(rounds.map((q) => q.category).sort(), [
    "everyday",
    "food",
    "movies",
    "nature",
    "space",
    "sports",
  ]);

  assert.equal(game.coOpTarget(2), 24);
  assert.equal(game.coOpTarget(3), 36);
  assert.equal(game.coOpTarget(4), 48);
  assert.equal(game.coOpTarget(5), 60);
  assert.equal(game.coOpTarget(6), 72);
  assert.equal(game.boardLimit(2), 4);
  assert.equal(game.boardLimit(6), 8);

  assert.equal(game.copyEditTolerance(0), 0);
  assert.equal(game.copyEditTolerance(12), 1);
  assert.equal(game.replacementAllowed(12, 13), true);
  assert.equal(game.replacementAllowed(12, 10), false);
  assert.equal(game.replacementAllowed(100, 90), true);
  assert.equal(game.replacementAllowed(100, 89), false);
  assert.equal(game.replacementAllowed(0, 0), true);
  assert.equal(game.replacementAllowed(0, 1), false);

  const players = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];
  const cards = game.buildCards({
    submissions: [
      { playerId: "a", playerName: "A", mode: "pass", displayValue: null, explanation: "" },
      { playerId: "b", playerName: "B", mode: "guess", displayValue: 12, explanation: "six landings, two walkers" },
      { playerId: "c", playerName: "C", mode: "guess", displayValue: 24, explanation: "too high" },
    ],
    houses: [
      { value: 6, text: "one walker each" },
      { value: 18, text: "everyone walked" },
    ],
  });
  assert.deepEqual(cards.map((card) => card.value), [6, 12, 18, 24]);
  assert.equal(cards.find((card) => card.value === 12).authors.length, 1);
  assert.equal(cards.find((card) => card.value === 6).house, true);
  assert.equal(cards.find((card) => card.value === 6).authors.length, 0);

  const skipped = game.scoreRound({
    players,
    cards,
    answer: 12,
    bets: [
      { playerId: "a", chips: [12, 12], bookieChip: null },
      { playerId: "b", chips: [6, 18], bookieChip: null },
      { playerId: "c", chips: [24, 24], bookieChip: null },
    ],
  });
  assert.equal(skipped.gained.a, 4);
  assert.equal(skipped.gained.b, 1);
  assert.equal(skipped.gained.c, 0);

  const wroteIt = game.scoreRound({
    players,
    cards,
    answer: 12,
    bets: [
      { playerId: "a", chips: [6, 6], bookieChip: null },
      { playerId: "b", chips: [12, 12], bookieChip: null },
      { playerId: "c", chips: [18, 18], bookieChip: null },
    ],
  });
  assert.equal(wroteIt.gained.b, 5);

  const switched = game.scoreRound({
    players,
    cards,
    answer: 12,
    bets: [
      { playerId: "a", chips: [6, 6], bookieChip: null },
      { playerId: "b", chips: [18, 18], bookieChip: null },
      { playerId: "c", chips: [12, 12], bookieChip: null },
    ],
  });
  assert.equal(switched.gained.c, 4);
  assert.equal(switched.gained.b, 1);

  const tiePlayers = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "d", name: "D" },
  ];
  const tieCards = game.buildCards({
    submissions: [
      { playerId: "a", playerName: "A", mode: "guess", displayValue: 48, explanation: "just under" },
      { playerId: "b", playerName: "B", mode: "guess", displayValue: 48, explanation: "same hunch" },
      { playerId: "d", playerName: "D", mode: "guess", displayValue: 60, explanation: "high" },
    ],
    houses: [
      { value: 52, text: "just over" },
      { value: 40, text: "lower" },
    ],
  });
  const tie = game.scoreRound({
    players: tiePlayers,
    cards: tieCards,
    answer: 50,
    bets: [
      { playerId: "a", chips: [40, 40], bookieChip: null },
      { playerId: "b", chips: [40, 40], bookieChip: null },
      { playerId: "d", chips: [48, 52], bookieChip: null },
    ],
  });
  assert.deepEqual(tie.winningValues, [48, 52]);
  assert.equal(tie.gained.d, 4);
  assert.equal(tie.gained.a, 1);
  assert.equal(tie.gained.b, 1);

  const bookie = game.scoreRound({
    players,
    cards,
    answer: 12,
    soundEngineerId: "a",
    soundReleased: true,
    bets: [
      { playerId: "a", chips: [6, 6], bookieChip: 12 },
      { playerId: "b", chips: [12, 12], bookieChip: null },
      { playerId: "c", chips: [18, 18], bookieChip: null },
    ],
  });
  assert.equal(bookie.gained.a, 3);
  assert.equal(bookie.gained.b, 5);

  const showPlayers = [
    { id: "p1", name: "Ada", role: "sound" },
    { id: "p2", name: "Bo", role: null },
  ];
  const scores = { p1: 0, p2: 0 };
  for (const question of rounds) {
    const built = game.buildCards({
      submissions: [
        { playerId: "p1", playerName: "Ada", mode: "guess", displayValue: question.answer, explanation: "worked it out" },
        { playerId: "p2", playerName: "Bo", mode: "pass", displayValue: null, explanation: "" },
      ],
      houses: question.houses,
    });
    assert.ok(built.length <= game.boardLimit(2));
    assert.ok(built.some((card) => card.value === question.answer));
    const scored = game.scoreRound({
      players: showPlayers,
      cards: built,
      answer: question.answer,
      soundEngineerId: "p1",
      soundReleased: true,
      bets: [
        { playerId: "p1", chips: [question.answer, question.answer], bookieChip: null },
        { playerId: "p2", chips: [question.answer, question.answer], bookieChip: null },
      ],
    });
    assert.equal(scored.gained.p1, 6);
    assert.equal(scored.gained.p2, 4);
    scores.p1 += scored.gained.p1;
    scores.p2 += scored.gained.p2;
  }
  assert.equal(scores.p1, 36);
  assert.equal(scores.p2, 24);
  assert.ok(game.pool(scores) >= game.coOpTarget(2));
  assert.deepEqual(game.leaders(showPlayers, scores).map((player) => player.id), ["p1"]);

  const payload = buildFeedbackPayload({
    name: "Grok Bot test",
    firstGame: "The Department of Wild Guesses",
    mode: "Cooperative",
    rating: "5",
    comments: "Automated test from the MVP build, please ignore.",
    honey: "",
  });
  assert.equal(payload._subject, FEEDBACK_SUBJECT);
  assert.equal(payload._subject, "Wild Guesses feedback");
  assert.equal(payload._captcha, "false");
  assert.equal(payload._honey, "");
  assert.equal(payload.name, "Grok Bot test");
  assert.match(FEEDBACK_ENDPOINT, /^https:\/\/formsubmit\.co\/ajax\/[^/]+$/);
  const mailto = feedbackMailto({
    name: "Grok Bot test",
    firstGame: "The Department of Wild Guesses",
    mode: "Cooperative",
    rating: "5",
    comments: "Automated test from the MVP build, please ignore.",
    honey: "",
  });
  assert.match(mailto, /^mailto:/);
  assert.match(mailto, /subject=Wild%20Guesses%20feedback/);
  assert.match(mailto, /Automated%20test/);

  const html = awaitRead("index.html");
  return html;
}

async function awaitRead(name) {
  return readFile(join(ROOT, name), "utf8");
}

function staticChecks(html) {
  assert.match(html, /href="css\/styles\.css"/);
  assert.match(html, /src="js\/ui\.js"/);
  assert.doesNotMatch(html, /(?:href|src)="\//);
  assert.equal(html.includes("kevinchlan"), false);
}

function startServer() {
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith("/")) pathname += "index.html";
      const file = normalize(join(ROOT, pathname));
      if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

async function noOverflow(page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(extra <= 1, `horizontal overflow of ${extra}px`);
}

async function browserGame(port) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (msg.text().includes("502")) return;
    errors.push(msg.text());
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10000);

  let formMode = "fail";
  let formPosts = 0;
  await page.setRequestInterception(true);
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, Accept",
  };
  page.on("request", (request) => {
    if (!request.url().includes("formsubmit.co")) {
      request.continue();
      return;
    }
    if (request.method() === "OPTIONS") {
      request.respond({ status: 204, headers: cors });
      return;
    }
    formPosts += 1;
    const body =
      formMode === "ok"
        ? JSON.stringify({ success: "true", message: "stub" })
        : JSON.stringify({ success: "false", message: "nope" });
    request.respond({
      status: formMode === "ok" ? 200 : 502,
      headers: { ...cors, "content-type": "application/json" },
      body,
    });
  });

  const base = `http://127.0.0.1:${port}/`;
  try {
    await page.goto(base, { waitUntil: "networkidle0" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle0" });
    assert.match(await page.$eval("h1", (node) => node.textContent), /Wild Guesses/);
    await noOverflow(page);

    await page.click("[data-testid=howto]");
    await page.waitForSelector("h1");
    assert.match(await page.content(), /two chips|Applause/i);
    await page.click("[data-testid=back-home]");

    await page.click("[data-testid=open-feedback]");
    await page.waitForSelector("[data-testid=feedback-form]");
    await page.screenshot({ path: "/tmp/screenshot_feedback.png", fullPage: true });
    await noOverflow(page);

    await page.type("#fb-name", "Smoke");
    await page.select("#fb-game", "The Department of Wild Guesses");
    await page.select("#fb-mode", "Cooperative");
    await page.click("input[name=rating][value='4']");
    await page.type("#fb-comments", "Headless check only.");
    await page.$eval("#fb-honey", (node) => {
      node.value = "http://spam.example";
    });
    await page.click("[data-testid=send-feedback]");
    await page.waitForSelector("[data-testid=feedback-success]");
    assert.equal(formPosts, 0, "honeypot must not post");

    await page.click("[data-testid=back-home]");
    await page.click("[data-testid=open-feedback]");
    await page.waitForSelector("[data-testid=feedback-form]");
    await page.select("#fb-game", "Hadrian's Wall");
    await page.select("#fb-mode", "Competitive");
    await page.click("input[name=rating][value='2']");
    await page.type("#fb-comments", "Please show the mailto fallback.");
    await page.click("[data-testid=send-feedback]");
    await page.waitForSelector("[data-testid=feedback-error]");
    const mailto = await page.$eval("[data-testid=mailto-fallback]", (node) => node.href);
    assert.match(mailto, /subject=Wild%20Guesses%20feedback/);
    assert.match(mailto, /Please%20show%20the%20mailto%20fallback/);
    assert.equal(formPosts, 1);

    formMode = "ok";
    await page.click("[data-testid=send-feedback]");
    await page.waitForSelector("[data-testid=feedback-success]");
    assert.equal(formPosts, 2);

    await page.click("[data-testid=back-home]");
    await page.click("[data-testid=play]");
    await page.select("#player-count", "2");
    await page.$eval("[data-testid=name-0]", (node) => {
      node.value = "Ada";
    });
    await page.$eval("[data-testid=name-1]", (node) => {
      node.value = "Bo";
    });
    await page.click("[data-testid=mode-coop]");
    await page.click("[data-testid=roles-off]");
    await page.click("[data-testid=start-show]");
    await page.waitForSelector("[data-testid=open-show]");
    await page.click("[data-testid=open-show]");
    await page.waitForSelector("[data-testid=begin-estimates]");
    assert.match(await page.content(), /Exhibit 1 of 6/);
    await page.screenshot({ path: "/tmp/screenshot_game_question.png", fullPage: true });
    await noOverflow(page);

    for (let round = 0; round < 6; round += 1) {
      await page.waitForSelector("[data-testid=begin-estimates]");
      await page.click("[data-testid=begin-estimates]");
      for (let seat = 0; seat < 2; seat += 1) {
        await page.waitForSelector("[data-testid=ready]");
        await page.click("[data-testid=ready]");
        await page.waitForSelector("[data-testid=lock-estimate]");
        if (round === 0 && seat === 1) {
          await page.click("[data-testid=just-betting]");
        } else {
          await page.click("[data-testid=guess-input]", { clickCount: 3 });
          await page.type("[data-testid=guess-input]", String(10 + round));
        }
        await page.click("[data-testid=lock-estimate]");
      }
      await page.waitForSelector("[data-testid=begin-bets]");
      if (round === 0) {
        await page.screenshot({ path: "/tmp/screenshot_game_table.png", fullPage: true });
        await noOverflow(page);
      }
      await page.click("[data-testid=begin-bets]");
      for (let seat = 0; seat < 2; seat += 1) {
        await page.waitForSelector("[data-testid=ready]");
        await page.click("[data-testid=ready]");
        await page.waitForSelector("[data-testid=chip-add]");
        await page.click("[data-testid=chip-add]");
        await page.waitForSelector("[data-testid=chip-add]:not([disabled])");
        await page.click("[data-testid=chip-add]");
        await page.click("[data-testid=lock-bet]");
      }
      const next = round === 5 ? "sign-off" : "next-round";
      await page.waitForSelector(`[data-testid=${next}]`);
      await page.click(`[data-testid=${next}]`);
    }

    await page.waitForSelector("[data-testid=final-screen]");
    const headline = await page.$eval("[data-testid=final-headline]", (node) => node.textContent);
    assert.match(headline, /applause/i);
    const exhibits = await page.$$eval("ol li", (nodes) => nodes.length);
    assert.equal(exhibits, 6);
    await noOverflow(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: "/tmp/screenshot_smoke_fail.png", fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
}

const html = await logic();
staticChecks(html);
await readFile(join(ROOT, ".nojekyll"));
const { server, port } = await startServer();
try {
  const home = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Department of Wild Guesses/);
  const css = await fetch(`http://127.0.0.1:${port}/css/styles.css`);
  const js = await fetch(`http://127.0.0.1:${port}/js/ui.js`);
  assert.equal(css.status, 200);
  assert.equal(js.status, 200);
  await browserGame(port);
} finally {
  server.close();
}

console.log("smoke ok: pages loaded and a 6-exhibit show finished");
