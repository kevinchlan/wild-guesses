import { QUESTIONS } from "./questions.js";
import {
  ROLES,
  assertBank,
  boardLimit,
  buildCards,
  coOpTarget,
  copyEditTolerance,
  formatNumber,
  leaders,
  parseWholeNumber,
  pickShow,
  pickSkepticTarget,
  pool,
  replacementAllowed,
  scoreRound,
} from "./game.js";
import { feedbackMailto, postFeedback } from "./feedback.js";

assertBank(QUESTIONS);

const SAVE_KEY = "wild-guesses-v1";
const app = document.querySelector("#app");

const freshPowers = () => ({
  archivist: false,
  prop: false,
  bookie: false,
  editor: false,
  skeptic: false,
  sound: false,
});

function freshState() {
  return {
    screen: "title",
    returnTo: "title",
    players: [],
    mode: "coop",
    rounds: [],
    roundIndex: 0,
    scores: {},
    powersUsed: freshPowers(),
    history: [],
    estimates: [],
    bets: [],
    cursor: 0,
    roundSound: false,
    skepticTarget: null,
    cards: [],
    lastResult: null,
    roleRemaining: [],
    roleCursor: 0,
    draftCounts: {},
    draftBookie: null,
    bookieArmed: false,
    skepticOpen: false,
  };
}

let state = freshState();
let feedbackView = { status: "form", fields: emptyFeedback() };

function emptyFeedback() {
  return {
    name: "",
    firstGame: "",
    mode: "",
    rating: "",
    comments: "",
    honey: "",
  };
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanName(raw, index) {
  const text = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 24);
  return text || `Player ${index + 1}`;
}

function currentQuestion() {
  return state.rounds[state.roundIndex];
}

function currentPlayer() {
  return state.players[state.cursor];
}

function roleTitle(id) {
  return ROLES.find((role) => role.id === id)?.title || "";
}

function persist() {
  const keep = new Set([
    "roster",
    "exhibit",
    "estimate-cover",
    "estimate",
    "board",
    "bet-cover",
    "bet",
    "reveal",
    "final",
  ]);
  if (!keep.has(state.screen)) return;
  try {
    const packed = {
      version: 1,
      screen: state.screen,
      players: state.players,
      mode: state.mode,
      roundIds: state.rounds.map((question) => question.id),
      roundIndex: state.roundIndex,
      scores: state.scores,
      powersUsed: state.powersUsed,
      history: state.history,
      estimates: state.estimates,
      bets: state.bets,
      cursor: state.cursor,
      roundSound: state.roundSound,
      skepticTarget: state.skepticTarget,
      cards: state.cards,
      lastResult: state.lastResult,
      draftCounts: state.draftCounts,
      draftBookie: state.draftBookie,
      bookieArmed: state.bookieArmed,
      skepticOpen: state.skepticOpen,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(packed));
  } catch {
    // Private mode can refuse storage. The show still runs.
  }
}

function readSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.version !== 1 || !Array.isArray(data.roundIds) || !data.players?.length) return null;
    const byId = new Map(QUESTIONS.map((question) => [question.id, question]));
    const rounds = data.roundIds.map((id) => byId.get(id));
    if (rounds.some((question) => !question)) return null;
    return { ...freshState(), ...data, rounds };
  } catch {
    return null;
  }
}

function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore.
  }
}

function render() {
  app.innerHTML = view();
  bind();
  persist();
  window.scrollTo(0, 0);
}

function scoreStrip() {
  if (!state.players.length) return "";
  const bits = state.players
    .map((player) => `<span>${esc(player.name)} ${state.scores[player.id] || 0}</span>`)
    .join("");
  if (state.mode === "coop") {
    const target = coOpTarget(state.players.length);
    return `<div class="scores" data-testid="score-strip"><span>Pool ${pool(state.scores)} / ${target}</span>${bits}</div>`;
  }
  return `<div class="scores" data-testid="score-strip">${bits}</div>`;
}

function pips() {
  const done = Math.min(state.roundIndex, 6);
  return `<p class="pips" aria-label="Exhibit ${Math.min(done + 1, 6)} of 6">${Array.from({ length: 6 }, (_, i) => {
    const cls = i < done ? "done" : i === done ? "on" : "";
    return `<i class="${cls}"></i>`;
  }).join("")}</p>`;
}

function topBar() {
  return `<header class="top"><p class="kicker">The Department of Wild Guesses</p>
    <button type="button" class="linkish" data-testid="end-show">End show</button></header>`;
}

