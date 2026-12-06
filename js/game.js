export const CATEGORIES = [
  ["space", "Space"],
  ["food", "Food"],
  ["movies", "Movies"],
  ["nature", "Nature"],
  ["sports", "Sports"],
  ["everyday", "Everyday life"],
];

export const ROLES = [
  {
    id: "archivist",
    title: "Archivist",
    blurb: "Once per show, before you estimate, read a private reference quantity.",
  },
  {
    id: "prop",
    title: "Prop Master",
    blurb: "Once per show, before you estimate, study a private diagram.",
  },
  {
    id: "bookie",
    title: "Bookie",
    blurb: "Once per show, when you bet, place one extra chip on a number you did not already back.",
  },
  {
    id: "editor",
    title: "Copy Editor",
    blurb: "Once per show, submit a replacement number within 10% of your estimate. The table shows the replacement.",
  },
  {
    id: "skeptic",
    title: "Skeptic",
    blurb: "Once per show, before you bet, privately learn one card that includes a house estimate.",
  },
  {
    id: "sound",
    title: "Sound Engineer",
    blurb: "Once per show, release a second public clue for the betting. If any chip then lands on a winning number, you earn 1 applause.",
  },
];

export function coOpTarget(playerCount) {
  return playerCount * 12;
}

export function boardLimit(playerCount) {
  if (playerCount < 2 || playerCount > 6) {
    throw new Error("This show seats 2 to 6 players.");
  }
  return playerCount + 2;
}

export function copyEditTolerance(original) {
  if (original === 0) return 0;
  return Math.max(1, Math.floor(Math.abs(original) * 0.1));
}

export function replacementAllowed(original, replacement) {
  if (!Number.isInteger(original) || !Number.isInteger(replacement)) return false;
  return Math.abs(replacement - original) <= copyEditTolerance(original);
}

export function parseWholeNumber(raw) {
  const text = String(raw ?? "").trim();
  if (!/^\d+$/.test(text)) {
    return { error: "Enter a whole number, 0 or greater." };
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    return { error: "That number is too large." };
  }
  return { value };
}

export function pickShow(questions, rng = Math.random) {
  const rounds = CATEGORIES.map(([id]) => {
    const pool = questions.filter((question) => question.category === id);
    if (!pool.length) throw new Error(`No questions for ${id}.`);
    return pool[Math.floor(rng() * pool.length)];
  });
  for (let i = rounds.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [rounds[i], rounds[j]] = [rounds[j], rounds[i]];
  }
  return rounds;
}

export function buildCards({ submissions, houses }) {
  const map = new Map();
  const slot = (value) => {
    let card = map.get(value);
    if (!card) {
      card = { value, explanations: [], authors: [], house: false };
      map.set(value, card);
    }
    return card;
  };
  for (const house of houses) {
    const card = slot(house.value);
    card.house = true;
    if (house.text) {
      card.explanations.push({ who: null, text: house.text, house: true });
    }
  }
  for (const submission of submissions) {
    if (submission.mode !== "guess") continue;
    const card = slot(submission.displayValue);
    card.authors.push({ id: submission.playerId, name: submission.playerName });
    const text = (submission.explanation || "").trim();
    if (text) {
      card.explanations.push({
        who: submission.playerId,
        text,
        house: false,
      });
    }
  }
  for (const card of map.values()) {
    card.explanations.sort((a, b) => a.text.localeCompare(b.text));
  }
  return [...map.values()].sort((a, b) => a.value - b.value);
}

export function winningCards(cards, answer) {
  if (!cards.length) return [];
  let best = Infinity;
  for (const card of cards) best = Math.min(best, Math.abs(card.value - answer));
  return cards.filter((card) => Math.abs(card.value - answer) === best);
}

export function pickSkepticTarget(cards, rng = Math.random) {
  const houseCards = cards.filter((card) => card.house);
  if (!houseCards.length) throw new Error("Every round needs a house estimate.");
  return houseCards[Math.floor(rng() * houseCards.length)].value;
}

