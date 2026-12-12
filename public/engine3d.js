import * as THREE from "three";
import { Voyage } from "./voyage.js";

// Dispose shared materials and maps once when their owning scene is replaced.
function releaseTree(root) {
  const resources = new Set();
  root.traverse((node) => {
    if (node.isInstancedMesh) resources.add(node);
    if (node.geometry) resources.add(node.geometry);
    for (const mat of [node.material].flat()) {
      if (!mat) continue;
      resources.add(mat);
      for (const value of Object.values(mat)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) resource.dispose();
}

function removeMesh(parent, node) {
  parent.remove(node);
  releaseTree(node);
}

// Repeated props share a mesh and material. Their individual transforms remain
// available for the scrolling highway and for scene export.
function batchScenery(root) {
  const sets = new Map();
  for (const mesh of root.children) {
    if (!mesh.isMesh || mesh.children.length || mesh.isInstancedMesh) continue;
    const geo = mesh.geometry, p = geo.parameters;
    let key = geo.type;
    if (geo.type === "BoxGeometry") {
      mesh.scale.set(p.width, p.height, p.depth);
      geo.scale(1 / p.width, 1 / p.height, 1 / p.depth);
    } else if (geo.type === "ConeGeometry" || geo.type === "CylinderGeometry") {
      const r = p.radius || p.radiusBottom;
      key += `/${p.radialSegments}/${(p.radiusTop || 0) / r}`;
      mesh.scale.set(r, p.height, r);
      geo.scale(1 / r, 1 / p.height, 1 / r);
    } else if (geo.type !== "TorusGeometry" && geo.type !== "SphereGeometry") {
      continue;
    } else {
      key += JSON.stringify(p);
    }
    key += mesh.material.uuid;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(mesh);
  }
  const batches = [];
  for (const items of sets.values()) {
    if (items.length < 2) continue;
    const source = items[0];
    const group = new THREE.InstancedMesh(source.geometry, source.material, items.length);
    group.castShadow = source.castShadow;
    group.receiveShadow = source.receiveShadow;
    for (const [i, item] of items.entries()) {
      root.remove(item);
      if (i) item.geometry.dispose();
      item.updateMatrix();
      group.setMatrixAt(i, item.matrix);
    }
    root.add(group);
    batches.push({ group, items });
  }
  return batches;
}

function hexInt(hex, fallback = 0x3b82f6) {
  if (typeof hex !== "string") return fallback;
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? Number.parseInt(m[1], 16) : fallback;
}

function makeCanvasTexture(width, height, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (ctx) drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGroundTexture(genre, primary, secondary, gridHex) {
  return makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = secondary;
      ctx.fillRect(0, 0, w, h);

      if (genre === "cyber_drift") {
        // Dark wet cyber asphalt + neon lane dividers + center glow chevrons
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, secondary);
        grad.addColorStop(0.12, primary);
        grad.addColorStop(0.5, "#151d36");
        grad.addColorStop(0.88, primary);
        grad.addColorStop(1, secondary);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Glowing side strips
        ctx.fillStyle = gridHex;
        ctx.fillRect(14, 0, 12, h);
        ctx.fillRect(w - 26, 0, 12, h);

        // Lane dashes
        ctx.fillStyle = "rgba(255,255,255,0.42)";
        for (let y = 0; y < h; y += 64) {
          ctx.fillRect(w * 0.34, y, 5, 34);
          ctx.fillRect(w * 0.66, y, 5, 34);
        }
        // Subtle cyber grid lines
        ctx.strokeStyle = `${gridHex}44`;
        ctx.lineWidth = 2;
        for (let y = 0; y < h; y += 64) {
          ctx.beginPath();
          ctx.moveTo(28, y);
          ctx.lineTo(w - 28, y);
          ctx.stroke();
        }
      } else if (genre === "asteroid_siege") {
        ctx.fillStyle = primary;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 420; i += 1) {
          ctx.fillStyle = i % 2 === 0 ? `${secondary}99` : "rgba(255,140,80,0.08)";
          const x = (i * 197) % w;
          const y = (i * 313) % h;
          const r = 4 + (i % 14);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = `${gridHex}55`;
        ctx.lineWidth = 2;
        for (let p = 0; p < w; p += 64) {
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, p);
          ctx.lineTo(w, p);
          ctx.stroke();
        }
      } else if (genre === "citadel_defense") {
        ctx.fillStyle = primary;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = `${gridHex}66`;
        ctx.lineWidth = 3;
        for (let p = 0; p < w; p += 64) {
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, p);
          ctx.lineTo(w, p);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(255,255,255,0.16)";
        ctx.lineWidth = 2;
        ctx.strokeRect(16, 16, w - 32, h - 32);
      } else {
        // Abyssal ocean caustic pattern
        ctx.fillStyle = primary;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = `${gridHex}55`;
        ctx.lineWidth = 3;
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += 32) {
            const wy = y + Math.sin((x / w) * Math.PI * 4 + y * 0.05) * 9;
            if (x === 0) ctx.moveTo(x, wy);
            else ctx.lineTo(x, wy);
          }
          ctx.stroke();
        }
      }
    },
    genre === "cyber_drift" ? 1 : 8,
    genre === "cyber_drift" ? 12 : 8,
  );
}

function createSkyscraperTexture(baseHex, glowHex, accentHex) {
  return makeCanvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    const cols = 8;
    const rows = 24;
    const cw = w / cols;
    const rh = h / rows;
    for (let r = 1; r < rows - 1; r += 1) {
      for (let c = 1; c < cols - 1; c += 1) {
        const hash = (r * 37 + c * 17) % 11;
        if (hash < 4) continue;
        ctx.fillStyle = hash === 5 ? glowHex : hash > 8 ? accentHex : "#dbeafe";
        ctx.globalAlpha = hash > 7 ? 0.92 : 0.48;
        ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 8);
      }
    }
    ctx.globalAlpha = 1;
    // Top neon crown stripe
    ctx.fillStyle = glowHex;
    ctx.fillRect(0, 0, w, 12);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, Math.floor(h * 0.5), w, 6);
  });
}

