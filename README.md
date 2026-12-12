# Game Forge Swarm (`b3-game-swarm`)

**40 live AI agents build, 3D-sculpt, sound-score, and playtest a playable 60fps 3D WebGL game in ~5 seconds** on [B3IQ](https://b3iq.org) — live at **[game-swarm.b3iq.app](https://game-swarm.b3iq.app)**.

One prompt boots a single warm Firecracker parent microVM (`egress: deny`), forks it across **4 pipelined copy-on-write waves (`4×10` = 41 real isolated Firecracker microVMs; or `6×10` = 61 VMs in 60-Agent AAA Mode)**, streams **40 concurrent co-located inferences (`b3os/default`, zero external API keys)** across 5 Game Studio Departments, runs **8 real 500-tick headless Python physics playtests** inside isolated `egress: deny` microVMs (`4,000` ticks, `0` crashes), progressively assembles the 3D Three.js world live over SSE, and destroys `41/41` VMs with zero leaks. Click any **Live Mod** chip to hot-patch the running 3D game in place across **17 Firecracker microVMs** without reloading — or export the live scene directly to **`.GLB`** or runnable **Blender 4.x Python (`blender_scene.py`)**.

<a href="https://b3iq.org/deploy?repo=https://github.com/b3-fun/b3-game-swarm">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/deploy-on-b3iq-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/deploy-on-b3iq-light.svg">
    <img alt="Deploy on B3IQ" src="./assets/deploy-on-b3iq-dark.svg" height="38">
  </picture>
</a>

<br/>

![Game Forge Swarm on B3IQ — 40 AI agents building Neon Tokyo Cyber-Drift in 6.2 seconds across 41 Firecracker microVMs with live 60fps Three.js gameplay and B3IQ vs Legacy Neocloud speed race](./assets/preview.png)

### Live Demo — Wireframe → Progressive 3D Assembly → 60fps Gameplay → 16-Agent Live Mod Morph

![Game Forge Swarm live run — building Neon Tokyo Cyber-Drift across 41 Firecracker microVMs and hot-patching Sunset golden hour + 2x turbo speed in place](./assets/demo.gif)

---

## B3IQ vs. Legacy Neocloud

Measured live on [`https://game-swarm.b3iq.app`](https://game-swarm.b3iq.app) (40 Studio agents, 41 Firecracker microVMs via pipelined COW fork, co-located `b3os/default` FP8 inference, 8×500-tick headless QA simulations):

| Metric | B3IQ Unified (`1 b3iq.yaml`) | Legacy Neocloud (CoreWeave + AWS + E2B + OpenRouter) | Advantage |
| :--- | :--- | :--- | :--- |
| **40-agent playable 3D build** | **4.2 – 6.6 s** (live measured) | ~4m 20s est (`260 s`, cold containers + cross-cloud transfer) | **40× – 63× faster** |
| **Cost per 40-agent 3D game** | **$0.0026 – $0.0030** (`~13.5k` tokens + 41 VMs) | ~$1.45 est | **480× – 550× cheaper** |
| **16-agent Live Mod hot-patch** | **1.6 – 4.3 s** (`17/17` Firecracker VMs, `$0.0006 – $0.0010`) | ~1m 50s est (`$0.58`) | **25× – 68× faster** |
| **Peak live VMs (org cap safe)** | **11 VMs peak** (`4×10` pipelined COW waves + instant teardown) | Separate pool + cleanup plumbing | Zero 429s · `0` leaked VMs |
| **Automated QA Playtest** | **8/8 isolated `egress: deny` VMs** · `4,000` ticks · `0` crashes | Manual QA or slow external runners | Verified before playable |
| **Vendors & API keys** | **1 platform · 0 external keys** | 4 vendors · 4 keys | Zero key wiring |

---

## What happens on every build

1. **5 Visual Game Studio Departments (`40 Studio` default | `60 AAA` mode):**
   - **World & Terrain Architects (`8` / `12`):** Compiles biome terrain, 3-stop sky shader, fog, weather particles (`neon_rain`, `dust_storm`, `embers`, `bubbles`, `snow`), PBR lighting, and procedural skyline/arena landmarks.
   - **3D Asset Sculptors (`10` / `16`):** Compiles composite multi-part PBR hero craft, 3 distinct enemy rigs, multi-ring boss model, collectibles, and cover obstacles verified inside isolated Firecracker microVMs.
   - **Gameplay, Physics & AI (`8` / `12`):** Tunes movement speed, drift/steering feel, gravity, boost multiplier, weapon cooldowns, wave escalation, and boss trigger pacing.
   - **Audio, Particles & VFX (`6` / `8`):** Synthesizes procedural **Web Audio API** soundtrack & SFX recipes (zero external MP3s) plus thruster trails, sparks, and HUD accents.
   - **Automated QA Playtest Swarm (`8` / `12` in `egress: deny` VMs):** Runs a real **500-tick deterministic headless Python physics simulation** per player skill profile (`Casual Newcomer`, `Arcade Speedrunner`, `Aggressive Striker`, `Evasive Survivor`, `Boss Hunter`, `No-Boost Purist`, `Precision Collector`, `Chaos Stress-Tester`), proves `0` crashes / `0` NaN errors, and auto-calibrates final tuning.
2. **4 Playable 60fps Three.js 3D Genres (100% locally served Three.js — zero CDN):**
   - **Neon Tokyo Cyber-Drift** (*3D Arcade Drift Racer*)
   - **Mars Rover Asteroid Siege** (*3D Arena Survivor / Twin-Stick Shooter*)
   - **Skyline Citadel Defense** (*3D Tactical Turret Defense*)
   - **Abyssal Sub Treasure Run** (*3D Bioluminescent Explorer & Chase*)
   - Live **AI Autopilot** starts immediately on build completion; press `WASD` / Arrow Keys / `Space` or click the canvas for instant manual takeover.
3. **Live Mod This Game (`16 Agents · 17 Firecracker VMs`):** Mutates sky, weather, gravity, speed, boss scale, swarm density, and synth BPM directly inside the running 3D WebGL viewport with zero reload.
4. **3D Scene Export:** Download binary **`.GLB`** (via local Three.js `GLTFExporter`) or a self-contained runnable **Blender 4.x Python (`bpy`)** script (`GET /api/runs/:id/export/blender.py`).

---

## Quickstart

```bash
# Deploy directly to B3IQ (zero external API keys)
npx b3iq deploy https://github.com/b3-fun/b3-game-swarm

# Local verification (Node >= 22.18)
npm install
npm run typecheck
npm test

# Offline local preview with simulated microVM timings
DEMO_MODE=1 npm start   # http://localhost:8000
```

## API & Evals

- `GET /healthz` — readiness probe, SQLite status, active VM count (`0` at rest).
- `GET /api/meta` — 4 presets, 3 live mod chips, and 5 studio departments.
- `POST /api/runs` — launch a 40-agent (`41` VMs) or 60-agent (`61` VMs) build (`{ prompt, preset_id?, swarm_size? }`).
- `GET /api/runs/:id/events` — live SSE stream (`parent_booted`, `wave_forked`, `agent_done`, `dept_done`, `wave_cleaned`, `mod_applied`, `run_done`).
- `POST /api/runs/:id/mod` — hot-patch a running game across 16 agents / 17 Firecracker VMs (`{ mod_prompt }`).
- `GET /api/runs/:id/export/blender.py` — download runnable Blender 4.x Python scene script.
- `GET /api/runs/:id/spec.json` — inspect full compiled 3D game blueprint & telemetry.
- `POST /api/eval` — CI eval endpoint wired to `evals/cases.jsonl` in `b3iq.yaml`.

Apache-2.0 · Built on [B3IQ](https://b3iq.org)
