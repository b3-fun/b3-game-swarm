import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Hono } from "hono";
import { HttpB3IQClient } from "../src/b3iq.ts";
import { loadConfig } from "../src/config.ts";
import { registerFreeform, type FreeformGame } from "../src/freeform.ts";

type Call = { max_tokens: number; stream?: boolean; messages: Array<{ role: string; content: string }> };

function setup(_t: TestContext, reply: (call: Call, count: number) => Response | Promise<Response>, demo = false) {
  const app = new Hono();
  const calls: Call[] = [];
  const config = loadConfig({ DEMO_MODE: demo ? "1" : "0", INFER_CONCURRENCY: "1" }, []);
  const client = new HttpB3IQClient(config, {
    nodeUrl: "https://test.invalid",
    apiKey: "mock-provider-key",
    fetch: async (url, init) => {
      assert.equal(String(url), "https://test.invalid/v1/infer/chat/completions");
      const body: Call = JSON.parse(String(init?.body));
      calls.push(body);
      const res = await reply(body, calls.length);
      // The API answers a request for a stream with events, so a completion a test gives as JSON is sent as one.
      if (!body.stream || !res.ok || !res.headers.get("content-type")?.startsWith("application/json")) return res;
      const { choices: [{ message: { content } }], usage } = await res.json();
      return eventStream({ choices: [{ delta: { content } }] }, { choices: [], usage });
    },
  });
  registerFreeform(app, config, client);
  const post = (body: unknown) => app.request("/api/create", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { app, calls, post };
}

function completion(content: string, tokens = 300) {
  return Response.json({ choices: [{ message: { content } }], usage: { completion_tokens: tokens } });
}

/** A streamed completion: one event for each chunk, then `[DONE]`. */
function eventStream(...chunks: unknown[]) {
  return new Response(chunks.map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n", {
    headers: { "content-type": "text/event-stream" },
  });
}

const snake = `let snake = [[10,8]], elapsed = 0, dx=1, dy=0, apple=[14,8];
return function(dt,input) {
  elapsed += dt;
  if (input.tap) [dx,dy] = [-dy,dx];
  if (elapsed >= .1) {
    elapsed = 0;
    const [x,y] = snake[0], next = [(x+dx+32)%32,(y+dy+18)%18];
    snake.unshift(next);
    if (next[0] === apple[0] && next[1] === apple[1]) apple = [(apple[0]+3)%32,(apple[1]+1)%18];
    else snake.pop();
  }
  ctx.fillStyle = "#1b2b36"; ctx.fillRect(0,0,W,H);
  ctx.fillStyle = "#2ace90";
  for (const [x,y] of snake) ctx.fillRect(x*30,y*30,29,29);
  ctx.fillStyle = "#ef5545"; ctx.fillRect(apple[0]*30,apple[1]*30,29,29);
};`;
const draft = "// Title: Orchard\n// Controls: Tap to turn and eat apples.\n" + snake;

test("build snake uses a real completion-shaped response and sends exact code for a revision", async t => {
  const revised = snake.replace("#2ace90", "#3875fb");
  const { post, calls } = setup(t, (_, n) => completion(n === 1
    ? "```javascript\n" + draft + "\n```"
    : JSON.stringify({ title: "Blue Orchard", controls: "Tap to turn", code: revised })));
  const first = await post({ prompt: "build snake" });
  assert.equal(first.status, 200);
  assert.match(first.headers.get("cache-control")!, /no-store/);
  const game = await first.json() as FreeformGame;
  assert.equal(game.mode, "live");
  assert.equal(game.title, "Orchard");
  assert.match(game.controls, /Tap/);
  assert.equal(game.code, snake);
  assert.equal(calls[0].max_tokens, 4096);
  assert.deepEqual(JSON.parse(calls[0].messages[1].content), { prompt: "build snake" });
  const change = { prompt: "make it blue", previous: game.code };
  const updated = await (await post(change)).json() as FreeformGame;
  assert.equal(updated.code, revised);
  assert.deepEqual(JSON.parse(calls[1].messages[1].content), change);
  assert.ok(!JSON.stringify(calls).includes("mock-provider-key"));
  assert.ok(!JSON.stringify(game).includes("mock-provider-key"));
});

