# Game Forge browser benchmark

Run from the repository root with Node 24, Google Chrome and the dependencies in `ui` installed (`npm ci --prefix ui`). Use a new output directory for each independent run.

```sh
node benchmarks/run.mjs --url http://127.0.0.1:8000 --out /tmp/forge-demo --start 1 --limit 4
```

These first four cases also work in demo mode. For the full suite, point `--url` at a live deployment and pass `--start 1 --limit 20`. Live builds use credits and create public 3D history. Cases run sequentially in fresh headless Chrome contexts. A rate limit triggers a minute of backoff. A second stops the run with exit code 2.

`prompts.json` holds 16 original ideas and four follow-up edits. `--start` is one-based. To resume, reuse the same output directory. Cases 2, 3, 6 and 15 require a successful parent (1, 2, 5 and 14 respectively). The benchmark opens the saved game through Recent. Missing parents block the revision without billing a replacement build.

Each case appends a row to `results.jsonl` and saves a numbered PNG. `latencyMs` measures submit to a visible result. The row includes engine, demo or live mode, composer fallback, request statuses, browser playtest summary, screen variation, page errors and available build counters. `pass` checks that a new version rendered and survived a short input sequence. Review screenshots for fidelity. `changedPct` includes automatic animation. It cannot establish that controls work or rules are fair.

Only predecessor cases save a `.state.json` file containing the benchmark origin, mode, fixed public prompt, game source and display fields needed for the next revision. No cookies, credentials, browser profile or unrelated games are persisted. Keep the output directory private and outside the repository.

Run `node --test benchmarks/playfield.test.mjs` to check the player locally in Chrome with no network or inference. The board check looks for visible detail in separate regions below the HUD. It cannot verify the number or identity of pieces.
