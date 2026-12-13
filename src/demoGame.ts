import { demoRace } from "./spaceRace.ts";
import type { FreeformGame } from "./freeform.ts";

// Offline examples also used for instant previews. The live generator has no
// dependency on a list of genres. Never substitute a sample for an unknown request.
const orbit = `
const gradient=ctx.createLinearGradient(0,0,W,H);
gradient.addColorStop(0,"#201947");gradient.addColorStop(1,"#10142d");
const tau=Math.PI*2;
function disc(x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill()}
function text(t,x,y,font,color){ctx.fillStyle=color;ctx.font=font;ctx.fillText(t,x,y)}
let seed=42;
function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const stars=Array.from({length:200},()=>[rand()*W,rand()*H,.4+rand()*1.1]);
let time=0, shots=0, level=0, ball, drag=null,win=0,trail=[],wasDown=false,last=0;
function reset(){ball={x:142,y:385,vx:0,vy:0};trail=[];drag=null}
reset();
function physics(b,dt,planets){
  for(const [x,y,r] of planets){
    const dx=x-b.x,dy=y-b.y,d=Math.max(1,Math.hypot(dx,dy));
    if(d<r+8)return false;
    const a=gravity*7000*r/(d*d);
    b.vx+=dx/d*a*dt;b.vy+=dy/d*a*dt;
  }
  b.x+=b.vx*dt;b.y+=b.vy*dt;
  return b.x>-12&&b.x<W+12&&b.y>-12&&b.y<H+12;
}
return function(dt,input){
 time+=dt;
 const planets=[[475,294,88],[681,393,36],[290,138,27]].slice(0,Math.min(3,difficulty+level));
 let goal=[815,142+(level%3)*28];
 ctx.fillStyle=gradient;ctx.fillRect(0,0,W,H);
 for(const [x,y,r] of stars){ctx.globalAlpha=.35+.32*Math.sin(time+x);disc(x,y,r,"#eeeaff")}ctx.globalAlpha=1;
 ctx.save();ctx.translate(475,294);ctx.rotate(-.36);
 for(let i=0;i<4;i++){ctx.strokeStyle="rgba(188,175,255,.14)";ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(0,0,170+i*86,69+i*52,0,0,tau);ctx.stroke()}ctx.restore();
 for(const [x,y,r] of planets){
   ctx.save();ctx.translate(x,y);ctx.rotate(-.32);
   const pg=ctx.createLinearGradient(-r,-r,r,r);pg.addColorStop(0,accent);pg.addColorStop(.54,"#c0649f");pg.addColorStop(1,"#392d74");
   disc(0,0,r,pg);
   ctx.save();ctx.clip();for(let i=-4;i<5;i++){ctx.lineWidth=3+(i+4)%4*4;ctx.strokeStyle="rgba(255,206,212,.17)";ctx.beginPath();ctx.ellipse(0,i*r*.26,r*1.4,r*.29,0,0,Math.PI);ctx.stroke()}ctx.restore();
   ctx.beginPath();ctx.ellipse(0,0,r*1.55,r*.29,0,-.86,Math.PI+.86);ctx.lineWidth=9;ctx.strokeStyle="#fcb8ac";ctx.stroke();ctx.restore();
 }
 const [gx,gy]=goal;
 disc(gx,gy,31+Math.sin(time*4)*3,"#82ffe528");disc(gx,gy,23,"#7fe5ce");disc(gx,gy,17,"#141735");
 ctx.fillStyle="#87ffe4";ctx.fillRect(gx,gy-61,2,55);ctx.beginPath();ctx.moveTo(gx,gy-61);ctx.lineTo(gx+29,gy-52);ctx.lineTo(gx,gy-43);ctx.fill();
 if(win>0){win-=dt;if(win<=0){level++;reset()}}
 else if(!ball.vx&&!ball.vy){
   if(input.down&&!wasDown)drag={x:input.x,y:input.y};
   const dx=drag?drag.x-input.x:88,dy=drag?drag.y-input.y:-89;
   let ratio=Math.min(3.4,560/Math.max(1,Math.hypot(dx,dy)));
   let test={...ball,vx:dx*ratio,vy:dy*ratio};
   if(drag&&!input.down){ball=test;drag=null;shots++;last=time}
   if(input.keys.Space&&!drag){ball=test;shots++;last=time}
   if(!ball.vx&&!ball.vy)for(let i=0;i<140&&physics(test,1/60,planets);i++)if(i%5===0)disc(test.x,test.y,2.7,drag?"#fff":"#ffffff84");
 }else{
   trail.push([ball.x,ball.y]);if(trail.length>22)trail.shift();
   if(!physics(ball,dt,planets)||time-last>7)reset();
   if(Math.hypot(ball.x-gx,ball.y-gy)<25){win=1.2;ball.x=gx;ball.y=gy}
 }
 wasDown=input.down;
 trail.forEach(([x,y],i)=>disc(x,y,i*.26,"#c7b7ff55"));disc(ball.x,ball.y,18,"#ffffff20");disc(ball.x,ball.y,10,"#fff");
 text("Orbit Club",36,56,"600 32px system-ui","#fff");text("HOLE "+(level+1)+"    /    "+shots+" SHOTS",699,50,"600 16px monospace","#e0dafe");
 text(win>0?"In the hole!":"Drag back to launch",36,H-36,"500 20px system-ui","#f6dafa");
}`;