test("checks syntax without executing the factory and repairs a truncated draft once", async t => {
  const inert = draft.replace("let snake", 'throw Error("must never run");\nlet snake');
  const { post, calls } = setup(t, (_, n) => n === 1 ? completion(draft.slice(0,-30), 4096) : completion(inert));
  const res = await post({ prompt: "an orchard maze" });
  assert.equal(res.status, 200);
  const game = await res.json() as FreeformGame;
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages.at(-1)!.content, /Shorten/);
  assert.ok(game.steps.some(s => s.role === "Revision"));
  assert.match(game.code, /must never run/);
});

test("rejects non-frames, broken syntax, DOM, missing headers and empty replies without substituting a game", async t => {
  let bad = "";
  const { post, calls } = setup(t, () => completion(bad));
  for (bad of [
    draft.replace("return function", "function frame"),
    draft.replace("let snake", "const = ; let snake"),
    draft.replace("let snake", "document.body.style = ''; let snake"),
    draft.replace("let snake", "return 42; let snake"),
    draft.replace("input.tap", "false"),
    "<html><body>not a game</body></html>",
    "",
  ]) {
    const res = await post({ prompt: "make a game" });
    assert.equal(res.status, 502);
    assert.equal((await res.json() as { error: string }).error, "invalid_game");
  }
  assert.equal(calls.length, 14);
  assert.equal((await post({ prompt: "try again" })).status, 502);
  assert.equal((await post({ prompt: "over quota" })).status, 429);
  assert.equal(calls.length, 16);
});

