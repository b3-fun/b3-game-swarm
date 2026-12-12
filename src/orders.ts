// Inference authors the counter, menu and palette. A single simulation owns
// order progress, the hit boxes, the timer and the reset behavior.
export function orderBrief(prompt: string): string | null {
  if (!/\b(?:customers?|orders?|patrons?|clients?)\b/i.test(prompt) ||
      !/\b(?:ingredients?|recipes?|in order|matching|sequence|right order)\b/i.test(prompt) ||
      !/\b(?:cafe|coffee|bakery|boba|tea|restaurant|sushi|diner|pizza|chef|kitchen|sandwich|milkshake|smoothie|burgers?|food|noodles?|tacos?|juice|ice cream|ramen|pastry)\b/i.test(prompt) ||
      /\b(?:3d|platformer|idle|tycoon|multiplayer|endless|no timer|untimed|management|story|inventory|free roam|delivery)\b/i.test(prompt)) return null;
  return `Design an original timed ingredient matching game. Pay attention to the requested cuisine, setting and ingredients. Output just JSON:
{"title":"short shop name","accent":"#b44834","menu":[{"name":"Rice","color":"#fff4df","shape":"rice"}]}
Give 5 DISTINCT ingredients for THIS shop, names up to 10 characters. Match each to a color and nearest shape from rice, slice, leaf, bottle, berry, cup, round, bread, strip. Color should make this food instantly recognizable. Use a saturated warm or cool shop accent that contrasts with cream. Decline unrelated or disallowed requests with DECLINE. Use only original artwork and names.`;
}