function figureHtml(figure) {
  if (!figure) return "";
  const title = `<figcaption><strong>${esc(figure.title)}</strong></figcaption>`;
  const caption = `<p>${esc(figure.caption || "")}</p>`;
  if (figure.kind === "seats") {
    const seats = (figure.seats || [])
      .map((seat) => `<div class="seat ${seat.tone === "stay" ? "stay" : ""}">${esc(seat.label)}</div>`)
      .join("");
    return `<figure class="diagram">${title}<div class="seats">${seats}</div>${caption}</figure>`;
  }
  if (figure.kind === "swatches") {
    const colors = (figure.colors || [])
      .filter((color) => /^#[0-9a-fA-F]{6}$/.test(color))
      .map((color) => `<span class="swatch" style="background:${color}"></span>`)
      .join("");
    return `<figure class="diagram">${title}<div class="swatches">${colors}</div>${caption}</figure>`;
  }
  if (figure.kind === "dots") {
    const rows = (figure.rows || [])
      .map((count) => `<div class="dotrow">${Array.from({ length: count }, () => "<i></i>").join("")}</div>`)
      .join("");
    return `<figure class="diagram">${title}<div class="dotrows">${rows}</div>${caption}</figure>`;
  }
  if (figure.kind === "checker") {
    const size = figure.size || 8;
    const cells = Array.from({ length: size * size }, (_, index) => {
      const row = Math.floor(index / size);
      const col = index % size;
      return `<i class="${(row + col) % 2 === 0 ? "dark" : "light"}"></i>`;
    }).join("");
    return `<figure class="diagram">${title}<div class="checker" style="grid-template-columns:repeat(${size},1fr)">${cells}</div>${caption}</figure>`;
  }
  if (figure.kind === "marks") {
    const total = figure.total || 0;
    const marked = figure.marked || 0;
    const cells = Array.from({ length: total }, (_, index) => `<i class="${index < marked ? "miss" : ""}"></i>`).join("");
    return `<figure class="diagram">${title}<div class="marks">${cells}</div>${caption}</figure>`;
  }
  const lines = (figure.lines || []).map((line) => `<li>${esc(line)}</li>`).join("");
  return `<figure class="diagram">${title}<ul>${lines}</ul>${caption}</figure>`;
}

function questionBlock(question) {
  return `<p class="kicker">${esc(question.categoryLabel)} · ${esc(question.unit)}</p>
    <h2 class="question">${esc(question.question)}</h2>
    <blockquote>${esc(question.clue)}</blockquote>`;
}

function view() {
  switch (state.screen) {
    case "howto":
      return howTo();
    case "feedback":
      return feedbackScreen();
    case "setup":
      return setupScreen();
    case "roles":
      return roleScreen();
    case "roster":
      return rosterScreen();
    case "exhibit":
      return exhibitScreen();
    case "estimate-cover":
      return coverScreen("estimate");
    case "estimate":
      return estimateScreen();
    case "board":
      return boardScreen();
    case "bet-cover":
      return coverScreen("bet");
    case "bet":
      return betScreen();
    case "reveal":
      return revealScreen();
    case "final":
      return finalScreen();
    default:
      return titleScreen();
  }
}

function titleScreen() {
  const saved = readSave();
  return `<p class="stamp">Playtest edition</p>
    <p class="kicker">A family trivia show</p>
    <h1>The Department of Wild Guesses</h1>
    <p>Six questions. Anonymous numbers. Two chips on the reasoning you trust.</p>
    <p>2–6 players · about 30–45 minutes · one phone passed around, or a host sharing a screen on a call.</p>
    ${saved ? `<button type="button" data-testid="resume">Resume the show</button>` : ""}
    <button type="button" data-testid="play">Play</button>
    <button type="button" class="secondary" data-testid="howto">How to play</button>
    <button type="button" class="secondary" data-testid="open-feedback">Feedback / vote</button>`;
}

function howTo() {
  const rows = [2, 3, 4, 5, 6]
    .map((count) => `<tr><td>${count}</td><td>${coOpTarget(count)}</td><td>up to ${boardLimit(count)}</td></tr>`)
    .join("");
  const roleRows = ROLES.map((role) => `<tr><td>${esc(role.title)}</td><td>${esc(role.blurb)}</td></tr>`).join("");
  return `<button type="button" class="linkish" data-testid="back-home">Back</button>
    <h1>How to play</h1>
    <p>You are guessing numbers, then deciding whose reasoning to trust. Knowing the answer is worth one applause. A chip on the winning number is worth two.</p>
    <div class="rule">
      <h2>The show</h2>
      <ol>
        <li>Seat 2 to 6 players. Choose cooperative or competitive scoring. Optionally deal one host role each.</li>
        <li>Six exhibits, one each from space, food, movies, nature, sports and everyday life. Everyone sees the question, the unit and one public clue.</li>
        <li>In secret, enter a whole number and a one-sentence explanation, or tap Just betting. Just betting still gives you two chips.</li>
        <li>The table shows the numbers in order, with explanations and no names. Two house estimates are always in the mix, and they look like everyone else's cards. Duplicate numbers share one card.</li>
        <li>In secret, stack both chips on one number or split them. Your own number is allowed.</li>
        <li>The answer opens. The closest number pays. If two numbers are equally close, on either side, both pay. Losing estimates stay anonymous.</li>
      </ol>
    </div>
    <div class="rule">
      <h2>Applause</h2>
      <ul>
        <li>Each of your chips on a winning number: 2 applause.</li>
        <li>Writing a winning number: 1 applause, even if you bet elsewhere. The house collects none.</li>
        <li>Skip the estimate and back the answer twice: 4. Write it and back it twice: 5.</li>
        <li>Chips come back every question. Scores never drop below zero.</li>
      </ul>
      <blockquote>Twelve people walked on the Moon. Back 12 twice and, if you did not write it, you earn 4. Write 12 as well and you earn 5. Write 24 and still back 12 twice, and you earn the same 4 as the player who only bet.</blockquote>
    </div>
    <div class="rule">
      <h2>How a show ends</h2>
      <p><strong>Competitive.</strong> Most applause after six exhibits signs off. A tie shares the sign-off.</p>
      <p><strong>Cooperative.</strong> Pool the same points. The target is 12 applause per player.</p>
      <table>
        <tr><th>Players</th><th>Co-op target</th><th>Numbers on the table</th></tr>
        ${rows}
      </table>
      <p>At four players the target is 48, so eight applause an exhibit keeps the station on pace.</p>
    </div>
    <div class="rule">
      <h2>Host roles</h2>
      <p>Roles are optional. On a first play they stay dark for exhibit 1, then each can be used once.</p>
      <table><tr><th>Role</th><th>Once per show</th></tr>${roleRows}</table>
      <p>A copy editor's replacement can differ by at most 10% of the original estimate, and by 1 when that is more than 10%. Zero can only be replaced by zero.</p>
    </div>
    <div class="rule">
      <h2>One phone, or a video call</h2>
      <p>Pass the phone. The cover screen says look away. Tap ready, enter a secret, then lock it. The number is hidden before the phone moves on.</p>
      <p>On a call, the host shares the question, the table and the reveal. For the secret steps, everyone else looks away, or sends a number in a private chat for the host to type.</p>
    </div>
    <button type="button" data-testid="play-from-help">Play</button>`;
}

function setupScreen() {
  const names = Array.from({ length: 6 }, (_, index) => {
    const hidden = index > 1 ? "hidden" : "";
    return `<label class="name-field" data-name-row="${index}" ${hidden}>Player ${index + 1}
      <input data-testid="name-${index}" maxlength="24" autocomplete="off" value="Player ${index + 1}">
    </label>`;
  }).join("");
  return `<button type="button" class="linkish" data-testid="back-home">Back</button>
    <h1>Open a show</h1>
    <label>Players
      <select id="player-count" data-testid="player-count">
        ${[2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === 4 ? "selected" : ""}>${n}</option>`).join("")}
      </select>
    </label>
    ${names}
    <fieldset>
      <legend>Scoring</legend>
      <label class="choice"><input type="radio" name="mode" value="coop" data-testid="mode-coop" checked> Cooperative. Pool applause. Target is 12 per player.</label>
      <label class="choice"><input type="radio" name="mode" value="versus" data-testid="mode-versus"> Competitive. Most applause signs off. Ties share it.</label>
    </fieldset>
    <fieldset>
      <legend>Host roles</legend>
      <label class="choice"><input type="radio" name="roles" value="random" checked> Assign randomly</label>
      <label class="choice"><input type="radio" name="roles" value="choose"> Choose, last seat first</label>
      <label class="choice"><input type="radio" name="roles" value="off" data-testid="roles-off"> No host roles</label>
    </fieldset>
    <button type="button" data-testid="start-show">Seat the players</button>`;
}

function roleScreen() {
  const player = state.players[state.roleCursor];
  const buttons = state.roleRemaining
    .map((id) => {
      const role = ROLES.find((item) => item.id === id);
      return `<button type="button" data-testid="pick-${id}" data-role="${id}">${esc(role.title)}</button>
        <p class="muted">${esc(role.blurb)}</p>`;
    })
    .join("");
  return `${topBar()}
    <h1>${esc(player.name)} picks a role</h1>
    <p>Reverse seat order. ${state.roleCursor === 0 ? "This is the last pick." : `${state.roleCursor} pick${state.roleCursor === 1 ? "" : "s"} after this.`}</p>
    ${buttons}`;
}

function rosterScreen() {
  const target = coOpTarget(state.players.length);
  const lines = state.players
    .map((player) => `<li>${esc(player.name)}${player.role ? ` — ${esc(roleTitle(player.role))}` : ""}</li>`)
    .join("");
  const mode = state.mode === "coop" ? `Cooperative. Target ${target} applause.` : "Competitive. High applause signs off.";
  return `${topBar()}
    <h1>The roster</h1>
    <p>${mode} Powers, if any, open on exhibit 2.</p>
    <ul>${lines}</ul>
    <button type="button" data-testid="open-show">Open exhibit 1</button>`;
}

function exhibitScreen() {
  const question = currentQuestion();
  const powers = state.players.some((player) => player.role);
  let powerLine = "No host roles this show.";
  if (powers && state.roundIndex === 0) powerLine = "Host powers open on the next exhibit.";
  if (powers && state.roundIndex > 0) {
    const waiting = state.players
      .filter((player) => player.role && !state.powersUsed[player.role])
      .map((player) => `${player.name} (${roleTitle(player.role)})`);
    powerLine = waiting.length ? `Powers still available: ${waiting.join(", ")}.` : "Every host power has been used.";
  }
  return `${topBar()}
    ${scoreStrip()}
    ${pips()}
    <p class="kicker">Exhibit ${state.roundIndex + 1} of 6</p>
    ${questionBlock(question)}
    <p class="muted">${esc(powerLine)}</p>
    <button type="button" data-testid="begin-estimates">Start the secret estimates</button>`;
}

function coverScreen(kind) {
  const player = currentPlayer();
  const verb = kind === "estimate" ? "estimate" : "place chips";
  return `${topBar()}
    <p class="kicker">Exhibit ${state.roundIndex + 1} of 6 · secret</p>
    <p class="look">LOOK AWAY</p>
    <h2>Pass the phone to ${esc(player.name)}.</h2>
    <p>${esc(player.name)} will ${verb} in private. Everyone else, look away.</p>
    <p>On a video call, look away or send a number in private chat and let the host type it.</p>
    <button type="button" data-testid="ready">I'm ${esc(player.name)}</button>`;
}

