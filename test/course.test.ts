import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { HttpB3IQClient } from "../src/b3iq.ts";
import { registerFreeform, type FreeformGame } from "../src/freeform.ts";
import { loadConfig } from "../src/config.ts";
import { courseBrief, courseDraft } from "../src/course.ts";

const prompt="An orange fox in a snowy forest. Hop over logs and pick up blueberries. Tap to jump.";
const design={title:"Pine Valley",hero:"fox",color:"#db9d54",scene:"snow",sky:"day",obstacle:"log",pickup:"berry",speed:255,pattern:"112332"};

test("runner composition and edits preserve the requested game and pass the player contract",async ()=>{
  const app=new Hono();
  const briefs:string[]=[];
  const config=loadConfig({DEMO_MODE:"0"},[]);
  registerFreeform(app,config,new HttpB3IQClient(config,{nodeUrl:"https://test.invalid",fetch:async (_url,init)=>{
    briefs.push(JSON.parse(String(init?.body)).messages[0].content);
    return Response.json({choices:[{message:{content:JSON.stringify(design)}}]});
  }}));
  const run=async (text:string,previous?:string)=>{
    const r=await app.request("/api/create",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({prompt:text,previous})});
    const data=await r.json() as FreeformGame;
    assert.equal(r.status,200,JSON.stringify(data).slice(0,190));
    assert.equal(data.probe,"runner");
    assert.ok(Buffer.byteLength(data.code)<16384);
    return data.code;
  };
  const first=await run(prompt);
  assert.match(first,/^const spec = .*"scene":"snow".*"pickup":"berry"/);
  const next=await run("Night sky with stars, please. Make it easier.",first);
  assert.match(next,/"sky":"night"/);
  assert.match(next,/"pickup":"berry"/);
  assert.match(next,/"speed":200/);
  assert.match(briefs[1],/Pine Valley/);
  const day=await run("Turn it into a bright daytime run with gold coins.",next);
  assert.match(day,/"sky":"day"/);
  assert.match(day,/"pickup":"coin"/);
  assert.match(day,/"scene":"snow"/);
  assert.match(day,/"hero":"fox"/);
  assert.match(day,/"speed":200/);
  assert.equal(briefs.length,3);
});
test("unsupported course mechanics and malformed design data leave the freeform route available",()=>{
  assert.equal(courseBrief("A rabbit collects coins using a double jump",""),null);
  assert.equal(courseBrief("An owl collects stars",""),null);
  assert.equal(courseDraft(prompt,"CUSTOM",""),null);
  assert.equal(courseDraft(prompt,JSON.stringify({...design,hero:"other"}),""),null);
  assert.equal(courseDraft(prompt,JSON.stringify({...design,color:"not a color"}),""),null);
});
