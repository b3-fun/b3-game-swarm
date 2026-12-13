import { preferStudio } from "./routing.js";
import { mountGame, standaloneGame } from "./runner.js";

B3UI.mount();

const $ = id => document.getElementById(id);
const create = (tag, label, className = "") => {
  const node = document.createElement(tag);
  node.textContent = label;
  node.className = className;
  return node;
};
const prompts = {
  race: "Make a two-player space ship race. Both of us on one screen.",
  orbit: "Build a space golf game. Bend the ball around a planet to reach the flag.",
  pairs: "Make a memory game with six pairs of illustrated flower cards.",
  sea: "Sail a pirate ship through tropical islands. Dodge rival ships and collect floating treasure chests.",
};
const storageKey = "forge.games.v1";
let busy = false, offline = false, player, current, studio, thread = null;

function history() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(data) ? data.slice(0, 8) : [];
  } catch { return []; }
}
function remember() {
  const entries = [thread, ...history().filter(t => t.id !== thread.id)].slice(0, 8);
  try { localStorage.setItem(storageKey, JSON.stringify(entries)); }
  catch {
    // Keep playable code and run IDs even when the browser is short on space.
    try { localStorage.setItem(storageKey,JSON.stringify(entries,(key,val)=>key==="preview" ? undefined : val)); }
    catch { $("note").textContent = "Browser storage unavailable. Save your game before leaving."; }
  }
}
function updateForm() {
  $("send").disabled = busy || !$("idea").value.trim();
  $("engine").disabled = busy || !!current;
  $("compare").disabled = busy;
  $("save").disabled = busy && !!current?.three;
  $("idea").rows = current ? 1 : 3;
  $("composer").classList.toggle("remixing", !!current);
  document.querySelectorAll("#crew button").forEach(b => b.disabled = busy);
  for (const id of ["home","recent","fresh"]) $(id).disabled = busy;
  document.querySelectorAll(".version").forEach(b => b.disabled = busy);
  $("idea").placeholder = current ? "Remix V" + current.version + " — what would you change?" : "Describe a game, its rules and how it should look…";
  $("idea").maxLength = current?.three ? 300 : $("engine").value === "swarm" ? 420 : 1600;
  $("note").textContent = current?.three && !current.id
    ? (offline ? "Edits simulate a new 3D build." : "Your first edit starts a 40-agent build.")
    : $("engine").value === "swarm"
    ? current ? "Edit colors, speed, difficulty or weather." : "Pirate ship, drift race, Mars rover, fortress or submarine."
    : offline ? current ? "Offline preview · Local edits only." : "Offline preview · Try an example or a local space race." : "";
}
let activity;
function activityPanel(open) {
  $("activity-panel").hidden = !open;
  $("activity-toggle").setAttribute("aria-expanded",String(open));
  if (open && activity && !busy) { activity.show(); $("activity-panel").scrollIntoView({block:"nearest"}); }
}
$("activity-toggle").onclick = () => activityPanel($("activity-panel").hidden);
function beginActivity(three,sample) {
  $("forge-activity").hidden = !!sample;
  $("timeline").scrollTop = 0;
  $("draft-count").hidden = true;
  $("activity-toggle").hidden = !!sample;
  activity = sample ? null : window.B3Activity.start({
    title:three ? (current?.id?"3D edit":"3D build") : (current?"Canvas revision":"Canvas build"),
    mode:offline?"demo":"live",target:$("forge-activity"),
  });
  if (activity) activity.log("Workspace",current?"Loaded the previous version":"Received your brief");
  activityPanel(true);
}
function progress(label = "") {
  busy = !!label;
  $("progress").textContent = label;
  $("progress").hidden = !label;
  $("building").hidden = !label;
  if (!label) activityPanel(false);
  else if (!activity) activityPanel(true);
  $("suggestions").hidden = busy || !current;
  updateForm();
}
function say(text, className = "") {
  const el = create("div", text, B3UI.cn("turn", className));
  $("messages").append(el);
  if (className === "error") el.scrollIntoView({block:"nearest"});
  $("messages").scrollTop = $("messages").scrollHeight;
  return el;
}
function activate() {
  document.body.classList.add("active");
  $("timeline").hidden = $("work").hidden = false;
  thread ??= { id: crypto.randomUUID(), versions: [] };
}
function fresh() {
  if (busy) return;
  player?.stop();
  player = current = studio = thread = activity = null;
  $("activity-toggle").hidden = true;
  $("forge-activity").hidden = true;
  $("mount").replaceChildren();
  $("stage").classList.remove("three");
  document.body.classList.remove("active");
  $("timeline").hidden = $("versions").hidden = $("work").hidden = true;
  $("history").replaceChildren();
  $("details").replaceChildren();
  $("crew").replaceChildren();
  $("compare").hidden = true;
  $("playing").textContent = "";
  $("messages").replaceChildren();
  $("hint").textContent = $("idea").value = "";
  $("game-title").textContent = "New game";
  $("engine").value = "auto";
  for (const id of ["source","restart","save"]) $(id).hidden = true;
  progress();
  $("idea").focus();
}
function fail(message, retry, sample) {
  progress();
  const turn = say(message, "error");
  if (retry) {
    const again = create("button",sample ? "Reopen example" : "Retry build","b3-btn b3-btn-raised");
    const failedVersion = current;
    again.onclick = () => {
      if (busy || current !== failedVersion) return;
      if (sample) return submit(retry, sample);
      if (!$("idea").value.trim()) $("idea").value = retry;
      $("composer").requestSubmit();
    };
    turn.append(document.createElement("br"),again);
  }
  if (!current) {
    $("game-title").textContent = "Try again";
    $("hint").textContent = "";
    if(activity) activityPanel(true);
    $("suggestions").hidden = false;
    $("suggestions").replaceChildren();
    suggestions(["Try a sample"], fresh);
  }
  if (retry && !sample && !$("idea").value) $("idea").value = retry;
  updateForm();
}
function suggestions(options, action) {
  for (const label of options) {
    const button = create("button", label);
    button.onclick = () => action(label);
    $("suggestions").append(button);
  }
}

