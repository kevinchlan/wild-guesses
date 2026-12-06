# The Department of Wild Guesses

A family trivia show for 2–6 players. Six rounds of numerical estimates, anonymous cards, and two backing chips. Backing a good answer scores more than writing it. One phone, passed around the table, or a host sharing a screen on a video call. No server.

## Play locally

ES modules need a web server. From this folder:

```bash
python3 -m http.server 4173
```

Open http://localhost:4173/

On a phone, use the same address on your Wi-Fi, or just pass one device around.

## How to play

1. Seat 2–6 players and choose cooperative or competitive scoring. Host roles are optional.
2. Each exhibit shows a question, a unit, and one public clue. Topics are space, food, movies, nature, sports, and everyday life.
3. In secret, each player enters a whole number and an optional one-sentence explanation, or chooses **Just betting**.
4. The table shows every number, including two house estimates, with no names attached. Duplicate numbers share a card.
5. In secret, each player places two chips: both on one number, or split across two. Your own number is allowed.
6. The closest number pays. If two numbers are equally close, both pay. A chip on a winning number is 2 applause. Writing a winning number is 1 more. Losing estimates stay anonymous.
7. Cooperative: pool applause. The target is 12 per player after six exhibits (24, 36, 48, 60, 72). Competitive: the high score signs off, and a tie shares it.

Host powers (Archivist, Prop Master, Bookie, Copy Editor, Skeptic, Sound Engineer) can each be used once, starting on exhibit 2. The in-app How to play screen has the full scoring example.

Answers live in `js/questions.js`. Leave that file closed during a show.

## Deploy on GitHub Pages

The site is static. `index.html` is at the repository root and loads `css/` and `js/` with relative paths, so it works at `https://<user>.github.io/wild-guesses/`.

1. Push the `main` branch.
2. In the repo, open Settings → Pages. Set the source to branch `main` and folder `/ (root)`.
3. `.nojekyll` is included so Pages serves the files as they are.
4. There is no build step.

## Change the feedback address

Feedback posts to FormSubmit from one constant in `js/config.js`:

```js
export const FEEDBACK_ENDPOINT = "https://formsubmit.co/ajax/you@example.com";
```

The mailto fallback uses that same address. FormSubmit does not use an API key. The first submission to a new address sends that inbox a one-time confirmation before mail is delivered. Do not commit secrets; this project has none.

## Check the game

```bash
npm install
npm test
```

The smoke test loads the pages in headless Chrome, finishes a full six-exhibit show, and checks the feedback form without delivering a real email.
