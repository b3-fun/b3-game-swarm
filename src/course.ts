import { runnerArt } from "./runnerArt.ts";
import { runnerScenery } from "./runnerScenery.ts";

const fields = {
  hero:["fox","cat","rabbit","dog","robot"],
  scene:["snow","forest","meadow","desert","moon"],
  sky:["day","sunset","night"],
  obstacle:["log","rock","cactus","cone"],
  pickup:["berry","coin","star","carrot","gem"],
} as const;
type Design = Record<keyof typeof fields, string> & {color:string; title:string; speed:number; pattern:string};
const header = "const spec = ";
function settings(code:string): Design | undefined {
  if (!code.startsWith(header) || !code.endsWith(loop)) return;
  try {
    return JSON.parse(code.slice(header.length,code.indexOf(";\n")));
  } catch { return; }
}

// Only offer the composer when the user has asked for its specific rules.
// Unfamiliar subjects and edits continue to use full source generation.
export function courseBrief(prompt:string, previous:string) {
  const old = settings(previous);
  if (previous && !old) return null;
  if (old && !/\b(?:day(?:light|time)?|noon|morning|sunny|evening|sunrise|dusk|dawn|easier|beginners?|harder|faster|slower|speed|pace|colors?|colour|tail|legs|palette|night(?:time)?|stars?|starry|sky|mountains?|snowy?|forest|robot|desert|meadow|moon|rabbit|cat|fox|dog|sunset|twilight|berries|coins?|gems?|carrots?|logs?|rocks?|cactus|cones?)\b/i.test(prompt)) return null;
  if (!old && (!/\b(fox|cat|kitten|rabbit|bunny|dog|puppy|robot)\b/i.test(prompt)
    || !/\b(collect|pick up|grab|gather|catch)/i.test(prompt))) return null;
  if (/\b(3d|multiplayer|double[- ]jump|fly|swim|run backwards|power.?ups?|platforms?|racing|enemies|no obstacles|reverse|gravity|boss|puzzle|shooter|shoot|dash)\b/i.test(prompt)) return null;
  return `Design a one-button side-scrolling runner where one hero jumps hazards to collect items. Output just JSON.
Include all keys: title, hero, color, scene, sky, obstacle, pickup, speed, pattern. Use an original title describing this specific character and environment. Return one valid JSON object, no markdown.
Choose hero fox/cat/rabbit/dog/robot, scene snow/forest/meadow/desert/moon, sky day/sunset/night, obstacle log/rock/cactus/cone, pickup berry/coin/star/carrot/gem. Use color for the fur or body as a six-digit hex string with a # prefix. For pattern, design a string sequence of 6-12 digits, 1 for single pickups, 2 for pairs and 3 for arcs. Speed 200-320 pixels/second. A starry sky, layered mountains, running legs and white-tipped fox tail are supported. Preserve all user details. If the request needs a different subject, environment or mechanic, output CUSTOM. Use only original designs.
${old ? "Revise this design, preserving unchanged fields: "+JSON.stringify(old) : ""}`;
}

