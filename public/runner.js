// This function is also serialized into the standalone file. Keep it self-contained.
export function mountGame(container, code, { onReady, onError, probe = false } = {}) {
  // The only execution of generated source is in this dedicated worker. The
  // program is sent as data, never interpolated into trusted JS or HTML.
  function gameWorker() {
    // The serialized worker is a classic script. Keep its caller frames private.
    "use strict";
    self.onmessage = ({ data: { surface, source, channel, probe } }) => {
      self.onmessage = null;
      const reply = channel.postMessage.bind(channel);
      const truncate = Function.prototype.call.bind(String.prototype.slice);
      const fail = error => {
        let message = "The game stopped unexpectedly.";
        try {
          const detail = error?.message;
          if (typeof detail === "string") message = truncate(detail, 0, 160);
        } catch { /* Never serialize a thrown object back into the frame. */ }
        reply({ error: message || "Game error" });
      };
      self.addEventListener("unhandledrejection", event => {
        event.preventDefault();
        fail(event.reason);
      });
      try {
        // CSP enforces network isolation. Remove additional worker capabilities,
        // notably nested blob workers, timers and the public messaging channel.
        for (const key of [
          "Worker", "SharedWorker", "BroadcastChannel", "MessageChannel", "postMessage",
          "importScripts", "fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource",
          "requestAnimationFrame", "setInterval", "setTimeout", "close",
        ]) {
          for (let obj = self; obj; obj = Object.getPrototypeOf(obj)) {
            if (Object.hasOwn(obj, key)) {
              Object.defineProperty(obj, key, { value: undefined, configurable: false, writable: false });
            }
          }
        }
        const ctx = surface.getContext("2d");
        if (!ctx) throw new Error("Canvas rendering is unavailable.");
        if (probe) {
          // A frame with missing scores or a NaN timer still has pixels.
          // Check player-visible labels, without exporting game data.
          for (const method of ["fillText", "strokeText"]) {
            const draw = ctx[method].bind(ctx);
            ctx[method] = (label, ...args) => {
              if (label == null || /(?:undefined|NaN|\bInfinity\b|\[object Object\])/.test(String(label))) {
                throw new Error("Invalid display value. Initialize scores, timers and actors before frame one. Call your setup function once before returning the loop.");
              }
              return draw(label,...args);
            };
          }
        }
        // Helpers declared outside the frame sometimes read input or dt.
        // Keep those bindings local to this game's isolated worker factory.
        // Only the current frame's data is in scope, never the control port.
        const makeGame = new Function("ctx","W","H","input","dt",
          '"use strict"; const frame = (()=>{\n' + source +
          '\n})(); return typeof frame === "function" ? (delta,keys)=>{dt=delta;input=keys;return frame(dt,input)} : null;');
        const step = makeGame(ctx,960,540,{time:0,x:480,y:270,tap:false,down:false,keys:{}},0);
        if (typeof step !== "function") throw new Error("The game needs a frame function.");
        if (probe) {
          // Disposable playtest. The sandbox and parent watchdog are identical
          // to the real player. The actual game starts with fresh state.
          const read = ctx.getImageData.bind(ctx);
          let sceneVisible = false;
          let firstScene;
          for (let i = 0; i < 100; i++) {
            const result = step(0.05, {
              time: (i + 1) / 20, x: 300 + 4 * i, y: 270,
              down: i >= 8 && i < 18, tap: i === 8 || i === 72,
              keys: { ArrowLeft: i > 25 && i < 40, Space: i === 45 },
            });
            if (typeof result?.then === "function") throw new Error("Game frames must be synchronous.");
            if (i === 0 || i === 7) {
              // Check before the first synthetic input. A blank "tap to
              // start" screen can otherwise pass a functional smoke test.
              const rgba = read(0,0,960,540).data;
              const pixels = new Uint32Array(rgba.buffer);
              for (let k=1; k<pixels.length; k+=7) {
                if (pixels[k] !== pixels[0]) { sceneVisible = true; break; }
              }
              // For an auto-runner the course must move before the first
              // jump. Ignore the HUD and the area where the player idles.
              if (probe === "runner") {
                if (i === 0) firstScene = pixels;
                else {
                  let changed = 0;
                  for (let y=100; y<510 && changed<12; y+=2) {
                    for (let x=290; x<950 && changed<12; x+=2) {
                      const index = y*960+x;
                      if (pixels[index] !== firstScene[index]) changed++;
                    }
                  }
                  if (changed<12) throw new Error("The course is still. Call setup before the frame. Move obstacles and pickups left by speed*dt and draw them from their updated positions.");
                }
              }
              if (i === 7 && !sceneVisible) throw new Error("Blank start. Draw the playable scene before any input or early return. Remove the start menu.");
            }
          }
          reply("painted");
          return;
        }
        channel.onmessage = ({ data: { dt, input } }) => {
          try {
            const result = step(dt, input);
            if (typeof result?.then === "function") throw new Error("Game frames must be synchronous.");
            reply("painted");
          } catch (error) {
            fail(error);
          }
        };
        reply("loaded");
      } catch (error) {
        fail(error);
      }
    };
  }

  // Only this trusted code sees the frame, its input events or a link to the host.
  function gameFrame(workerSource) {
    const canvas = document.querySelector("canvas");
    const input = { time: 0, x: 480, y: 270, down: false, tap: false, keys: {} };
    let pointer = null;
    function position(e) {
      const box = canvas.getBoundingClientRect();
      input.x = Math.max(0, Math.min(960, (e.clientX - box.left) * 960 / box.width));
      input.y = Math.max(0, Math.min(540, (e.clientY - box.top) * 540 / box.height));
    }
    canvas.onpointerdown = e => {
      if (!e.isPrimary) return;
      canvas.focus({ preventScroll: true });
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      position(e);
      input.down = input.tap = true;
    };
    canvas.onpointermove = e => { if (e.isPrimary) position(e); };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
      if (e.pointerId !== pointer) return;
      if (e.type === "pointerup") position(e);
      pointer = null;
      input.down = false;
    };
    canvas.oncontextmenu = e => e.preventDefault();
    window.onkeyup = e => { delete input.keys[e.code]; };
    window.onkeydown = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.code === "Tab" || e.code === "Escape") return;
      e.preventDefault();
      input.keys[e.code] = true;
    };
    window.onblur = () => {
      input.keys = {};
      input.down = input.tap = false;
      pointer = null;
    };

    window.onmessage = event => {
      if (event.source !== parent || !event.ports[0]) return;
      window.onmessage = null;
      const host = event.ports[0];
      let worker, url, timer, tick, previous, ready = false, ended = false;
      const { port1: port, port2: channel } = new MessageChannel();
      function finish(error) {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        cancelAnimationFrame(tick);
        worker?.terminate();
        if (url) URL.revokeObjectURL(url);
        port.close();
        if (error) host.postMessage({ error });
        host.close();
      }
      host.onmessage = () => finish();
      window.onpagehide = () => finish();
      port.onmessageerror = () => finish("Unreadable game response.");
      function watchdog(ms) {
        timer = setTimeout(() => finish("The game stopped responding. Try restarting."), ms);
      }
      function draw(time) {
        if (ended) return;
        const dt = previous == null ? 1 / 60 : Math.max(0, Math.min(0.05, (time - previous) / 1000));
        previous = time;
        watchdog(1200);
        input.time += dt;
        port.postMessage({ dt, input });
        input.tap = false;
      }
      try {
        if (!canvas.transferControlToOffscreen || !window.Worker) {
          throw new Error("This game needs a browser with OffscreenCanvas support.");
        }
        const surface = canvas.transferControlToOffscreen();
        url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
        worker = new Worker(url);
        worker.onerror = e => {
          e.preventDefault();
          finish("Game worker failed. Restart or try another browser.");
        };
        // Only one frame in flight. A hidden tab can pause between frames safely.
        port.onmessage = ({ data }) => {
          if (ended) return;
          clearTimeout(timer);
          if (data?.error) return finish(data.error);
          if (!ready && data === "painted") {
            ready = true;
            host.postMessage("ready");
          }
          if (data === "loaded") draw(performance.now());
          else tick = requestAnimationFrame(draw);
        };
        watchdog(3000);
        worker.postMessage({ surface, source: event.data.source, probe: event.data.probe, channel }, [surface, channel]);
      } catch (error) {
        finish(error.message || "Game initialization failed.");
      }
    };
  }

  const nonce = document.currentScript?.nonce || crypto.getRandomValues(new Uint32Array(4)).join("");
  let dispose = () => {};
  function stop() {
    dispose();
    dispose = () => {};
  }
  function restart() {
    stop();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.title = "Playable game";
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText = "display:block;width:100%;height:100%;aspect-ratio:16/9;border:0;background:#101115";
    const { port1, port2 } = new MessageChannel();
    let ended = false;
    const timer = setTimeout(() => fail("Game startup timed out."), 6500);
    dispose = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      frame.onload = null;
      port1.postMessage("stop");
      port1.close();
      frame.remove();
    };
    function fail(message) {
      if (ended) return;
      stop();
      onError?.(message);
    }
    port1.onmessage = ({ data }) => {
      if (ended) return;
      clearTimeout(timer);
      if (data?.error) return fail(data.error);
      if (data === "ready") {
        if (!probe && (document.activeElement === document.body || document.activeElement?.tagName === "BUTTON")) {
          frame.focus({ preventScroll: true });
        }
        onReady?.();
      }
    };
    const policy = `default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; style-src 'nonce-${nonce}'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
    frame.onload = () => {
      frame.onload = null;
      frame.contentWindow.postMessage({ source: String(code), probe }, "*", [port2]);
    };
    frame.srcdoc = `<!doctype html><html lang="en"><head>
      <meta http-equiv="Content-Security-Policy" content="${policy}">
      <style nonce="${nonce}">body{margin:0;display:grid;place-items:center;height:100vh;background:#101115;overflow:hidden}
      canvas{display:block;width:min(100vw,177.77778vh);height:auto;aspect-ratio:16/9;touch-action:none;outline:none;user-select:none}</style></head>
      <body><canvas width="960" height="540" tabindex="0" aria-label="Game canvas"></canvas>
      <script nonce="${nonce}">(${gameFrame})(${JSON.stringify(`(${gameWorker})()`)});<\/script></body></html>`;
    container.append(frame);
  }
  restart();
  return { stop, restart };
}

export function standaloneGame(code, title, controls) {
  // Only text data crosses the script boundary, even if a title or the body
  // contains closing tags, quotes or script-like markup.
  const nonce = crypto.getRandomValues(new Uint32Array(4)).join("");
  const data = JSON.stringify([String(code), String(title || "Game Forge"), String(controls || "")])
    .replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; worker-src blob:; frame-src 'self'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
    <title>Game Forge</title>
    <style nonce="${nonce}">
    *{box-sizing:border-box}body{margin:0;padding:20px;color:#f7f7fb;background:#121318;font:15px/1.45 system-ui,sans-serif}
    main{max-width:1152px;margin:0 auto}header{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px}
    h1{font-size:clamp(20px,3vw,30px);line-height:1.2;letter-spacing:-.035em;margin:0}
    h1,p{overflow-wrap:anywhere}button{background:#fff;color:#111;border:0;border-radius:9px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer}
    #stage{aspect-ratio:16/9;width:100%;border-radius:12px;overflow:hidden;background:#090a0b}
    #stage:empty{display:none}p{color:#c6c8d4}[role=alert]{color:#ffb9b9}
    @media(max-width:560px){body{padding:10px}}
    </style></head><body><main><header><h1></h1><button type="button">Restart</button></header>
    <div id="stage"></div><p role="alert"></p><p id="controls"></p></main>
    <script nonce="${nonce}">
    ${mountGame.toString()}
    const [source, heading, help] = ${data};
    document.title = document.querySelector("h1").textContent = heading;
    document.getElementById("controls").textContent = help;
    const alertBox = document.querySelector("[role=alert]");
    const game = mountGame(document.getElementById("stage"), source, {
      onError(message) { alertBox.textContent = message; }
    });
    document.querySelector("button").onclick = () => { alertBox.textContent = ""; game.restart(); };
    <\/script></body></html>`;
}
