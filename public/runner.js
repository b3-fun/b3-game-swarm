// This function is also serialized into the standalone file. Keep it self-contained.
export function mountGame(container, code, { onReady, onError, onPreview, probe = false } = {}) {
  // The only execution of generated source is in this dedicated worker. The
  // program is sent as data, never interpolated into trusted JS or HTML.
  function gameWorker() {
    // The serialized worker is a classic script. Keep its caller frames private.
    "use strict";
    self.onmessage = ({ data: { surface, source, channel, probe } }) => {
      self.onmessage = null;
      const reply = channel.postMessage.bind(channel);
      const truncate = Function.prototype.call.bind(String.prototype.slice);
      let frameNumber = 0;
      const fail = error => {
        let message = "The game stopped unexpectedly.";
        try {
          const detail = error?.message;
          if (typeof detail === "string") message = truncate(detail, 0, 125);
          // Only expose the position within the draft, never the stack.
          const loc = typeof error?.stack === "string" && /forge-body\.js:(\d{1,5}):(\d{1,5})/.exec(truncate(error.stack,0,1200));
          if (loc && +loc[1]>3 && +loc[1]<16388) {
            message += " · Line " + (+loc[1]-3) + ":" + loc[2] + (probe ? " · Frame " + frameNumber : "");
          }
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
        const ctx = surface.getContext("2d", {willReadFrequently:!!probe});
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
              const [x,y,maxWidth]=args;
              if (!Number.isFinite(+x) || !Number.isFinite(+y)) throw new Error("Non-finite text position. Initialize all HUD coordinates.");
              // Score labels are stationary. Avoid flagging particles, signs
              // and other scenery legitimately scrolling off the screen.
              if (/^(?:score|time|lives|points|level|distance|coins|health)\s*[:0-9]/i.test(String(label))) {
                const m=ctx.getTransform(), w=Math.min(ctx.measureText(label).width,maxWidth??Infinity);
                const shift=ctx.textAlign==="center"?.5:/right|end/.test(ctx.textAlign)?1:0;
                const left=m.a*(x-w*shift)+m.e,right=left+w*m.a,base=m.d*y+m.f;
                if (!m.b&&!m.c&&base>=0&&base<110&&left<960&&right>0&&(left< -5||right>965)) {
                  throw new Error("HUD clipped. Fit the score and time within 960 pixels, using textAlign and fillText maxWidth.");
                }
              }
              return draw(label,...args);
            };
          }
        }
        // Helpers declared outside the frame sometimes read input or dt.
        // Keep those bindings local to this game's isolated worker factory.
        // Only the current frame's data is in scope, never the control port.
        const makeGame = new Function("ctx","W","H","input","dt","Math",
          '"use strict"; const frame = (()=>{\n' + source +
          '\n})(); return typeof frame === "function" ? (delta,keys)=>{dt=delta;input=keys;return frame(dt,input)} : null;\n//# sourceURL=forge-body.js');
        function start() {
          let seed=0x537df4;
          const math=probe ? Object.create(Math,{random:{value:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)}}) : Math;
          const step = makeGame(ctx,960,540,{time:0,x:480,y:270,tap:false,down:false,keys:{},pointers:[]},0,math);
          if (typeof step !== "function") throw new Error("The game needs a frame function.");
          return step;
        }
        if (probe) {
          // A short idle pass and a second run with the same random seed
          // distinguish visible input response from autonomous animation.
          const read = ctx.getImageData.bind(ctx);
          const capture=()=>new Uint32Array(read(0,0,960,540).data.buffer);
          function changed(a,b,x0=0,y0=0,x1=960,y1=540) {
            let n=0;
            for (let y=y0;y<y1;y+=3) for(let x=x0;x<x1;x+=3) {
              const k=y*960+x;
              if (a[k] !== (b ? b[k] : a[0]) && ++n>=12) return true;
            }
            return false;
          }
          // Estimate spatial spread below the HUD, not the number of colours.
          // A collapsed board can draw a rich single tile over and over.
          // Measure one frame at a time so motion alone cannot fill a board.
          function spread(pixels) {
            const cells=new Uint16Array(24);
            let left=960,right=0,top=540,bottom=0;
            function contrast(a,b) {
              return Math.abs((a&255)-(b&255)) + Math.abs(((a>>>8)&255)-((b>>>8)&255))
                + Math.abs(((a>>>16)&255)-((b>>>16)&255)) + Math.abs((a>>>24)-(b>>>24));
            }
            for(let y=92;y<516;y+=4) for(let x=12;x<944;x+=4) {
              const k=y*960+x;
              if(contrast(pixels[k],pixels[k+4])<64 && contrast(pixels[k],pixels[k+3840])<64)continue;
              cells[Math.floor((y-92)/106)*6+Math.floor(x/160)]++;
              left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
            }
            // Ignore isolated specks, but keep small pieces in distant cells.
            return cells.filter(n=>n>=3).length>=2 && Math.max(right-left,bottom-top)>=100;
          }
          function simulate(step,i,play) {
            frameNumber=i+1;
            const tap=play&&(i===8||i===72),down=play&&((i>=8&&i<18)||(i>=72&&i<80));
            const x=play && i>=8 ? 160+5*(i%57) : 480;
            const pointers=down ? [{id:1,startX:200,startY:270,x,y:270,tap},
              {id:2,startX:730,startY:310,x:960-x,y:310,tap}] : [];
            const keys=play ? {KeyD:i>=8&&i<16,ArrowLeft:i>=8&&i<16,
              ArrowUp:i>=26&&i<36,KeyS:i>=26&&i<36,Space:i===45,ArrowRight:i>=58&&i<69} : {};
            const output=step(.05,{time:(i+1)/20,x,y:270,tap,down,keys,pointers});
            if (typeof output?.then === "function") throw new Error("Game frames must be synchronous.");
          }
          const idle=start();
          for(let i=0;i<16;i++)simulate(idle,i,false);
          const reference=capture();
          if (ctx.reset) ctx.reset(); else { ctx.resetTransform(); ctx.clearRect(0,0,960,540); }
          frameNumber=0;
          const game=start();
          let first,motion=false,response=false,blank=0,visibleBoard=false;
          for(let i=0;i<100;i++){
            simulate(game,i,true);
            if (![0,7,15,44,74,99].includes(i))continue;
            const pixels=capture();
            if (i===0)first=pixels;
            if(probe==="board" && !visibleBoard && i>=7)visibleBoard=spread(pixels);
            blank=changed(pixels)?0:blank+1;
            if (blank>=2)throw new Error(i===7?"Blank start. Draw a playable scene before input.":"The scene disappears. Paint the whole scene every frame, including the end screen.");
            if (i===7) {
              motion=changed(pixels,first);
              if (probe==="runner" && !changed(pixels,first,290,100,950,510)) {
                throw new Error("The course is still. Seed obstacles and pickups before returning, move them with dt and draw their updated positions.");
              }
            }
            if (i===15) {
              response=changed(pixels,reference);
              if (probe==="race" && !response) throw new Error("The race did not react to steering. Update both pilots from independent input.");
            }
          }
          if(probe==="board" && !visibleBoard) {
            throw new Error("Sparse playfield. The board is blank or collapsed into one spot. Initialize distinct positions within 960x540 and draw every piece after the background.");
          }
          // A quick click is released before the next frame on many devices.
          // Exercise that path separately from held pointers and directional
          // keys, including combinations used immediately after startup.
          if (ctx.reset) ctx.reset(); else {ctx.resetTransform();ctx.clearRect(0,0,960,540)}
          const fresh=start();
          for(let i=0;i<44;i++){
            frameNumber=i+1;
            const tap=i===10, held=i>10 && i<33;
            fresh(1/60,{time:(i+1)/60,x:355,y:281,tap,down:false,
              keys:held?{KeyD:true,ArrowRight:true,Space:i<14}:{},
              pointers:tap?[{id:1,startX:355,startY:281,x:355,y:281,tap:true}]:[]});
          }
          reply({checked:true,motion,response});
          return;
        }
        const step=start();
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
    const input = {time:0,x:480,y:270,down:false,tap:false,keys:{},pointers:[]};
    const contacts = new Map();
    function position(e) {
      const box=canvas.getBoundingClientRect();
      const x=Math.max(0,Math.min(960,(e.clientX-box.left)*960/box.width));
      const y=Math.max(0,Math.min(540,(e.clientY-box.top)*540/box.height));
      if (e.isPrimary) {input.x=x;input.y=y}
      const point=contacts.get(e.pointerId);
      if(point)Object.assign(point,{x,y});
      return {x,y};
    }
    canvas.onpointerdown = e => {
      if (contacts.size>=8) return;
      canvas.focus({preventScroll:true});
      canvas.setPointerCapture(e.pointerId);
      const {x,y}=position(e);
      contacts.set(e.pointerId,{id:e.pointerId,startX:x,startY:y,x,y,tap:true});
      if (e.isPrimary) input.down=input.tap=true;
    };
    canvas.onpointermove=position;
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
      const point=contacts.get(e.pointerId);
      if(!point)return;
      if(e.type==="pointerup")position(e);
      if(point.tap&&e.type!=="pointercancel")point.released=true;
      else contacts.delete(e.pointerId);
      if(e.isPrimary)input.down=false;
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
      contacts.clear();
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
        input.pointers=Array.from(contacts.values());
        port.postMessage({dt,input});
        for(const point of input.pointers) {
          if(point.released)contacts.delete(point.id);
          else point.tap=false;
        }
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
          if (data?.checked) {
            host.postMessage({checked:true,motion:data.motion===true,response:data.response===true});
            return;
          }
          if (!ready && data === "painted") {
            ready = true;
            host.postMessage("ready");
            // Capture only a rendered frame. The untrusted worker has no host channel.
            if (event.data.preview) setTimeout(() => {
              if (ended) return;
              try {
                const thumb = document.createElement("canvas");
                thumb.width = 384;
                thumb.height = 216;
                thumb.getContext("2d").drawImage(canvas,0,0,384,216);
                host.postMessage({ preview:thumb.toDataURL("image/jpeg",.8) });
              } catch { /* A thumbnail is optional. Keep playing. */ }
            }, 240);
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
      if (probe && data?.checked) return onReady?.(data);
      if (typeof data?.preview === "string" && data.preview.length < 90000 &&
        data.preview.startsWith("data:image/jpeg;base64,")) return onPreview?.(data.preview);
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
      frame.contentWindow.postMessage({ source: String(code), probe, preview: !probe && !!onPreview }, "*", [port2]);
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
