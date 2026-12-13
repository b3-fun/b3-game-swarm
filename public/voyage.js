import * as THREE from "three";

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const point = (x, y, z) => new THREE.Vector3(x, y, z);

// Bake the small wooden fittings, ropes, rocks and leaves of each rigid model
// into one vertex-colored mesh. Only the billowing canvas has its own material.
class Model {
  xyz = [];
  rgb = [];

  triangle(a, b, c, color) {
    this.xyz.push(...a, ...b, ...c);
    const { r, g, b: blue } = new THREE.Color(color);
    for (let i = 0; i < 3; i++) this.rgb.push(r, g, blue);
  }

  quad(a, b, c, d, color) {
    this.triangle(a, b, c, color);
    this.triangle(a, c, d, color);
  }

  solid(geometry, position, scale, color, rotation = [0, 0, 0]) {
    geometry.scale(...scale);
    geometry.rotateX(rotation[0]).rotateY(rotation[1]).rotateZ(rotation[2]);
    geometry.translate(...position);
    const pos = geometry.getAttribute("position");
    const idx = geometry.getIndex();
    const get = (k) => point().fromBufferAttribute(pos, idx ? idx.getX(k) : k).toArray();
    for (let i = 0; i < (idx?.count ?? pos.count); i += 3) this.triangle(get(i), get(i + 1), get(i + 2), color);
    geometry.dispose();
  }

  box(x, y, z, w, h, d, color) {
    this.solid(new THREE.BoxGeometry(), [x, y, z], [w, h, d], color);
  }

  rock(x, y, z, w, h, d, color) {
    this.solid(new THREE.DodecahedronGeometry(1), [x, y, z], [w, h, d], color);
  }

  spar(a, b, radius, color) {
    const from = point(...a), to = point(...b);
    const axis = to.clone().sub(from);
    const rot = new THREE.Quaternion().setFromUnitVectors(point(0, 1, 0), axis.clone().normalize());
    const geometry = new THREE.CylinderGeometry(radius, radius, axis.length(), 5).applyQuaternion(rot);
    this.solid(geometry, from.lerp(to, .5).toArray(), [1, 1, 1], color);
  }

  mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.xyz, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.rgb, 3));
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: .84,
    }));
  }
}