function estimateScreen() {
  const player = currentPlayer();
  const question = currentQuestion();
  const powersOn = state.roundIndex >= 1;
  let power = "";
  if (powersOn && player.role === "archivist" && !state.powersUsed.archivist) {
    power = `<button type="button" class="secondary" data-testid="use-power" data-power="archivist">Read the archive slip</button>
      <aside id="power-panel" class="slip" hidden>
        <small>Archive slip · once per show</small>
        <p class="num">${esc(question.reference.quantity)}</p>
        <p>${esc(question.reference.label)}</p>
        <p>${esc(question.reference.note || "")}</p>
      </aside>`;
  } else if (powersOn && player.role === "prop" && !state.powersUsed.prop) {
    power = `<button type="button" class="secondary" data-testid="use-power" data-power="prop">Study the prop</button>
      <aside id="power-panel" hidden>${figureHtml(question.figure)}</aside>`;
  }
  const editor =
    powersOn && player.role === "editor" && !state.powersUsed.editor
      ? `<label>Replacement, within 10%
          <input id="repl" data-testid="replacement" inputmode="numeric" autocomplete="off">
        </label>
        <p id="edit-hint" class="muted">Leave this blank to keep your number and save the power.</p>`
      : "";
  const sound =
    powersOn && player.role === "sound" && !state.powersUsed.sound
      ? `<label class="choice"><input type="checkbox" id="sound" data-testid="release-clue"> Release the second clue for the betting.</label>`
      : "";
  return `${topBar()}
    <p class="kicker">${esc(player.name)}${player.role ? ` · ${esc(roleTitle(player.role))}` : ""}</p>
    ${questionBlock(question)}
    ${power}
    <label class="choice"><input type="checkbox" id="just" data-testid="just-betting"> Just betting. No number from me.</label>
    <label>Your whole number
      <input id="guess" data-testid="guess-input" inputmode="numeric" autocomplete="off">
    </label>
    <label>One sentence, optional
      <textarea id="expl" maxlength="140" data-testid="explanation"></textarea>
    </label>
    ${editor}
    ${sound}
    <p id="form-error" class="err" role="alert"></p>
    <button type="button" data-testid="lock-estimate">Lock in and hide</button>`;
}

