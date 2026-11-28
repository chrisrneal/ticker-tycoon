# Ticker Tycoon

Infinite idle stock game. Vite + React + TypeScript PWA, fully client-side.

## Rules

- No backend, no accounts, no paid keys. Saves live in `localStorage`.
- Do not deploy and do not create a Vercel project. Deploy owns hosting.
- Squash-merge PRs to `main`.
- Fictional tickers only. Never use real companies, real tickers or real market data.
- Canadian English in all player-facing copy.
- Keep employer names out of anything public (code, copy, commits, PRs).
- Honour `prefers-reduced-motion`: no looping animations or price-flash spam.

## Commands

- `npm run dev` / `npm run build` (typechecks, then builds) / `npm test` (Vitest)
- Game logic lives in `src/game/` (pure, tested); UI in `src/`.