function sailTexture(color) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 384;
  const pen = canvas.getContext("2d");
  pen.fillStyle = color;
  pen.fillRect(0, 0, 512, 384);
  const light = new THREE.Color(color).getHSL({}).l > .4;
  pen.fillStyle = light ? "#212234" : "#fff1c8";
  for (let i = 0; i < 9; i++) {
    pen.globalAlpha = .18;
    pen.fillRect(i * 64, 0, 3, 384);
  }
  pen.globalAlpha = 1;
  pen.fillRect(0, 10, 512, 9);
  pen.fillRect(0, 359, 512, 9);
  const ellipse = (x, y, w, h) => {
    pen.beginPath();
    pen.ellipse(x, y, w, h, 0, 0, TAU);
    pen.fill();
  };
  pen.save();
  pen.translate(256, 190);
  for (const angle of [-.62, .62]) {
    pen.save();
    pen.rotate(angle);
    pen.fillRect(-171, -8, 342, 16);
    for (const side of [-1, 1]) {
      ellipse(side * 170, -10, 13, 13);
      ellipse(side * 170, 10, 13, 13);
    }
    pen.restore();
  }
  ellipse(0, -20, 86, 76);
  for (let i = -2; i <= 2; i++) pen.fillRect(i * 20 - 8, 30, 16, 47);
  pen.fillStyle = color;
  ellipse(-37, -16, 23, 19);
  ellipse(37, -16, 23, 19);
  ellipse(0, 12, 9, 12);
  pen.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function ship(hero, rival = false) {
  const frame = new Model();
  const hull = rival ? "#4e2331" : hero.body_color;
  const canvas = rival ? "#a12637" : hero.accent_color;
  const timber = "#402432", brass = "#f7ae46", deck = "#cc8950";
  const sections = [[-3.4, .02, .55], [-2.1, 1.08, .18], [-.45, 1.37, 0], [1.55, 1.34, .15], [2.65, 1.01, .52]];
  const strip = (i, side, height) => {
    const [z, half, rise] = sections[i];
    return [half * side * (.68 + height * .23), height - .38 + rise, z];
  };
  for (let i = 0; i < sections.length - 1; i++) {
    for (const side of [-1, 1]) {
      for (const [lo, hi, color] of [[0, .7, timber], [.7, 1.3, hull], [1.3, 1.4, brass], [1.4, 1.61, timber]]) {
        frame.quad(strip(i, side, lo), strip(i + 1, side, lo), strip(i + 1, side, hi), strip(i, side, hi), color);
      }
    }
    frame.quad(strip(i, -1, 1.4), strip(i, 1, 1.4), strip(i + 1, 1, 1.4), strip(i + 1, -1, 1.4), deck);
  }
  frame.quad(strip(4, -1, 0), strip(4, 1, 0), strip(4, 1, 1.61), strip(4, -1, 1.61), hull);
  for (let i = -2; i <= 2; i++) frame.box(.34 * i, 1.06, 2.66, .24, .28, .06, brass);
  frame.box(0, 1.64, 2.17, 2.2, .13, 1.12, deck);
  frame.box(0, 1.86, 2.67, 2.25, .09, .1, timber);
  for (const x of [-1, 0, 1]) frame.box(x, 1.76, 2.66, .07, .36, .07, timber);
  frame.spar([0, 1.36, -2.42], [0, 2.17, -4.3], .08, timber);
  frame.spar([0, 2.17, -4.3], [0, 5.3, -1.45], .022, timber);
  for (const [z, h, width] of [[-1.45, 5.6, 1.55], [.45, 7.1, 2.19]]) {
    frame.spar([0, .7, z], [0, h, z], .092, timber);
    frame.spar([-width, h - .7, z], [width, h - .7, z], .076, timber);
    for (const x of [-1, 1]) frame.spar([0, h - .4, z], [x * 1.2, 1.1, z + .98], .018, timber);
    frame.triangle([0, h + .1, z], [0, h - .5, z], [1.55, h - .25, z + .73], rival ? "#f4bf3a" : "#d83038");
    frame.rock(0, h + .1, z, .12, .12, .12, brass);
    if (z < 0) frame.quad([-1.5, h - .77, z], [-1.18, 2.1, z], [1.18, 2.1, z], [1.5, h - .77, z], canvas);
  }
  const boat = frame.mesh();
  const sail = new THREE.PlaneGeometry(4.1, 3.47, 12, 10);
  const positions = sail.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i);
    positions.setXYZ(i, x * (.92 + y * .05), y - .16 * (x / 2) ** 2, .57 * Math.cos(y * .9) + x * .14);
  }
  sail.computeVertexNormals();
  const main = new THREE.Mesh(sail, new THREE.MeshStandardMaterial({
    map: sailTexture(canvas), side: THREE.DoubleSide, roughness: 1, emissive: 0x191512,
  }));
  main.position.set(0, 4.65, .55);
  boat.add(main);
  return boat;
}

function island(seed) {
  const group = new Model();
  group.rock(0, -.3, 0, 11, 2.7, 8.5, "#f9d68f");
  group.rock(-1, 1.05, -.5, 8.5, 2.1, 6.5, "#77b657");
  for (let i = 0; i < 5; i++) {
    const h = 4 + (i * 3 + seed) % 9;
    const x = i * 2.5 - 6;
    group.rock(x, 2, -3, 3, h, 3, "#806353");
    group.rock(x, h * .79 + 2, -3, 2.65, h * .22, 2.6, "#499365");
  }
  for (const x of [-5, 1, 4]) {
    const y = 7 + Math.cos(x * seed);
    group.spar([x, .2, 4], [x + 1.6, y, 4], .31, "#7e3e22");
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      const dx = Math.cos(a), dz = Math.sin(a);
      const leaf = (d, h, side) => [x + 1.6 + d * dx - dz * side, y + h, 4 + d * dz + dx * side];
      group.quad(leaf(0, 0, 0), leaf(1.8, .9, -.8), leaf(4, -.6, 0), leaf(2, 1.1, .76),
        i % 2 ? "#149353" : "#79bf31");
    }
  }
  return group.mesh();
}

