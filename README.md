# Chess Studio

Play chess against Stockfish, then find out where the game turned. The engine finds the key moments, and an LLM explains them in plain English.

**[Try it live](https://chess-studio-steel.vercel.app/)** (needs a free account, by email or GitHub)

## The idea: the engine decides, the LLM explains

Language models write well about chess and play it badly. Left alone, they praise blunders and invent refutations. So Chess Studio splits the job:

1. **Stockfish** runs in your browser and owns every evaluation, best move and move classification.
2. **The LLM** gets the game and that output, and is told to use nothing else. It explains why a move mattered, what the alternatives were and what the better move was for. It doesn't pick the moves.

## Features

- **Play the engine** at eight levels, from beginner to maximum, with a live evaluation bar and hints.
- **Review each game** with move classifications, key moments, and the engine's top lines side by side (MultiPV).
- **Get coaching notes** on the key moments, plus a written summary of the game.
- **See the opening** you played, named from the Lichess opening explorer.
- **Keep your history**, replay any game move by move, and copy it as PGN.

[Feature status](docs/implementation/feature-status.md) lists what has shipped and what hasn't.

## Built with

| Part     | Choice                                                            |
| -------- | ----------------------------------------------------------------- |
| App      | Next.js 16 (App Router), React 19, Tailwind CSS 4                 |
| Data     | Convex, with real-time subscriptions for games, moves and reviews |
| Accounts | Better Auth, with sessions stored in Convex                       |
| Engine   | Stockfish 18, as WebAssembly in a web worker                      |
| AI       | Vercel AI SDK and AI Gateway, called from Convex actions          |
| Monorepo | Turborepo, pnpm, strict TypeScript, Vitest                        |

```text
apps/web/           Next.js app, with the Convex backend in apps/web/convex/
packages/chess/     Chess logic and utilities
packages/types/     Shared TypeScript types
packages/config/    Shared TypeScript config
docs/               Architecture, plans and feature status
```

## Running it locally

You need Node.js 24.12.0 (`nvm use` picks it up), pnpm 10.27 or later, and a free [Convex](https://www.convex.dev/) account.

```bash
git clone https://github.com/RussOakham/chess-studio.git
cd chess-studio
nvm install
pnpm install
cp .env.example .env
cp apps/web/.env.example apps/web/.env
```

Then start Convex and Next.js in two terminals:

```bash
pnpm --filter @repo/web convex:dev
pnpm --filter @repo/web exec next dev
```

The app runs at `http://localhost:3000`. (`pnpm dev` does the same through my own Doppler project, so it won't work without access to that.) The AI features are optional, and need `AI_GATEWAY_API_KEY` set on your Convex deployment. The comments in `apps/web/.env.example` explain each variable.

Before you open a pull request, run `pnpm prep` to format, lint, type-check and test. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## Docs

- [Architecture](docs/planning/architecture.md)
- [Stack and data](docs/planning/stack-and-data.md)
- [Roadmap](docs/planning/mvp-features.md)

## Licence

[GPL-3.0](LICENSE). Chess Studio ships [Stockfish.js](https://github.com/nmrugg/stockfish.js), which is GPL-3.0, so the app uses the same licence.