test("rejects bad requests before inference, and never echoes provider errors or a secret", async t => {
  const { app, post, calls } = setup(t, () => new Response("private upstream error", { status: 403 }));
  for (const body of [null, {}, { prompt: " " }, { prompt: "a".repeat(1601) }, { prompt: "x", previous: {} }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((await post({ prompt: "game", previous: "<html>" })).status, 400);
  assert.equal((await post({ prompt: "game", previous: "x".repeat(16_385) })).status, 413);
  assert.equal((await post({ prompt: "x".repeat(42_000) })).status, 413);
  assert.equal((await app.request("/api/create", { method: "POST", body: "{}" })).status, 415);
  assert.equal(calls.length, 0);
  const result = await post({ prompt: "a private idea" });
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /private|mock-provider-key/);
  assert.equal(calls.length, 1);
});

test("bounds concurrent requests, releases slots and stops on explicit refusals", async t => {
  const start = Promise.withResolvers<void>();
  const hold = Promise.withResolvers<void>();
  const { post, calls } = setup(t, async (_, n) => {
    if (n > 1) return completion("DECLINE");
    start.resolve();
    await hold.promise;
    return completion(draft);
  });
  const a = post({ prompt: "first" });
  await start.promise;
  const busy = await post({ prompt: "second" });
  assert.equal(busy.status, 429);
  assert.ok(busy.headers.has("retry-after"));
  hold.resolve();
  assert.equal((await a).status, 200);
  assert.equal((await post({ prompt: "third" })).status, 422);
  assert.equal(calls.length, 2);
});

test("demo uses only local supported games and explicit revisions", async t => {
  const { post, calls } = setup(t, () => { throw Error("unexpected inference"); }, true);
  for (const [prompt, title, revision] of [
    ["space golf", "Orbit Club", "make it harder"],
    ["flower memory", "Field Notes", "make the cards blue"],
  ]) {
    const initial = await (await post({ prompt })).json() as FreeformGame;
    assert.equal(initial.title, title);
    assert.equal(initial.mode, "demo");
    const edited = await (await post({ prompt: revision, previous: initial.code })).json() as FreeformGame;
    assert.equal(edited.title, title);
    assert.notEqual(initial.code, edited.code);
  }
  assert.equal((await post({ prompt: "build snake" })).status, 422);
  assert.equal(calls.length, 0);
});

test("requests targeted repairs for unreachable restart, stuck movement and hidden actors", async t => {
  let broken = "";
  const { post, calls } = setup(t, (_, n) => completion(n % 2 ? broken : draft));
  for (const [mistake, diagnosis] of [
    ['if (!playing) { ctx.fillText("Tap to restart", 10, 30); return; }', /end screen/],
    ["player.x = input.x; if (input.keys.KeyA) player.x -= dt * 100;", /idle pointer/],
    ["paintTargets(); drawScenery();", /background layer/],
  ] as const) {
    broken = draft.replace("elapsed += dt;", mistake);
    const res = await post({ prompt: "revise this game", previous: broken.slice(broken.indexOf("let snake")) });
    assert.equal(res.status, 200);
    assert.match(calls.at(-1)!.messages.at(-1)!.content, diagnosis);
    assert.equal((await res.json() as FreeformGame).code, snake);
  }
  assert.equal(calls.length, 6);
});

test("accepts reset before exit and independent pointer and keyboard controls on first pass", async t => {
  const ok = draft.replace("elapsed += dt;", `
    if (!playing) {
      if (input.tap) reset();
      ctx.fillText("Tap to restart", 10, 30);
      return;
    }
    cursor.x = input.x;
    if (input.keys.KeyA) player.x -= 100 * dt;
    drawBackground();
    drawPlayer();`);
  const { post, calls } = setup(t, () => completion(ok));
  assert.equal((await post({prompt: "a keyboard and mouse game"})).status, 200);
  assert.equal(calls.length, 1);
});

test("an omitted elapsed tick is supplied once for a declared spawn clock", async t => {
  const stalled = draft.replace("elapsed += dt;", "").replace("elapsed = 0;","");
  const { post } = setup(t, () => completion(stalled));
  const res = await post({prompt:"build snake"});
  const game = await res.json() as FreeformGame;
  assert.equal(game.code.match(/elapsed \+= dt;/g)?.length, 1);
});

test("a draft that resets all state inside every frame must be revised", async t => {
  const stalled = draft.replace(/let snake.*\nreturn function\(dt,input\) \{/, "return function(dt,input) { let snake = [], elapsed = 0;");
  const { calls, post } = setup(t, (_, n) => completion(n === 1 ? stalled : draft));
  const res = await post({ prompt:"build snake" });
  assert.equal(calls.length, 2);
  assert.equal((await res.json() as FreeformGame).code, snake);
});

test("browser failures are bounded data and include the original prompt on repair", async t => {
  const { calls, post } = setup(t, () => completion(draft));
  const prompt = "build snake";
  const res = await post({ prompt, previous: snake, failure: "ctx.clearRect is not a function" + "x".repeat(500) });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(calls[0].messages[1].content), {prompt, previous: snake});
  const issue = calls[0].messages[2];
  assert.equal(issue.role, "user");
  assert.ok(issue.content.includes("ctx.clearRect"));
  assert.ok(!issue.content.includes("x".repeat(160)));
});

test("the browser receives progress and a verified result from split SSE records, never a raw draft", async t => {
  const {app,calls}=setup(t, () => {
    const payload = ["// Title: Orchard\n", draft.slice(draft.indexOf("// Controls:"))]
      .map(content => "data: " + JSON.stringify({model:"b3os/example-9b",choices:[{delta:{content}}]})+"\r\n\r\n").join("");
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(payload.slice(0,23)));
        controller.enqueue(encoder.encode(payload.slice(23)+"data: [DONE]\n\n"));
        controller.close();
      }
    }), {headers:{"content-type":"text/event-stream; charset=utf-8"}});
  });
  const response=await app.request("/api/create",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/x-ndjson"},body:JSON.stringify({prompt:"make snake"})});
  assert.equal(response.headers.get("content-type"),"application/x-ndjson");
  const events=(await response.text()).trim().split("\n").map(s=>JSON.parse(s));
  assert.equal(events.at(-1).data.code,snake);
  assert.ok(events.some(e=>e.characters === draft.length));
  assert.ok(events.some(e=>e.message === "Model used" && e.detail === "b3os/example-9b"));
  assert.equal(events[0].tool,"Inference");
  assert.equal(events.at(-2).tool,"Compiler");
  assert.doesNotMatch(JSON.stringify(events.slice(0,-1)),/make snake|ctx.fill|mock-provider-key/);
  assert.equal(calls.length,1);
});