function explanationsHtml(card) {
  if (!card.explanations.length) return `<p class="muted">No explanation on this card.</p>`;
  return card.explanations.map((item) => `<blockquote>${esc(item.text)}</blockquote>`).join("");
}

function boardScreen() {
  const question = currentQuestion();
  const cards = state.cards
    .map(
      (card) => `<article class="qcard">
        <p class="num">${formatNumber(card.value)}</p>
        <p class="unit">${esc(question.unit)}</p>
        ${explanationsHtml(card)}
      </article>`,
    )
    .join("");
  const clue = state.roundSound
    ? `<aside class="slip"><small>Second clue · sound booth</small><p>${esc(question.secondClue)}</p></aside>`
    : "";
  return `${topBar()}
    ${scoreStrip()}
    <p class="kicker">Exhibit ${state.roundIndex + 1} of 6 · the table</p>
    ${questionBlock(question)}
    ${clue}
    <p>Names stay off the cards. House estimates are mixed in.</p>
    ${cards}
    <button type="button" data-testid="begin-bets">Back the numbers</button>`;
}

function chipsPlaced() {
  return Object.values(state.draftCounts).reduce((sum, count) => sum + count, 0);
}

function betScreen() {
  const player = currentPlayer();
  const question = currentQuestion();
  const powersOn = state.roundIndex >= 1;
  const cards = state.cards
    .map((card) => {
      const count = state.draftCounts[card.value] || 0;
      return `<article class="qcard">
        <p class="num">${formatNumber(card.value)}</p>
        <p class="unit">${esc(question.unit)}</p>
        ${explanationsHtml(card)}
        <p class="chip-count">${count} of your chips here</p>
        <div class="row">
          <button type="button" data-testid="chip-add" data-value="${card.value}" ${chipsPlaced() >= 2 ? "disabled" : ""}>Add a chip</button>
          <button type="button" class="secondary" data-testid="chip-remove" data-value="${card.value}" ${count ? "" : "disabled"}>Take one back</button>
        </div>
      </article>`;
    })
    .join("");
  let skeptic = "";
  if (powersOn && player.role === "skeptic" && !state.powersUsed.skeptic && !state.skepticOpen) {
    skeptic = `<button type="button" class="secondary" data-testid="use-power" data-power="skeptic">Identify one house card</button>`;
  }
  if (state.skepticOpen) {
    skeptic = `<aside id="power-panel" class="slip"><small>Skeptic's note</small>
      <p>One card that includes a house estimate shows <strong>${formatNumber(state.skepticTarget)}</strong>.</p></aside>`;
  }
  let bookie = "";
  if (powersOn && player.role === "bookie" && !state.powersUsed.bookie) {
    if (!state.bookieArmed) {
      bookie = `<button type="button" class="secondary" data-testid="arm-bookie">Use the extra Bookie chip</button>`;
    } else {
      const options = state.cards
        .filter((card) => !(state.draftCounts[card.value] > 0))
        .map((card) => {
          const on = state.draftBookie === card.value ? "secondary" : "";
          return `<button type="button" class="${on}" data-testid="bookie-chip" data-value="${card.value}">Extra chip on ${formatNumber(card.value)}</button>`;
        })
        .join("");
      bookie = `<div class="slip"><small>Bookie chip</small>
        <p>Put it on a number that has none of your two chips.</p>
        ${options || "<p>No legal number left. Cancel the extra chip.</p>"}
        <button type="button" class="secondary" data-testid="cancel-bookie">Cancel the extra chip</button>
      </div>`;
    }
  }
  const clue = state.roundSound
    ? `<aside class="slip"><small>Second clue</small><p>${esc(question.secondClue)}</p></aside>`
    : "";
  return `${topBar()}
    <p class="kicker">${esc(player.name)} · ${chipsPlaced()} / 2 chips</p>
    ${clue}
    ${skeptic}
    ${cards}
    ${bookie}
    <p id="form-error" class="err" role="alert"></p>
    <button type="button" data-testid="lock-bet">Lock both chips</button>`;
}