export function scoreRound({
  players,
  cards,
  bets,
  answer,
  soundEngineerId = null,
  soundReleased = false,
}) {
  const winners = winningCards(cards, answer);
  const winValues = new Set(winners.map((card) => card.value));
  const gained = Object.fromEntries(players.map((player) => [player.id, 0]));

  for (const bet of bets) {
    for (const chip of bet.chips) {
      if (winValues.has(chip)) gained[bet.playerId] += 2;
    }
    if (bet.bookieChip != null && winValues.has(bet.bookieChip)) {
      gained[bet.playerId] += 2;
    }
  }

  for (const card of winners) {
    for (const author of card.authors) {
      gained[author.id] += 1;
    }
  }

  const anyWinningChip = bets.some(
    (bet) =>
      bet.chips.some((chip) => winValues.has(chip)) ||
      (bet.bookieChip != null && winValues.has(bet.bookieChip)),
  );
  if (soundReleased && soundEngineerId && anyWinningChip) {
    gained[soundEngineerId] += 1;
  }

  for (const id of Object.keys(gained)) {
    gained[id] = Math.max(0, gained[id]);
  }

  return {
    winners,
    winningValues: [...winValues].sort((a, b) => a - b),
    gained,
  };
}

export function validateBets(cards, bets, players) {
  const values = new Set(cards.map((card) => card.value));
  if (bets.length !== players.length) return "Every player still needs to back a number.";
  const seen = new Set();
  for (const bet of bets) {
    if (seen.has(bet.playerId)) return "A player bet twice.";
    seen.add(bet.playerId);
    if (!Array.isArray(bet.chips) || bet.chips.length !== 2) {
      return "Place both chips before locking.";
    }
    for (const chip of bet.chips) {
      if (!values.has(chip)) return "Every chip has to sit on a number on the table.";
    }
    if (bet.bookieChip != null) {
      if (!values.has(bet.bookieChip)) return "The extra chip has to sit on a number on the table.";
      if (bet.chips.includes(bet.bookieChip)) {
        return "The extra chip goes on a number you did not already back.";
      }
    }
  }
  for (const player of players) {
    if (!seen.has(player.id)) return "Every player still needs to back a number.";
  }
  return null;
}

export function pool(scores) {
  return Object.values(scores).reduce((sum, value) => sum + value, 0);
}

export function leaders(players, scores) {
  const top = Math.max(...players.map((player) => scores[player.id] || 0));
  return players.filter((player) => (scores[player.id] || 0) === top);
}

export function formatNumber(value) {
  return Number(value).toLocaleString("en-US");
}

export function assertBank(questions) {
  const ids = new Set();
  const counts = Object.fromEntries(CATEGORIES.map(([id]) => [id, 0]));
  for (const question of questions) {
    if (ids.has(question.id)) throw new Error(`Duplicate question id ${question.id}`);
    ids.add(question.id);
    if (!(question.category in counts)) {
      throw new Error(`Unknown category on ${question.id}`);
    }
    counts[question.category] += 1;
    if (!Number.isInteger(question.answer) || question.answer < 0) {
      throw new Error(`Answer must be a whole number on ${question.id}`);
    }
    for (const key of ["question", "unit", "source", "clue", "secondClue"]) {
      if (!question[key] || !String(question[key]).trim()) {
        throw new Error(`Missing ${key} on ${question.id}`);
      }
    }
    if (!question.reference?.quantity || !question.reference?.label) {
      throw new Error(`Missing reference on ${question.id}`);
    }
    if (!question.figure?.title || !question.figure?.caption || !question.figure?.kind) {
      throw new Error(`Missing figure on ${question.id}`);
    }
    if (!Array.isArray(question.houses) || question.houses.length !== 2) {
      throw new Error(`Need two house estimates on ${question.id}`);
    }
    const [a, b] = question.houses;
    if (!Number.isInteger(a.value) || !Number.isInteger(b.value) || a.value === b.value) {
      throw new Error(`House estimates must be different whole numbers on ${question.id}`);
    }
    if (!a.text || !b.text) throw new Error(`House estimates need explanations on ${question.id}`);
  }
  for (const [id, count] of Object.entries(counts)) {
    if (count < 6) throw new Error(`Category ${id} has ${count} questions; need at least 6.`);
  }
  return counts;
}