test("repeated format failures switch to a fresh implementation with the original brief", async t=>{
  const {app,calls}=setup(t,(_,count)=>completion(count===3 ? draft.replace("return function(dt,input)", "return (dt,input) =>") : "Broken draft"));
  const res=await app.request("/api/create",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/x-ndjson"},body:JSON.stringify({prompt:"keep the snake on the board"})});
  const events=(await res.text()).trim().split("\n").map(s=>JSON.parse(s));
  assert.equal(events.filter(e=>e.tone==="warning").length,2);
  assert.equal(events.at(-1).status,200);
  assert.match(calls[2].messages[1].content,/keep the snake/);
  assert.ok(!JSON.stringify(calls[2]).includes("Broken draft"));
  assert.equal(events.at(-1).data.code,snake.replace("dt,input) {","dt,input){"));
});

test("valid comments and in-game copy cannot trigger browser capability errors", async t => {
  const ok = draft.replace("let snake", '// Draw the restaurant window. No setTimeout needed.\nconst copy = "Order window";\nlet snake');
  const { post,calls } = setup(t, () => completion(ok));
  assert.equal((await post({prompt:"An order matching game"})).status,200);
  assert.equal(calls.length,1);
});

test("diagnoses actual platform calls, including escaped identifiers, with a source location", async t => {
  const { post,calls } = setup(t, (_,n) => completion(n === 1 ?
    draft.replace("elapsed += dt;", "setTime\\u006fut(() => {},300);") : draft));
  assert.equal((await post({prompt:"A puzzle"})).status,200);
  assert.equal(calls.length,2);
  assert.match(calls[1].messages.at(-1)!.content,/Remove setTimeout on line 3.*countdown/);
});

test("model-authored order games retain the customer's time limit and editable source", async t => {
  const config = {title:"Morning Market",accent:"#314560",menu:[
    {name:"Tea",color:"#705038",shape:"cup"},{name:"Milk",color:"#fffaf0",shape:"bottle"},{name:"Pearls",color:"#110e24",shape:"round"},
  ]};
  const {post,calls}=setup(t,(_,n)=>completion(n===1?JSON.stringify(config):draft));
  const prompt="Serve boba tea to customers. Tap ingredients in order for 45 seconds.";
  const game=await (await post({prompt})).json() as FreeformGame;
  assert.equal(game.title,config.title);
  assert.match(game.code,/"seconds":45/);
  assert.match(game.code,/Pearls/);
  assert.equal(game.steps[1].role,"Composer");
  assert.equal((await post({prompt:"add a tip jar",previous:game.code})).status,200);
  assert.equal(JSON.parse(calls[1].messages[1].content).previous,game.code);
});
test("an incomplete menu falls back to the original freeform brief",async t=>{
  const {post,calls}=setup(t,(_,n)=>completion(n===1?'{"title":"Cafe","menu":[]}':draft));
  const prompt="Tap ingredients in order for customers in my coffee shop.";
  assert.equal((await post({prompt})).status,200);
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].messages[1].content).prompt,prompt);
});

test("repairs apostrophes in quoted Canvas labels and rechecks the complete game",async t=>{
  const bad = draft.replace("elapsed += dt;", "ctx.fillText('Time's Up!', 480, 250); elapsed += dt;");
  const {post,calls} = setup(t,(_,n)=>completion(n===1?bad:bad.replace("elapsed += dt;","window.alert();")));
  const res=await post({prompt:"Catch fireflies for 30 seconds"});
  assert.equal(res.status,200);
  assert.equal(calls.length,1);
  assert.ok((await res.json() as FreeformGame).code.includes(`ctx.fillText("Time's Up!", 480, 250)`));
  assert.equal((await post({prompt:"test another draft"})).status,502);
});
test("drops an accidental self-initializer while retaining the supplied context",async t=>{
  const {post,calls}=setup(t,()=>completion(draft.replace("elapsed += dt;","const ctx = ctx; elapsed += dt;")));
  const res=await post({prompt:"fireflies"});
  assert.equal(res.status,200);
  assert.equal(calls.length,1);
  assert.doesNotMatch((await res.json() as FreeformGame).code,/const ctx/);
});

