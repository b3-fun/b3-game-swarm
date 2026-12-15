# Game Forge

Describe a game, play it and ask for a change. [Pilot a pirate ship](https://game-swarm.b3iq.app/studio) or try a two-player race without starting a build.

<p align="center">
  <a href="https://b3iq.org/deploy?repo=https://github.com/b3-fun/b3-game-swarm">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/deploy-on-b3iq-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="./assets/deploy-on-b3iq-light.svg">
      <img alt="Deploy on B3IQ" src="./assets/deploy-on-b3iq-dark.svg" height="38">
    </picture>
  </a>&nbsp;&nbsp;
  <a href="https://game-swarm.b3iq.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/try-live-demo-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="./assets/try-live-demo-light.svg">
      <img alt="Try Live Demo" src="./assets/try-live-demo-dark.svg" height="38">
    </picture>
  </a></p>

<p align="center">
  <a href="https://game-swarm.b3iq.app/studio"><img src="./assets/preview.png" alt="Steering a pirate ship through Corsair Cove in Game Forge’s playable 3D studio" width="1040" /></a>
</p>

## Try a game

- **Ion Relay** is a local race for two people on one device. Steer with A/D and ←/→ or drag a finger on each half of the screen. Aim for gold rings and avoid rocks. Ask for “Solo vs CPU” or “Make it faster with two laps.” Online multiplayer is unavailable.
- **Canvas** generates a small browser game from your idea. Try “Catch falling apples in a wicker basket. Lose after three misses.” Follow up with “Add a golden apple worth five points.” Play any saved version or open **Code** to inspect it.
- **3D swarm** builds a sailing, racing, rover, defense or submarine game. Try “Make a pirate ship game”, then “Give the ship red sails, rough seas and more treasure.” Inspect a crew member to see its contribution. The [full 3D studio](https://game-swarm.b3iq.app/studio) also lets you pick a 40 or 60 agent crew.
- **Auto** uses Canvas for open-ended requests and the 3D builder for simple pirate ship requests. Choose Canvas explicitly for another interpretation.

**Activity** follows the current build. Expand a row for details, or pick an earlier run. The stream shows actual generation, compilation and browser playtests. A checked draft can still have gameplay problems. Ask for a change or reopen an earlier version.

For compatible space races, one-button runners, single-route rotation puzzles and timed ingredient orders, Canvas combines model-generated design and content with reusable game rules. Other ideas use generated JavaScript. Try “Rotate a 5×5 pipe grid to water the garden” or “Serve sushi to customers by tapping ingredients in order for 60 seconds.” Both paths produce editable source.

**Save game** downloads a standalone HTML player. Use a recent browser with OffscreenCanvas for Canvas or WebGL 2 for 3D. **Recent** lists up to eight games in this browser. Canvas revisions are local and selecting an earlier version lets you build from that version. 3D builds are shared on the default public service and edits update the saved build.

## Run locally

Use Node.js 24 and run

```sh
npm ci
npm run typecheck
npm test
HOST=127.0.0.1 DATA_DIR=./data/demo npm run demo
```

Open [localhost:8000](http://127.0.0.1:8000). Demo mode supports the included examples, simple color and difficulty edits, and simulated 3D builds. Custom Canvas generation requires live inference.

## Run on B3IQ

Deploy [b3iq.yaml](./b3iq.yaml) using the button above or run `b3iq apply` from a signed-in CLI. The service uses B3IQ inference and a builder sandbox. SQLite 3D history persists on the studio volume mounted at `/data`. For a local live server set `B3IQ_API_KEY` to a key from [b3iq.org/dashboard/keys](https://b3iq.org/dashboard/keys), unset `DEMO_MODE` and run `HOST=127.0.0.1 DATA_DIR=./data/live npm start`.

- `POST /api/create` accepts a JSON `prompt` and optional `previous` Canvas source. For a local multiplayer revision, pass `players: 2` alongside the previous source. Send `Accept: application/x-ndjson` for activity events and a terminal result with its own status. The service validates the source. The browser compares an idle run to a 100-frame test with simulated keyboard and touch input. It checks for crashes, blank frames and some clipped score labels, then requests a repair when needed. It keeps your previous version playable during the check. Generated code runs in a dedicated browser worker inside a sandboxed frame. Review generated code and test the rules before sharing.
- `POST /api/runs` starts a 3D build. Follow `GET /api/runs/:id/events` or send a `mod_prompt` to `POST /api/runs/:id/mod` to revise it. Open `GET /api/runs/:id/export/game.html` to export the current game.
- Live builds and edits consume credits. The default port is public. Use public prompts, set spending limits and restrict access for private deployments.

[Apache 2.0](./LICENSE) · [B3IQ templates](https://b3iq.org/platform/templates)
