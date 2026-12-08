# Teach Game

`Teach Game` is a live party/classroom word game built with SvelteKit. One screen runs the TV view, a host controls the flow, and players join from phones or tablets.

## What This Project Includes

- `TV` screen for the shared game board and round presentation
- `Remote` host controls for starting rounds, advancing, and managing the room
- `Play` screen for players joining on phones or iPads
- Local database-backed content plus AI/audio integrations via environment variables
- Docker setup for running the full stack, including an optional tunnel for device testing

## Main Routes

- `/` landing page
- `/tv` TV/game display
- `/remote` host remote
- `/play` player join/play screen
- `/studio` admin/content studio

## Requirements

- Node.js 24+
- npm
- Docker Desktop if you want the full containerized setup

## Environment Setup

Copy the example env file and adjust values as needed:

```sh
cp .env.example .env
```

Important values:

- `ADMIN_PASSWORD` protects the studio/admin area
- `PUBLIC_ORIGIN` sets the public base URL used for QR codes and remote links
- `DATABASE_URL` is used for local non-Docker development if you connect to Postgres directly
- `AI_*` and `ELEVENLABS_*` values enable AI card generation and voice/audio features

If you leave the AI/audio keys blank, the core game can still run, but those features may be limited or disabled.

## Local Development

Install dependencies:

```sh
npm install
```

Start the app in development mode:

```sh
npm run dev
```

This is best when you are iterating quickly on the UI or gameplay logic from your computer browser.

## Docker Development

Run the app and Postgres together:

```sh
npm run docker:up
```

Stop the containers:

```sh
npm run docker:down
```

Run the app, database, and Cloudflare tunnel profile:

```sh
npm run docker:party
```

This is the easiest way to test with real phones or iPads, especially when everyone is joining from separate devices.

## Testing

Run unit tests:

```sh
npm test
```

Run Svelte/type checks:

```sh
npm run check
```

Run formatting and lint checks:

```sh
npm run lint
```

## Production Build

Create a production build:

```sh
npm run build
```

Preview it locally:

```sh
npm run preview
```

## Notes For Gameplay Testing

- If phones or tablets are joining over a tunnel, prefer testing with a fresh room after restarting the app
- If QR codes or links point to the wrong host, check `PUBLIC_ORIGIN`
- If the app works on desktop but not on mobile, the Docker+tunnel flow is usually the closest match to real play conditions