test("accepts canvas size reads but not direct surface access", async t=>{
  const good=draft.replace("0,0,W,H","0,0,ctx.canvas.width,ctx.canvas.height");
  const {post,calls}=setup(t,(_,n)=>completion(n===1?good:draft.replace("elapsed += dt;","ctx.canvas.width = 9;")));
  const game=await (await post({prompt:"draw fireflies"})).json() as FreeformGame;
  assert.equal(game.code,snake);
  assert.equal(calls.length,1);
  assert.equal((await post({prompt:"update the size"})).status,502);
});
test("accepts helpers reading input and moves the lone unreachable setup call before the return",async t=>{
  const raw=`// Title: Night Lights
// Controls: Tap the bugs.
let caught=0;
function resetGame() { caught=0; }
function update() { if(input.tap) caught++; }
return function animate(
  dt, input
) {
  update(); ctx.fillText(String(caught),50,50);
};
resetGame();`;
  const {post,calls}=setup(t,()=>completion(raw));
  const res=await post({prompt:"tap bugs"});
  assert.equal(res.status,200);
  const game=await res.json() as FreeformGame;
  assert.match(game.code,/resetGame\(\);\nreturn function animate/);
  assert.equal(calls.length,1);
});

test("seeds uncalled startup collections once and keeps the corrected draft editable", async t => {
  const code = `const world = { berries: [], logs: [], stars: [] };
// init() is deliberately missing here
function init(){
  for(let i=0;i<5;i++) world.berries.push({x:240+i*80});
  world.logs.push({x:620});
  world.stars.push({x:10});
}
return function(dt,input) {
  for(const item of world.berries) ctx.fillRect(item.x,200,12,12);
  if(input.tap) world.logs[0].x += 20;
};`;
  const {post,calls} = setup(t, (_,n) => completion(JSON.stringify({
    title:"Winter Hop", controls:"Tap to jump", code:n===1 ? code : code.replace("return function","init();\nreturn function"),
  })));
  const game = await (await post({prompt:"Hop over logs in the snow"})).json() as FreeformGame;
  assert.equal(game.code, code.replace("return function","init();\nreturn function"));
  const revised = await (await post({prompt:"Keep the same layout", previous:game.code})).json() as FreeformGame;
  assert.equal(revised.code,game.code);
  assert.equal(calls.length,2);
});

test("recognizes a zero-argument arrow setup without calling aliases, callbacks or unrelated helpers", async t => {
  const cases = [
    "const setup = () => logs.push({x: 10});",
    "function init(){ logs.push({x:5}); } const callback = init;",
    "function init(){ logs.push({x:5}); } function begin(){ init(); } begin();",
    "function init(){ logs.push({x:5}); } logs.push({x:40});",
    "function init(){ logs.push({x:5}); } function startGame(){ logs.push({x:20}); } startGame();",
    "function init(){ ctx.fillRect(1,1,1,1); }",
    "function reset(){ logs.push({x:5}); }",
    "function init(){ logs.push({x:5}); }",
  ].map((helper,i) => `let logs=[];\n${helper}\nreturn function(dt,input){ ${i===7?"if (input.tap) init();":""} ctx.fillText(logs.length,20,input.y); };`);
  const {post,calls}=setup(t, (_,n) => completion(JSON.stringify({
    title:"Timber",controls:"Tap to play",code:cases[n-1],
  })));
  for (const [i,code] of cases.entries()) {
    const game=await (await post({prompt:"Jump over logs"})).json() as FreeformGame;
    assert.equal(game.code,i===0 ? code.replace("return function","setup();\nreturn function") : code);
  }
  assert.equal(calls.length,cases.length);
});

test("asks for a focused correction when seeding requires an argument", async t => {
  const code = "let fruit=[]; function init(count){fruit.push({x:count});} return function(dt,input){ctx.fillText(fruit.length,10,input.y);};";
  const {post,calls} = setup(t, (_,n) => completion(JSON.stringify({
    title:"Fruit", controls:"Tap to jump", code:n===1 ? code : code.replace("return function","init(4); return function"),
  })));
  const game=await (await post({prompt:"Catch fruit"})).json() as FreeformGame;
  assert.equal(calls.length,2);
  assert.match(calls[1].messages.at(-1)!.content,/empty collection.*required arguments/);
  assert.match(game.code,/init\(4\)/);
});