// Bake the whole pickup into one mesh shared by every target in the lane.
function pickup(shape) {
  const model = new Model();
  if (shape === "coin") {
    // Upright doubloon with a raised rim and a compass stamp on both faces.
    const disc = (r, depth, color) => model.solid(new THREE.CylinderGeometry(r, r, depth, 20),
      [0, 1, 0], [1, 1, 1], color, [Math.PI / 2, 0, 0]);
    disc(1.04, .26, "#ff9809");
    disc(.96, .28, "#fff396");
    disc(.80, .31, "#ffc11c");
    for (const sign of [-1, 1]) {
      const z = sign * .16;
      for (const [x, y] of [[.5, 0], [-.5, 0], [0, .72], [0, -.72]]) {
        model.triangle([x, 1+y, z], [-y*.34, 1+x*.34, z], [0, 1, z], "#fff8a6");
        model.triangle([x, 1+y, z], [y*.34, 1-x*.34, z], [0, 1, z], "#ac5107");
      }
    }
  } else {
    // The lid, brass straps and lock distinguish a chest from a coin at range.
    model.box(0, .15, 0, 2.1, 1.22, 1.3, "#a34517");
    model.box(0, .83, 0, 2.08, .33, 1.04, "#c86224");
    model.box(0, .37, 0, 2.21, .18, 1.4, "#ffca24");
    for (const x of [-.78, .78]) model.box(x, .27, 0, .22, 1.51, 1.39, "#ffda34");
    model.box(0, .34, .73, .46, .56, .15, "#ffe05b");
    model.box(0, .32, .82, .12, .23, .04, "#633215");
  }
  const mesh = model.mesh();
  mesh.name = shape === "coin" ? "Gold coin" : "Gold chest";
  mesh.material.emissive.set(shape === "coin" ? "#854200" : "#4c2500");
  return mesh;
}

function kraken() {
  const model = new Model();
  model.rock(0, 2.8, 0, 3.6, 4.4, 3.6, "#aa3457");
  for (const x of [-1, 1]) {
    model.rock(1.5 * x, 3.9, 2.8, .86, .84, .82, "#ffe887");
    model.rock(1.5 * x, 3.9, 3.45, .35, .6, .3, "#20203b");
    for (let i = 0; i < 3; i++) {
      const base = (i + 3) * x, z = 3 - i * 4;
      model.spar([base, 0, z], [2 * base, 3, z + 1], .78, "#902446");
      model.spar([2 * base, 3, z + 1], [1.75 * base, 7.8 - i, z + 2], .59, "#d15570");
    }
  }
  return model.mesh();
}

