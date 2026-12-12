import assert from "node:assert/strict";
import { compileFunction, Script } from "node:vm";
import test from "node:test";
import { networkBrief, networkDraft } from "../src/network.ts";

const prompt = "Make a 5x5 puzzle. Rotate pipe tiles to carry water from a spring to a garden.";
const art = { title:"Valley Bloom", source:"Spring", goal:"Garden", theme:"garden",
  sky:"#173347", flow:"#3cdffa", accent:"#ffcd66", win:"In bloom!" };

test("single-route rotation requests use the art brief and preserve board dimensions", () => {
  assert.match(networkBrief(prompt)!, /5×5/);
  assert.match(networkBrief("Turn wires to connect the battery to the bulb. Four by six.")!, /4×6/);
  assert.match(networkBrief("Rotate 7 × 7 tiles to link the stars")!, /7×7/);
  for (const other of [
    "Rotate the camera to guide the player along a path", "Rotate on the tiles collecting power-ups",
    "Connect four", "Fly past green pipes", "Rotate falling blocks to complete a row",
    "A turn-based tile game to reach a destination", "Rotate the camera over a garden",
    "Rotate pipes to connect all water sources", "Rotate 13x8 paths to connect two doors",
  ]) assert.equal(networkBrief(other), null, other);
});

test("only validated configuration fields become data inside a strict editable game", () => {
  for (const bad of ["DECLINE", "", "{", "null", "[]", "{}", JSON.stringify({...art, sky:"red"}),
    JSON.stringify({...art, theme:"bogus"}), JSON.stringify({...art, title:"<script>"})]) {
    assert.equal(networkDraft(prompt, bad), null);
  }
  for (const theme of ["garden","circuit","cosmos"]) {
    const json = JSON.stringify({...art, theme, code:"not executable", title:'A "lit" path'});
    const game = networkDraft(prompt, "```json\n"+json+"\n```")!;
    assert.ok(game && Buffer.byteLength(game.code)<16384);
    assert.ok(!game.code.includes("not executable"));
    assert.ok(game.controls.includes(art.goal));
    const [start,body] = game.code.split("return function(dt,input){");
    const strict = '"use strict";\n';
    new Script(strict+start);
    compileFunction(strict+body.replace(/};$/,""),["dt","input"]);
    compileFunction(strict+game.code,["ctx","W","H"]);
  }
});

test("every scramble starts broken, plays through legal taps, and resets to the same board", () => {
  // Exercise only this repository's known mechanics with fixed test data. Capture
  // the pre-scramble solution and replay it using the player's actual hit boxes.
  for (const dimensions of ["3x3","5x5","6x4","4x7","9x9"]) {
    const {code} = networkDraft(prompt.replace("5x5",dimensions),JSON.stringify(art))!;
    const mechanics = code.split("const ink=")[0].replace("const solved=trace(board);",
      "solution=board.slice();const solved=trace(board);");
    const build = compileFunction(`"use strict";let solution;
      ${mechanics}
      return {cols,rows,left,top,unit,update,
        state:()=>({tiles:tiles.slice(),path,solution,won,moves,original})};`);
    const {cols,rows,left,top,unit,update,state} = build();
    const tap = (x:number,y:number) => update(.016,{x,y,tap:true,keys:{}});
    let previous;
    for (let n=1;n<=60;n++) {
      const first=state();
      assert.equal(first.won,false);
      assert.equal(first.moves,0);
      assert.equal(first.path.length,2);
      assert.notEqual(first.original,previous);
      previous=first.original;
      assert.equal(first.tiles.length,cols*rows);
      for(let i=0;i<cols*rows && !state().won;i++){
        for(let j=0;j<3 && !state().won && state().tiles[i]!==first.solution[i];j++) {
          tap(left+(i%cols+.5)*unit,top+(Math.floor(i/cols)+.5)*unit);
        }
      }
      const end=state();
      assert.ok(end.won && end.moves>0);
      assert.equal(end.path.at(-1).at,cols*rows-1);
      tap(left+10,top+10);
      assert.equal(state().moves,end.moves);
      tap(270,480);
      assert.deepEqual(state().tiles,first.tiles);
      assert.equal(state().moves,0);
      assert.equal(state().won,false);
      tap(110,480);
    }
  }
});