function revealScreen() {
  const result = state.lastResult;
  const question = result.question;
  const wins = new Set(result.winningValues);
  const cards = result.cards
    .map((card) => {
      const distance = Math.abs(card.value - question.answer);
      const win = wins.has(card.value);
      let spotlight = "";
      if (win && card.authors.length) {
        spotlight = card.authors
          .map((author) => {
            const note = card.explanations.find((item) => item.who === author.id);
            return `<p><strong>${esc(author.name)}</strong> wrote this.${note ? ` “${esc(note.text)}”` : ""}</p>`;
          })
          .join("");
      } else if (!win) {
        spotlight = `<p class="muted">No applause. The estimate stays anonymous.</p>`;
      } else {
        spotlight = `<p>Closest number. Nobody at the table wrote it.</p>`;
      }
      return `<article class="qcard ${win ? "win" : "dim"}">
        <p class="num">${formatNumber(card.value)}</p>
        <p>${win ? "Pays out" : "Out"} · distance ${formatNumber(distance)}</p>
        ${spotlight}
      </article>`;
    })
    .join("");
  const gains = state.players
    .map((player) => `<li>${esc(player.name)}: +${result.gained[player.id] || 0} this exhibit, ${state.scores[player.id] || 0} total</li>`)
    .join("");
  const done = state.roundIndex >= state.rounds.length;
  let pace = "";
  if (state.mode === "coop") {
    const target = coOpTarget(state.players.length);
    const per = target / 6;
    pace = `<p>Pool ${pool(state.scores)} of ${target}. A pace of ${per} applause an exhibit reaches the target.</p>`;
  }
  return `${topBar()}
    ${scoreStrip()}
    <p class="kicker">${esc(question.categoryLabel)} · answer</p>
    <h2 class="question">${esc(question.question)}</h2>
    <p class="num">${formatNumber(question.answer)}</p>
    <p class="unit">${esc(question.unit)}</p>
    <h3>How to verify</h3>
    <p>${esc(question.source)}</p>
    ${cards}
    <ul>${gains}</ul>
    ${pace}
    <button type="button" data-testid="${done ? "sign-off" : "next-round"}">${done ? "Sign off" : "Next exhibit"}</button>`;
}

function finalScreen() {
  const target = coOpTarget(state.players.length);
  const total = pool(state.scores);
  const top = leaders(state.players, state.scores);
  let headline = "";
  if (state.mode === "coop") {
    headline =
      total >= target
        ? `The station stays on the air. ${total} applause, target ${target}.`
        : `The station signs off. ${total} applause of ${target}.`;
  } else if (top.length === 1) {
    headline = `${top[0].name} signs off with ${state.scores[top[0].id]} applause.`;
  } else {
    headline = `${top.map((player) => player.name).join(" and ")} share the sign-off with ${state.scores[top[0].id]} applause.`;
  }
  const rows = state.players
    .map((player) => `<tr><td>${esc(player.name)}</td><td>${state.scores[player.id] || 0}</td></tr>`)
    .join("");
  const history = state.history
    .map(
      (item, index) =>
        `<li>Exhibit ${index + 1}, ${esc(item.category)}: ${esc(item.question)} Answer ${formatNumber(item.answer)} ${esc(item.unit)}.</li>`,
    )
    .join("");
  return `<p class="stamp">Sign-off</p>
    <h1 data-testid="final-screen">The show is over</h1>
    <p data-testid="final-headline">${esc(headline)}</p>
    <table><tr><th>Player</th><th>Applause</th></tr>${rows}</table>
    ${state.mode === "coop" ? `<p>Cooperative target: ${target}.</p>` : ""}
    <h2>The six exhibits</h2>
    <ol>${history}</ol>
    <button type="button" data-testid="play-again">Play again</button>
    <button type="button" class="secondary" data-testid="open-feedback">Feedback / vote</button>
    <button type="button" class="linkish" data-testid="back-home">Back to the title</button>`;
}