function record(v) {
  v.version = (thread.versions.at(-1)?.version || 0) + 1;
  v.parent = current?.version;
  thread.versions = [...thread.versions,v].slice(-8);
  thread.title = v.title;
  show(v);
}

function thumbnail(v) {
  const slot = create("span","","thumb");
  if (/^data:image\/jpeg;base64,/.test(v.preview)) {
    const image = create("img","");
    image.alt = "";
    image.src = v.preview;
    slot.append(image);
  } else slot.textContent = "V" + v.version;
  return slot;
}
function capture(v, data) {
  if (!data || current !== v || v.preview) return;
  v.preview = data;
  const slot = $("history").querySelector(".version[aria-current] .thumb");
  slot?.replaceWith(thumbnail(v));
  remember();
}
function renderHistory(v) {
  $("versions").hidden = false;
  $("compare").hidden = thread.versions.length < 2;
  $("history").replaceChildren();
  for (const item of [...thread.versions].reverse()) {
    const selected = item === v;
    const button = create("button", "", B3UI.cn("version",selected && "selected"));
    button.dataset.version = item.version;
    button.setAttribute("aria-label","Play version " + item.version + ". " + item.prompt);
    button.title = item.prompt;
    if (selected) button.setAttribute("aria-current","true");
    const title = item.sample ? "Original example" : item.parent ? "From V" + item.parent : "Original brief";
    const copy = create("span","","version-copy");
    copy.append(create("strong","V" + item.version),create("small",title),create("span",item.prompt));
    button.append(thumbnail(item),copy);
    button.onclick = () => { if (!busy && !selected) void restore(item); };
    $("history").append(button);
  }
  const selection = $("history").querySelector("[aria-current]");
  if (selection) {
    const box = $("history").getBoundingClientRect();
    const row = selection.getBoundingClientRect();
    $("history").scrollBy(row.left-box.left-2,row.top-box.top-2);
  }
  const details = $("details");
  const mode = v.sample ? "Example" : v.mode === "demo" ? "Demo" : v.mode === "live" ? "Live" : "";
  details.replaceChildren(create("h2", [v.three ? "3D" : "Canvas",mode].filter(Boolean).join(" · ")),
    create("p",v.prompt));
  if (v.message) details.append(create("p",v.message,"muted"));
  for (const s of v.steps || []) {
    if (s.role === "Local example") continue;
    const row = create("p","","step");
    row.append(create("b",s.role),document.createTextNode(s.summary));
    details.append(row);
  }
  const crew = $("crew");
  crew.replaceChildren();
  const report = v.three && studio.studio.report();
  if (!report) return;
  const { mode:runMode,teams,passed,tested,released,spawned } = report;
  const count = teams.reduce((total,t) => total + t.agents.length,0);
  crew.append(create("h2", (runMode === "demo" ? "Simulated crew" : "Studio crew") + " · " + count));
  const metrics = [tested && passed+"/"+tested+" crash-free tests",runMode==="live" && spawned && released+"/"+spawned+" VMs released"];
  crew.append(create("p",metrics.filter(Boolean).join(" · "),"muted"));
  for (const t of teams) {
    const row = create("button","","team");
    const icon = document.createElementNS("http://www.w3.org/2000/svg","svg");
    const path = document.createElementNS(icon.namespaceURI,"path");
    icon.setAttribute("viewBox","0 0 24 24");
    path.setAttribute("d",t.shape);
    icon.append(path);
    row.append(icon,create("span",t.name),create("small",t.agents.length+"  ›"));
    row.setAttribute("aria-haspopup","dialog");
    row.onclick = () => {
      $("work").scrollIntoView({block:"nearest"});
      studio.studio.inspect(t.agents[0].index);
    };
    crew.append(row);
  }
  const proof = create("button","Run details and exports","btn proof");
  proof.onclick = () => {
    $("work").scrollIntoView({block:"nearest"});
    studio.studio.proof();
  };
  crew.append(proof);
}
async function restore(v) {
  if (busy) return;
  $("messages").replaceChildren();
  $("activity-toggle").hidden = true;
  activity = null;
  if (v.three) {
    progress("Opening V" + v.version + "…");
    try {
      const api = await openStudio();
      await api.load(v.id);
    } catch {
      renderHistoryUnavailable();
      fail("That 3D build is unavailable. Try another saved version.");
      // Even if the latest build has expired, the earlier ones can still load.
      $("versions").hidden = false;
      return;
    }
  }
  show(v);
}
function renderHistoryUnavailable() {
  if (current || !$("versions").hidden) return;
  $("versions").hidden = false;
  for (const item of thread.versions) {
    const b = create("button","Open V" + item.version,"btn version");
    b.onclick = () => restore(item);
    $("history").append(b);
  }
}
$("compare").onclick = () => {
  const list = modal("Compare versions");
  const other = thread.versions.find(item => item.version === current.parent)
    || thread.versions.findLast(item => item !== current);
  const grid = create("div","","compare-grid");
  const render = partner => {
    grid.replaceChildren();
    for (const item of [partner,current]) {
      const card = create("div","","compare-card");
      const button = create("button",item === current ? "Keep playing" : "Play V" + item.version,"b3-btn b3-btn-raised");
      button.onclick = () => { $("modal").close(); if (item !== current) void restore(item); };
      card.append(thumbnail(item),create("h2","V"+item.version+(item === current ? " · Playing" : "")),
        create("p",item.prompt),create("p",item.message,"muted"),button);
      grid.append(card);
    }
  };
  if (thread.versions.length > 2) {
    const nav = create("div","","switcher");
    nav.append(create("span","Compare V"+current.version+" with"));
    for (const item of thread.versions.filter(t => t !== current)) {
      const b = create("button","V"+item.version,"btn");
      b.setAttribute("aria-pressed",String(item===other));
      b.onclick = () => {
        for (const el of nav.querySelectorAll("button")) el.setAttribute("aria-pressed",String(el===b));
        render(item);
      };
      nav.append(b);
    }
    list.append(nav);
  }
  list.append(grid);
  render(other);
};
function show(v) {
  current = v;
  thread.selected = v.version;
  $("messages").replaceChildren();
  $("playing").textContent = "V" + v.version;
  renderHistory(v);
  $("timeline").scrollTop = 0;
  if (document.activeElement !== $("idea")) window.scrollTo(0,0);
  $("engine").value = v.three ? "swarm" : "canvas";
  $("game-title").textContent = v.title;
  $("hint").textContent = v.controls || "";
  $("save").hidden = false;
  for (const id of ["source","restart"]) $(id).hidden = !!v.three;
  $("suggestions").replaceChildren();
  const edits = v.three ? studio.studio.suggestions() :
    v.remix || (v.probe === "race" ? [v.players===2 ? "Solo vs CPU" : "Local two player", "Make it faster", "Sunset sky", "Two laps"] :
    ["Make it harder","Use a blue palette"]);
  suggestions(edits.filter(label => label !== v.prompt), label => {
    const input = $("idea");
    const next = [input.value.trim(), label].filter(Boolean).join(". ");
    if (next.length <= input.maxLength) input.value = next;
    else { $("note").textContent = "Shorten the prompt to add this change."; return; }
    input.focus();
    updateForm();
  });
  progress();
  remember();
  $("suggestions").scrollLeft = 0;
  if (v.three) {
    if (!v.preview) setTimeout(() => {
      if (current !== v) return;
      try { capture(v,studio.studio.preview()); } catch { /* Replay still works without a thumbnail. */ }
    }, 350);
    return;
  }
  player?.stop();
  $("stage").classList.remove("three");
  player = mountGame($("mount"), v.code, {
    onPreview: v.preview ? undefined : data => capture(v,data),
    onError: message => {
      if (current !== v) return;
      $("hint").textContent = "This version couldn’t run. Try an edit or open an earlier version.";
      say("Player stopped. " + message, "error");
      if (!$("idea").value) $("idea").value = "Fix this runtime error and keep the rules: " + message;
      updateForm();
    },
  });
}
async function fetchGame(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(145000) });
  if (res.headers.get("content-type")?.includes("application/x-ndjson") && res.body) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    try {
      while (true) {
        const data = await reader.read();
        if (data.done) break;
        pending += data.value;
        const records = pending.split("\n");
        pending = records.pop();
        for (const line of records) {
          if (!line) continue;
          const item = JSON.parse(line);
          if (item.type === "result") {
            if (item.status >= 400) throw new Error(item.data.detail || "No draft was returned.");
            return item.data;
          }
          if (item.type !== "activity") continue;
          if (item.characters) {
            $("draft-count").hidden = false;
            $("draft-count").textContent = item.lines + " lines · " + (item.characters/1000).toFixed(1)+"k chars";
            if (item.message === "Receiving code") continue;
          } else if (item.tool === "Inference") $("draft-count").hidden = true;
          activity.log(item.tool,item.message,{detail:item.detail,tone:item.tone});
          if (!item.tone || item.tone==="info") progress(item.message+"…");
        }
      }
    } finally { await reader.cancel().catch(()=>{}); }
    throw new Error("The connection closed before the game arrived. Retry this build.");
  }
  const data = await res.json().catch(()=>({detail:"The game service is unavailable. Retry in a moment."}));
  if (!res.ok) throw new Error(data.detail || "Build unavailable. Try again shortly.");
  return data;
}
function playtest(code, probe = true) {
  // Leave the previous version running until the replacement passes.
  const host = document.createElement("div");
  host.hidden = true;
  document.body.append(host);
  let test;
  return new Promise((resolve, reject) => {
    test = mountGame(host, code, {
      probe, onReady:resolve, onError:message => reject(new Error(message)),
    });
  }).finally(() => {
    test?.stop();
    host.remove();
  });
}

