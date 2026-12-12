import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mountGame} from "../public/runner.js";

const {chromium} = createRequire(new URL("../ui/package.json",import.meta.url))("playwright-core");

test("board probe catches collapsed geometry while leaving a minimal game playable", async t => {
  const browser = await chromium.launch({channel:"chrome"});
  t.after(() => browser.close());
  const page = await browser.newPage();
  // Give sandboxed frames a normal parent origin without leaving the browser.
  await page.route("https://playfield.test/**", route => route.fulfill({
    contentType:"text/html", body:"<!doctype html><main></main>"
  }));
  await page.goto("https://playfield.test/");
  await page.addScriptTag({content:"window.mountGame="+mountGame.toString()});
  function check(points,probe="board") {
    return page.evaluate(([points,probe])=>new Promise(resolve=>{
      const code = `return (dt,input) => {
        ctx.fillStyle="#161a20";ctx.fillRect(0,0,W,H);
        ctx.fillStyle="#fff";ctx.font="18px sans-serif";ctx.fillText("Moves 2",20,40);
        for(const [x,y] of ${JSON.stringify(points)})ctx.fillRect(x,y,20,20);
      }`;
      const game = window.mountGame(document.querySelector("main"),code,{
        probe, onReady:()=>{game.stop();resolve("OK")}, onError:error=>{game.stop();resolve(error)}
      });
    }),[points,probe]);
  }
  assert.match(await check(Array(20).fill([470,294])), /Sparse playfield/);
  assert.match(await check([]), /Sparse playfield/);
  assert.equal(await check([[450,260],[680,260]]),"OK");
  assert.equal(await check([[365,112],[364,395]]),"OK");
  assert.equal(await check([[470,294]],true),"OK");
});