function feedbackScreen() {
  const fields = feedbackView.fields || emptyFeedback();
  if (feedbackView.status === "success") {
    return `<h1>Filed</h1>
      <div class="panel good" data-testid="feedback-success">
        <p>Sent. Thank you. The note is on its way.</p>
        <p>The first time this inbox is used, FormSubmit emails a one-time confirmation before mail is delivered.</p>
      </div>
      <button type="button" data-testid="back-home">Back</button>`;
  }
  const banner =
    feedbackView.status === "error"
      ? `<div class="panel bad" data-testid="feedback-error">
          <p>The send failed${feedbackView.statusCode ? ` (HTTP ${feedbackView.statusCode})` : ""}.</p>
          <p>${esc(feedbackView.message || "Try the email button.")}</p>
          <p><a data-testid="mailto-fallback" href="${esc(feedbackView.mailto)}">Email these answers instead</a></p>
        </div>`
      : `<p class="muted">The first note to a new inbox asks that inbox to confirm once. No account is required.</p>`;
  const options = ["Hadrian's Wall", "The Department of Wild Guesses", "The Far Side of Tomorrow", "Still deciding"]
    .map((name) => `<option value="${esc(name)}" ${fields.firstGame === name ? "selected" : ""}>${esc(name)}</option>`)
    .join("");
  const modes = ["Cooperative", "Competitive", "Either"]
    .map((name) => `<option value="${esc(name)}" ${fields.mode === name ? "selected" : ""}>${esc(name)}</option>`)
    .join("");
  const rates = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<label class="choice rate"><input type="radio" name="rating" value="${n}" ${String(fields.rating) === String(n) ? "checked" : ""}> ${n}</label>`,
    )
    .join("");
  return `<button type="button" class="linkish" data-testid="back-home">Back</button>
    <h1>Feedback / vote</h1>
    <p>Which game should a family build, and how did this show feel?</p>
    ${banner}
    <form id="feedback-form" data-testid="feedback-form">
      <label>Your name, optional
        <input id="fb-name" name="name" maxlength="80" autocomplete="name" value="${esc(fields.name)}">
      </label>
      <label>Which would you play first?
        <select id="fb-game" name="first_game" required>
          <option value="" ${fields.firstGame ? "" : "selected"}>Choose a game…</option>
          ${options}
        </select>
      </label>
      <label>Favorite way to play
        <select id="fb-mode" name="mode" required>
          <option value="" ${fields.mode ? "" : "selected"}>Choose a mode…</option>
          ${modes}
        </select>
      </label>
      <fieldset>
        <legend>Rating of this MVP, 1 to 5</legend>
        <div class="rates">${rates}</div>
      </fieldset>
      <label>Comments
        <textarea id="fb-comments" name="comments" maxlength="2000">${esc(fields.comments)}</textarea>
      </label>
      <div class="hp" aria-hidden="true">
        <label>Company website
          <input id="fb-honey" name="_honey" data-testid="honey" tabindex="-1" autocomplete="off" value="">
        </label>
      </div>
      <button type="submit" data-testid="send-feedback" ${feedbackView.status === "sending" ? "disabled" : ""}>
        ${feedbackView.status === "sending" ? "Sending…" : "Send feedback"}
      </button>
    </form>`;
}

function bind() {
  const go = (screen) => {
    state.screen = screen;
    render();
  };
  document.querySelectorAll("[data-testid=back-home]").forEach((button) => {
    button.addEventListener("click", () => {
      feedbackView = { status: "form", fields: emptyFeedback() };
      state.screen = state.returnTo || "title";
      if (state.screen === "title") state = { ...freshState(), screen: "title" };
      render();
    });
  });
  document.querySelector("[data-testid=end-show]")?.addEventListener("click", () => {
    if (window.confirm("End this show and return to the title?")) {
      clearSave();
      state = freshState();
      render();
    }
  });
  document.querySelector("[data-testid=play], [data-testid=play-from-help]")?.addEventListener("click", () => {
    state.returnTo = "title";
    go("setup");
  });
  document.querySelector("[data-testid=howto]")?.addEventListener("click", () => go("howto"));
  document.querySelector("[data-testid=open-feedback]")?.addEventListener("click", () => {
    state.returnTo = state.screen === "final" ? "final" : "title";
    feedbackView = { status: "form", fields: emptyFeedback() };
    go("feedback");
  });
  document.querySelector("[data-testid=resume]")?.addEventListener("click", () => {
    const saved = readSave();
    if (!saved) return;
    state = saved;
    render();
  });
  document.querySelector("[data-testid=play-again]")?.addEventListener("click", () => {
    clearSave();
    state = freshState();
    state.screen = "setup";
    render();
  });

  if (state.screen === "setup") bindSetup();
  if (state.screen === "roles") bindRoles();
  if (state.screen === "roster") {
    document.querySelector("[data-testid=open-show]").addEventListener("click", () => {
      resetRoundInput();
      state.screen = "exhibit";
      render();
    });
  }
  if (state.screen === "exhibit") {
    document.querySelector("[data-testid=begin-estimates]").addEventListener("click", () => {
      state.cursor = 0;
      state.screen = "estimate-cover";
      render();
    });
  }
  if (state.screen === "estimate-cover" || state.screen === "bet-cover") {
    document.querySelector("[data-testid=ready]").addEventListener("click", () => {
      if (state.screen === "bet-cover") {
        state.draftCounts = {};
        state.draftBookie = null;
        state.bookieArmed = false;
        state.skepticOpen = false;
        state.screen = "bet";
      } else {
        state.screen = "estimate";
      }
      render();
    });
  }
  if (state.screen === "estimate") bindEstimate();
  if (state.screen === "board") {
    document.querySelector("[data-testid=begin-bets]").addEventListener("click", () => {
      state.cursor = 0;
      state.screen = "bet-cover";
      render();
    });
  }
  if (state.screen === "bet") bindBet();
  if (state.screen === "reveal") {
    document.querySelector("[data-testid=next-round], [data-testid=sign-off]")?.addEventListener("click", () => {
      if (state.roundIndex >= state.rounds.length) {
        state.screen = "final";
      } else {
        resetRoundInput();
        state.screen = "exhibit";
      }
      render();
    });
  }
  if (state.screen === "feedback") bindFeedback();
}

function resetRoundInput() {
  state.estimates = [];
  state.bets = [];
  state.cursor = 0;
  state.roundSound = false;
  state.skepticTarget = null;
  state.cards = [];
  state.draftCounts = {};
  state.draftBookie = null;
  state.bookieArmed = false;
  state.skepticOpen = false;
}

function bindSetup() {
  const count = document.querySelector("#player-count");
  const sync = () => {
    const n = Number(count.value);
    document.querySelectorAll("[data-name-row]").forEach((row) => {
      row.hidden = Number(row.dataset.nameRow) >= n;
    });
  };
  count.addEventListener("change", sync);
  sync();
  document.querySelector("[data-testid=start-show]").addEventListener("click", () => {
    const n = Number(count.value);
    const players = Array.from({ length: n }, (_, index) => ({
      id: `p${index + 1}`,
      name: cleanName(document.querySelector(`[data-testid=name-${index}]`).value, index),
      role: null,
    }));
    state = freshState();
    state.players = players;
    state.mode = document.querySelector("input[name=mode]:checked").value;
    state.scores = Object.fromEntries(players.map((player) => [player.id, 0]));
    state.rounds = pickShow(QUESTIONS);
    const roleStyle = document.querySelector("input[name=roles]:checked").value;
    if (roleStyle === "choose") {
      state.roleRemaining = ROLES.map((role) => role.id);
      state.roleCursor = players.length - 1;
      state.screen = "roles";
    } else if (roleStyle === "random") {
      const bag = [...ROLES];
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      players.forEach((player, index) => {
        player.role = bag[index].id;
      });
      state.screen = "roster";
    } else {
      state.screen = "roster";
    }
    render();
  });
}

function bindRoles() {
  document.querySelectorAll("[data-role]").forEach((button) => {
    button.addEventListener("click", () => {
      const player = state.players[state.roleCursor];
      player.role = button.dataset.role;
      state.roleRemaining = state.roleRemaining.filter((id) => id !== player.role);
      state.roleCursor -= 1;
      state.screen = state.roleCursor < 0 ? "roster" : "roles";
      render();
    });
  });
}

function showError(message) {
  const node = document.querySelector("#form-error");
  if (node) node.textContent = message;
}

function bindEstimate() {
  const just = document.querySelector("#just");
  const guess = document.querySelector("#guess");
  const repl = document.querySelector("#repl");
  const hint = document.querySelector("#edit-hint");
  const syncJust = () => {
    guess.disabled = just.checked;
    if (repl) repl.disabled = just.checked;
    if (just.checked) {
      guess.value = "";
      if (repl) repl.value = "";
    }
  };
  just.addEventListener("change", syncJust);
  const refreshHint = () => {
    if (!hint || !repl) return;
    const parsed = parseWholeNumber(guess.value);
    if (parsed.error) {
      hint.textContent = "Leave the replacement blank to save the power. It must stay within 10% of your estimate.";
      return;
    }
    const tolerance = copyEditTolerance(parsed.value);
    hint.textContent = `Replacement must be from ${formatNumber(parsed.value - tolerance)} to ${formatNumber(parsed.value + tolerance)}, or blank.`;
  };
  guess.addEventListener("input", refreshHint);
  document.querySelector("[data-testid=use-power]")?.addEventListener("click", (event) => {
    const panel = document.querySelector("#power-panel");
    if (panel) panel.hidden = false;
    event.currentTarget.disabled = true;
    state.powersUsed[event.currentTarget.dataset.power] = true;
    persist();
  });
  document.querySelector("[data-testid=lock-estimate]").addEventListener("click", () => {
    const player = currentPlayer();
    const explanation = document.querySelector("#expl").value.trim().slice(0, 140);
    if (just.checked) {
      state.estimates.push({
        playerId: player.id,
        playerName: player.name,
        mode: "pass",
        displayValue: null,
        explanation: "",
      });
    } else {
      const parsed = parseWholeNumber(guess.value);
      if (parsed.error) {
        showError(parsed.error);
        return;
      }
      let displayValue = parsed.value;
      if (repl && repl.value.trim()) {
        const replacement = parseWholeNumber(repl.value);
        if (replacement.error) {
          showError("The replacement has to be a whole number, 0 or greater.");
          return;
        }
        if (!replacementAllowed(parsed.value, replacement.value)) {
          const tolerance = copyEditTolerance(parsed.value);
          showError(
            `The replacement must stay within ${formatNumber(tolerance)} of ${formatNumber(parsed.value)}.`,
          );
          return;
        }
        displayValue = replacement.value;
        state.powersUsed.editor = true;
      }
      state.estimates.push({
        playerId: player.id,
        playerName: player.name,
        mode: "guess",
        displayValue,
        explanation,
      });
    }
    const sound = document.querySelector("#sound");
    if (sound?.checked) {
      state.roundSound = true;
      state.powersUsed.sound = true;
    }
    advanceAfterEstimate();
  });
}

function advanceAfterEstimate() {
  if (state.cursor + 1 < state.players.length) {
    state.cursor += 1;
    state.screen = "estimate-cover";
    render();
    return;
  }
  const question = currentQuestion();
  state.cards = buildCards({
    submissions: state.estimates,
    houses: question.houses,
  });
  if (state.cards.length > boardLimit(state.players.length)) {
    showError("The table has more numbers than this seating allows.");
    return;
  }
  state.skepticTarget = pickSkepticTarget(state.cards);
  state.cursor = 0;
  state.screen = "board";
  render();
}

function betChips() {
  const chips = [];
  for (const [value, count] of Object.entries(state.draftCounts)) {
    for (let i = 0; i < count; i += 1) chips.push(Number(value));
  }
  return chips;
}

function bindBet() {
  document.querySelectorAll("[data-testid=chip-add]").forEach((button) => {
    button.addEventListener("click", () => {
      if (chipsPlaced() >= 2) return;
      const value = Number(button.dataset.value);
      state.draftCounts[value] = (state.draftCounts[value] || 0) + 1;
      if (state.draftBookie === value) state.draftBookie = null;
      render();
    });
  });
  document.querySelectorAll("[data-testid=chip-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const value = Number(button.dataset.value);
      if (!state.draftCounts[value]) return;
      state.draftCounts[value] -= 1;
      if (!state.draftCounts[value]) delete state.draftCounts[value];
      render();
    });
  });
  document.querySelector("[data-testid=use-power]")?.addEventListener("click", () => {
    state.skepticOpen = true;
    state.powersUsed.skeptic = true;
    render();
  });
  document.querySelector("[data-testid=arm-bookie]")?.addEventListener("click", () => {
    state.bookieArmed = true;
    render();
  });
  document.querySelector("[data-testid=cancel-bookie]")?.addEventListener("click", () => {
    state.bookieArmed = false;
    state.draftBookie = null;
    render();
  });
  document.querySelectorAll("[data-testid=bookie-chip]").forEach((button) => {
    button.addEventListener("click", () => {
      state.draftBookie = Number(button.dataset.value);
      render();
    });
  });
  document.querySelector("[data-testid=lock-bet]").addEventListener("click", () => {
    const chips = betChips();
    if (chips.length !== 2) {
      showError("Place both chips, stacked or split.");
      return;
    }
    let bookieChip = null;
    if (state.bookieArmed) {
      if (state.draftBookie == null) {
        showError("Place the extra chip, or cancel it.");
        return;
      }
      if (chips.includes(state.draftBookie)) {
        showError("The extra chip goes on a number you did not already back.");
        return;
      }
      bookieChip = state.draftBookie;
      state.powersUsed.bookie = true;
    }
    const player = currentPlayer();
    state.bets.push({ playerId: player.id, chips, bookieChip });
    if (state.cursor + 1 < state.players.length) {
      state.cursor += 1;
      state.screen = "bet-cover";
      render();
      return;
    }
    closeRound();
  });
}

function closeRound() {
  const question = currentQuestion();
  const soundPlayer = state.players.find((player) => player.role === "sound");
  const result = scoreRound({
    players: state.players,
    cards: state.cards,
    bets: state.bets,
    answer: question.answer,
    soundEngineerId: soundPlayer?.id ?? null,
    soundReleased: state.roundSound,
  });
  for (const player of state.players) {
    state.scores[player.id] = Math.max(0, (state.scores[player.id] || 0) + (result.gained[player.id] || 0));
  }
  state.history.push({
    id: question.id,
    category: question.categoryLabel,
    question: question.question,
    answer: question.answer,
    unit: question.unit,
    gained: result.gained,
  });
  state.lastResult = {
    question,
    cards: state.cards,
    ...result,
    scores: { ...state.scores },
  };
  state.roundIndex += 1;
  state.screen = "reveal";
  render();
}

function readFeedbackFields() {
  const rating = document.querySelector("input[name=rating]:checked");
  return {
    name: document.querySelector("#fb-name").value,
    firstGame: document.querySelector("#fb-game").value,
    mode: document.querySelector("#fb-mode").value,
    rating: rating ? rating.value : "",
    comments: document.querySelector("#fb-comments").value,
    honey: document.querySelector("#fb-honey").value,
  };
}

function bindFeedback() {
  const form = document.querySelector("#feedback-form");
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = readFeedbackFields();
    if (!fields.firstGame || !fields.mode || !fields.rating) {
      feedbackView = {
        status: "error",
        fields,
        message: "Choose a game, a way to play, and a rating from 1 to 5.",
        mailto: feedbackMailto(fields),
        statusCode: "",
      };
      render();
      return;
    }
    feedbackView = { status: "sending", fields };
    render();
    try {
      await postFeedback(fields);
      feedbackView = { status: "success", fields: emptyFeedback() };
    } catch (error) {
      feedbackView = {
        status: "error",
        fields,
        message: error.message || "The send failed.",
        statusCode: error.status || "",
        mailto: feedbackMailto(fields),
      };
    }
    render();
  });
}

render();
