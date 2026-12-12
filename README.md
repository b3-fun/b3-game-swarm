<p align="center">
  <img src="./assets/hero-banner.png" alt="Game Forge Swarm on B3IQ" width="880" />
</p>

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
  </a>
</p>

<p align="center">
  <a href="https://game-swarm.b3iq.app"><b>Live App</b></a> &middot;
  <a href="#live-walkthrough">Demo</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#b3iq-vs-diy-stack">B3IQ vs. DIY</a> &middot;
  <a href="#quickstart">Quickstart</a> &middot;
  <a href="https://b3iq.org/platform/templates">All Templates</a>
</p>

40 live AI studio agents across 41 real Firecracker microVMs (`60 AAA` mode uses 61 VMs) sculpt, sound-score, and playtest a 60fps Three.js 3D WebGL game in ~5 seconds for `$0.003`. Includes 8 isolated Python QA bots (4,000 physics ticks, 0 crashes), 16-agent Live Mod hot-patching in ~1.6s, and `.GLB` / Blender 4.x `.py` export.

<p align="center">
  <img src="./assets/preview.png" alt="Game Forge Swarm on B3IQ — 40 AI agents building a playable 60fps 3D WebGL game across 41 Firecracker microVMs" width="880" />
</p>

## Live Walkthrough

<p align="center">
  <img src="./assets/demo.gif" alt="Game Forge Swarm animated walkthrough on game-swarm.b3iq.app" width="880" />
</p>

<p align="center"><em>Progressive 3D assembly across 41 Firecracker VMs, 60fps gameplay, and 16-agent Live Mod morphing on game-swarm.b3iq.app.</em></p>

## Architecture

<p align="center">
  <img src="./assets/architecture.png" alt="Game Forge Swarm B3IQ architecture" width="880" />
</p>

<p align="center"><em>4×10 pipelined COW waves keep peak concurrency ≤11 VMs while running 40 inferences and 8 isolated physics playtests.</em></p>

## B3IQ vs. DIY Stack

<p align="center">
  <img src="./assets/stack-comparison.png" alt="B3IQ vs. DIY Stack — Game Forge Swarm" width="880" />
</p>

<p align="center"><em>Live measured timings on <a href="https://game-swarm.b3iq.app"><code>game-swarm.b3iq.app</code></a> vs estimated stitched cloud baselines. Full benchmark suite and raw JSON in <a href="https://github.com/b3-fun/b3-platform-benchmarks">b3-fun/b3-platform-benchmarks</a>.</em></p>

<details>
<summary><strong>View measured swarm vs. legacy cloud breakdown</strong></summary>

<br/>

| Workload | B3IQ Unified (`1 b3iq.yaml`) | Legacy Neocloud Est. (4 clouds · 4 keys) | Advantage |
| :--- | :--- | :--- | :--- |
| **40-agent playable 3D build** | **`4.2 – 6.6 s` · `$0.0029`** (`41/41` VMs cleaned) | ~4m 20s (`260 s`) · ~$1.45 | **40× – 63× faster · ~500× cheaper** |
| **16-agent Live Mod hot-patch** | **`1.6 – 4.3 s` · `$0.0008`** (`17/17` VMs cleaned) | ~1m 50s · ~$0.58 | **25× – 68× faster** |
| **Automated QA playtest** | **8/8 `egress: deny` VMs · 4,000 ticks · 0 crashes** | External runner setup | Verified before playable |

</details>

## Quickstart

```bash
# Deploy directly from GitHub on B3IQ (zero secrets required)
npx b3iq deploy https://github.com/b3-fun/b3-game-swarm

# Local tests & offline demo
npm install && npm run typecheck && npm test
DEMO_MODE=1 npm start   # http://localhost:8000
```

<details>
<summary><strong>Departments, 4 genres, Live Mod & API</strong></summary>

<br/>

- **5 studio departments (40 Studio / 60 AAA):** World & Terrain (`8/12`), 3D Asset Sculptors (`10/16`), Gameplay & Physics (`8/12`), Procedural Web Audio & VFX (`6/8`), and Automated QA Playtest Bots (`8/12`, 500 ticks each inside `egress: deny` VMs).
- **4 playable 3D genres (local Three.js, zero CDN):** Neon Tokyo Cyber-Drift, Mars Rover Asteroid Siege, Skyline Citadel Defense, Abyssal Sub Treasure Run — with AI Autopilot and instant `WASD`/Arrow/`Space` takeover.
- **Live Mod & 3D export:** Hot-patch sky, weather, speed, gravity, and boss scale across 17 VMs (`POST /api/runs/:id/mod`) or export `.GLB` and runnable Blender `bpy` scripts (`GET /api/runs/:id/export/blender.py`).
- **Endpoints:** `GET /healthz`, `GET /api/meta`, `POST /api/runs`, `GET /api/runs/:id/events` (SSE), `POST /api/runs/:id/mod`, `GET /api/runs/:id/spec.json`, `POST /api/eval`.

</details>

---

Apache-2.0 · Built on [B3IQ](https://b3iq.org) · [Browse all templates](https://b3iq.org/platform/templates)