async function generate(prompt, previous) {
  const original = previous;
  let failure, previousIssue;
  for (let i = 0; i < 3; i++) {
    const result = await fetchGame("/api/create", {
      method:"POST", headers:{"content-type":"application/json",accept:"application/x-ndjson"},
      body:JSON.stringify({prompt,previous,failure,players:current?.players}),
    });
    if (result.mode !== "live" && !result.probe) return result;
    progress("Playtesting…");
    activity.log("Player","Testing 100 frames",{detail:"Simulating taps, drags and keyboard input in an isolated browser worker."});
    try {
      // Single-object games can be intentionally sparse. Require spread only
      // for prompts that describe a board or multiple visible play targets.
      const layout = /\b(?:grid|tiles?|boards?|hex(?:es|agons?)?|maze|platforms|lily pads?|cells|dominoes|pieces|constellation|targets|islands|mailboxes)\b/i.test(prompt);
      const report = await playtest(result.code, result.probe || (layout ? "board" : true));
      const measured = [report?.motion && "Motion before input",report?.response && "Scene reacted to input"].filter(Boolean);
      activity.log("Player","Passed the browser playtest",{
        tone:"success",detail:measured.join(" · ") || "Rendered the scene and checked 100 frames for errors.",
      });
      if (i) result.steps.push({role:"Repair",summary:"Revised the draft after a player error."});
      result.steps.push({role:"Player",summary:["Checked 100 frames",...measured].join(" · ")});
      return result;
    } catch (error) {
      if (/browser|OffscreenCanvas|startup timed out/i.test(error.message)) throw error;
      const reason = error.message.slice(0,160);
      const issue = reason.split(" · Line ")[0];
      const location = reason.match(/Line \d+:\d+ · Frame \d+/)?.[0];
      const summary = /HUD clipped/.test(reason) ? "Score text outside the screen" :
        /Sparse playfield/.test(reason) ? "Board missing or overlapping" : /Blank|disappears/.test(reason) ? "Missing scene" : /still/.test(reason) ? "Missing motion" : "Game error";
      activity.log("Player","Playtest stopped",{tone:"warning",detail:[summary,location].filter(Boolean).join(" · ")});
      if (i === 2) break;
      if (failure && previousIssue === issue) {
        // Retrying the same broken program tends to produce the same bug.
        // Preserve the user's prompt and last *working* version instead.
        previous = original;
        failure = undefined;
        activity.log("Workspace","Starting a fresh draft",{detail:"The same playtest failed twice. Kept the original request and discarded the broken draft."});
        progress("Starting a fresh draft…");
      } else {
        previous = result.code;
        failure = reason || "Runtime error";
        previousIssue = issue;
        progress("Fixing a playtest error…");
      }
    }
  }
  throw new Error("The game stopped during playtesting. Open Activity for details or retry the build.");
}

