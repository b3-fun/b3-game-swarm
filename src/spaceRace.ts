// A shared-screen checkpoint sprint. Explicitly different mechanics stay
// with the freeform generator, including edits to unrelated games.
export type Rivals = 1 | 2;
interface Course {
  title: string;
  sky: "aurora" | "dusk" | "nebula";
  colors: [string,string];
  pace: number;
  gates: string;
  laps: number;
  players: Rivals;
}

const prefix = "const race = ";
const palette: Record<string,string> = {
  blue:"#66aaff", teal:"#50ffe1", cyan:"#6ceaff", orange:"#ff973f", pink:"#ff87c6", red:"#ff5967",
  purple:"#ae8aff", green:"#76f6a0", gold:"#ffda66", yellow:"#ffe463", white:"#f2faff",
};
const sample: Course = {
  title:"Ion Relay",sky:"nebula",colors:["#50f7dd","#ff9471"],pace:290,gates:"2345131425241352",laps:1,players:2,
};

export function requestedPlayers(text:string): Rivals | undefined {
  const words = text.toLowerCase().replace(/-/g," ").match(/\b(?:multi ?player|both of us|(?:2|two) ?(?:players?|people)|2p|pvp|with (?:a |my )?friend|solo|single ?player|1p|(?:one|1) player|(?:versus|vs\.?|against) (?:a |the )?(?:cpu|bot|ai|computer))\b/g);
  if (!words) return;
  return /^(solo|single|one|1|versus|vs|against)/.test(words.at(-1)!) ? 1 : 2;
}