test("initialization through Array.from remains safe with an inline factory", async t => {
  const code = "const world={logs:[]}; function setupWorld(){world.logs=Array.from({length:3},(_,x)=>({x}));} return function(dt,input){ctx.fillRect(world.logs[0].x,input.y,10,10);};";
  const {post,calls}=setup(t,()=>completion(JSON.stringify({title:"Forest",controls:"Tap",code})));
  const game=await (await post({prompt:"Jump between logs"})).json() as FreeformGame;
  assert.equal(calls.length,1);
  assert.match(game.code,/setupWorld\(\);\nreturn function/);
});

test("targeted edits preserve unchanged source and revalidate every patch", async t => {
  const edit = (find:string,replace:string) => completion(JSON.stringify({
    title:"Blue Orchard",controls:"Tap to eat",edits:[{find,replace}]
  }));
  const {post,calls} = setup(t, (_,n) => n===1 ? edit("ctx.fillStyle","ctx.strokeStyle") :
    n===3 ? edit("input.tap","document.hidden") : edit("#2ace90","#68aaff"));
  for(const prompt of ["change the snake to blue","use a blue palette"]){
    const res = await post({prompt,previous:snake});
    assert.equal(res.status,200);
    assert.equal((await res.json() as FreeformGame).code,snake.replace("#2ace90","#68aaff"));
  }
  assert.equal(calls.length,4);
  assert.match(calls[1].messages.at(-1)!.content,/exactly one/);
});

test("race configuration supports local multiplayer and a subsequent edit without a full rewrite", async t => {
  const settings = {title:"Solar Dash",sky:"aurora",colors:["#66aaff","#44ffaa"],pace:270,gates:"1234543231",laps:2,players:2};
  const {post,calls} = setup(t,()=>completion(JSON.stringify(settings)));
  const first = await (await post({prompt:"local multiplayer space ship race"})).json() as FreeformGame;
  assert.equal(first.players,2);
  assert.equal(first.probe,"race");
  assert.match(first.controls,/Local 2P/);
  const edit = await (await post({prompt:"solo vs CPU",previous:first.code})).json() as FreeformGame;
  assert.equal(edit.players,1);
  assert.equal(edit.code,first.code.replace('"players":2','"players":1'));
  assert.equal(calls.length,1);
  assert.equal((await post({prompt:"online multiplayer space ship race"})).status,422);
  assert.equal(calls.length,1);
});

test("custom simultaneous play asks for independent controls and repairs missing touch input", async t => {
  const game = draft.replace("input.tap","input.pointers.some(p=>p.tap)||input.keys.KeyD||input.keys.ArrowLeft");
  const {post,calls}=setup(t,(_,n)=>completion(n===1?draft:game));
  const res = await post({prompt:"Make a two-player air hockey game"});
  assert.equal(res.status,200);
  assert.equal((await res.json() as FreeformGame).players,2);
  assert.equal(calls.length,2);
  assert.match(calls[0].messages[0].content,/Two simultaneous/);
  assert.match(calls[1].messages.at(-1)!.content,/independent actors/);
});

test("capacity retry preserves the same design request and emits a safe progress event", async t => {
  const course={title:"Ion Relay",sky:"aurora",pace:300,laps:1,colors:["#ff4466","#aa66ff"],gates:"1234532152",players:1};
  const {app,calls}=setup(t,(_,n)=>n===1 ? Response.json({error:{code:"concurrency_limited",message:"private provider detail"}},{status:429}) : completion(JSON.stringify(course)));
  const res=await app.request("/api/create",{method:"POST",headers:{"content-type":"application/json",accept:"application/x-ndjson"},body:JSON.stringify({prompt:"space ship race"})});
  const events=await res.text();
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1],calls[0]);
  assert.match(events,/Waiting for capacity/);
  assert.doesNotMatch(events,/private provider detail/);
  const last=JSON.parse(events.trim().split("\n").at(-1)!);
  assert.equal(last.status,200);
  assert.equal(last.data.probe,"race");
});

test("persistent capacity pressure stops after two retries, without a generic failure or invalid draft", async t => {
  const {post,calls}=setup(t,()=>Response.json({error:{code:"no_capacity",message:"No capacity"}},{status:503}));
  const res=await post({prompt:"Make a tiny maze"});
  assert.equal(res.status,503);
  assert.equal((await res.json() as {error:string}).error,"inference_capacity");
  assert.equal(calls.length,3);
});

