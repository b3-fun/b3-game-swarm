// Coordinates are relative to the feet, the obstacle base, or the collectible center.
export const runnerArt = String.raw`
function drawHero(x,y,phase,air){
 const c=ctx,h=spec.hero,b=spec.color,k="#252439",w="#fff6df",r=h==="robot",a=air?0:Math.sin(phase),u=air?1:Math.abs(a);
 c.save();c.translate(x,y);c.lineJoin="round";c.lineWidth=2;c.strokeStyle=k;
 function e(x,y,i,j,f,s=0){c.beginPath();c.ellipse(x,y,i,j,0,0,7);c.fillStyle=f;c.fill();if(s)c.stroke()}
 function p(d,f,s=1){let z=new Path2D(d);c.fillStyle=f;c.fill(z);if(s)c.stroke(z)}
 for(let j of [-1,1])for(let i of [-1,1]){
  c.save();c.translate(i*9,-14);
  c.rotate(air?-i*.84:i*j*a*.9);
  let l=air?6:11-Math.max(0,i*j*Math.cos(phase))*4;
  e(0,l/2,3,l/2+2,j<0?k:b,1);e(1,l,4,2.4,k);c.restore()
 }
 c.translate(0,-u*2);
 if(!r){
  c.save();c.rotate(a*.08);
  if(h==="rabbit")e(-18,-18,6,6,w,1);
  else if(h==="fox"){
   p("M-10 -13Q-34 -9 -35 -36Q-16 -36 -10 -13",b);
   p("M-34 -35Q-33 -25 -29 -22L-28 -27L-24 -25L-25 -29L-21 -31Q-28 -35 -34 -35",w,0)
  }else p("M-12 -13Q-34 -12 -32 -32Q-29 -38 -26 -32Q-24 -21 -12 -21Z",b);
  c.restore()
 }
 e(-1,-19,17,11,b,1);e(5,-16,9,6,w);
 if(r){
  p("M-17 -26H-24V-14H-17ZM9 -42V-50",k);
  e(9,-49,3,3,b,1);e(10,-34,18,14,b,1);
  p("M6 -42H22C30 -42 30 -26 22 -26H6C-2 -26 -2 -42 6 -42",k);
  for(let i of [11,21])e(i,-34,2,4,"#78ffee");
  e(-6,-19,4,4,k);e(-6,-19,2,2,"#78ffee")
 }else{
  if(h==="rabbit"){
   p("M3 -36Q-13 -56 -3 -52Q4 -52 9 -41Q15 -62 20 -49L18 -38",b);
   p("M1 -44L-3 -50L6 -44M12 -43L17 -51L16 -44","#f79691",0)
  }
  else if(h==="dog")e(23,-35,6,9,"#8c553b",1);
  else p("M14 -40L24 -49L26 -32Z",b);
  if(h==="fox"){
   c.save();c.translate(2,-23);c.rotate(a*.18);
   p("M1 -2Q-13 -1 -22 -11L-16 -10L-17 -15Q-7 -6 3 -8Z","#fa3b53");c.restore();
   p("M-1 -27L17 -22L15 -16L-3 -22Z","#ff475d")
  }
  e(12,-31,15,13,b,1);
  p("M0 -28Q9 -29 15 -25Q20 -32 30 -28Q30 -17 15 -18Q4 -18 0 -28",w,0);
  c.stroke(new Path2D("M30 -28Q30 -17 15 -18Q4 -18 0 -28"));
  if(h==="cat")p("M21 -43L18 -38L17 -43M12 -43L14 -38L9 -43","#544564",0);
  if(h==="dog")e(1,-34,6,10,"#8c553b",1);
  else if(h!=="rabbit"){
   p("M0 -32L-2 -49Q6 -47 11 -39",b);
   p("M2 -36L1 -45L8 -39Z","#f89c86",0)
  }
  e(17,-33,3,4,k);e(18,-35,1,1,w);e(13,-27,3,1.6,"#ff9c80");
  e(28,-28,3,2.5,k);e(21,-24,2,1.3,k);
  if(h==="cat"){c.lineWidth=1;c.stroke(new Path2D("M11 -26L4 -28M11 -24L4 -23"))}
 }
 c.restore()
}
function drawObstacle(x,y){
 const c=ctx;c.save();c.translate(x,y);c.lineWidth=2;c.strokeStyle="#28243a";c.lineJoin="round";
 function p(d,f,s=0){let a=new Path2D(d);c.fillStyle=f;c.fill(a);if(s)c.stroke(a)}
 if(spec.obstacle==="rock"){
  p("M-26 -1L-21 -22L-6 -36L12 -32L25 -11L22 -1Z","#65617d",1);
  p("M-20 -22L-6 -35L12 -31L-3 -21Z","#dedcea");
  p("M-20 -22L-3 -21L-8 -7L-24 -3Z","#999bb0");
  p("M-3 -21L12 -30L17 -12Z","#8586a4")
 }else if(spec.obstacle==="cactus"){
  p("M-9 -1V-9Q-25 -9 -24 -22Q-18 -30 -15 -20L-9 -17V-29C-8 -40 8 -40 9 -29V-20L15 -24C15 -34 26 -34 24 -23Q23 -12 9 -12V-1Z","#39ac7e",1);
  p("M-5 -2V-29Q0 -40 0 -26V-2Z","#9fe499");
  p("M5 -6L3 -12L7 -10M-4 -13L-9 -18L-5 -17M2 -21L0 -26L4 -25","#20483e")
 }else if(spec.obstacle==="cone"){
  p("M-25 -1V-7H-16L-5 -35Q0 -39 5 -35L16 -7H25V-1Z","#ff662a",1);
  p("M-11 -17H11L14 -10H-14ZM-5 -31H5L8 -24H-8Z","#fffaec")
 }else{
  p("M-24 -25L-11 -28L-14 -35L-6 -37L0 -29H15V-1H-19Q-29 -2 -24 -25Z","#9b5233",1);
  p("M-23 -24L8 -28L4 -22L-20 -19ZM-24 -14L-8 -16L-20 -12Z","#da8851");
  p("M-23 -6L7 -11L8 -3H-18Z","#643627");
  for(let i=0;i<3;i++){
   c.beginPath();c.ellipse(14,-15,11-4*i,14-5*i,0,0,7);c.fillStyle="#ffce85";c.fill();c.strokeStyle=i?"#ad5931":"#28243a";c.stroke()
  }
 }
 c.restore()
}
function drawPickup(x,y,t){
 const c=ctx;c.save();c.translate(x,y);c.rotate(.13*Math.sin(t*3));c.strokeStyle="#29223c";c.lineWidth=2;c.lineJoin="round";
 function p(d,f,s=1){let a=new Path2D(d);c.fillStyle=f;c.fill(a);if(s)c.stroke(a)}
 function e(x,y,r,f,s=0){c.beginPath();c.arc(x,y,r,0,7);c.fillStyle=f;c.fill();if(s)c.stroke()}
 switch(spec.pickup){
 case "berry":
  p("M0 -7Q-14 -7 -13 -15Q-4 -16 0 -7Q6 -17 13 -14Q12 -6 0 -7","#8ed957");
  for(let i of [-1,1]){let j=i*6;e(j,3+i*2,8,"#5366ff",1);e(j+2,5+i*2,3,"#303190");e(j-3,i*2,2,"#d8ffff")}break;
 case "carrot":
  p("M1 -3Q-4 -15 4 -14L6 -9L13 -13L13 -8L9 -5Q21 0 6 1Z","#80cb49");
  p("M-13 13Q-9 -14 3 -6Q17 4 -13 13","#ff8533");p("M-6 0L-1 3L-7 2M-3 9L-4 5L0 7","#be4918",0);break;
 case "gem":
  p("M-14 -4L-8 -12H8L14 -4L0 13Z","#b550ef");
  p("M-13 -4L-7 -11H7L2 -4Z","#f2bcff",0);break;
 case "star":p("M0 -15L5 -5L15 -4L8 3L10 13L0 8L-10 13L-8 3L-15 -4L-5 -5Z","#ffda47");break;
 default:e(0,0,13,"#ffd33f",1);e(0,0,9,"#ec901e");p("M0 -8L5 0L0 8L-5 0Z","#fff787",0)
 }
 c.restore()
}`;
