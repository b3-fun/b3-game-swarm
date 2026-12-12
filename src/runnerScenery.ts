export const runnerScenery = String.raw`function drawLandscape(distance,t){
let c=ctx,s=spec.scene,n=spec.sky=='night',e=spec.sky=='sunset',m=s=='moon',d=s=='desert',f=s=='forest',w=s=='snow',
R=i=>(Math.sin(i*57+1)*7413%1+1)%1,X=(i,v,b)=>i*b-distance*v%b,
fill=k=>c.fillStyle=k,
oval=(x,y,a,b,k)=>{fill(k);c.beginPath();c.ellipse(x,y,a,b,0,0,7);c.fill()},
poly=(k,...p)=>{fill(k);c.beginPath();for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.fill()},
fade=(a,b,k,l)=>{let g=c.createLinearGradient(0,a,0,b);g.addColorStop(0,k);g.addColorStop(1,l);return g};
c.save();
fill(fade(0,355,n||m?'#0f1540':e?'#814d98':'#61c4ef',n?'#7765a0':m?'#8779cc':e?'#ffbb79':d?'#ffedbd':'#e9ffed'));c.fillRect(0,0,W,H);
if(n||m)for(let i=0;i<91;i++)oval(R(i)*W,R(4*i)*300,1,1,'#fffe');
if(n||m)for(let i=0;i<13;i++){
let x=R(i+87)*W,h=R(i+71)*213,r=3+Math.sin(t*2+i);
oval(x,h,1,r,'#fffe');oval(x,h,r,1,'#fffc')
}
let y=e?167:116;
for(let j=3;j;j--)oval(682,y,j*33,j*33,j==1?n?'#dff8ff':'#fff9cd':'#fff1');
if(m){
c.save();c.translate(682,y);c.rotate(-.34);
oval(0,0,91,7,'#ced5ffba');oval(0,-7,32,27,'#fbe3ad');oval(0,-4,29,8,'#f89c8088');c.restore()
}
if(!m)for(let i=0;i<6;i++){
let x=(i*216+1840-(distance*.04+t*4)%1296)%1296-165,h=79+108*R(i);
c.globalAlpha=n?.08:.48;
c.beginPath();for(let j=0;j<5;j++){
let z=x+j*27;c.moveTo(z+33,h);c.ellipse(z,h-7*(j%2),33,9+R(i+j)*13,0,0,7)
}fill('#fff');c.fill();c.globalAlpha=1
}
for(let j=0;j<3;j++){
let b=245-j*49,v=.13+j*.12,a=~~(distance*v/b),
k=(n||m?['#686298','#4a467a','#312f59']:e?['#ec946f','#b76778','#754266']:d?['#eeb66f','#de9156','#cc6540']:w?['#a8daec','#82b6da','#588bc0']:['#81c9bf','#54b19f','#368980'])[j];
for(let i=-1;i<11;i++){
let x=X(i,v,b),u=R(i+a+33*j),h=375-(3-j)*(36+u*36),z=410+j*6;
if(j<2){
let l=d?42:1;
if(d)h+=24;
poly(k,x-b,z,x-l,h,x+l,h,x+b,z);
poly('#23275b26',x,h,x+l,h,x+b,z,x+20,z);
if(d)for(let v of [.17,.26,.49]){
let r=l+(b-l)*v;
fill('#fff2');c.fillRect(x-r,h+(z-h)*v,2*r,4)
}
if(!d&&!m)poly('#fff9',x-b*.26,h+(z-h)*.26,x,h,x+b*.28,h+(z-h)*.28,x+9,h+24,x-8,h+34,x-20,h+27)
}else oval(x,417,b*1.3,425-h,k)
}
}
if(m)for(let i=-1;i<10;i++){
let u=R(i+~~(distance*.51/126)),x=X(i,.51,126),z=396-u*42;
oval(x,430,148,444-z,'#575587');
oval(x,z+5,32,9,'#9094b5');oval(x,z+3,27,8,'#393762')
}
if(!m)for(let i=-2;i<18;i++){
let b=68,v=.53,x=X(i,v,b),u=R(i+~~(distance*v/b)),h=399-u*(w?105:f?151:90),k=n?'#25254d':w?'#376689':d?'#934659':'#1b7263';
x+=26*u;
if(d&&u<.4)continue;
fill(k);c.fillRect(x-4,h,8,423-h);
if(d){
for(let a of [-1,1]){
let z=h+(a==1?28:41);
c.lineWidth=9;c.lineCap='round';c.strokeStyle=k;
c.beginPath();c.moveTo(x,z);c.quadraticCurveTo(x+18*a,z,x+18*a,z-19);c.stroke()
}
}else if(w||f)for(let j=0;j<3;j++){
let z=h+j*(22+9*u),r=17+j*7+5*u;
poly(k,x,z-28,x-r,z+23,x-7,z+17,x,z+23,x+12,z+16,x+r,z+23);
poly('#0b215a33',x,z-28,x,z+20,x+12,z+16,x+r,z+23);
if(w)poly(n?'#909eca':'#effcff',x,z-25,x-r*.7,z+8,x,z+1,x+r*.7,z+8)
}else{
oval(x,427,69,36*u+17,k);oval(x,h,22,24,k);
oval(x+15,h+8,17,17,k);oval(x-15,h+6,17,18,k);
oval(x-3,h-6,19,19,'#ccec7240')
}
}
fill(fade(345,420,'#fff0',n?'#939edd42':'#ffeacf70'));c.fillRect(0,345,W,77);
fill(fade(422,H,n?'#343056':m?'#625889':d?'#be5c43':w?'#7bacca':'#704e57','#272743'));c.fillRect(0,422,W,H);
let turf=w?'#bde9fb':m?'#adaac7':d?'#ffbe69':n?'#53a89c':'#89ce59';fill(turf);c.fillRect(0,422,W,16);
fill('#fff9');c.fillRect(0,422,W,4);
for(let i=-1;i<36;i++){
let x=X(i,1,31),u=R(i+~~(distance/31));
oval(x,443,20,13*u,'#14254340');oval(x,438,19,12*u,turf);
if(m||d||w)oval(x+5,431,2+u*7,2,'#4a426c47');
else{
if(u>.26)poly(turf,x-8,422,x-9-u*6,415,x,420,x+5,420-10*u,x+8,422);
if(u>.75)oval(x,414,4,4,'#ffe88b')
}
oval(x,466+71*u,9,4,'#130a3038');oval(x-3,464+71*u,4,1,'#fff2')
}
if(w)for(let i=0;i<102;i++)oval((R(i)*W+W-distance*.24%W+9*Math.sin(t+i)+W)%W,(R(i+33)*H+t*(21+i%28))%H,2,2,'#fffb');
c.restore()
}`;