const pairs = `
const tau=Math.PI*2;
const colors=["#eb704e","#687a44","#d3879a","#eda02e","#6f85c7","#77478b","#12a788","#b35b49"];
let deck=[],opened=[],matched=[],pause=0,turns=0,time=0;
function deal(){
 deck=Array.from({length:difficulty*2},(_,i)=>i%difficulty);
 for(let i=deck.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[deck[i],deck[j]]=[deck[j],deck[i]]}
 opened=[];matched=[];pause=0;time=0;turns=0;
}
deal();
function disc(x,y,r,c){ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill()}
function flower(n,size){
 const count=4+n%5;
 ctx.save();ctx.scale(size,size);
 for(let i=0;i<count;i++){ctx.rotate(tau/count);ctx.fillStyle=colors[n];ctx.beginPath();ctx.ellipse(0,-19,10+(n%3)*2,21,0,0,tau);ctx.fill()}
 disc(0,0,11,"#ffe1a3");disc(0,0,5,"#73422e");ctx.restore()
}
return function(dt,input){
 time+=dt;
 ctx.fillStyle="#f4eddb";ctx.fillRect(0,0,W,H);
 ctx.fillStyle="#24371c";ctx.font="bold 43px Georgia";ctx.fillText("Field notes",38,80);
 ctx.font="22px Georgia";ctx.fillText("Find the matching",40,129);ctx.fillText("pairs of flowers.",40,157);
 const won=matched.length===deck.length;
 if(won){ctx.font="bold 24px Georgia";ctx.fillText("In full bloom.",39,228);ctx.font="18px system-ui";ctx.fillText("Tap to play again",39,264);if(input.tap){deal();return}}
 else {ctx.save();ctx.translate(142,304);ctx.rotate(time*.08);flower(2,2.18);ctx.restore()}
 ctx.font="600 17px monospace";ctx.fillStyle="#415239";ctx.fillText(matched.length/2+" / "+difficulty+" PAIRS",42,456);ctx.fillText(turns+" MOVES",42,483)
 if(pause>0){pause-=dt;if(pause<=0){if(deck[opened[0]]===deck[opened[1]])matched.push(...opened);opened=[]}}
 const cols=difficulty===4?4:Math.ceil(difficulty/2),rows=deck.length/cols;
 const w=610/cols,h=476/rows;
 for(let i=0;i<deck.length;i++){
   const x=310+(i%cols)*w,y=32+Math.floor(i/cols)*h;
   const inside=input.x>x&&input.x<x+w-10&&input.y>y&&input.y<y+h-10;
   const solved=matched.includes(i),face=solved||opened.includes(i)||time<1.45;
   if(input.tap&&inside&&pause<=0&&!face&&!won){opened.push(i);if(opened.length===2){turns++;pause=.75}}
   ctx.save();ctx.translate(x+(w-10)/2,y+(h-10)/2);
   ctx.fillStyle=face?"#fffcf1":accent;ctx.beginPath();ctx.roundRect(-w/2+5,-h/2+5,w-10,h-10,12);ctx.fill();
   if(face){ctx.globalAlpha=solved?.62:1;flower(deck[i],Math.min(h,w)/125)}
   else{ctx.strokeStyle="#f4eddb93";ctx.lineWidth=1.2;
   for(let k=0;k<8;k++){ctx.rotate(Math.PI/4);ctx.beginPath();ctx.ellipse(0,-13,9,23,0,0,tau);ctx.stroke()}}
   ctx.restore()
 }
}`;

export function demoGame(prompt: string, previous = ""): FreeformGame | null {
  const race = demoRace(prompt,previous);
  if (race) return race;
  const stored = previous.match(/^\/\/ (orbit|pairs) (#[a-f0-9]{6}) (\d+)\n/);
  const key = stored?.[1] ?? (/\b(golf|putt|orbit club)\b/i.test(prompt) ? "orbit" : /\b(memory|pairs|matching cards)\b/i.test(prompt) ? "pairs" : null);
  if (!key || (previous && !stored)) return null;
  const golf = key === "orbit";
  const palette: Record<string,string> = {blue:"#4556d8",red:"#d53224",green:"#187957",orange:"#f56320",purple:"#733ac2",pink:"#f17eab"};
  const color=prompt.toLowerCase().match(/\b(blue|red|green|orange|purple|pink)\b/)?.[0];
  const accent = (color && palette[color]) || stored?.[2] || (golf?"#ffb76a":"#36553e");
  let difficulty = Number(stored?.[3] ?? (golf?2:6));
  if (/\b(harder|hard|more|difficult)\b/i.test(prompt)) difficulty = golf?3:8;
  if (/\b(easier|easy|less|fewer)\b/i.test(prompt)) difficulty = golf?1:4;
  const count = prompt.toLowerCase().match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|sixteen)[ -](?:flower )?(pairs?|cards?|planets?)\b/);
  if (count) {
    const n = Number(count[1]) || "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen".split(" ").indexOf(count[1]);
    difficulty = count[2].startsWith("card") ? n/2 : n;
    if (golf !== count[2].startsWith("planet") || !(golf ? [1,2,3] : [4,6,8]).includes(difficulty)) return null;
  }
  const code = `// ${key} ${accent} ${difficulty}\nconst accent="${accent}",difficulty=${difficulty},gravity=${difficulty===3?1.45:1};\n`+(golf?orbit:pairs);
  if (previous && code===previous) return null;
  return {
    code,title:golf?"Orbit Club":"Field Notes",mode:"demo",
    controls:golf?"Drag away from the flag, then release to launch.":"Turn two cards at a time to match the flowers.",
    remix:[difficulty === (golf?3:8) ? "Make it easier" : "Make it harder",
      accent === palette.blue ? "Use a pink palette" : "Use a blue palette",
      ...(golf ? [] : [difficulty === 6 ? "Eight pairs" : "Six pairs"])],
    steps:[{role:"Local example",summary:golf
      ? "First hole · "+difficulty+(difficulty===1?" planet":" planets")
      : difficulty+" pairs · "+difficulty*2+" cards"}],
  };
}