function openStudio() {
  if (studio?.studio) return Promise.resolve(studio.studio);
  $("stage").classList.add("three");
  const frame = document.createElement("iframe");
  frame.title = "3D studio";
  frame.addEventListener("inspect-crew", () => activityPanel(false));
  frame.src = "/studio?embedded=1";
  frame.allowFullscreen = true;
  studio = frame;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("The 3D studio didn’t load. Try Canvas.")), 22000);
    frame.addEventListener("forge-event", e => {
      clearTimeout(timeout);
      if (e.detail.type === "ready") resolve(frame.studio);
      else reject(new Error(e.detail.message));
    }, { once:true });
    $("mount").replaceChildren(frame);
  });
}
async function runStudio(action, prompt) {
  const api = await openStudio();
  const frame = studio;
  return new Promise((resolve, reject) => {
    const finish = e => {
      clearTimeout(timeout);
      if (e.detail.type === "error") reject(new Error(e.detail.message));
      else resolve(e.detail);
    };
    const timeout = setTimeout(() => {
      frame.removeEventListener("forge-event", finish);
      reject(new Error("The connection timed out. Check 3D studio history for this run."));
    }, 210000);
    frame.addEventListener("forge-event", finish, { once:true });
    api[action](prompt);
  });
}

async function submit(prompt, sample) {
  if (!prompt || busy) return;
  activate();
  $("messages").replaceChildren();
  say(prompt, "me");
  $("idea").value = "";
  $("idea").blur();
  const pirate = preferStudio(prompt);
  const three = sample ? sample === "sea" :
    current?.three ?? ($("engine").value === "swarm" || ($("engine").value === "auto" && pirate));
  beginActivity(three,sample);
  progress(sample ? "Opening example…" : three ? "Opening the studio…" : "Preparing your game…");
  try {
    if (three) {
      await openStudio();
      studio.activity = activity;
      $("building").hidden = true;
      const v = {three:true, voyage:true, sample, prompt, title:"Corsair Cove", message:"Free to play. Remix the voyage below.", controls:"Choose Play to steer. Use the arrows to sail and Space for a burst of wind."};
      if (!sample) {
        // A sample has no server-side build to patch. Include the change in
        // the first brief instead of running a base build and a second swarm.
        const firstEdit = current && !current.id;
        const brief = firstEdit ? prompts.sea + "\n" + prompt : prompt;
        if (firstEdit) activity.log("Studio","Building the example with your changes");
        const result = firstEdit ? await runStudio("remix", {brief,change:prompt})
          : await runStudio(current?.id ? "edit" : "build", brief);
        Object.assign(v, result, {mode:studio.studio.report()?.mode, message:result.message || ""});
      }
      activity?.end("Ready to play");
      record(v);
    } else {
      const result = sample ? await fetchGame("/api/example/" + sample) : await generate(prompt, current?.code);
      // Bundled examples run directly inside the same isolated player.
      // Playtesting is required for generated versions, not known fixtures.
      const v = {...result, prompt, sample, message: result.steps?.find(s=>s.role==="Local example")?.summary || ""};
      activity?.end("Ready to play");
      record(v);
    }
  } catch (error) {
    if (current?.three && studio?.studio) {
      try { await studio.studio.load(current.id); } catch { $("save").hidden = true; }
    }
    if (!current) {
      studio = null;
      $("mount").replaceChildren();
      $("stage").classList.remove("three");
      // Retry keeps the selected engine and the original prompt.
    }
    activity?.end("Build stopped",{tone:"error"});
    fail(error.message, prompt, sample);
  }
}

