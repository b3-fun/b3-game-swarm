import assert from "node:assert/strict";
import { compileFunction } from "node:vm";
import test from "node:test";
import { demoRace, explicitRaceEdit, requestedPlayers, spaceRaceBrief, spaceRaceDraft } from "../src/spaceRace.ts";

const prompt="A two-player space ship race";
const course={title:"Solar Slalom",colors:["#ff9944","#88eeff"],gates:"1354241523",laps:2,sky:"dusk",pace:270,players:2};
const design=JSON.stringify(course);

test("races specialize only a supported space sprint and never unrelated edits",()=>{
  assert.ok(spaceRaceBrief(prompt));
  for(const other of ["Space golf","Space race history trivia","Rocket race with collectible coins", "Pirate race", "Space ship shooter", "3D spaceship race",
    "A racing card game in space","Space race with four players", "Online multiplayer rocket racing",
    "A rocket race where I shoot aliens"])assert.equal(spaceRaceBrief(other),null,other);
  assert.equal(spaceRaceBrief("Make a space race","let steps=3;"),null);
  assert.equal(spaceRaceDraft(prompt,"not valid", ""),null);
  assert.equal(requestedPlayers("Local 2P"),2);
  assert.equal(requestedPlayers("One player against a bot"),1);
});

test("a targeted race edit carries forward the original track, scene and other ship",()=>{
  const first=spaceRaceDraft(prompt,design)!;
  assert.equal(first.players,2);
  assert.ok(first.controls.includes("Local 2P"));
  const next=spaceRaceDraft("Make it faster and change P2 to pink",JSON.stringify({...course,sky:"nebula",pace:395,gates:"1223443111"}),first.code)!;
  assert.match(next.code,/"pace":330/);
  assert.match(next.code,/"sky":"dusk"/);
  assert.match(next.code,/"gates":"1354241523"/);
  assert.match(next.code,/"colors":\["#ff9944","#ff87c6"\]/);
  const solo=spaceRaceDraft("Solo vs CPU",design,next.code)!;
  assert.equal(solo.players,1);
  assert.ok(solo.controls.includes("Solo"));
  assert.equal(spaceRaceBrief("Add lasers and aliens",solo.code),null);
  const combined=explicitRaceEdit("Make it faster with two laps, a sunset sky and a pink ship for P2.",first.code)!;
  assert.match(combined.code,/"colors":\["#ff9944","#ff87c6"\]/);
  assert.match(combined.code,/"sky":"dusk"/);
});

test("separate steering, crossing fingers, finish, held-key protection and rematch",()=>{
  // Only this repository's fixed simulation fixture. Never run model code.
  const first=demoRace(prompt)!;
  const fixture=first.code.split("function box(")[0];
  const build=compileFunction('"use strict";'+fixture+'return {pilots,update,done:()=>result};');
  const {pilots,update,done}=build();
  const tick=(keys:Record<string,boolean>={},pointers:unknown[]=[])=>update(.05,{keys,pointers,tap:false});
  for(let i=0;i<10;i++)tick({KeyD:true,ArrowLeft:true});
  assert.ok(pilots[0].x>320 && pilots[1].x<160);
  for(let i=0;i<20;i++)tick({},[{startX:100,x:75},{startX:750,x:910}]);
  assert.ok(pilots[0].x<110 && pilots[1].x>390);
  tick({},[{startX:100,x:530},{startX:750,x:350}]);
  assert.ok(pilots[0].v>0 && pilots[1].v<0);
  for(let i=0;i<1200&&!done();i++)tick({Space:true});
  assert.ok(done());
  tick({Space:true});
  assert.ok(done());
  tick();
  tick({Space:true});
  assert.equal(done(),"");
  assert.equal(pilots[0].d,0);
  assert.equal(pilots[1].rings,0);
});

test("pilot edits follow explicit labels without swallowing unsupported requests", () => {
  const first = spaceRaceDraft(prompt, design)!;
  const edited = explicitRaceEdit("Make P2 red and player 1 blue with three laps", first.code)!;
  assert.match(edited.code, /"colors":\["#66aaff","#ff5967"\]/);
  assert.match(edited.code, /"laps":3/);
  assert.equal(edited.players, 2);
  assert.match(explicitRaceEdit("Pink for P2", edited.code)!.code, /"colors":\["#66aaff","#ff87c6"\]/);
  assert.equal(explicitRaceEdit("P2 red and give P1 a shield", first.code), null);
  assert.equal(spaceRaceBrief("Space ship race with 6 laps"), null);
  assert.equal(spaceRaceBrief("Switch to ten laps", first.code), null);
  const recolored = spaceRaceDraft("Make the left spaceship pink", JSON.stringify({...course, pace:350}), first.code)!;
  assert.match(recolored.code, /"pace":270/);
});