function createSkyDome(topHex, horizonHex, bottomHex) {
  const geo = new THREE.SphereGeometry(220, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
      bottomColor: { value: new THREE.Color(bottomHex) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.7));
        // Subtle glowing horizon sun/moon band
        float sunGlow = exp(-abs(h - 0.14) * 14.0) * 0.28;
        col += horizonColor * sunGlow;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Multi-part procedural 3D PBR hero models for all 4 genres
 */
function buildHeroMesh(heroSpec) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: hexInt(heroSpec.body_color, 0xf8fafc),
    metalness: 0.65,
    roughness: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: hexInt(heroSpec.accent_color, 0x2563eb),
    metalness: 0.55,
    roughness: 0.3,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: hexInt(heroSpec.emissive_color, 0x00f0ff),
    emissive: hexInt(heroSpec.emissive_color, 0x00f0ff),
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: hexInt(heroSpec.thruster_color, 0x38bdf8),
    transparent: true,
    opacity: 0.9,
  });

  const s = Math.max(0.75, Math.min(1.6, Number(heroSpec.scale) || 1.08));
  const flames = [];
  let spinner = null;

  if (heroSpec.shape === "mars_rover") {
    // Articulated 6-wheel armored Mars combat rover
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 3.0), bodyMat);
    chassis.position.y = 0.85;
    chassis.castShadow = true;
    g.add(chassis);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.45, 1.4), accentMat);
    hood.position.set(0, 1.32, 0.35);
    hood.castShadow = true;
    g.add(hood);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 0.55), glowMat);
    visor.position.set(0, 1.34, -0.45);
    g.add(visor);

    // 6 Oversized wheels with glowing hubs
    const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.36, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.2 });
    [-1.2, 1.2].forEach((wx) => {
      [-1.05, 0, 1.05].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.46, wz);
        w.castShadow = true;
        g.add(w);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.4, 8).rotateZ(Math.PI / 2), glowMat);
        hub.position.set(wx, 0.46, wz);
        g.add(hub);
      });
    });

    // Rotating twin-barrel plasma turret
    const turret = new THREE.Group();
    turret.position.set(0, 1.65, 0.1);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 10), accentMat);
    turret.add(dome);
    [-0.24, 0.24].forEach((bx) => {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.6, 10).rotateX(Math.PI / 2), glowMat);
      barrel.position.set(bx, 0.08, -0.85);
      turret.add(barrel);
    });
    g.add(turret);
    spinner = turret;
  } else if (heroSpec.shape === "citadel_drone") {
    // Sleek quad-thruster Aegis Command Drone with rotating halo
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 1), bodyMat);
    core.scale.set(1.2, 0.65, 1.45);
    core.position.y = 2.1;
    core.castShadow = true;
    g.add(core);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.12, 10, 28), glowMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 2.1;
    g.add(halo);
    spinner = halo;

    const wingGeo = new THREE.BoxGeometry(3.4, 0.18, 0.65);
    const wing = new THREE.Mesh(wingGeo, accentMat);
    wing.position.set(0, 2.05, 0.15);
    wing.castShadow = true;
    g.add(wing);

    [
      [-1.5, -0.4],
      [1.5, -0.4],
      [-1.1, 0.9],
      [1.1, 0.9],
    ].forEach(([tx, tz]) => {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.45, 10), accentMat);
      pod.position.set(tx, 1.9, tz);
      g.add(pod);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.75, 8), flameMat);
      fl.rotation.x = Math.PI;
      fl.position.set(tx, 1.45, tz);
      g.add(fl);
      flames.push(fl);
    });
  } else if (heroSpec.shape === "abyssal_sub") {
    // Articulated Deep-Sea Research Submarine
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.82, 2.1, 10, 18), bodyMat);
    hull.rotation.x = Math.PI / 2;
    hull.position.y = 1.4;
    hull.castShadow = true;
    g.add(hull);

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 12), glowMat);
    cockpit.position.set(0, 1.45, -1.25);
    g.add(cockpit);

    const sail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 1.15), accentMat);
    sail.position.set(0, 2.25, -0.15);
    sail.castShadow = true;
    g.add(sail);

    const finL = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.75), accentMat);
    finL.position.set(0, 1.35, -0.1);
    g.add(finL);

    const prop = new THREE.Group();
    prop.position.set(0, 1.4, 1.85);
    for (let i = 0; i < 4; i += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.92, 0.08), glowMat);
      blade.rotation.z = (i * Math.PI) / 4;
      prop.add(blade);
    }
    g.add(prop);
    spinner = prop;

    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.2, 10).rotateX(Math.PI / 2), flameMat);
    jet.position.set(0, 1.4, 2.35);
    g.add(jet);
    flames.push(jet);
  } else {
    // cyber_wedge — Sleek Neo-Tokyo Hover-Supercar
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.44, 3.85), bodyMat);
    lower.position.y = 0.62;
    lower.castShadow = true;
    g.add(lower);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.12, 1.85, 4), accentMat);
    nose.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
    nose.scale.set(1.25, 1.0, 0.42);
    nose.position.set(0, 0.65, -2.15);
    nose.castShadow = true;
    g.add(nose);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.42, 1.75), glowMat);
    canopy.position.set(0, 0.98, -0.15);
    g.add(canopy);

    // Side aero pods + underglow rails
    [-1.16, 1.16].forEach((sx) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 2.8), accentMat);
      pod.position.set(sx, 0.58, 0.25);
      pod.castShadow = true;
      g.add(pod);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 3.2), glowMat);
      rail.position.set(sx * 0.98, 0.36, 0.05);
      g.add(rail);
    });

    // Rear racing wing + bright crimson/magenta neon tail light bar + underglow pool
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.12, 0.56), accentMat);
    wing.position.set(0, 1.26, 1.65);
    wing.castShadow = true;
    g.add(wing);
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xff2e93,
      emissive: 0xff2e93,
      emissiveIntensity: 3.0,
      roughness: 0.1,
    });
    const tailGlow = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 0.14), tailMat);
    tailGlow.position.set(0, 0.72, 1.96);
    g.add(tailGlow);
    const underglow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 4.4),
      new THREE.MeshBasicMaterial({
        color: hexInt(heroSpec.emissive_color, 0x00f0ff),
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.set(0, 0.06, 0.1);
    g.add(underglow);

    // Twin turbine exhaust flames
    [-0.55, 0.55].forEach((tx) => {
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.55, 10).rotateX(Math.PI / 2), flameMat);
      fl.position.set(tx, 0.62, 2.62);
      g.add(fl);
      flames.push(fl);
    });
  }

  g.scale.setScalar(s);
  g.userData = { flames, spinner, bodyMat, accentMat, glowMat, flameMat };
  return g;
}

function buildEnemyMesh(archetype) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: hexInt(archetype.body_color, 0x311042),
    metalness: 0.58,
    roughness: 0.28,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: hexInt(archetype.emissive_color, 0xf43f5e),
    emissive: hexInt(archetype.emissive_color, 0xf43f5e),
    emissiveIntensity: 2.3,
    roughness: 0.18,
  });

  if (archetype.shape === "heavy_tank" || archetype.shape === "golem") {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.55, 2.1), bodyMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    g.add(torso);
    const core = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 2.2), glowMat);
    core.position.y = 1.15;
    g.add(core);
    [-1.15, 1.15].forEach((sx) => {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 1.4), bodyMat);
      shoulder.position.set(sx, 1.2, 0);
      shoulder.castShadow = true;
      g.add(shoulder);
    });
  } else if (archetype.shape === "airship" || archetype.shape === "leviathan_drone") {
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.65, 2.2, 8, 14).rotateX(Math.PI / 2), bodyMat);
    hull.position.y = 1.65;
    hull.castShadow = true;
    g.add(hull);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.14, 0.9), glowMat);
    wings.position.y = 1.65;
    g.add(wings);
  } else if (archetype.shape === "crystal_drone") {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), glowMat);
    core.position.y = 1.35;
    core.castShadow = true;
    g.add(core);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.14, 8, 18), bodyMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.35;
    g.add(ring);
  } else {
    // Sleek rival cyber interceptor
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.55, 3.2), bodyMat);
    hull.position.y = 0.65;
    hull.castShadow = true;
    g.add(hull);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 1.5), glowMat);
    stripe.position.set(0, 0.96, 0);
    g.add(stripe);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 0.18), glowMat);
    bar.position.set(0, 0.68, 1.6);
    g.add(bar);
  }

  g.scale.setScalar(Math.max(0.75, Math.min(1.65, Number(archetype.scale) || 1.0)));
  return g;
}

function buildBossMesh(bossSpec) {
  const g = new THREE.Group();
  const armorMat = new THREE.MeshStandardMaterial({
    color: hexInt(bossSpec.armor_color, 0x111827),
    metalness: 0.78,
    roughness: 0.2,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: hexInt(bossSpec.core_color, 0xec4899),
    emissive: hexInt(bossSpec.emissive_color, 0xf43f5e),
    emissiveIntensity: 2.8,
    roughness: 0.1,
  });

  const center = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45, 1), coreMat);
  center.castShadow = true;
  g.add(center);

  // Armored flanking pods with glowing neon trim strips
  [-2.2, 2.2].forEach((x) => {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 2.3), armorMat);
    pod.position.set(x, 0, 0.2);
    pod.castShadow = true;
    g.add(pod);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.16, 2.38), coreMat);
    trim.position.set(x, 0, 0.2);
    g.add(trim);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 2.1, 5).rotateX(Math.PI / 2), coreMat);
    blade.position.set(x, 0, -1.5);
    g.add(blade);
  });

  const rings = [];
  const ringCount = Math.max(2, Math.min(4, Number(bossSpec.ring_count) || 3));
  for (let i = 0; i < ringCount; i += 1) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.05 + i * 0.55, 0.14, 10, 32),
      i % 2 === 0 ? coreMat : armorMat,
    );
    ring.rotation.set(i * 0.6, i * 0.4, 0);
    g.add(ring);
    rings.push(ring);
  }

  g.scale.setScalar(Math.max(1.5, Math.min(3.8, Number(bossSpec.scale) || 2.2)));
  g.userData = { rings, armorMat, coreMat };
  return g;
}

function buildCollectibleMesh(colSpec) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: hexInt(colSpec.color, 0x00f0ff),
    emissive: hexInt(colSpec.emissive_color, 0x22d3ee),
    emissiveIntensity: 2.5,
    metalness: 0.7,
    roughness: 0.12,
  });

  if (colSpec.shape === "ring") {
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.2, 10, 28), mat);
    torus.position.y = 1.85;
    g.add(torus);
  } else if (colSpec.shape === "crystal") {
    const oct = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), mat);
    oct.scale.set(0.8, 1.45, 0.8);
    oct.position.y = 1.5;
    g.add(oct);
  } else if (colSpec.shape === "relic") {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), mat);
    gem.position.y = 1.5;
    g.add(gem);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.09, 8, 22), mat);
    halo.position.y = 1.5;
    g.add(halo);
  } else {
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), mat);
    orb.position.y = 1.4;
    g.add(orb);
  }
  return g;
}