export function orderDraft(prompt: string, content: string) {
  const color = (v: unknown) => typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v);
  const clean = (v: unknown,n:number) => typeof v === "string" ? v.replace(/[^\p{L}\p{N} &.'-]/gu,"").trim().slice(0,n) : "";
  let spec;
  try { spec = JSON.parse(content.slice(content.indexOf("{"),content.lastIndexOf("}")+1)); } catch {return null;}
  if (!Array.isArray(spec?.menu)) return null;
  const menu: {name:string; color:string; shape:string}[] = [];
  for (const item of spec.menu) {
    const name = clean(item?.name,11);
    if (!name || !color(item?.color) || menu.some(v=>v.name.toLowerCase()===name.toLowerCase())) continue;
    menu.push({name,color:item.color,shape:clean(item.shape,12).toLowerCase()});
    if (menu.length === 5) break;
  }
  if (menu.length < 3) return null;
  const title = clean(spec.title,36);
  if (!title) return null;
  const duration = prompt.match(/\b(\d{1,3})[ -]*(s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?)\b/i);
  const seconds = duration ? Number(duration[1]) * (/^m/i.test(duration[2]) ? 60 : 1) : 60;
  if (seconds < 5 || seconds > 900) return null;
  const settings = {menu,title,seconds,accent:color(spec.accent)?spec.accent:"#c94e35"};
  return {
    title,
    controls:"Tap ingredients from left to right to serve each order. Use number keys or tap the cards. The clock starts on your first choice.",
    code:"const shop = "+JSON.stringify(settings)+";\n"+counter,
  };
}

const counter = `
const {title,menu,accent,seconds}=shop;
const ink='#28211f', paper='#fff4db', lime='#d6eb8c', shadow='#140f1666';
const n=menu.length, w=880/n, pad=40;
let left=seconds, earn=0, served=0, active=false, clock=0, order=[], at=0, feedback=0, wrong=-1, reward=0, pressed=false;
function next(){
  at=0; order=[];
  const size=served<2?3:served<6?4:5;
  while(order.length<size){
    let id=Math.floor(Math.random()*n);
    if(order[order.length-1]===id)id=(id+1)%n;
    order.push(id);
  }
}
next();
function pick(id){
  active=true;
  feedback=.45; wrong=-1; reward=0;
  if(order[at]!==id){wrong=id;return;}
  if(++at===order.length){reward=order.length*4;earn+=reward;served++;feedback=.9;next();}
}
function box(x,y,a,b,r,c){
  ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,a,b,r);ctx.fill();
}
function oval(x,y,a,b,c,angle=0){
  ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(x,y,a,b,angle,0,Math.PI*2);ctx.fill();
}
function text(s,x,y,z,c=ink,align='center',max=940){
  ctx.fillStyle=c;ctx.textAlign=align;ctx.textBaseline='middle';ctx.font='bold '+z+'px system-ui';ctx.fillText(String(s),x,y,max);
}
function food(i,x,y,scale){
  const {color:c,shape}=menu[i],light='#ffffff80';
  ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
  oval(0,19,38,7,'#6e413229');
  ctx.rotate(-.09);
  if(shape==='rice'){
    oval(0,1,34,24,'#e6d6c7');oval(0,-2,34,23,c);
    for(let j=0;j<11;j++)oval((j*19)%44-22,10*Math.sin(j*4),4,2,'#ac88684d',j);
  }else if(shape==='leaf'){
    for(let j=-1;j<=1;j++){oval(j*16,-2,13,26,c,j*.68);oval(j*16,1,1.5,19,light,j*.68);}
  }else if(shape==='cup'||shape==='bottle'){
    if(shape==='bottle'){box(-10,-29,20,14,4,ink);box(-19,-17,38,42,9,c);}
    else{box(-24,-19,48,43,8,c);box(-28,-24,56,9,4,ink);}
    box(-18,-6,36,18,3,paper);oval(0,3,6,6,accent);
  }else if(shape==='slice'||shape==='bread'||shape==='strip'){
    box(-35,-18,70,40,9,'#47291f');box(-35,-22,70,40,9,c);
    for(let j=-2;j<=2;j++)oval(12*j,-3,2,14,light,.32);
  }else{
    oval(0,1,29,25,c);oval(-11,-9,10,5,light,-.5);
    if(shape==='berry')oval(3,-22,15,6,'#467a42',-.35);
  }
  ctx.restore();
}
function guest(cx,cy){
  ctx.save();ctx.translate(cx,cy+Math.sin(clock*3)*3);
  const skin=['#f2ad76','#a76647','#fac692','#c08259'][served%4];
  const hair=['#482d28','#302322','#955136','#432c37'][served%4];
  oval(0,81,105,66,[accent,'#618b89','#c68a48','#9c6486'][served%4]);
  oval(0,-5,81,84,hair);
  for(let side of [-1,1])oval(side*66,0,16,19,skin);
  oval(0,1,68,63,skin);
  oval(-28,-47,49,19,hair,-.5);oval(40,-45,40,17,hair,.7);
  for(let side of [-1,1]){
    oval(side*27,-1,5,clock%4<.15?1:8,ink);oval(side*43,16,11,6,'#e46c5777');
  }
  ctx.strokeStyle=ink;ctx.lineWidth=4;ctx.beginPath();ctx.arc(0,15,11,0,Math.PI);ctx.stroke();
  ctx.restore();
}
return function(dt,input){
  clock+=dt;feedback=Math.max(0,feedback-dt);
  if(active)left=Math.max(0,left-dt);
  const key=menu.findIndex((m,i)=>input.keys['Digit'+(i+1)]);
  if(left<=0){
    if(input.tap||input.keys.Space&&!pressed){
      active=false;left=seconds;earn=served=feedback=0;next();
    }
  }else if(input.tap&&input.y>=365&&input.y<=505&&input.x>=pad&&input.x<920){
    pick(Math.floor((input.x-pad)/w));
  }else if(key>=0&&!pressed)pick(key);
  pressed=key>=0||!!input.keys.Space;
  ctx.fillStyle='#282428';ctx.fillRect(0,0,W,H);
  for(let i=0;i<22;i++)box(i*46,74,43,275,0,i%3?'#483235':'#563c38');
  for(let i=0;i<12;i++){
    box(i*80+1,40,78,68,16,accent);box(i*80+1,90,78,4,0,'#ffffff33');
  }
  box(0,0,960,75,0,ink);
  oval(47,37,20,20,accent);oval(47,37,12,12,paper);oval(47,37,7,7,accent);
  text(title,81,37,29,paper,'left',486);
  text('$'+earn,742,37,31,lime,'right');box(773,14,151,46,24,left<10?'#de5d4d':'#493e3a');
  text(Math.ceil(left)+' s',849,37,25,paper);
  guest(187,222);
  box(320,130,600,190,22,shadow);box(320,125,600,190,22,paper);
  text('ORDER '+String(served+1).padStart(2,'0'),347,153,17,ink,'left');
  text(feedback>0&&reward?'Served  +$'+reward:feedback>0&&wrong>=0?'Try again':active?'Keep going':'Tap to start',892,153,18,'#855137','right');
  const gap=Math.min(132,552/order.length);
  order.forEach((id,i)=>{
    const x=620+(i-(order.length-1)/2)*gap;
    box(x-gap*.45,177,gap*.9,119,14,i<at?lime:i===at?'#f2c78c':'#f1e2c7');
    if(i===at)box(x-15,183,30,4,2,ink);
    food(id,x,226,.88);text(menu[id].name,x,273,17,ink,'center',gap*.79);
    if(i<at){oval(x,217,20,20,ink);text('✓',x,217,20,paper);}
  });
  box(0,332,W,209,0,'#9b5736');box(0,337,W,203,0,'#b9754a');
  for(let i=0;i<5;i++)box(0,371+i*40,W,2,0,'#5128212b');
  menu.forEach((m,i)=>{
    const x=pad+i*w+5, y=365+(input.down&&input.y>=365&&input.x>=x&&input.x<x+w-10?4:0);
    box(x,y+7,w-10,137,18,'#633b30');
    box(x,y,w-10,137,18,feedback>0&&i===wrong?'#f89977':paper);
    text(i+1,x+17,y+18,14,'#97735d');
    food(i,x+w/2-5,y+55,1.22);
    text(m.name,x+w/2-5,y+109,20,ink,'center',w-30);
  });
  if(left<=0){
    box(0,0,960,540,0,'#171117ca');box(244,130,472,280,30,paper);
    text('Closing time',480,187,30);text('$'+earn+' earned',480,247,42);text(served+' orders served',480,298,21);
    box(317,332,326,54,16,ink);text('Tap to play again',480,359,22,paper);
  }
};`;
