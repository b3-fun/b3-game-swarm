import fs from "node:fs";
import { Buffer } from "node:buffer";
import type { CompiledGameSpec } from "./types.ts";

// The standalone player uses exactly the studio renderer, with the scene exporter loaded
// only on demand in the studio. No request to the build server is required for playback.
const read = (name: string) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const moduleUrl = (code: string) => `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;

function playerTemplate() {
  const three = "node_modules/three/";
  const imports = {
    "three-core": moduleUrl(read(three + "build/three.core.min.js")),
    three: moduleUrl(read(three + "build/three.module.min.js").replaceAll("./three.core.min.js", "three-core")),
    voyage: moduleUrl(read("public/voyage.js")),
    engine: moduleUrl(read("public/engine3d.js").replace('"./voyage.js"', '"voyage"')),
    audio: moduleUrl(read("public/audio.js")),
  };
  const licenses = read(three + "LICENSE") + "\nGame Forge · B3IQ\n" + read("LICENSE");
  return read("public/player.html")
    .replace("<!-- modules -->", () => `<script type="importmap">${JSON.stringify({ imports })}</script>`)
    .replace("<!-- licenses -->", () => `<!--\n${licenses.replaceAll("-->", "-- >")}\n-->`);
}

let template: string | undefined;
export function exportGame(spec: CompiledGameSpec): string {
  // Only the playable snapshot. Never include run IDs, prompts, worker responses or mod history.
  const { genre, title, controls_hint, action_label, world, assets, physics, audio, voyage } = spec;
  const snapshot = JSON.stringify({ genre, title, controls_hint, action_label, world, assets, physics, audio, voyage });
  template ??= playerTemplate();
  return template.replace("<!-- snapshot -->", () => snapshot.replaceAll("<", "\\u003c"));
}