test("never replays an access error, quota error, long Retry-After or a partially streamed generation", async t=>{
  const replies=[
    Response.json({error:{code:"private_code",message:"Forbidden"}},{status:403}),
    Response.json({error:{code:"insufficient_quota",message:"Quota used up"}},{status:429}),
    Response.json({error:{code:"no_capacity",message:"No capacity"}},{status:503,headers:{"retry-after":"60"}}),
    new Response('data: {"choices":[{"delta":{"content":"let game"}}]}\n\ndata: {"error":{"code":"concurrency_limited","message":"Busy"}}\n\n',{headers:{"content-type":"text/event-stream"}})
  ];
  const {app,calls}=setup(t,()=>replies.shift()!);
  for(const reason of ["inference_access","inference_quota","inference_capacity","stream_interrupted"]){
    const res=await app.request("/api/create",{method:"POST",headers:{"content-type":"application/json",accept:"application/x-ndjson"},body:JSON.stringify({prompt:"Make a tiny maze"})});
    const events=await res.text();
    assert.doesNotMatch(events,/private_code/);
    assert.equal(JSON.parse(events.trim().split("\n").at(-1)!).data.error,reason);
  }
  assert.equal(calls.length,4);
});

test("flags unbound movement axes without mistaking properties or callback arguments for globals", async t=>{
  const bad=draft.replace("elapsed += dt;","if(input.keys.KeyW) elapsed += moveY;");
  const good=draft.replace("elapsed += dt;","const dir={moveY:1}; [dir].forEach(({moveY})=>elapsed += moveY*dt);");
  const {calls,post}=setup(t,(_,n)=>completion(n===1?bad:good));
  const res=await post({prompt:"jump between stones"});
  assert.equal(res.status,200);
  assert.equal(calls.length,2);
  assert.match(calls[1].messages.at(-1)!.content,/Undeclared movement coordinate moveY/);
});

test("hexagonal boards keep hex geometry, bounded neighbors and turn-based controls", async t=>{
  const {calls,post}=setup(t,()=>completion(draft));
  const res=await post({prompt:"Two-player turn-based strategy game on a hex grid"});
  assert.equal(res.status,200);
  assert.equal(calls.length,1);
  assert.match(calls[0].messages[0].content,/off-board neighbors/);
  assert.doesNotMatch(calls[0].messages[0].content,/square cells|Two simultaneous/);
});

test("an existing spaceship race keeps both pilots through a sunset and lap change without another call",async t=>{
  const {calls,post}=setup(t,()=>completion(JSON.stringify({title:"Neon Drift",sky:"purple",colors:["#33ddee","#ffaa44"],pace:"280",laps:1,players:2,gates:[1,2,3,4,5,4,3,2,1,2]})));
  const first=await (await post({prompt:"Can we get a two-player spaceship race? My friend and I share a keyboard. Make the sky purple, with boost gates and asteroids."})).json() as FreeformGame;
  assert.equal(first.players,2);
  const edit=await (await post({prompt:"Keep it two player but change the race to two laps and give us a sunset.",previous:first.code,players:2})).json() as FreeformGame;
  assert.equal(calls.length,1);
  assert.equal(edit.players,2);
  assert.equal(edit.code,first.code.replace('"laps":1','"laps":2').replace('"sky":"nebula"','"sky":"dusk"'));
});

test("invisible collections, clearing during drawing and invalid held keys receive focused repairs",async t=>{
  let broken="";
  const {calls,post}=setup(t,(_,n)=>completion(n%2?broken:draft));
  for(const [mistake,signal] of [
    ["const tiles = new Array(8).map((_,i)=>({x:i*80}));",/empty slots/],
    ["const tiles = Array(12).fill({x:0,y:0});",/same object/],
    ["for(let i=0;i<9;i++){ctx.clearRect(0,0,W,H); ctx.fillRect(i*80,100,60,60)}",/erases earlier/],
    ['if(input.keys["d"])dx=1;',/held key codes/]
  ] as const){
    broken=draft.replace("elapsed += dt;",mistake);
    const response=await post({prompt:"a board game"});
    assert.equal(response.status,200);
    assert.match(calls.at(-1)!.messages.at(-1)!.content,signal);
  }
  assert.equal(calls.length,8);
});