function ocean(world, tide) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(220, 190, 115, 98).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: world.ground_primary, flatShading: true, roughness: .28 }));
  mesh.position.z = -61;
  // Displace the surface in the vertex stage. Keep a native material for GLB export.
  mesh.material.onBeforeCompile = (shader) => {
    shader.uniforms.travel = tide.travel;
    shader.uniforms.swell = tide.swell;
    shader.vertexShader = "uniform float travel, swell;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      vec3 transformed = position;
      float z = position.z - travel;
      transformed.y = swell * (sin(z*.65 + position.x*.19)*.21 + cos(z*.32 - position.x*.8)*.14);
    `);
  };
  return mesh;
}

export class Voyage {
  constructor(root, spec) {
    this.tide = { travel: { value: 0 }, swell: { value: spec.voyage.swell } };
    this.surface = ocean(spec.world, this.tide);
    root.add(this.surface);
    this.islands = [];
    for (let i = 0; i < 10; i++) {
      const m = island(i + 1);
      const s = .75 + (i % 4) * .21;
      m.position.set((i % 2 ? -1 : 1) * (23 + (i % 3) * 4.6), 0, 14 - 15 * i);
      m.scale.setScalar(s);
      m.rotation.y = i * .83;
      this.islands.push(m);
      root.add(m);
    }
    this.reefs = Array.from({ length: 6 }, (_, i) => {
      const reef = this.islands[i].clone();
      reef.scale.setScalar(.35);
      root.add(reef);
      return reef;
    });
    const clouds = new Model();
    for (let i = 0; i < 15; i++) {
      const x = 110 * Math.sin(i * 4), z = -80 - i * 3, y = 14 + (i % 4) * 7;
      for (let j = 0; j < 5; j++) {
        clouds.rock(x + j * 6, y + j % 2, z, 7, 3 + j % 4, 6, "#f5f6ee");
      }
    }
    root.add(clouds.mesh());
    const surf = new Model();
    for (let i = 0; i < 320; i++) {
      const x = 31 * Math.sin(i * 32.51), z = 37 * Math.cos(i * 1.31);
      surf.triangle([x, .31, z], [x + 1.9, .31, z], [x + .8, .32, z + .34], "#baf9f8");
    }
    this.foam = surf.mesh();
    root.add(this.foam);
  }

  start(engine, spec) {
    this.caught = 0;
    this.progress = 0;
    this.speed = 0;
    this.injury = 0;
    this.hero = ship(spec.assets.hero);
    const water = new Model();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 30; i++) {
        const z = .5 + i * .27;
        const x = side * (1.22 + z * .3 + Math.cos(i * 5) * .21);
        water.triangle([x, .28, z], [x + side * .43, .29, z], [x + side * .19, .27, z + 1.22], "#dfefea");
      }
    }
    this.wake = water.mesh();
    this.monster = kraken();
    engine.hero = this.hero;
    engine.boss = this.monster;
    engine.entityGroup.add(this.hero, this.wake, this.monster);
    this.pickups = [];
    this.rivals = [];
    const gold = pickup(spec.assets.collectible.shape), rival = ship(spec.assets.hero, true);
    for (let i = 0; i < 8; i++) {
      const target = gold.clone();
      const enemy = rival.clone();
      engine.entityGroup.add(target, enemy);
      this.pickups.push(target);
      this.rivals.push(enemy);
    }
    this.configure(spec);
    this.resetRound(engine, spec);
  }

  resetRound(engine, spec) {
    this.caught = this.speed = this.progress = this.injury = 0;
    this.elapsed = 0;
    this.resetCourse(spec);
    this.monster.visible = false;
    Object.assign(engine.state, { bossActive: false, bossName: spec.assets.boss.name, score: 0, combo: 1, wave: 1, shield: 100,
      shieldMax: 100, boostTimer: 0, actionCooldown: 0, treasure: 0,
      treasureGoal: spec.voyage.treasure_goal ?? 8, remaining: spec.voyage.time_limit_s || null,
      outcome: null, direction: 0, shake: 0 });
    engine.heroVel.set(0, 0, 0);
    engine.heroPos.set(0, 0, 0);
  }

  resetCourse(spec) {
    this.pickups.forEach((m, i) => m.position.set(Math.sin(i * 1.76) * 6.5, .9, -12 - i * spec.voyage.treasure_spacing));
    this.rivals.forEach((m, i) => m.position.set((i % 2 ? -1 : 1) * 7, 0, -21 - i * 15));
  }

  configure(spec) {
    this.tide.swell.value = spec.voyage.swell;
    const count = spec.voyage.islands ?? 3;
    this.reefs.forEach((reef, i) => {
      reef.visible = i < count;
      reef.position.set(i % 2 ? -10 : 10, 0, -34 - i * (144 / count));
    });
    this.surface.material.color.set(spec.world.ground_primary);
    this.hero.scale.setScalar(spec.assets.hero.scale);
    this.monster.scale.setScalar(spec.assets.boss.scale / 2.2);
    this.rivals.forEach((boat, index) => {
      boat.visible = index < spec.voyage.rivals;
      boat.scale.setScalar(.68);
    });
  }

  patch(engine, spec, previous, release) {
    if (spec.assets.hero.accent_color !== previous.assets.hero.accent_color ||
        spec.assets.hero.body_color !== previous.assets.hero.body_color) {
      engine.entityGroup.remove(this.hero);
      release(this.hero);
      this.hero = ship(spec.assets.hero);
      engine.hero = this.hero;
      engine.entityGroup.add(this.hero);
    }
    if (spec.assets.collectible.shape !== previous.assets.collectible.shape) {
      // Keep in-flight positions and progress. Clones share one geometry
      // and material, so release the previous pair exactly once.
      const { geometry, material, name } = pickup(spec.assets.collectible.shape);
      release(this.pickups[0]);
      for (const target of this.pickups) Object.assign(target, { geometry, material, name });
    }
    if (spec.voyage.treasure_spacing !== previous.voyage.treasure_spacing) {
      for (const target of this.pickups) target.position.z *= spec.voyage.treasure_spacing / previous.voyage.treasure_spacing;
    }
    const moved = spec.voyage.islands !== previous.voyage.islands;
    const locations = moved ? null : this.reefs.map(m => m.position.z);
    this.configure(spec);
    locations?.forEach((z, i) => { this.reefs[i].position.z = z; });
    engine.state.treasureGoal = spec.voyage.treasure_goal ?? 8;
    if (spec.voyage.time_limit_s !== previous.voyage.time_limit_s || engine.state.outcome) {
      this.elapsed = 0;
      engine.state.remaining = spec.voyage.time_limit_s || null;
      if (engine.state.outcome) this.resetRound(engine, spec);
    }
  }

  step(g, dt) {
    const { spec, state, heroPos, heroVel, keys } = g;
    const { voyage, physics } = spec;
    if (state.outcome) return;
    const timed = Boolean(voyage.time_limit_s);
    const preview = timed && g.autopilot;
    if (timed && !preview) {
      this.elapsed += dt;
      state.remaining = Math.max(0, voyage.time_limit_s - this.elapsed);
      if (state.remaining < 1e-8) {
        state.remaining = 0;
        state.outcome = "Time’s up";
        state.speedKmh = 0;
        return;
      }
    }
    const time = state.time;
    let throttle = 1;
    let rudder = 0;
    if (g.autopilot) {
      let next = null;
      for (const target of this.pickups) {
        if (target.position.z < 0 && (!next || target.position.z > next.position.z)) next = target;
      }
      if (next) rudder = clamp((next.position.x - heroPos.x) * .23, -1, 1);
    } else {
      rudder = Number(keys.has("ArrowRight") || keys.has("KeyD")) - Number(keys.has("ArrowLeft") || keys.has("KeyA"));
      throttle = keys.has("ArrowUp") || keys.has("KeyW") ? 1.32 : keys.has("ArrowDown") || keys.has("KeyS") ? .42 : 1;
    }
    const wind = state.boostTimer > 0;
    const targetSpeed = physics.player_speed * throttle * (wind ? physics.boost_multiplier : 1);
    this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, 2.8, dt);
    const distance = this.speed * dt;
    this.progress += distance;
    this.injury = Math.max(0, this.injury - dt);
    heroVel.x = THREE.MathUtils.damp(heroVel.x, rudder * (9 + .26 * this.speed), physics.turn_rate, dt);
    heroPos.x = clamp(heroPos.x + dt * heroVel.x, -12.5, 12.5);
    const swell = voyage.swell * (9.8 / Math.max(6, physics.gravity)) ** .5;
    const bob = Math.sin(this.progress * .31) * swell * .12;
    this.hero.position.set(heroPos.x, bob, 0);
    this.hero.rotation.set(Math.cos(time * 3) * swell * .025, -heroVel.x * .023 + .1, Math.sin(time * 2.6) * swell * .045 - heroVel.x * .009);
    this.wake.position.set(heroPos.x, .03 + bob, 0);
    this.wake.rotation.y = this.hero.rotation.y;
    this.wake.scale.z = clamp(this.speed / 14, .4, 1.65);
    this.tide.travel.value = this.progress * .65;
    this.foam.position.z = this.progress % 26 - 18;
    for (const island of this.islands) {
      island.position.z += distance * .68;
      if (island.position.z > 28) island.position.z -= 150;
    }
    for (const [i, target] of this.pickups.entries()) {
      target.position.y = .84 + .22 * Math.sin(time * 3 + i);
      target.position.z += distance;
      target.rotation.y = Math.sin(i + time) * .5;
      const collected = Math.abs(target.position.z) < 2.7 && Math.abs(heroPos.x - target.position.x) < 2.3;
      if (collected && !preview) {
        this.caught += 1;
        state.score += state.combo * spec.assets.collectible.value;
        state.combo = Math.min(8, state.combo + 1);
        state.shield = Math.min(100, state.shield + 7);
        state.treasure = this.caught;
        g.treasurePickup(target.position);
        g.callbacks.onSfx?.("pickup");
      }
      if (collected || target.position.z > 7) {
        if (!collected) state.combo = 1;
        target.position.z -= voyage.treasure_spacing * this.pickups.length;
        target.position.x = 6.5 * Math.sin(i * 1.8 + state.wave * 2.9 + this.caught);
      }
    }
    let nearest;
    for (const target of this.pickups) {
      if (target.position.z < 0 && (!nearest || target.position.z > nearest.position.z)) nearest = target;
    }
    const dx = nearest ? nearest.position.x - heroPos.x : 0;
    state.direction = Math.abs(dx) < 2 ? 0 : Math.sign(dx);
    const hurt = () => {
      if (preview || wind || this.injury > 0) return;
      this.injury = 1.1;
      state.shake = .52;
      state.shield -= 20;
      state.combo = 1;
      g.callbacks.onSfx?.("explosion");
      if (state.shield <= 0) {
        state.shield = 100;
        state.score = Math.max(0, state.score - 500);
        this.caught = 0;
        state.treasure = 0;
      }
    };
    for (const reef of this.reefs) {
      if (!reef.visible) continue;
      reef.position.z += distance;
      if (reef.position.z > 15) reef.position.z -= 144;
      const dx = heroPos.x - reef.position.x;
      if (dx * dx + reef.position.z ** 2 < 4.4 ** 2) {
        hurt();
        this.speed *= .55;
        const away = -Math.sign(reef.position.x);
        heroPos.x = reef.position.x + away * 4.5;
        heroVel.x = away * 5;
      }
    }
    for (const [i, rival] of this.rivals.entries()) {
      if (!rival.visible) continue;
      rival.position.z += distance + physics.enemy_speed * dt * .53;
      rival.position.x = Math.sin(time * .52 + i * 8 + 1) * 10;
      rival.position.y = bob;
      rival.rotation.y = Math.PI + Math.cos(time * .52 + i * 8 + 1) * .44;
      if (Math.abs(rival.position.z) < 3.3 && Math.abs(heroPos.x - rival.position.x) < 2.52) hurt();
      if (rival.position.z > 7) rival.position.z -= Math.max(75, voyage.rivals * 17);
    }
    if (this.caught >= state.treasureGoal) {
      if (timed) {
        state.outcome = "Treasure secured";
        state.speedKmh = 0;
        return;
      }
      state.wave += 1;
      state.score += 1000;
      state.shield = 100;
      state.treasure = this.caught = 0;
    }
    this.monster.visible = voyage.kraken !== false && (voyage.rivals > 0 || voyage.kraken === true) && (this.caught >= 5 || physics.boss_trigger_score <= 220);
    if (this.monster.visible) {
      const approach = (this.progress * .44) % 56;
      this.monster.position.set(12 * Math.sin(time * .58), bob, approach - 54);
      this.monster.rotation.y = Math.cos(time * .58) * .4;
      if (this.monster.position.z > -4 && Math.abs(heroPos.x - this.monster.position.x) < 4) hurt();
    }
    state.speedKmh = Math.round(this.speed * 3.6);
  }
}