function modal(title) {
  $("modal-title").textContent = title;
  $("content").replaceChildren();
  $("modal").showModal();
  return $("content");
}
$("recent").onclick = () => {
  const list = modal("Recent games on this device");
  for (const entry of history()) {
    const button = create("button",entry.title,"saved");
    button.append(create("span",entry.versions.at(-1).three ? "3D swarm" : "Canvas"));
    list.append(button);
    button.onclick = async () => {
      $("modal").close();
      fresh();
      activate();
      thread = entry;
      // Older studio records updated a single ID in place. Keep only the
      // last such snapshot rather than offering duplicate restore targets.
      entry.versions = entry.versions.filter((v,i,list) => !v.three || !v.id || list.findLastIndex(t => t.id === v.id) === i);
      entry.versions.forEach((v,i) => v.version ??= i + 1);
      await restore(entry.versions.find(item => item.version === entry.selected) || entry.versions.at(-1));
    };
  }
  if (!list.childElementCount) list.append(create("p","Your last eight games will appear here."));
};
$("close").onclick = () => $("modal").close();
$("home").onclick = $("fresh").onclick = fresh;
$("source").onclick = () => modal("Game code").append(create("pre",current.code));
$("restart").onclick = () => player?.restart();
$("save").onclick = () => {
  if (current.three) return studio.studio.save();
  const html = standaloneGame(current.code, current.title, current.controls);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([html], {type:"text/html"}));
  link.download = (current.title.toLowerCase().replace(/[^a-z0-9]+/g,"-") || "game") + ".html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 15000);
};
$("expand").hidden = !document.fullscreenEnabled;
$("expand").onclick = () => $("stage").requestFullscreen().catch(() => {});
$("idea").oninput = $("engine").onchange = updateForm;
$("idea").onkeydown = e => {
  if (e.key === "Enter" && !e.isComposing && !e.shiftKey && !busy && matchMedia("(pointer:fine)").matches) {
    e.preventDefault();
    $("composer").requestSubmit();
  }
};
$("composer").onsubmit = e => { e.preventDefault(); void submit($("idea").value.trim()); };
for (const el of document.querySelectorAll("[data-example]")) {
  el.onclick = () => submit(prompts[el.dataset.example],el.dataset.example);
}
updateForm();
fetch("/healthz").then(r => r.json()).then(data => {
  offline = data.demo_mode;
  $("mode").textContent = offline ? "Offline" : "";
  $("mode").hidden = !offline;
  updateForm();
}).catch(() => { $("mode").textContent = "Disconnected"; });