export function courseDraft(prompt:string, content:string, previous:string) {
  const old = settings(previous);
  let data;
  try { data = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}")+1)); }
  catch {return null;}
  if (!data || typeof data!=="object" || Array.isArray(data)) return null;
  const title = String(data.title||"").replace(/[^\p{L}\p{N} '&-]/gu,"").trim().slice(0,38);
  if (!title || typeof data.color !== "string" || !/^#[\da-f]{6}$/i.test(data.color)) return null;
  const spec = {title,color:data.color} as Design;
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (!(fields[key] as readonly string[]).includes(data[key])) return null;
    spec[key]=data[key];
  }
  // Respect explicit nouns even when a model repeats the sample JSON.
  const names = prompt.toLowerCase().replace(/\b(?:blue|straw|rasp)?berries\b/g,"berry")
    .replace(/\b(?:blue|straw|rasp)berry\b/g,"berry").replace(/\bbunny\b/,"rabbit")
    .replace(/\bsnowy\b/,"snow").replace(/\bkitten\b/,"cat").replace(/\bpuppy\b/,"dog");
  for (const key of ["hero","obstacle","pickup","scene"] as const) {
    const hit = fields[key].find(value=>new RegExp("\\b"+value+"s?\\b").test(names));
    // A request for stars in the night sky should not replace the player's collectibles.
    const skyStars = key==="pickup" && hit==="star" && /\b(?:sky|night|background)\b/.test(names)
      && !/\b(?:collect\w*|catch\w*|gather\w*|pick up|grab\w*|pickups?)\b/.test(names);
    if (hit && !skyStars) spec[key]=hit;
    else if (old) spec[key]=old[key];
  }
  if (/\borange (?:little )?(fox|cat|dog|rabbit|robot)\b/i.test(prompt)) spec.color="#ff872d";
  if (old) {
    if (!/\b(?:sky|weather|lighting)\b/i.test(prompt)) spec.sky=old.sky;
    if (spec.hero===old.hero && !/\b(?:colou?r|palette|red|orange|pink|green|blue|purple|yellow|violet|grey|gray|black)\b/i.test(prompt)) spec.color=old.color;
  }
  // The most recent explicit time overrides both the previous palette and
  // the model's suggestion, including edits phrased as "night to daytime".
  const when = names.match(/\b(?:twilight|midnight|night(?:time)?|starry|day(?:time|light)?|morning|sunny|noon|sunset|sunrise|dusk|dawn|evening)\b/g)?.at(-1);
  if (when) spec.sky = /night|twilight|starry/.test(when) ? "night" : /day|sunny|morning|noon/.test(when) ? "day" : "sunset";
  const speed = Number(data.speed);
  spec.speed = /easier|beginners?|slower/i.test(prompt) ? 200 :
    /harder|faster/i.test(prompt) ? Math.min(320,(old?.speed??235)+50) :
    old && !/\b(?:speed|pace)\b/i.test(prompt) ? old.speed :
    Math.max(200,Math.min(320,Number.isFinite(speed)?speed:old?.speed??240));
  spec.pattern = typeof data.pattern === "string" && /^[123]{4,12}$/.test(data.pattern) ? String(data.pattern) : old?.pattern??"123213";
  if (old && !/pickups?|pattern|groups?|sequence|clusters?|level layout/i.test(prompt)) spec.pattern=old.pattern;
  const items = spec.pickup === "berry" ? "berries" : spec.pickup+"s";
  return {title,controls:"Tap or press Space to jump over obstacles and collect "+items+". Three lives. Jump to restart after a loss.",
    code:header+JSON.stringify(spec)+";\n"+runnerScenery+"\n"+runnerArt+"\n"+loop};
}

// One world coordinate system for rendering, hit tests and replay. Generated
// data is serialized above, never interpreted as drawing commands.
const loop = String.raw`
let time=0, track=0, score=0, lives=3, height=0, vy=0, grace=0, held=false, next=0, ahead=0;
const floorY=422, px=154, objects=[], sparks=[];
function newRun(){
  time=track=score=height=vy=grace=next=0; lives=3;
  objects.length=sparks.length=0; ahead=535;
}
function extend(){
  while(ahead-track<1450){
    const n=+spec.pattern[next%spec.pattern.length];
    objects.push({x:ahead,y:floorY,block:true});
    for(let i=0;i<n;i++){
      const offset=i-(n-1)/2;
      objects.push({x:ahead+offset*43,y:floorY-170+offset*offset*26,block:false});
    }
    ahead+=440+n*41;next++;
  }
}
function burst(x,y,ink){
  for(let i=0;i<9;i++)sparks.push({x,y,vx:Math.cos(i*2.4)*94,vy:Math.sin(i*2.4)*91-52,ink,life:.39});
}
function panel(x,y,w,h){
  ctx.fillStyle="#101b32de";ctx.beginPath();ctx.roundRect(x,y,w,h,18);ctx.fill();
}
newRun();
return function(dt,input){
  const key=!!(input.tap||input.keys.Space||input.keys.ArrowUp);
  const jump=key&&!held;held=key;
  if(!lives && jump){newRun();}
  dt=Math.min(dt,.05);
  if(lives){
    time+=dt;grace=Math.max(0,grace-dt);
    track+=dt*Math.min(355,spec.speed+time*1.1);
    if(jump&&height===0)vy=716;
    height=Math.max(0,height+vy*dt-790*dt*dt);
    vy=height?vy-1580*dt:0;
    extend();
    for(let i=objects.length-1;i>=0;i--){
      const o=objects[i],x=o.x-track;
      if(x < -55){objects.splice(i,1);continue}
      if(o.block){
        if(!o.hit&&Math.abs(x-px)<41&&height<33&&grace<=0){
          o.hit=true;lives--;grace=1;burst(x,floorY-33,"#ff977e");
        }
      }else if(Math.abs(x-px)<37&&Math.abs(floorY-height-26-o.y)<39){
        score++;burst(x,o.y,"#ffdd64");objects.splice(i,1);
      }
    }
  }
  drawLandscape(track,time);
  for(const o of objects){
    const x=o.x-track;if(x>W+55)continue;
    if(o.block)drawObstacle(x,floorY);else drawPickup(x,o.y,time);
  }
  ctx.fillStyle="#19234040";ctx.beginPath();ctx.ellipse(px,423,31-height*.09,6,0,0,7);ctx.fill();
  ctx.save();if(grace>.1&&Math.floor(time*12)%2)ctx.globalAlpha=.5;
  drawHero(px,floorY-height,track*.071,height>0);ctx.restore();
  for(let i=sparks.length-1;i>=0;i--){
    const p=sparks[i];p.life-=dt;p.vy+=280*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;
    if(p.life<0){sparks.splice(i,1);continue}
    ctx.fillStyle=p.ink;ctx.fillRect(p.x,p.y,5,5);
  }
  panel(22,20,124,54);drawPickup(51,47,time);
  panel(661,20,277,54);
  ctx.fillStyle="#fff";ctx.font="bold 25px system-ui";ctx.textAlign="left";ctx.fillText(String(score),80,56,56);
  ctx.textAlign="right";ctx.fillText(Math.floor(track/30)+" m",790,56,113);
  for(let i=0;i<3;i++){
    ctx.fillStyle=i<lives?"#ff7880":"#ffffff40";
    ctx.font="bold 30px system-ui";ctx.fillText("♥",846+i*34,57);
  }
  if(!lives){
    panel(291,163,378,163);
    ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="bold 33px system-ui";
    ctx.fillText("Run complete",480,217);
    ctx.font="500 22px system-ui";ctx.fillText("Collected "+score+"   ·   "+Math.floor(track/30)+" m",480,255);
    ctx.fillStyle="#bae5fe";ctx.fillText("Tap or Space to play again",480,294);
  }
};`;
