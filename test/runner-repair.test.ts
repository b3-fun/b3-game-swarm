import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { HttpB3IQClient } from "../src/b3iq.ts";
import { registerFreeform } from "../src/freeform.ts";
import { loadConfig } from "../src/config.ts";

test("request a moving course only for auto-runners and provide repairs for missing actors", async () => {
  const app = new Hono();
  const code = `let x = 600;
return function(dt,input) {
  x -= 180*dt;
  ctx.fillRect(x, 370, 80, 40);
  ctx.fillRect(150, input.tap ? 200 : 370, 30, 40);
}`;
  let directions = "";
  const config = loadConfig({DEMO_MODE:"0"},[]);
  registerFreeform(app,config,new HttpB3IQClient(config,{nodeUrl:"https://test.invalid",fetch:async (_url, init) => {
    directions = JSON.parse(String(init?.body)).messages[0].content;
    return Response.json({choices:[{message:{content:"// Title: Jump\n// Controls: Tap to jump over logs.\n"+code}}]});
  }}));
  for (const [prompt,expected] of [
    ["An endless runner through a field", "runner"],
    ["Hop over obstacles, tap to jump", "runner"],
    ["A platformer where I use arrows and space to jump over logs", undefined],
    ["Turn-based puzzle with falling pieces", undefined],
  ] as const) {
    const response = await app.request("/api/create",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({prompt, previous:code, failure:"Cannot read properties of undefined (reading 'x')"})});
    assert.equal(response.status,200);
    assert.equal((await response.json() as {probe?:string}).probe,expected);
    assert.match(directions,/empty list/);
    assert.equal(directions.includes("Auto-scrolling runner"),!!expected);
  }
});