test("ordinary array construction, held code fallbacks and small clears remain valid",async t=>{
  const valid=draft.replace("elapsed += dt;",`
    const grid=Array.from({length:4},(_,i)=>({x:i*50}));
    const fill=Array(4).fill(0).map((_,i)=>i+1);
    for(const p of grid){ctx.clearRect(p.x,10,50,50)}
    if(input.keys.KeyD || input.keys.d) dx=1;`);
  const {post,calls}=setup(t,()=>completion(valid));
  assert.equal((await post({prompt:"a board game"})).status,200);
  assert.equal(calls.length,1);
});

test("sparse player feedback prioritizes actual actors, explicit counts and visible destinations",async t=>{
  const {post,calls}=setup(t,()=>completion(draft));
  for(const prompt of ["Make four lanterns blink in sequence","Hop from a floating platform to the far bank","Take turns on a hex grid with six rounds"]){
    await post({prompt,previous:snake,failure:"Sparse playfield. The center looks empty."});
  }
  const systems=calls.map(c=>c.messages[0].content);
  assert.match(systems[0],/exactly 4 distinct objects/);
  assert.match(systems[0],/Extra decoration alone/);
  assert.match(systems[1],/both endpoints/);
  assert.match(systems[2],/neutral cells/);
  assert.match(systems[2],/fresh press/);
  assert.doesNotMatch(systems[2],/exactly 6 distinct/);
});

test("literal counts apply only to the named fixed collection",async t=>{
  const {post,calls}=setup(t,(_,n)=>completion(draft.replace("let snake",`const lanterns=Array.from({length:${n===1?3:4}},(_,i)=>({x:i*80}));let snake`)));
  assert.equal((await post({prompt:"Show four lanterns in sequence"})).status,200);
  assert.equal(calls.length,2);
  assert.match(calls[1].messages.at(-1)!.content,/exactly 4 distinct pieces/);
});

test("offline remixes honor card and planet counts and suggest meaningful next edits", async t => {
  const {post,calls} = setup(t, () => { throw Error("unexpected inference"); }, true);
  const memory = await (await post({prompt:"Flower memory with eight pairs"})).json() as FreeformGame;
  assert.match(memory.code, /difficulty=8/);
  assert.ok(memory.remix?.includes("Make it easier"));
  const fewer = await (await post({prompt:"Use 8 cards and change to blue",previous:memory.code})).json() as FreeformGame;
  assert.match(fewer.code,/pairs #4556d8 4/);
  assert.ok(fewer.remix?.includes("Make it harder"));
  const invalid = await post({prompt:"Use 20 pairs", previous:fewer.code});
  assert.equal(invalid.status,422);
  const golf = await (await post({prompt:"Space golf with three planets"})).json() as FreeformGame;
  assert.match(golf.code, /difficulty=3/);
  assert.equal(calls.length,0);
});

test("falling-object games receive art, collision and reset guidance without changing the brief", async t => {
  const { post, calls } = setup(t, () => completion(draft));
  const prompt = "Catch falling stars in a jar. End after three misses.";
  await post({ prompt });
  assert.equal(JSON.parse(calls[0].messages[1].content).prompt, prompt);
  assert.match(calls[0].messages[0].content, /Falling objects:/);
  assert.match(calls[0].messages[0].content, /crosses the rim/);
});

test("a build with no answer from the API reports a timeout or an unavailable builder, never an inference issue", async t => {
  const refused = setup(t, () => { throw new TypeError("fetch failed"); });
  const res = await refused.post({ prompt: "build snake" });
  assert.equal(res.status, 502);
  assert.equal((await res.json() as { error: string }).error, "generation_failed");
  assert.equal(refused.calls.length, 1);

  const app = new Hono();
  const config = loadConfig({ DEMO_MODE: "0", INFER_TIMEOUT_MS: "40" }, []);
  registerFreeform(app, config, new HttpB3IQClient(config, {
    nodeUrl: "https://test.invalid",
    fetch: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }),
  }));
  const late = await app.request("/api/create", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "build snake" }),
  });
  assert.equal(late.status, 504);
  assert.equal((await late.json() as { error: string }).error, "timeout");
});
