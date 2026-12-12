import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(new URL("../ui/package.json", import.meta.url))("playwright-core");
const prompts = JSON.parse(await readFile(new URL("./prompts.json",import.meta.url),"utf8"));
const {values:args} = parseArgs({options:{url:{type:"string"},out:{type:"string"},start:{type:"string"},limit:{type:"string"}}});
const start=Number(args.start ?? 1), limit=Number(args.limit ?? prompts.length);
if(!args.url || !args.out || !Number.isInteger(start) || start<1 || start>prompts.length ||
   !Number.isInteger(limit) || limit<1) throw Error("Use --url <Game Forge origin> --out <directory> [--start 1 --limit 20]");
const url=new URL(args.url), out=resolve(args.out);
if(url.pathname!=="/" || url.search || url.hash || url.username || url.password ||
  !(url.protocol==="https:" || (url.protocol==="http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)))) {
  throw Error("Supply a clean HTTPS origin or localhost URL.");
}
await mkdir(out,{recursive:true,mode:0o700});
const pathFor=id=>join(out,String(id).padStart(2,"0"));
const clean=message=>String(message).split("\n")[0].replace(/https?:\/\/\S+/g,"[URL]").slice(0,200);
const failed=new Set();
const browser=await chromium.launch({channel:"chrome",headless:true});

// Quantize the actual player pixels after compositing, including sandbox frames.
// Comparing frames shows visible change, not whether a rule was implemented.
async function sample(page,player) {
  const png=await player.screenshot({timeout:7500});
  return page.evaluate(async b64=>{
    const img=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:"image/png"}));
    const canvas=new OffscreenCanvas(160,90), c=canvas.getContext("2d");
    c.drawImage(img,0,0,160,90);
    const pixels=c.getImageData(0,0,160,90).data;
    const colors=[];
    for(let k=0;k<pixels.length;k+=4)colors.push((pixels[k]>>4)*256+(pixels[k+1]>>4)*16+(pixels[k+2]>>4));
    return colors;
  },png.toString("base64"));
}