export class GameForge3DEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.spec = null;
    this.assemblyStage = "blueprint";
    this.autopilot = true;
    this.cameraMode = "chase";
    this.keys = new Set();
    this.pointerDown = false;
    this.disposed = false;

    this.state = {
      score: 0,
      combo: 1,
      wave: 1,
      shield: 100,
      shieldMax: 100,
      speedKmh: 280,
      bossActive: false,
      bossName: "",
      bossHp: 44,
      bossHpMax: 44,
      fps: 60,
      time: 0,
      worldRise: 0,
      assetPop: 0,
      shake: 0,
      boostTimer: 0,
      actionCooldown: 0,
      fireCooldown: 0,
      spawnTimer: 0,
      pickupTimer: 0,
    };

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d1f);
    this.scene.fog = new THREE.FogExp2(0x0a132b, 0.012);

    this.camera = new THREE.PerspectiveCamera(60, 16 / 10, 0.5, 420);
    this.camera.position.set(0, 7.2, 15.5);

    // Groups for crisp progressive assembly & clean rebuilds
    this.exportRoot = new THREE.Group();
    this.exportRoot.name = "GameForgeScene";
    this.scene.add(this.exportRoot);

    this.blueprintGroup = new THREE.Group();
    this.worldGroup = new THREE.Group();
    this.entityGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.exportRoot.add(this.worldGroup, this.entityGroup);
    this.scene.add(this.blueprintGroup, this.fxGroup);

    // Lights
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.0);
    this.sunLight.position.set(18, 32, 16);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.camera.left = -36;
    this.sunLight.shadow.camera.right = 36;
    this.sunLight.shadow.camera.top = 36;
    this.sunLight.shadow.camera.bottom = -36;
    this.scene.add(this.sunLight);

    this.heroLight = new THREE.PointLight(0x00f0ff, 5.5, 22);
    this.scene.add(this.heroLight);

    // Dynamic entity collections
    this.hero = null;
    this.heroPos = new THREE.Vector3(0, 0, 0);
    this.heroVel = new THREE.Vector3(0, 0, 0);
    this.boss = null;
    this.bossPos = new THREE.Vector3(0, 5.2, -32);
    this.enemies = [];
    this.pickups = [];
    this.bullets = [];
    this.particles = [];
    this.particleBatch = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 184);
    this.particleBatch.frustumCulled = false;
    this.particleBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleBatch.count = 0;
    this.particleMatrix = new THREE.Matrix4();
    this.scene.add(this.particleBatch);
    this.shockwaves = [];
    this.scrollingProps = [];
    this.turrets = [];
    this.groundTex = null;
    this.skyDome = null;
    this.weatherPoints = null;
    this.weatherKind = "none";
    this.blueprintHolocube = null;

    this.#buildBlueprintBackdrop();
    this.#bindInputs();
    this.resize();

    this.lastFrame = performance.now();
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.hudTick = 0;
    this.#animate();
  }

  #buildBlueprintBackdrop() {
    this.blueprintGroup.clear();
    const grid = new THREE.GridHelper(110, 36, 0x3b82f6, 0x1e3a8a);
    grid.position.y = 0.02;
    this.blueprintGroup.add(grid);

    // A pair of receding city blocks frames the assembly space. One draw
    // call for the towers, one for the roof lights, even on small screens.
    const box = new THREE.BoxGeometry();
    const towers = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 64);
    const rims = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 64);
    const transform = new THREE.Object3D();
    for (let i = 0; i < 64; i++) {
      const side = i % 2 ? 1 : -1;
      const depth = Math.floor(i / 2) % 16;
      const height = 1 + ((i * 47) % 13) * 0.65;
      transform.position.set(side * (8 + Math.floor(i / 32) * 5 + Math.sin(i)), height / 2, 4 - depth * 3);
      transform.scale.set(2.1, height, 2.4);
      transform.updateMatrix();
      towers.setMatrixAt(i, transform.matrix);
      towers.setColorAt(i, new THREE.Color().setHSL(0.63 + 0.06 * Math.sin(i), 0.7, 0.12 + (i%4)*0.035));
      transform.position.y = height;
      transform.scale.y = 0.08;
      transform.updateMatrix();
      rims.setMatrixAt(i, transform.matrix);
      rims.setColorAt(i, new THREE.Color(i%3 ? 0x49ddff : 0xff71c7));
    }
    this.blueprintGroup.add(towers, rims);

    const holoMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    const holo = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 1), holoMat);
    holo.position.set(0, 4.2, 0);
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.85, 1),
      new THREE.MeshNormalMaterial({ flatShading:true }),
    );
    holo.add(core);
    this.blueprintGroup.add(holo);
    this.blueprintHolocube = holo;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5.2, 0.06, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.6 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.25;
    this.blueprintGroup.add(ring);
  }

  #bindInputs() {
    this._onKeyDown = (e) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]") ||
          document.activeElement?.closest('input, textarea, [role="combobox"], [role="listbox"]')) return;
      if (e.code === "Space" && document.activeElement?.matches("button, summary")) return;
      const code = e.code;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(code)) {
        e.preventDefault();
        if (this.autopilot) {
          this.setAutopilot(false);
        }
        this.keys.add(code);
        if (code === "Space") {
          this.triggerSpecialAction();
        }
      }
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };
    this._onResize = () => this.resize();
    this._clearInput = () => this.keys.clear();
    window.addEventListener("blur", this._clearInput);
    this._onPointerDown = () => {
      if (this.assemblyStage === "live" || this.assemblyStage === "verified") {
        if (this.autopilot) this.setAutopilot(false);
        this.triggerSpecialAction();
      }
    };

    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("resize", this._onResize);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(160, Math.floor(rect.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setAutopilot(enabled) {
    if (this.voyage && this.spec.voyage?.time_limit_s && (this.autopilot !== Boolean(enabled) || this.state.outcome)) {
      this.voyage.resetRound(this, this.spec);
    }
    this.autopilot = Boolean(enabled);
    this.callbacks.onAutopilotChange?.(this.autopilot);
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === "chase" ? "tactical" : "chase";
    return this.cameraMode;
  }

  enterBlueprintMode() {
    this.assemblyStage = "blueprint";
    this.blueprintGroup.visible = true;
    this.worldGroup.visible = false;
    this.entityGroup.visible = false;
    releaseTree(this.fxGroup);
    this.fxGroup.clear();
    this.particleBatch.count = 0;
    this.particles = [];
    this.shockwaves = [];
    this.scene.background = new THREE.Color(0x060c1c);
    this.scene.fog = new THREE.FogExp2(0x060c1c, 0.015);
  }

  loadSpec(spec, stageOverride = null) {
    if (!spec) return;
    const prevGenre = this.spec?.genre;
    const prevStage = this.assemblyStage;
    this.spec = spec;
    const stage = stageOverride || spec.assembly_stage || "verified";
    this.assemblyStage = stage;

    if (stage === "blueprint") {
      this.enterBlueprintMode();
      return;
    }

    const needsFullWorldBuild =
      !this.worldGroup.children.length || prevGenre !== spec.genre || prevStage === "blueprint";

    if (needsFullWorldBuild || stage === "world") {
      this.#rebuildWorld(spec);
      this.state.worldRise = stage === "world" ? 0.01 : 1;
    } else {
      this.#updateWorldAtmosphere(spec);
    }

    if (stage === "assets" || stage === "live" || stage === "verified") {
      if (!this.hero || needsFullWorldBuild || prevStage === "world" || prevStage === "blueprint") {
        this.#rebuildEntities(spec);
        this.state.assetPop = stage === "assets" ? 0.01 : 1;
      } else {
        this.#syncEntityStyles(spec);
      }
    }

    this.blueprintGroup.visible = false;
    this.worldGroup.visible = true;
    this.entityGroup.visible = stage !== "world";
  }

  applyLiveMod(newSpec) {
    if (!newSpec) return;
    if (!this.worldGroup.children.length || !this.hero || this.blueprintGroup.visible) {
      this.loadSpec(newSpec, "verified");
    }
    const previous = this.spec;
    if (previous?.genre !== newSpec.genre) {
      this.loadSpec(newSpec, "verified");
      return;
    }
    this.spec = newSpec;
    this.assemblyStage = "verified";
    this.#updateWorldAtmosphere(newSpec);
    if (this.voyage) {
      this.voyage.patch(this, newSpec, previous, releaseTree);
    } else if (["ground_primary", "ground_secondary", "grid_color", "landmark_emissive"].some(
      (key) => newSpec.world[key] !== previous.world[key]
    )) {
      // Replace the environment while preserving the active player and enemies.
      this.#rebuildWorld(newSpec);
    }
    if (this.weatherKind !== newSpec.world.weather) {
      this.#rebuildWeather(newSpec.world.weather, newSpec.world.landmark_emissive);
    }
    this.#syncEntityStyles(newSpec);
    this.state.bossHpMax = Number(newSpec.physics.boss_hp) || 48;

    // Dramatic visual morph shockwave ring + burst particles around Hero!
    this.#spawnShockwave(this.heroPos.x, 1.4, this.heroPos.z, hexInt(newSpec.audio.hud_accent, 0x38bdf8), 26);
    this.#spawnBurst(this.heroPos.x, 2.2, this.heroPos.z, hexInt(newSpec.audio.spark_color, 0xfbbf24), 28);
    this.state.shake = 0.65;

    // If giant boss was requested (low boss_trigger_score or scale >= 3), spawn boss IMMEDIATELY!
    if (this.voyage) return;
    if ((newSpec.assets.boss.scale >= 2.9 || newSpec.physics.boss_trigger_score <= 350) && !this.state.bossActive) {
      this.#activateBoss();
    } else if (this.boss && this.state.bossActive) {
      this.boss.scale.setScalar(Math.max(1.6, Math.min(3.8, Number(newSpec.assets.boss.scale) || 2.5)));
    }
    this.callbacks.onModVisual?.();
  }

  restartGame() {
    if (!this.spec) return;
    if (this.voyage) {
      this.voyage.resetRound(this, this.spec);
      this.setAutopilot(false);
      return;
    }
    this.#rebuildEntities(this.spec);
    this.state.score = 0;
    this.state.combo = 1;
    this.state.wave = 1;
    this.state.shield = this.spec.physics.shield_max || 100;
    this.state.shieldMax = this.spec.physics.shield_max || 100;
    this.state.bossActive = false;
    this.heroPos.set(0, 0, 0);
    this.heroVel.set(0, 0, 0);
  }

  #updateWorldAtmosphere(spec) {
    const w = spec.world;
    this.scene.background = new THREE.Color(hexInt(w.sky_horizon, 0x1e1b4b));
    this.scene.fog = new THREE.FogExp2(hexInt(w.fog_color, 0x151238), Number(w.fog_density) || 0.011);
    if (this.skyDome?.material?.uniforms) {
      this.skyDome.material.uniforms.topColor.value.set(w.sky_top);
      this.skyDome.material.uniforms.horizonColor.value.set(w.sky_horizon);
      this.skyDome.material.uniforms.bottomColor.value.set(w.sky_bottom);
    }
    this.hemiLight.color.set(w.ambient_color);
    this.hemiLight.intensity = Number(w.ambient_intensity) || 0.9;
    this.sunLight.color.set(w.sun_color);
    this.sunLight.intensity = Number(w.sun_intensity) || 2.1;
    this.heroLight.color.set(spec.assets.hero.emissive_color);
    this.sunDisc?.material.color.set(w.sun_color);
  }

  #rebuildWorld(spec) {
    releaseTree(this.worldGroup);
    this.worldGroup.clear();
    this.weatherPoints = null;
    this.voyage = null;
    this.groundTex = null;
    this.batches = [];
    this.scrollingProps = [];
    this.turrets = [];
    const w = spec.world;

    // Sky dome
    this.skyDome = createSkyDome(w.sky_top, w.sky_horizon, w.sky_bottom);
    this.worldGroup.add(this.skyDome);
    this.#updateWorldAtmosphere(spec);

    // Distant glowing sun/moon disc on horizon
    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(22, 32),
      new THREE.MeshBasicMaterial({
        color: hexInt(w.sun_color, 0xf472b6),
        transparent: true,
        opacity: 0.55,
        fog: false,
      }),
    );
    sunDisc.position.set(0, 26, -155);
    this.worldGroup.add(sunDisc);
    this.sunDisc = sunDisc;
    if (spec.genre === "pirate_voyage") {
      sunDisc.position.set(-43, 36, -155);
      this.voyage = new Voyage(this.worldGroup, spec);
      this.#rebuildWeather(w.weather, w.landmark_emissive);
      return;
    }

    // Ground mesh with genre-crafted procedural texture
    this.groundTex = createGroundTexture(spec.genre, w.ground_primary, w.ground_secondary, w.grid_color);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTex,
      roughness: spec.genre === "cyber_drift" ? 0.35 : 0.78,
      metalness: spec.genre === "cyber_drift" ? 0.45 : 0.12,
    });

    if (spec.genre === "cyber_drift") {
      // Elevated glowing highway + distant city floor
      const road = new THREE.Mesh(new THREE.PlaneGeometry(28, 280), groundMat);
      road.rotation.x = -Math.PI / 2;
      road.position.set(0, 0, -70);
      road.receiveShadow = true;
      this.worldGroup.add(road);

      const cityFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(260, 280),
        new THREE.MeshStandardMaterial({ color: hexInt(w.ground_secondary, 0x090d1a), roughness: 0.9 }),
      );
      cityFloor.rotation.x = -Math.PI / 2;
      cityFloor.position.set(0, -1.2, -70);
      this.worldGroup.add(cityFloor);

      // Towering procedural Neo-Tokyo skyscrapers with illuminated window textures + neon arches!
      const bTex = createSkyscraperTexture(w.landmark_color, w.landmark_emissive, w.grid_color);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        emissive: hexInt(w.landmark_emissive, 0xec4899),
        emissiveMap: bTex,
        emissiveIntensity: 0.55,
        roughness: 0.42,
        metalness: 0.45,
      });
      const archMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.grid_color, 0x06b6d4),
        emissive: hexInt(w.grid_color, 0x06b6d4),
        emissiveIntensity: 1.9,
      });

      for (let i = 0; i < 24; i += 1) {
        const z = -150 + i * 8.5;
        [-1, 1].forEach((side) => {
          const h = 14 + ((i * 13 + (side > 0 ? 7 : 3)) % 24);
          const bw = 5 + ((i * 5) % 5);
          const bd = 5 + ((i * 7) % 4);
          const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, h, bd), bMat);
          tower.position.set(side * (18.5 + ((i * 3) % 10)), h * 0.5 - 1.2, z);
          tower.castShadow = true;
          this.worldGroup.add(tower);
          this.scrollingProps.push(tower);
        });

        if (i % 4 === 0) {
          const arch = new THREE.Mesh(new THREE.TorusGeometry(14.5, 0.28, 8, 28, Math.PI), archMat);
          arch.position.set(0, 0.2, z);
          this.worldGroup.add(arch);
          this.scrollingProps.push(arch);
        }
      }
    } else if (spec.genre === "asteroid_siege") {
      // Sculpted Martian canyon basin + glowing magma craters + outpost domes
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160, 28, 28), groundMat);
      ground.rotation.x = -Math.PI / 2;
      const posAttr = ground.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i += 1) {
        const gx = posAttr.getX(i);
        const gy = posAttr.getY(i);
        const dist = Math.hypot(gx, gy);
        const rim = dist > 30 ? (dist - 30) * 0.22 : 0;
        const ripple = Math.sin(gx * 0.16) * Math.cos(gy * 0.16) * 0.45;
        posAttr.setZ(i, rim + ripple);
      }
      ground.geometry.computeVertexNormals();
      ground.receiveShadow = true;
      this.worldGroup.add(ground);

      const rockMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.landmark_color, 0x61251b),
        roughness: 0.85,
      });
      const lavaMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.landmark_emissive, 0xff5c26),
        emissive: hexInt(w.landmark_emissive, 0xff5c26),
        emissiveIntensity: 2.2,
      });

      for (let i = 0; i < 20; i += 1) {
        const ang = (i / 20) * Math.PI * 2;
        const rad = 32 + (i % 3) * 5;
        const h = 4.5 + (i % 5) * 2.4;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6 + (i % 2), h, 6), rockMat);
        spire.position.set(Math.cos(ang) * rad, h * 0.45, Math.sin(ang) * rad);
        spire.castShadow = true;
        this.worldGroup.add(spire);
      }
      // Glowing energy craters
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2 + 0.4;
        const rad = 16 + (i % 2) * 7;
        const crater = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.35, 8, 20), lavaMat);
        crater.rotation.x = Math.PI / 2;
        crater.position.set(Math.cos(ang) * rad, 0.2, Math.sin(ang) * rad);
        this.worldGroup.add(crater);
      }
    } else if (spec.genre === "citadel_defense") {
      // Floating Sky-Island Citadel + Central Crystal Spire + 4 Twin-Railgun Defense Bastions
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(34, 26, 4.5, 8), groundMat);
      deck.position.y = -2.25;
      deck.receiveShadow = true;
      this.worldGroup.add(deck);

      const coreMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.grid_color, 0x38bdf8),
        emissive: hexInt(w.landmark_emissive, 0x60a5fa),
        emissiveIntensity: 2.6,
        roughness: 0.12,
        metalness: 0.6,
      });
      const stoneMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.landmark_color, 0x3b4c6b),
        metalness: 0.5,
        roughness: 0.35,
      });

      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(2.8, 0), coreMat);
      crystal.scale.set(0.85, 2.2, 0.85);
      crystal.position.y = 5.8;
      this.worldGroup.add(crystal);

      // 4 Corner Railgun Defense Turrets
      [
        [-11, -11],
        [11, -11],
        [-11, 11],
        [11, 11],
      ].forEach(([tx, tz]) => {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.1, 2.2, 6), stoneMat);
        base.position.set(tx, 1.1, tz);
        base.castShadow = true;
        this.worldGroup.add(base);

        const head = new THREE.Group();
        head.position.set(tx, 2.5, tz);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.6), stoneMat);
        head.add(cap);
        [-0.35, 0.35].forEach((bx) => {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.4, 8).rotateX(Math.PI / 2), coreMat);
          rail.position.set(bx, 0.1, -1.2);
          head.add(rail);
        });
        this.worldGroup.add(head);
        this.turrets.push({ group: head, pos: new THREE.Vector3(tx, 2.5, tz), cd: Math.random() });
      });

      // Satellite floating islands
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2;
        const isl = new THREE.Mesh(new THREE.ConeGeometry(4.5, 7, 6), stoneMat);
        isl.rotation.x = Math.PI;
        isl.position.set(Math.cos(ang) * 48, -1 + (i % 3) * 3, Math.sin(ang) * 48);
        this.worldGroup.add(isl);
      }
    } else {
      // abyssal_run — Bioluminescent deep-trench canyon with glowing sunken temple pillars & coral
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), groundMat);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this.worldGroup.add(floor);

      const ruinMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.landmark_color, 0x0f3d4c),
        roughness: 0.65,
      });
      const bioMat = new THREE.MeshStandardMaterial({
        color: hexInt(w.landmark_emissive, 0x2dd4bf),
        emissive: hexInt(w.landmark_emissive, 0x2dd4bf),
        emissiveIntensity: 2.3,
      });

      for (let i = 0; i < 18; i += 1) {
        const ang = (i / 18) * Math.PI * 2;
        const rad = 18 + (i % 3) * 8;
        const h = 5 + (i % 4) * 2.5;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.25, h, 8), ruinMat);
        col.position.set(Math.cos(ang) * rad, h * 0.5, Math.sin(ang) * rad);
        col.castShadow = true;
        this.worldGroup.add(col);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 8), bioMat);
        cap.position.set(Math.cos(ang) * rad, h + 0.4, Math.sin(ang) * rad);
        this.worldGroup.add(cap);
      }
    }

    this.batches = batchScenery(this.worldGroup);
    this.#rebuildWeather(w.weather, w.landmark_emissive);
  }

  #rebuildWeather(weatherKind, accentHex) {
    if (this.weatherPoints) {
      this.worldGroup.remove(this.weatherPoints);
      this.weatherPoints.geometry.dispose();
      this.weatherPoints.material.dispose();
      this.weatherPoints = null;
    }
    this.weatherKind = weatherKind || "none";
    if (this.weatherKind === "none") return;

    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 95;
      positions[i * 3 + 1] = Math.random() * 40;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 110;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    const colorMap = {
      neon_rain: hexInt(accentHex, 0x38bdf8),
      dust_storm: 0xff9f68,
      embers: 0xff5500,
      bubbles: 0x5eead4,
      snow: 0xe2e8f0,
    };
    const mat = new THREE.PointsMaterial({
      color: colorMap[this.weatherKind] || 0x38bdf8,
      size: this.weatherKind === "snow" || this.weatherKind === "bubbles" ? 0.55 : 0.42,
      transparent: true,
      opacity: 0.78,
    });
    // A soft flake, a hollow bubble or a fine streak reads as weather even
    // when it passes close to the camera. Limit the size of near particles.
    mat.depthWrite = false;
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <logdepthbuf_vertex>",
        "gl_PointSize = min(gl_PointSize, 17.0);\n#include <logdepthbuf_vertex>");
      const shape = weatherKind === "neon_rain"
        ? "length(vec2((uv.x + uv.y * .12) * 8.0, uv.y))"
        : "length(uv)";
      const opacity = weatherKind === "bubbles"
        ? "smoothstep(.25, .45, r) * (1.0 - smoothstep(.44, .5, r))"
        : "1.0 - smoothstep(.12, .5, r)";
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        vec2 uv = gl_PointCoord - vec2(.5);
        float r = ${shape};
        diffuseColor.a *= ${opacity};
      `);
    };
    mat.customProgramCacheKey = () => this.weatherKind;
    this.weatherPoints = new THREE.Points(geo, mat);
    this.worldGroup.add(this.weatherPoints);
  }

  #rebuildEntities(spec) {
    releaseTree(this.entityGroup);
    this.entityGroup.clear();
    releaseTree(this.fxGroup);
    this.fxGroup.clear();
    this.particleBatch.count = 0;
    this.enemies = [];
    this.pickups = [];
    this.bullets = [];
    this.particles = [];
    this.shockwaves = [];

    this.state.treasure = this.state.outcome = this.state.remaining = null;
    this.passivePoints = 0;
    this.state.boostTimer = 0;
    this.state.actionCooldown = 0;
    if (this.voyage) {
      this.voyage.start(this, spec);
      return;
    }
    this.hero = buildHeroMesh(spec.assets.hero);
    this.heroPos.set(0, 0, spec.genre === "cyber_drift" ? 4 : 0);
    this.heroVel.set(0, 0, 0);
    this.hero.position.copy(this.heroPos);
    this.entityGroup.add(this.hero);

    this.boss = buildBossMesh(spec.assets.boss);
    this.boss.visible = false;
    this.entityGroup.add(this.boss);

    this.state.score = 0;
    this.state.combo = 1;
    this.state.wave = 1;
    this.state.shieldMax = Number(spec.physics.shield_max) || 100;
    this.state.shield = this.state.shieldMax;
    this.state.bossActive = false;
    this.state.bossName = spec.assets.boss.name;
    this.state.bossHpMax = Number(spec.physics.boss_hp) || 44;
    this.state.bossHp = this.state.bossHpMax;

    // Seed initial lively entities immediately so first rendered frame is ALWAYS rich & packed with action!
    for (let i = 0; i < 6; i += 1) this.#spawnEnemy(true, i);
    for (let i = 0; i < 5; i += 1) this.#spawnPickup(true, i);
  }

  #syncEntityStyles(spec) {
    if (this.hero?.userData?.bodyMat) {
      this.hero.userData.bodyMat.color.set(spec.assets.hero.body_color);
      this.hero.userData.accentMat.color.set(spec.assets.hero.accent_color);
      this.hero.userData.glowMat.color.set(spec.assets.hero.emissive_color);
      this.hero.userData.glowMat.emissive.set(spec.assets.hero.emissive_color);
      this.hero.userData.flameMat.color.set(spec.assets.hero.thruster_color);
    }
    if (this.boss?.userData?.coreMat) {
      this.boss.userData.armorMat.color.set(spec.assets.boss.armor_color);
      this.boss.userData.coreMat.color.set(spec.assets.boss.core_color);
      this.boss.userData.coreMat.emissive.set(spec.assets.boss.emissive_color);
      this.boss.scale.setScalar(Math.max(1.5, Math.min(3.8, Number(spec.assets.boss.scale) || 2.2)));
    }
    this.state.bossName = spec.assets.boss.name;
    this.voyage?.configure(spec);
  }

  #spawnEnemy(initial = false, idx = 0) {
    if (!this.spec || this.enemies.length >= 13) return;
    const pool = this.spec.assets.enemies;
    const arch = pool[(idx + Math.floor(Math.random() * pool.length)) % pool.length];
    const mesh = buildEnemyMesh(arch);
    let x = 0;
    let z = 0;
    if (this.spec.genre === "cyber_drift") {
      const lanes = [-8.5, -3.5, 3.5, 8.5];
      x = lanes[Math.floor(Math.random() * lanes.length)];
      z = initial ? -24 - idx * 14 : -118 - Math.random() * 25;
    } else {
      const ang = initial ? (idx / 6) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const rad = initial ? 14 + (idx % 2) * 7 : 26 + Math.random() * 6;
      x = Math.cos(ang) * rad;
      z = Math.sin(ang) * rad;
    }
    mesh.position.set(x, 0, z);
    this.entityGroup.add(mesh);
    this.enemies.push({
      mesh,
      arch,
      hp: Math.max(1, Number(arch.hp) || 2),
      speedMult: Number(arch.speed_mult) || 1.0,
      phase: Math.random() * Math.PI * 2,
    });
  }

  #spawnPickup(initial = false, idx = 0) {
    if (!this.spec || this.pickups.length >= 7) return;
    const mesh = buildCollectibleMesh(this.spec.assets.collectible);
    let x = 0;
    let z = 0;
    if (this.spec.genre === "cyber_drift") {
      const lanes = [-7.2, 0, 7.2];
      x = lanes[(idx + Math.floor(Math.random() * 3)) % 3];
      z = initial ? -18 - idx * 19 : -110 - Math.random() * 20;
    } else {
      const ang = initial ? (idx / 5) * Math.PI * 2 + 0.5 : Math.random() * Math.PI * 2;
      const rad = 8 + Math.random() * 14;
      x = Math.cos(ang) * rad;
      z = Math.sin(ang) * rad;
    }
    mesh.position.set(x, 0, z);
    this.entityGroup.add(mesh);
    this.pickups.push({ mesh, phase: Math.random() * Math.PI * 2 });
  }

  #activateBoss() {
    if (!this.boss || !this.spec) return;
    this.state.bossActive = true;
    this.state.bossHpMax = Number(this.spec.physics.boss_hp) || 44;
    this.state.bossHp = this.state.bossHpMax;
    this.bossPos.set(0, 5.2, this.spec.genre === "cyber_drift" ? -34 : -18);
    this.boss.position.copy(this.bossPos);
    this.boss.visible = true;
    this.#spawnShockwave(this.bossPos.x, 2.5, this.bossPos.z, hexInt(this.spec.assets.boss.emissive_color, 0xf43f5e), 22);
    this.state.shake = 0.5;
  }

  #fireBolt(origin, dir, colorHex, isTurret = false) {
    const geo = new THREE.SphereGeometry(isTurret ? 0.28 : 0.34, 8, 8);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    this.fxGroup.add(mesh);
    this.bullets.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(isTurret ? 56 : 64),
      life: 1.5,
    });
  }

  #spawnBurst(x, y, z, colorHex, count = 14) {
    const density = Number(this.spec?.audio?.particle_density) || 1;
    const total = Math.min(36, Math.round(count * density));
    const color = new THREE.Color(colorHex);
    for (let i = 0; i < total; i += 1) {
      if (this.particles.length > 180) break;
      this.particles.push({
        position: new THREE.Vector3(x, y, z),
        color,
        size: .28,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          3 + Math.random() * 11,
          (Math.random() - 0.5) * 18,
        ),
        life: 0.45 + Math.random() * 0.4,
        maxLife: 0.85,
      });
    }
  }

  #spawnShockwave(x, y, z, colorHex, maxRadius = 18) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.16, 8, 32),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y, z);
    this.fxGroup.add(ring);
    this.shockwaves.push({ mesh: ring, radius: 1.2, maxRadius, life: 0.55 });
  }

  treasurePickup(position) {
    this.#spawnBurst(position.x, 1.8, position.z, 0xffd03a, 18);
    this.#spawnShockwave(position.x, .6, position.z, 0xffec86, 4);
  }

  triggerSpecialAction() {
    if (!this.spec || this.state.actionCooldown > 0) return;
    if (this.voyage) {
      this.state.boostTimer = 1.8;
      this.state.actionCooldown = 3.8;
      this.callbacks.onSfx?.("boost");
      return;
    }
    this.state.actionCooldown = 1.45;
    this.state.boostTimer = 1.35;
    this.state.shake = 0.45;
    const color = hexInt(this.spec.audio.trail_color, 0x00f0ff);
    this.#spawnShockwave(this.heroPos.x, 1.2, this.heroPos.z, color, 20);
    this.#spawnBurst(this.heroPos.x, 1.5, this.heroPos.z, hexInt(this.spec.audio.spark_color, 0xfbbf24), 18);
    this.callbacks.onSfx?.("boost");

    // Area damage pulse against nearby enemies + boss!
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      if (e.mesh.position.distanceTo(this.heroPos) < 22) {
        e.hp -= 3;
        if (e.hp <= 0) {
          this.#destroyEnemyAt(i);
        }
      }
    }
    if (this.state.bossActive && this.boss) {
      this.state.bossHp -= 5;
      this.state.score += 120;
      if (this.state.bossHp <= 0) {
        this.#defeatBoss();
      }
    }
  }

  #destroyEnemyAt(index) {
    const e = this.enemies[index];
    if (!e) return;
    this.#spawnBurst(
      e.mesh.position.x,
      1.4,
      e.mesh.position.z,
      hexInt(this.spec?.audio?.explosion_color, 0xff5722),
      14,
    );
    removeMesh(this.entityGroup, e.mesh);
    this.enemies.splice(index, 1);
    this.state.combo = Math.min(12, this.state.combo + 1);
    this.state.score += (e.arch.score_value || 120) * Math.max(1, Math.min(4, Math.floor(this.state.combo / 2) + 1));
    this.state.wave = 1 + Math.floor(this.state.score / 1200);
    this.callbacks.onSfx?.("explosion");
  }

  #defeatBoss() {
    if (!this.boss) return;
    this.#spawnBurst(this.bossPos.x, 4.5, this.bossPos.z, hexInt(this.spec?.audio?.explosion_color, 0xf43f5e), 32);
    this.#spawnShockwave(this.bossPos.x, 3.0, this.bossPos.z, 0xfbbf24, 30);
    this.boss.visible = false;
    this.state.bossActive = false;
    this.state.score += 1000;
    this.state.wave += 1;
    this.state.shake = 0.85;
    this.callbacks.onSfx?.("explosion");
  }

  #stepGameplay(dt) {
    const spec = this.spec;
    if (!spec || !this.hero) return;
    const phys = spec.physics;
    const genre = spec.genre;
    const t = this.state.time;

    this.state.actionCooldown = Math.max(0, this.state.actionCooldown - dt);
    this.state.boostTimer = Math.max(0, this.state.boostTimer - dt);
    this.state.fireCooldown = Math.max(0, this.state.fireCooldown - dt);

    if (this.voyage) {
      this.voyage.step(this, dt);
      return;
    }

    // Steering input: Manual or autopilot
    let ix = 0;
    let iz = 0;
    let boosting = this.state.boostTimer > 0;

    if (!this.autopilot) {
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) ix -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) ix += 1;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) {
        if (genre === "cyber_drift") boosting = true;
        else iz -= 1;
      }
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) {
        if (genre !== "cyber_drift") iz += 1;
      }
    } else {
      // Thrilling smart AI autopilot: threads pickups, dodges close enemies, weaves smoothly
      let targetX = Math.sin(t * 0.85) * (genre === "cyber_drift" ? 6.5 : 10.0);
      let targetZ = genre === "cyber_drift" ? 4.0 : Math.cos(t * 0.65) * 9.0;

      // Seek nearest pickup
      let bestP = null;
      let bestPD = 999;
      for (const p of this.pickups) {
        if (genre === "cyber_drift" && p.mesh.position.z > this.heroPos.z + 2) continue;
        const d = p.mesh.position.distanceTo(this.heroPos);
        if (d < bestPD) {
          bestPD = d;
          bestP = p;
        }
      }
      if (bestP && bestPD < 32) {
        targetX = bestP.mesh.position.x;
        if (genre !== "cyber_drift") targetZ = bestP.mesh.position.z;
      }

      // Evasive dodge away from nearby enemies
      for (const e of this.enemies) {
        const dx = this.heroPos.x - e.mesh.position.x;
        const dz = this.heroPos.z - e.mesh.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 8.5) {
          targetX += (dx / Math.max(0.4, d)) * 9.5;
          if (genre !== "cyber_drift") targetZ += (dz / Math.max(0.4, d)) * 8.5;
        }
      }

      ix = Math.max(-1, Math.min(1, (targetX - this.heroPos.x) * 0.35));
      iz = genre === "cyber_drift" ? 0 : Math.max(-1, Math.min(1, (targetZ - this.heroPos.z) * 0.35));

      if (this.state.actionCooldown <= 0 && (this.enemies.length >= 6 || this.state.bossActive)) {
        if (Math.sin(t * 1.3) > 0.94) this.triggerSpecialAction();
      }
    }

    const pSpeed = Number(phys.player_speed) || 26;
    const boostMult = boosting ? Number(phys.boost_multiplier) || 1.65 : 1.0;
    const turnRate = Number(phys.turn_rate) || 6.0;
    const gravFloat = Math.max(0.18, 12 / Math.max(3.5, Number(phys.gravity) || 14));

    this.heroVel.x += (ix * pSpeed * boostMult * 0.65 - this.heroVel.x) * Math.min(1, dt * turnRate);
    this.heroVel.z += (iz * pSpeed * boostMult * 0.65 - this.heroVel.z) * Math.min(1, dt * turnRate);

    const bound = genre === "cyber_drift" ? 10.6 : 22.5;
    this.heroPos.x = Math.max(-bound, Math.min(bound, this.heroPos.x + this.heroVel.x * dt));
    this.heroPos.z =
      genre === "cyber_drift"
        ? 4.0
        : Math.max(-bound, Math.min(bound, this.heroPos.z + this.heroVel.z * dt));

    const bob = Math.sin(t * (4.2 / Math.sqrt(gravFloat))) * 0.24 * gravFloat;
    this.hero.position.set(this.heroPos.x, Math.max(0, bob), this.heroPos.z);

    if (genre === "cyber_drift") {
      this.hero.rotation.z = THREE.MathUtils.lerp(this.hero.rotation.z, -this.heroVel.x * 0.022, dt * 8);
      this.hero.rotation.y = THREE.MathUtils.lerp(this.hero.rotation.y, -this.heroVel.x * 0.012, dt * 8);
    } else if (Math.hypot(this.heroVel.x, this.heroVel.z) > 0.8) {
      const desiredYaw = Math.atan2(-this.heroVel.x, -this.heroVel.z);
      let deltaYaw = desiredYaw - this.hero.rotation.y;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      this.hero.rotation.y += deltaYaw * Math.min(1, dt * 8);
    }

    // Animate hero flames & spinner/turret/propeller
    if (this.hero.userData.flames) {
      const fScale = (boosting ? 1.55 : 0.95) + Math.sin(t * 28) * 0.22;
      for (const fl of this.hero.userData.flames) {
        fl.scale.set(1, fScale, 1);
      }
    }
    if (this.hero.userData.spinner) {
      if (genre === "abyssal_run") this.hero.userData.spinner.rotation.z += dt * 16;
      else this.hero.userData.spinner.rotation.y += dt * 2.2;
    }

    this.heroLight.position.set(this.heroPos.x, 3.2, this.heroPos.z);
    this.state.speedKmh = Math.round(pSpeed * boostMult * (genre === "cyber_drift" ? 9.4 : 4.2));

    // Thruster particle trail
    if (Math.random() < 0.55) {
      const trailHex = hexInt(spec.audio.trail_color, 0x00f0ff);
      if (this.particles.length < 160) {
        this.particles.push({
          color: new THREE.Color(trailHex),
          size: .18,
          position: new THREE.Vector3(
            this.heroPos.x + (Math.random() - 0.5) * 0.8,
            0.7 + Math.random() * 0.5,
            this.heroPos.z + (genre === "cyber_drift" ? 2.1 : 0.6),
          ),
          vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.6, genre === "cyber_drift" ? 18 : 2),
          life: 0.34,
          maxLife: 0.34,
        });
      }
    }

    // Scroll cyber highway texture & skyline towers
    if (genre === "cyber_drift") {
      const roadSpeed = pSpeed * boostMult * 1.38;
      if (this.groundTex) {
        this.groundTex.offset.y += roadSpeed * dt * 0.042;
      }
      for (const prop of this.scrollingProps) {
        prop.position.z += roadSpeed * dt;
        if (prop.position.z > 32) {
          prop.position.z -= 204;
        }
      }
      for (const { group, items } of this.batches) {
        items.forEach((prop, i) => {
          prop.updateMatrix();
          group.setMatrixAt(i, prop.matrix);
        });
        group.instanceMatrix.needsUpdate = true;
      }
    }

    // Auto-fire weapons at nearest target (classic arcade twin-stick / drift cannon feel)
    if (this.state.fireCooldown <= 0) {
      const nearest = this.#findNearestTarget(38);
      if (nearest) {
        this.state.fireCooldown = 1 / Math.max(1.5, Number(phys.fire_rate) || 5);
        const origin = new THREE.Vector3(this.heroPos.x, 1.35, this.heroPos.z - 0.8);
        const dir = nearest.clone().sub(origin);
        this.#fireBolt(origin, dir, hexInt(spec.assets.hero.emissive_color, 0x38bdf8), false);
        this.callbacks.onSfx?.("laser");
      }
    }

    // Citadel automated railgun turrets!
    if (genre === "citadel_defense") {
      for (const tur of this.turrets) {
        tur.cd -= dt;
        if (tur.cd <= 0 && this.enemies.length > 0) {
          const target = this.enemies[0].mesh.position;
          tur.group.lookAt(target.x, 2.2, target.z);
          tur.cd = 0.55;
          const dir = target.clone().sub(tur.pos);
          this.#fireBolt(tur.pos, dir, hexInt(spec.world.grid_color, 0x60a5fa), true);
        }
      }
    }

    // Spawn waves & collectibles
    this.state.spawnTimer += dt * (Number(phys.spawn_rate) || 1.3);
    if (this.state.spawnTimer >= 1.15) {
      this.state.spawnTimer = 0;
      this.#spawnEnemy(false);
    }
    this.state.pickupTimer += dt;
    if (this.state.pickupTimer >= 1.7) {
      this.state.pickupTimer = 0;
      this.#spawnPickup(false);
    }

    // Boss arrival trigger & animation
    if (!this.state.bossActive && this.state.score >= (Number(phys.boss_trigger_score) || 900) && this.state.wave >= 1) {
      this.#activateBoss();
    }
    if (this.state.bossActive && this.boss) {
      this.bossPos.x = Math.sin(t * 0.9) * (genre === "cyber_drift" ? 8.5 : 14);
      this.bossPos.y = (genre === "cyber_drift" ? 7.6 : 5.4) + Math.sin(t * 2.1) * 0.75;
      this.bossPos.z = genre === "cyber_drift" ? -42 : -18 + Math.cos(t * 0.65) * 6;
      this.boss.position.copy(this.bossPos);
      this.boss.rotation.y += dt * 0.8;
      if (this.boss.userData.rings) {
        this.boss.userData.rings.forEach((r, idx) => {
          r.rotation.x += dt * (1.1 + idx * 0.35);
          r.rotation.y += dt * (0.8 - idx * 0.2);
        });
      }
    }

    // Update bullets & hits
    for (let i = this.bullets.length - 1; i >= 0; i -= 1) {
      const b = this.bullets[i];
      b.mesh.position.addScaledVector(b.vel, dt);
      b.life -= dt;
      let hit = false;

      for (let j = this.enemies.length - 1; j >= 0; j -= 1) {
        if (b.mesh.position.distanceTo(this.enemies[j].mesh.position) < 2.2) {
          this.enemies[j].hp -= 1.25;
          hit = true;
          this.#spawnBurst(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, hexInt(spec.audio.spark_color, 0xfbbf24), 5);
          if (this.enemies[j].hp <= 0) {
            this.#destroyEnemyAt(j);
          }
          break;
        }
      }

      if (!hit && this.state.bossActive && this.boss && b.mesh.position.distanceTo(this.bossPos) < 4.8) {
        hit = true;
        this.state.bossHp -= 1.25;
        this.state.score += 35;
        this.#spawnBurst(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, 0xf43f5e, 6);
        if (this.state.bossHp <= 0) {
          this.#defeatBoss();
        }
      }

      if (hit || b.life <= 0) {
        removeMesh(this.fxGroup, b.mesh);
        this.bullets.splice(i, 1);
      }
    }

    // Update enemies
    const eSpeed = Number(phys.enemy_speed) || 14;
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      if (genre === "cyber_drift") {
        e.mesh.position.z += (eSpeed * e.speedMult + pSpeed * 0.55) * dt;
        e.mesh.position.x += Math.sin(t * 2 + e.phase) * dt * 1.4;
        if (e.mesh.position.z > 20) {
          removeMesh(this.entityGroup, e.mesh);
          this.enemies.splice(i, 1);
          this.state.score += 20;
          continue;
        }
      } else {
        const target = genre === "citadel_defense" ? new THREE.Vector3(0, 0, 0) : this.heroPos;
        const dir = target.clone().sub(e.mesh.position);
        dir.y = 0;
        const dist = dir.length();
        if (dist > 0.2) {
          dir.normalize();
          e.mesh.position.addScaledVector(dir, eSpeed * 0.44 * e.speedMult * dt);
          e.mesh.lookAt(target.x, e.mesh.position.y, target.z);
        }
      }
      e.mesh.position.y = Math.sin(t * 3.5 + e.phase) * 0.25;

      if (e.mesh.position.distanceTo(this.heroPos) < 2.25) {
        this.state.shield = Math.max(12, this.state.shield - 12);
        this.state.combo = 1;
        this.state.shake = 0.4;
        this.#destroyEnemyAt(i);
      }
    }

    // Update collectibles
    for (let i = this.pickups.length - 1; i >= 0; i -= 1) {
      const p = this.pickups[i];
      p.mesh.rotation.y += dt * 2.4;
      p.mesh.position.y = Math.sin(t * 3.2 + p.phase) * 0.35;
      if (genre === "cyber_drift") {
        p.mesh.position.z += pSpeed * boostMult * 1.15 * dt;
        if (p.mesh.position.z > 18) {
          removeMesh(this.entityGroup, p.mesh);
          this.pickups.splice(i, 1);
          continue;
        }
      }

      if (p.mesh.position.distanceTo(this.heroPos) < 3.1) {
        removeMesh(this.entityGroup, p.mesh);
        this.pickups.splice(i, 1);
        this.state.combo = Math.min(12, this.state.combo + 1);
        this.state.score += (spec.assets.collectible.value || 150) * this.state.combo;
        this.state.shield = Math.min(this.state.shieldMax, this.state.shield + 8);
        this.state.boostTimer = Math.max(this.state.boostTimer, 0.85);
        this.#spawnBurst(this.heroPos.x, 1.8, this.heroPos.z, hexInt(spec.assets.collectible.emissive_color, 0x00f0ff), 12);
        this.callbacks.onSfx?.("pickup");
      }
    }

    // Passive score + shield regen
    this.passivePoints = (this.passivePoints || 0) + dt * (boosting ? 38 : 18);
    this.state.score += Math.floor(this.passivePoints);
    this.passivePoints %= 1;
    this.state.shield = Math.min(this.state.shieldMax, this.state.shield + (Number(phys.shield_regen) || 2) * dt);
  }

  #findNearestTarget(maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (this.spec?.genre === "cyber_drift" && e.mesh.position.z > this.heroPos.z) continue;
      const d = e.mesh.position.distanceTo(this.heroPos);
      if (d < bestD) {
        bestD = d;
        best = e.mesh.position;
      }
    }
    if (!best && this.state.bossActive && this.boss) {
      best = this.bossPos;
    }
    return best;
  }

  #stepParticlesAndWeather(dt) {
    // A single draw covers all live trails, sparks and impact fragments.
    const batch = this.particleBatch;
    batch.count = 0;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.position.addScaledVector(p.vel, dt);
      p.vel.y -= (this.spec?.physics?.gravity ?? 12) * dt;
      const size = p.size * p.life / p.maxLife;
      batch.setMatrixAt(batch.count, this.particleMatrix.makeScale(size, size, size).setPosition(p.position));
      batch.setColorAt(batch.count, p.color);
      batch.count++;
    }
    if (batch.count) {
      batch.instanceMatrix.needsUpdate = true;
      batch.instanceColor.needsUpdate = true;
    }

    // Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 7);
      sw.mesh.scale.setScalar(sw.radius);
      sw.mesh.material.opacity = Math.max(0, sw.life * 1.6);
      if (sw.life <= 0) {
        removeMesh(this.fxGroup, sw.mesh);
        this.shockwaves.splice(i, 1);
      }
    }

    // Weather particles
    if (this.weatherPoints) {
      const arr = this.weatherPoints.geometry.attributes.position.array;
      const kind = this.weatherKind;
      for (let i = 0; i < arr.length; i += 3) {
        if (kind === "bubbles" || kind === "embers") {
          arr[i + 1] += (kind === "embers" ? 9 : 4.5) * dt;
          if (arr[i + 1] > 40) arr[i + 1] = 0.2;
        } else if (kind === "dust_storm") {
          arr[i] += 18 * dt;
          if (arr[i] > 48) arr[i] = -48;
        } else {
          arr[i + 1] -= (kind === "neon_rain" ? 36 : 7.5) * dt;
          if (arr[i + 1] < 0) arr[i + 1] = 38;
        }
      }
      this.weatherPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  #updateCamera(dt) {
    const t = this.state.time;
    this.state.shake = Math.max(0, this.state.shake - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.state.shake * 0.9;
    const sy = (Math.random() - 0.5) * this.state.shake * 0.7;

    if (this.assemblyStage === "blueprint") {
      this.camera.position.set(Math.sin(t * 0.45) * 18, 9.5, Math.cos(t * 0.45) * 18);
      this.camera.lookAt(0, 3.2, 0);
      return;
    }

    const isDrift = this.spec?.genre === "cyber_drift";
    let desiredPos;
    let lookTarget;

    if (this.cameraMode === "tactical") {
      desiredPos = new THREE.Vector3(this.heroPos.x * 0.45 + sx, 24 + sy, this.heroPos.z + 22);
      lookTarget = new THREE.Vector3(this.heroPos.x * 0.4, 1.0, this.heroPos.z - 4);
    } else if (this.voyage) {
      desiredPos = new THREE.Vector3(this.heroPos.x * .89 + 5.5 + sx, 6.7 + sy, 12);
      lookTarget = new THREE.Vector3(this.heroPos.x * .73 - 1.8, 2.65, -5);
    } else if (isDrift) {
      desiredPos = new THREE.Vector3(this.heroPos.x * 0.58 + sx, 5.6 + sy, this.heroPos.z + 11.4);
      lookTarget = new THREE.Vector3(this.heroPos.x * 0.36, 2.8, -32);
    } else {
      desiredPos = new THREE.Vector3(this.heroPos.x * 0.72 + sx, 13.5 + sy, this.heroPos.z + 17.5);
      lookTarget = new THREE.Vector3(this.heroPos.x * 0.5, 1.4, this.heroPos.z - 4.5);
    }

    this.camera.position.lerp(desiredPos, Math.min(1, dt * 6));
    this.camera.lookAt(lookTarget);

    const targetFov = this.state.boostTimer > 0 ? 70 : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }
  }

  #animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this.#animate());

    const now = performance.now();
    const dt = Math.min(this.voyage ? .25 : .05, Math.max(.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this.state.time += dt;

    // FPS counter
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.4) {
      this.state.fps = Math.min(60, Math.round(this.fpsFrames / this.fpsAccum));
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Progressive physical assembly animations!
    if (this.assemblyStage === "blueprint" && this.blueprintHolocube) {
      this.blueprintHolocube.rotation.x += dt * 0.55;
      this.blueprintHolocube.rotation.y += dt * 0.85;
    } else {
      if (this.state.worldRise < 1) {
        this.state.worldRise = Math.min(1, this.state.worldRise + dt * 2.1);
        const eased = 1 - Math.pow(1 - this.state.worldRise, 3);
        this.worldGroup.position.y = -20 * (1 - eased);
      } else {
        this.worldGroup.position.y = 0;
      }

      if (this.entityGroup.visible && this.state.assetPop < 1) {
        this.state.assetPop = Math.min(1, this.state.assetPop + dt * 2.4);
        const eased = 1 - Math.pow(1 - this.state.assetPop, 3);
        this.entityGroup.scale.setScalar(Math.max(0.01, eased));
      } else {
        this.entityGroup.scale.setScalar(1);
      }

      if (!this.pauseVoyage && (this.assemblyStage === "live" || this.assemblyStage === "verified")) {
        // Substep slow devices to keep steering and collisions consistent.
        const steps = Math.ceil(dt / .017);
        for (let step = 0; step < steps; step++) this.#stepGameplay(dt / steps);
      }
      this.#stepParticlesAndWeather(dt);
    }

    this.#updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    // Emit HUD updates at ~15Hz so DOM never causes frame jank
    this.hudTick += dt;
    if (this.hudTick >= 0.066) {
      this.hudTick = 0;
      this.callbacks.onHudUpdate?.({ ...this.state });
    }
  }

  async exportGLB(filename = "game-forge-scene.glb") {
    const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
    const exporter = new GLTFExporter();
    const buffer = await new Promise((resolve, reject) => {
      exporter.parse(
        this.exportRoot,
        (result) => resolve(result),
        (err) => reject(err),
        { binary: true },
      );
    });
    const blob = new Blob([buffer], { type: "model/gltf-binary" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("resize", this._onResize);
    window.removeEventListener("blur", this._clearInput);
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    releaseTree(this.scene);
    this.renderer.dispose();
  }
}