function parseCourse(data:unknown): Course | null {
  if (!data || typeof data !== "object") return null;
  const {title,sky,colors,pace,gates,laps,players} = data as Course;
  if (typeof title !== "string" || !/^[\p{L}\p{N} '’&.:-]{1,36}$/u.test(title) || !title.trim() ||
    !["aurora","dusk","nebula"].includes(sky) || !Array.isArray(colors) || colors.length!==2 ||
    colors.some(c=>typeof c!=="string" || !/^#[\da-f]{6}$/i.test(c)) ||
    typeof gates!=="string" || !/^[12345]{10,24}$/.test(gates) || new Set(gates).size<3 ||
    !Number.isFinite(pace) || !Number.isInteger(laps)) return null;
  return {title:title.trim(),sky,colors,pace:Math.round(Math.min(410,Math.max(195,pace))),
    gates,laps:Math.min(5,Math.max(1,laps)),players:players===2 ? 2 : 1};
}
function prior(previous:string) {
  if (!previous.startsWith(prefix) || !previous.endsWith(game)) return null;
  try {
    const course=parseCourse(JSON.parse(previous.slice(prefix.length,previous.indexOf(";\n"))));
    return course && prefix+JSON.stringify(course)+";\n"+game===previous ? course : null;
  } catch {return null;}
}

export function spaceRaceBrief(text:string, previous="") {
  const old=prior(previous);
  if (previous && !old) return null;
  const prompt=text.toLowerCase().replace(/[-_]/g," ");
  if (!old && (!/\b(?:races?|racing|racers?|sprint)\b/.test(prompt) ||
    !/\b(?:space ?ships?|star ?ships?|rockets?|spacecraft|space racers?|space rac(?:e|ing)|galactic race|spaceship racing)\b/.test(prompt))) return null;
  if (/\b(?:3d|online|networked|remote|lobby|invites?|realistic|side ?scroll\w*|horizontal|turn based|drag race|weapons?|shoot\w*|combat|missiles?|defen[cs]e|aliens?|lasers?|enemies|bullets?|boss|platform\w*|free roam|open world|pirates?|cars?|boats?|horses?|puzzles?|buildings?|co ?op|power ?ups?|fuel|gravity|gravity wells?|rpg|battle|strategy|cards?|levels?|ships? selection|shop|quizzes|quiz|trivia|history|currenc(?:y|ies)|coins?|cities|upgrades?|endless|time trial|without obstacles|no (?:rocks|obstacles|asteroids)|track editor|(?:[3-9]|three|four) players?)\b/.test(prompt)) return null;
  // Don't coerce a requested long course into the five-lap sprint.
  if (/\b(?:[06-9]|\d{2,}|six|seven|eight|nine|ten|eleven|twelve)\s*laps?\b/.test(prompt)) return null;
  if (old && !requestedPlayers(text) && !/\b(?:speed|fast\w*|slow\w*|easier|harder|laps?|course|pace|gates?|stars?|sky|sunset|dusk|aurora|nebula|theme|rename|layout|pattern|gold|white|colou?rs?|palette|red|blue|pink|cyan|yellow|purple|green|orange|teal|title)\b/.test(prompt)) return null;
  return `Design a top-down split-screen space race. Each pilot steers left and right through golden boosts and around asteroids. For incompatible requests output CUSTOM. Otherwise return only JSON with an original short title, sky (nebula for purple, dusk for sunset, aurora for teal), colors (two distinct bright #RRGGBB hulls), pace (195–410), laps (1–5), players (1 vs CPU, 2 local), gates (10–24 digits 1–5, at least three distinct digits, alternate nearby lanes). No commentary.
${old ? "Edit only the requested settings on "+JSON.stringify(old) : "Design a new course in this format "+JSON.stringify(sample)}`;
}

// Bind hull colors by pilot, independent of mention order. Only strip exact
// assignments when deciding if the local editor can handle the whole brief.
const namedHull = new RegExp(
  "\\b(?:(p[12]|player [12]|left|right)(?:['’]s)?(?: ship)?(?: to| is| in)? (" + Object.keys(palette).join("|") +
  ")|(" + Object.keys(palette).join("|") + ")(?: ship)? for (p[12]|player [12]|left|right))\\b", "g",
);

// A saved race has a canonical header and a byte-for-byte known game body.
// Only handle fully understood settings here. Any additional request still
// receives the complete source in normal generation.
export function explicitRaceEdit(text:string,previous:string) {
  const old=prior(previous);
  if(!old)return null;
  const extra=text.toLowerCase().replace(/[-_]/g," ").replace(namedHull,"")
    .replace(/\b(?:[1-5]|one|two|three|four|five)\s*laps?\b/g,"")
    .replace(/\b(?:two|2|one|1|single) players?\b/g,"")
    .replace(/\b(?:on|same|screen|we|have|one|keyboard|keyboards|i['’]d|love|want|use|two|fingers?|touch|my|our|tablet|phone|too|instead|share|shared|device)\b/g,"")
    .replace(/\b(?:local|multiplayer|2p|1p|solo|vs|versus|against|cpu|computer|bot|ai|sunset|dusk|aurora|nebula|purple|sky|faster|slower|harder|easier)\b/g,"")
    .replace(/\b(?:keep|it|but|make|please|could|can|you|give|me|us|change|the|to|this|race|with|and|a|an|for|switch|mode|now|set|let|play|try|go|more|little|bit|both|racing)\b/g,"");
  if(/[\p{L}\p{N}]/u.test(extra))return null;
  return spaceRaceDraft(text,JSON.stringify(old),previous);
}

export function spaceRaceDraft(text:string, content:string, previous="") {
  if (!spaceRaceBrief(text,previous)) return null;
  const old=prior(previous);
  let next;
  try {
    const settings=JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi,""));
    if (!settings || typeof settings!=="object" || Array.isArray(settings))return null;
    const data={...old,...settings};
    if(typeof data.sky==="string"){
      const sky=data.sky.toLowerCase();
      data.sky=sky==="sunset"?"dusk":sky==="purple"?"nebula":sky;
    }
    for(const field of ["pace","laps","players"]){
      if(typeof data[field]==="string" && /^\d+$/.test(data[field]))data[field]=Number(data[field]);
    }
    if(Array.isArray(data.gates)&&data.gates.every((n:unknown)=>typeof n==="number" && Number.isInteger(n) && n>=1 && n<=5))data.gates=data.gates.join("");
    next=parseCourse(data);
  }
  catch {return null;}
  if (!next) return null;
  const course = {...(old || next)};
  course.players=requestedPlayers(text) ?? old?.players ?? 1;
  const prompt=text.toLowerCase();
  if (old) {
    if (/course|gates?|layout|pattern/.test(prompt)) course.gates=next.gates;
    if (/sky|stars?|theme|palette/.test(prompt)) course.sky=next.sky;
    if (/title|rename/.test(prompt)) course.title=next.title;
    if (/colou?r|palette/.test(prompt)) course.colors=next.colors;
    if (/\b(?:speed|pace)\b/.test(prompt)) course.pace=next.pace;
    if (/\blaps?\b/.test(prompt)) course.laps=next.laps;
  }
  if (/faster|harder|speed up/.test(prompt)) course.pace=Math.min(410,(old?.pace??290)+60);
  if (/slower|easier|slow down/.test(prompt)) course.pace=Math.max(195,(old?.pace??290)-60);
  const laps=prompt.match(/\b([1-5]|one|two|three|four|five)[ -]?laps?\b/)?.[1];
  if(laps) course.laps=Number(laps)||["","one","two","three","four","five"].indexOf(laps);
  if (/sunset|dusk/.test(prompt)) course.sky="dusk";
  if (/aurora/.test(prompt)) course.sky="aurora";
  if (/nebula|purple sky|sky (?:to |is )?purple/.test(prompt)) course.sky="nebula";
  const shipText=prompt.replace(/\b(?:blue|teal|cyan|orange|pink|red|purple|green|gold|yellow|white) (?:sky|stars?|gates?|rings?)\b/g,"")
    .replace(/\b(?:sky|stars?|gates?|rings?) (?:to |is )?(?:blue|teal|cyan|orange|pink|red|purple|green|gold|yellow|white)\b/g,"");
  const colors = shipText.match(/\b(blue|teal|cyan|orange|pink|red|purple|green|gold|yellow|white)\b/g);
  const assignments = [...shipText.matchAll(namedHull)];
  if (assignments.length && assignments.length === colors?.length) {
    course.colors = [...(old?.colors ?? next.colors)];
    for (const [,pilot,hull,hullFirst,pilotLast] of assignments) {
      course.colors[/2|right/.test(pilot || pilotLast) ? 1 : 0] = palette[hull || hullFirst];
    }
  } else if (colors) {
    const [a,b]=colors.map(c=>palette[c]);
    const right=/\b(?:right|p2|second|player 2)\b/.test(prompt);
    const base=old?.colors??next.colors;
    course.colors=right&&!b ? [base[0],a] : [a,b||base[1]];
  }
  if (course.colors[0].toLowerCase()===course.colors[1].toLowerCase()) course.colors[1]=course.colors[0]==="#ff9471"?"#50f7dd":"#ff9471";
  const code=prefix+JSON.stringify(course)+";\n"+game;
  if (previous===code) return null;
  const local = course.players===2;
  return {code,title:course.title,players:course.players,probe:"race" as const,
    remix:[local?"Solo vs CPU":"Local two player",course.pace===410?"Make it slower":"Make it faster",
      course.sky==="dusk"?"Aurora sky":"Sunset sky",course.laps===2?"Three laps":"Two laps"],
    controls:(local ? "Local 2P · P1 A/D · P2 ←/→. Drag on your half." : "Solo vs CPU · Steer with A/D, ←/→ or drag on the left.")+
      " Gold rings boost. Dodge rocks. Tap or Space for a rematch."};
}

export function demoRace(text:string, previous="") {
  const built=spaceRaceDraft(text,JSON.stringify(sample),previous);
  return built && {...built,mode:"demo" as const,steps:[{role:"Local example",summary:built.players===2?"Two players on one screen.":"Solo against the computer."}]};
}

const game=String.raw`
const pilots=[{},{}], spacing=330, total=race.gates.length*race.laps, finish=total*spacing+300;
let time=0,result="",ready=0,held=false;
function reset(){
 time=0;result="";ready=1.8;
 for(const p of pilots)Object.assign(p,{x:240,v:0,d:0,next:0,surge:0,hit:0,rings:0,end:0});
}
reset();
function gate(i){
 const lane=Number(race.gates[i%race.gates.length])-1;
 return {x:68+86*lane,d:290+i*spacing,rock:i%2===1};
}
function update(dt,input){
 time+=dt;
 const fresh=input.tap||input.keys.Space;
 if(result){
   if(fresh&&!held)reset();
   held=fresh;
   return;
 }
 held=fresh;
 ready=Math.max(0,ready-dt);
 for(let i=0;i<2;i++){
   const p=pilots[i],k=input.keys,g=gate(p.next),auto=i===1&&race.players===1;
   const touch=input.pointers?.find(v=>Math.floor(v.startX/480)===i);
   let drive=i?Number(!!k.ArrowRight)-Number(!!k.ArrowLeft):Number(!!k.KeyD)-Number(!!k.KeyA);
   if(!i&&race.players===1&&!drive)drive=Number(!!k.ArrowRight)-Number(!!k.ArrowLeft);
   if(auto){
     const target=g.rock?(Math.abs(g.x-p.x)<85?(g.x<240?g.x+110:g.x-110):p.x):p.next%6===2?240:g.x;
     drive=Math.max(-1,Math.min(1,(target-p.x)/55))*.72;
   }else if(!drive&&touch)drive=Math.max(-1,Math.min(1,(touch.x-i*480-p.x)/52));
   p.v+=(drive*415-p.v)*(1-Math.exp(-18*dt));
   p.x=Math.max(41,Math.min(439,p.x+dt*p.v));
   if(ready)continue;
   p.surge=Math.max(0,p.surge-dt);p.hit=Math.max(0,p.hit-dt);
   const speed=race.pace*(p.hit?.43:p.surge?1.63:1);
   p.d+=dt*speed;
   if(p.next<total&&p.d>=g.d){
     if(Math.abs(p.x-g.x)<(g.rock?47:59)){
       if(g.rock){p.hit=.82;p.surge=0}
       else {p.rings++;p.surge=.88;p.hit=0}
     }
     p.next++;
   }
   if(p.d>=finish)p.end=time-(p.d-finish)/speed;
 }
 const a=pilots[0].end,b=pilots[1].end;
 if(a||b)result=a&&b&&Math.abs(a-b)<.001?"Photo finish · Tie":a&&(!b||a<b)?"P1 wins":race.players===2?"P2 wins":"CPU wins";
}
function box(x,y,w,h,r,c){ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()}
function dot(x,y,r,c){ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill()}
function text(s,x,y,n,c,w){ctx.fillStyle=c;ctx.font="bold "+n+"px system-ui";ctx.textAlign="center";ctx.fillText(s,x,y,w)}
function hull(p,c){
 ctx.save();ctx.translate(p.x,405);ctx.rotate(p.v*.00058);
 function path(d,f){ctx.fillStyle=f;ctx.fill(new Path2D(d))}
 const glow=p.hit?"#ff624d":c,fire=(p.surge?67:25)+Math.cos(time*42)*5;
 for(const x of [-14,14]){
  box(x-5,13,10,fire+7,5,glow+"6b");
  box(x-2,12,4,fire,2,"#fff6db");
 }
 path("M0 -42L13 -12L35 12L35 25L10 18L0 28L-10 18L-35 25L-35 12L-13 -12Z","#0c122a");
 path("M0 -37L11 -10L32 13L32 20L8 14L0 21L-8 14L-32 20L-32 13L-11 -10Z",glow);
 path("M0 -37L0 19L-9 8L-6 -21Z","#fff");
 path("M0 -37L9 -11L10 10L0 19Z","#d0d8fb");
 path("M0 -18Q10 0 0 7Q-10 0 0 -18","#1b2852");
 dot(-1,-7,2,"#84f8ff");ctx.restore()
}
function obstacle(g,t){
 ctx.save();ctx.translate(g.x,0);
 if(g.rock){
  ctx.rotate(.7*t);
  ctx.fillStyle="#ff7055";ctx.fill(new Path2D("M-34 -7L-15 -32L14 -30L33 -5L24 23L-9 32L-32 12Z"));
  ctx.fillStyle="#8e494a";ctx.fill(new Path2D("M-29 -4L-11 -23L15 -22L29 -2L22 19L-9 28L-29 11Z"));
  dot(-10,-7,9,"#562e43");dot(11,10,6,"#562e43");
  box(-12,-2,24,4,2,"#ffc8a7");
 }else{
  dot(0,0,51,"#ffb92a25");
  ctx.beginPath();ctx.ellipse(0,0,40,26,0,0,7);ctx.lineWidth=9;ctx.strokeStyle="#ffb329";ctx.stroke();
  ctx.lineWidth=4;ctx.strokeStyle="#fff6ae";ctx.stroke();
  ctx.fillStyle="#fff6ae";ctx.fill(new Path2D("M-15 8L0 -7L15 8L15 1L0 -14L-15 1Z"));
 }
 ctx.restore()
}
function lane(i){
 ctx.save();ctx.translate(i*480,0);
 const p=pilots[i],c=race.colors[i],cpu=i&&race.players===1;
 ctx.beginPath();ctx.rect(0,0,480,H);ctx.clip();
 for(let j=1;j<110;j++){
  const x=j*713%480,y=(j*193+p.d*(.08+j%5*.08)+time*7)%540;
  box(x,y,1+j%2,p.surge?13:j%2+1,1,j%4?c+"99":"#fff")
 }
 for(let j=0;j<2;j++){
   box(9+j*459,0,3,H,0,c+"50");
   for(let n=0;n<8;n++)box(8+j*459,(n*80+p.d)%640-30,5,24,2,c)
 }
 for(let j=Math.max(0,p.next-1);j<Math.min(p.next+2,total);j++){
  const g=gate(j),y=405+p.d-g.d;
  if(y<-55||y>600)continue;
  ctx.save();ctx.translate(0,y);if(j<p.next)ctx.globalAlpha=.24;obstacle(g,time);ctx.restore()
 }
 const line=405+p.d-finish;
 if(line>-25)for(let n=0;n<46;n++)box(10+n*10,line+n%2*10,10,10,0,"#f5faff");
 hull(p,c);
 box(16,13,448,68,16,"#0c1229e8");
 text(cpu?"CPU":"P"+(i+1),62,55,27,c,77);
 text(p.hit?"Impact":p.surge?"Boost!":Math.floor(Math.min(p.d/finish,1)*100)+"%",228,53,25,p.hit?"#ffa887":"white",146);
 text(p.rings+" rings",385,53,20,"#ffe178",117);
 box(31,65,418,5,3,"#ffffff28");box(31,65,418*Math.min(1,p.d/finish),5,3,c);
 box(120,482,240,42,16,"#11142bde");
 text(cpu?"Autopilot":i?"P2    ←    →":race.players===1?"A / D   or   ← →":"P1    A     D",240,510,22,c,215);
 ctx.restore()
}
const bg=ctx.createLinearGradient(0,0,0,H);
bg.addColorStop(0,"#09122b");bg.addColorStop(.48,race.sky==="aurora"?"#106069":race.sky==="dusk"?"#85304c":"#342066");bg.addColorStop(1,"#0e1431");
return function(dt,input){
 update(Math.min(dt,.05),input);
 ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
 const sun=ctx.createLinearGradient(410,100,544,280);
 sun.addColorStop(0,race.sky==="aurora"?"#5de5aa":race.sky==="dusk"?"#ffad54":"#a684fd");
 sun.addColorStop(1,"#161b44");
 dot(480,190,145,sun);
 ctx.save();ctx.translate(480,190);ctx.rotate(-.35);
 ctx.strokeStyle="#fedfc16b";ctx.lineWidth=9;ctx.beginPath();ctx.ellipse(0,0,212,34,0,-.8,Math.PI+.8);ctx.stroke();ctx.restore();
 lane(0);lane(1);
 if(ready||result){
  const w=result?440:238;
  box(480-w/2,215,w,112,22,"#0e142cef");
  text(result||"Launch in "+Math.ceil(ready),480,264,34,"#fff",w-36);
  text(result?"Space or tap to race again":race.players===2?"Local · 2 players":"Solo vs CPU",480,301,22,"#c6d5fa",w-36)
 }
};`;