async function run(item) {
  const page=await browser.newPage({viewport:{width:1440,height:920},deviceScaleFactor:1});
  page.setDefaultTimeout(12000);
  const started=Date.now();
  const result={...item,origin:url.origin,startedAt:new Date().toISOString(),pass:false,
    mode:null,engine:null,fallback:false,playtest:null,pageErrors:[],statuses:[],
    metrics:{posts:0,inferenceCalls:0,compilerWarnings:0,probeRepairs:0}};
  const m=result.metrics;
  let submitted;
  page.on("pageerror",err=>result.pageErrors.push(clean(err.message)));
  // Chrome may discard a completed response body after the player cancels
  // its stream reader. Observe a tee of only /api/create while it is readable.
  // Never change the original response, issue a second request or record code.
  await page.addInitScript(()=>{
    if(window!==top)return;
    const fetchGame=window.fetch.bind(window);
    const observations=window.__forgeBench=[];
    window.fetch=async(...args)=>{
      const response=await fetchGame(...args);
      const url=new URL(response.url,location.href);
      if(url.origin!==location.origin || !["/api/create","/api/runs"].includes(url.pathname)
        || (args[1]?.method??args[0]?.method)!=="POST")return response;
      const canvas=url.pathname==="/api/create";
      const trace={canvas,status:response.status,calls:0,warnings:0,retries:0};
      observations.push(trace);
      if(canvas && response.headers.get("content-type")?.includes("ndjson")){
        trace.stream=true;
        try{
          response.clone().text().then(body=>{
            for(const line of body.trim().split("\n")){
              if(!line)continue;
              const event=JSON.parse(line);
              if(event.type==="result"){
                trace.status=event.status;
                trace.error=event.data?.error;
                trace.complete=true;
                break;
              }
              if(event.tool==="Compiler" && event.tone==="warning")trace.warnings++;
              if(event.tool==="Composer" && /Switching/.test(event.message))trace.fallback=true;
              if(event.tool==="Inference" && /^(Generating|Designing|Editing|Revising)/.test(event.message))trace.calls++;
              if(event.message==="Waiting for capacity")trace.retries++;
              if(event.characters)trace.maxChars=Math.max(trace.maxChars||0,event.characters);
            }
          }).catch(()=>{trace.lost=true});
        }catch{trace.lost=true}
      }
      return response;
    };
  });
  try {
    const health=page.waitForResponse(r=>new URL(r.url()).pathname==="/healthz").then(r=>r.json()).catch(()=>null);
    await page.goto(url.href,{waitUntil:"domcontentloaded",timeout:25000});
    if(new URL(page.url()).origin!==url.origin)throw Error("Unexpected redirect");
    const config=await health;
    if(typeof config?.demo_mode!=="boolean")throw Error("Game Forge health check unavailable");
    result.mode=config.demo_mode?"demo":"live";
    await page.waitForSelector("textarea#idea");
    // Only load a predecessor created by this suite on this origin. No
    // browser profile, cookies, auth headers or unrelated history are saved.
    let prior;
    if(item.from){
      const saved=await readFile(pathFor(item.from)+".state.json","utf8").then(JSON.parse).catch(()=>null);
      if(failed.has(item.from) || saved?.origin!==url.origin || saved?.mode!==result.mode || saved?.version?.prompt!==prompts[item.from-1].prompt){
        result.blocked=true;
        throw Error("Missing prior successful case "+item.from+" in this output directory");
      }
      prior=saved.version;
      await page.evaluate(v=>localStorage.setItem("forge.games.v1",JSON.stringify([{id:"benchmark",title:v.title,versions:[v]}])),prior);
      await page.click("#recent");
      await page.click("#content .saved");
      await page.waitForSelector("#mount iframe");
    }
    const count=await page.locator("#messages .turn").count();
    await page.fill("#idea",item.prompt);
    submitted=Date.now();
    await page.click("#send");
    await page.waitForFunction(n=>document.querySelectorAll("#messages .turn").length>=n+2 &&
      document.querySelector("#progress").hidden,count,{timeout:455000});
    result.latencyMs=Date.now()-submitted;
    const error=()=>page.evaluate(()=>document.querySelector("#messages .error")?.textContent);
    const problem=await error();
    if(problem)throw Error(problem);
    const v=await page.evaluate(()=>JSON.parse(localStorage.getItem("forge.games.v1"))?.[0]?.versions.at(-1));
    if(v?.prompt!==item.prompt)throw Error("New version did not reach Recent");
    if(prior && (!v.code || prior.code===v.code))throw Error("Revision returned unchanged source");
    result.title=v.title;
    result.controls=v.controls;
    result.players=v.players;
    result.version=v.version;
    const frame=page.locator("#mount iframe");
    let player=frame;
    if(v.three){
      const studio=page.frameLocator("#mount iframe");
      player=studio.locator("#game-canvas");
      await studio.locator("#autopilot-btn").click();
      const counts=await studio.locator("#hud-verified-text").textContent();
      result.playtest=counts?.trim() || "Studio";
      const [n,total,passed,tests,ticks]=counts?.replaceAll(",","").match(/\d+/g)?.map(Number)||[];
      if(n!=null)Object.assign(m,{agentsDone:n,agents:total,qaPassed:passed,qaTotal:tests,ticks});
      if(result.mode==="live"){
        const vms=await studio.locator("#proof-vm-pill").textContent();
        const [released,spawned,peak]=vms?.match(/\d+/g)?.map(Number)||[];
        if(spawned!=null) Object.assign(m,{released,spawned,peak});
      }
      if(total>n || tests>passed)throw Error("Incomplete studio checks");
    }else{
      m.sourceBytes=Buffer.byteLength(v.code);
      result.probe=v.probe || "general";
      result.playtest=v.steps?.find(s=>s.role==="Player")?.summary || (v.mode==="demo"?"demo example":"missing");
      result.generator=v.steps?.some(s=>s.role==="Composer")?"composer":v.mode==="demo"?"demo":"freeform";
    }
    await page.waitForTimeout(350);
    const before=await sample(page,player);
    const box=await player.boundingBox();
    if(!box)throw Error("Missing game surface");
    await page.mouse.click(box.x+box.width*.37,box.y+box.height*.52);
    await page.keyboard.down("d");await page.keyboard.down(v.players===2?"ArrowLeft":"ArrowRight");
    await page.keyboard.press("Space");
    await page.waitForTimeout(380);
    await page.keyboard.up("d");await page.keyboard.up(v.players===2?"ArrowLeft":"ArrowRight");
    await page.waitForTimeout(780);
    const after=await sample(page,player);
    m.colors=new Set(after).size;
    m.changedPct=Number((100*after.filter((v,i)=>v!==before[i]).length/after.length).toFixed(2));
    const failure=await error();
    if(failure)throw Error(failure);
    if(m.colors<2)throw Error("Uniform game surface");
    if(item.id===4 && !v.three)throw Error("Expected a Studio voyage");
    if([2,3,16,20].includes(item.id) && v.players!==2)throw Error("Local multiplayer mode missing");
    if(!v.three&&result.mode==="live"&&result.playtest==="missing")throw Error("No browser playtest");
    if(!v.three && prompts.some(p=>p.from===item.id) && !result.pageErrors.length){
      const {code,title,controls,version,prompt,probe,players}=v;
      await writeFile(pathFor(item.id)+".state.json",JSON.stringify({
        origin:url.origin,mode:result.mode,version:{code,title,controls,version,prompt,probe,players}
      }),{mode:0o600});
    }
    result.pass=!result.pageErrors.length;
  }catch(e){
    const stopped=await page.evaluate(()=>document.querySelector("#messages .error:last-child")?.textContent).catch(()=>null);
    result.error=clean(stopped || e.message).replace(/Retry build$/,"").trim();
    if(stopped?.startsWith("Player stopped"))m.playerStopped=true;
  }finally{
    if(submitted)result.latencyMs??=Date.now()-submitted;
    const path=pathFor(item.id)+".png";
    await page.screenshot({path,timeout:8000}).then(()=>result.screenshot=path).catch(()=>{result.pass=false;result.error??="Screenshot failed"});
    await page.waitForFunction(()=>window.__forgeBench?.every(t=>!t.stream||t.complete||t.lost),null,{timeout:1800}).catch(()=>{});
    const traces=await page.evaluate(()=>window.__forgeBench).catch(()=>null);
    for(const t of traces||[]){
      m.posts++;
      result.engine=t.canvas?"canvas":"studio";
      result.statuses.push(t.stream && !t.complete?null:t.status);
      if(t.error)result.errorCode=t.error;
      if(t.stream && !t.complete)m.streamUnavailable=true;
      if(t.fallback)result.fallback=true;
      if(t.maxChars)m.maxDraftChars=Math.max(m.maxDraftChars||0,t.maxChars);
      if(t.retries)m.capacityRetries=(m.capacityRetries||0)+t.retries;
      m.compilerWarnings+=t.warnings;
      m.inferenceCalls+=t.calls;
    }
    if(m.streamUnavailable || (!m.posts && submitted)){
      m.inferenceCalls=m.compilerWarnings=null;
      result.fallback=null;
    }
    await page.close();
    result.durationMs=Date.now()-started;
    result.rateLimited=result.statuses.includes(429)||/too many|rate limit|builders are busy/i.test(result.error||"");
    if(result.pageErrors.length)result.pass=false;
    if(result.engine==="canvas"){
      m.probeRepairs=Math.max(0,m.posts-1);
      if(!result.playtest && /playtest/i.test(result.error||""))result.playtest="failed";
    }else if(result.engine==="studio"){
      delete m.inferenceCalls;
      delete m.probeRepairs;
      delete m.compilerWarnings;
    }
  }
  return result;
}

try {
  let limited=0;
  const cases=prompts.slice(start-1,start-1+limit);
  for(const item of cases){
    console.log("Running",item.id,item.intent);
    const result=await run(item);
    if(!result.pass)failed.add(item.id);
    await appendFile(join(out,"results.jsonl"),JSON.stringify(result)+"\n",{mode:0o600});
    console.log(item.id,result.pass?"PASS":"FAIL",result.mode,result.engine,result.latencyMs==null?"no submit":result.latencyMs+"ms",result.error || "");
    if(result.rateLimited){
      if(++limited>=2){console.warn("Two rate limits. Stopping the benchmark.");process.exitCode=2;break}
      if(item!==cases.at(-1))await sleep(61000);
    }
  }
}finally{await browser.close()}
