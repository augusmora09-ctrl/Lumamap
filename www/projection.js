const canvas=document.getElementById("output");
const ctx=canvas.getContext("2d");

let scene={meshes:[],blackout:false};
let media=new Map();
let textureCache=new Map();

function resize(){
 const d=window.devicePixelRatio||1;
 canvas.width=innerWidth*d;
 canvas.height=innerHeight*d;
 draw();
}

window.addEventListener("resize",resize);

function getMedia(m){
 if(!m.src)return null;

 let el=media.get(m.id);

 if(el&&el._src===m.src)return el;

 if(m.content==="video"){
  el=document.createElement("video");
  el.src=m.src;
  el.loop=true;
  el.muted=true;
  el.autoplay=true;
  el.playsInline=true;
  el.play().catch(()=>{});
 }else{
  el=new Image();
  el.src=m.src;
 }

 el._src=m.src;
 media.set(m.id,el);
 return el;
}


function makeTexture(img,m,w,h,pts){
 const xs=pts.map(p=>p.x);
 const ys=pts.map(p=>p.y);
 const boxW=Math.max(1,Math.max(...xs)-Math.min(...xs));
 const boxH=Math.max(1,Math.max(...ys)-Math.min(...ys));
 const aspect=boxW/boxH;
 const cw=1280;
 const ch=Math.max(180,Math.min(1280,Math.round(cw/aspect)));

 let texture=textureCache.get(m.id);
 if(!texture){
  texture=document.createElement("canvas");
  textureCache.set(m.id,texture);
 }
 if(texture.width!==cw||texture.height!==ch){
  texture.width=cw;
  texture.height=ch;
 }

 const t=texture.getContext("2d");
 const iw=img.videoWidth||img.naturalWidth;
 const ih=img.videoHeight||img.naturalHeight;
 if(!iw||!ih)return img;

 t.clearRect(0,0,cw,ch);
 t.fillStyle="#000";
 t.fillRect(0,0,cw,ch);

 const mode=m.fit||"contain";
 if(mode==="stretch"){
  t.drawImage(img,0,0,cw,ch);
  return texture;
 }

 const zoom=mode==="zoom"?Math.max(1,Math.min(3,Number(m.zoom)||1.5)):1;
 const scale=(mode==="contain"
   ?Math.min(cw/iw,ch/ih)
   :Math.max(cw/iw,ch/ih))*zoom;
 const dw=iw*scale;
 const dh=ih*scale;
 t.drawImage(img,(cw-dw)/2,(ch-dh)/2,dw,dh);
 return texture;
}

function triangle(img,s1,s2,s3,d1,d2,d3){
 const den=s1.x*(s2.y-s3.y)+
 s2.x*(s3.y-s1.y)+
 s3.x*(s1.y-s2.y);

 if(Math.abs(den)<.001)return;

 const a=(d1.x*(s2.y-s3.y)+d2.x*(s3.y-s1.y)+d3.x*(s1.y-s2.y))/den;
 const b=(d1.y*(s2.y-s3.y)+d2.y*(s3.y-s1.y)+d3.y*(s1.y-s2.y))/den;
 const c=(d1.x*(s3.x-s2.x)+d2.x*(s1.x-s3.x)+d3.x*(s2.x-s1.x))/den;
 const d=(d1.y*(s3.x-s2.x)+d2.y*(s1.x-s3.x)+d3.y*(s2.x-s1.x))/den;
 const e=(d1.x*(s2.x*s3.y-s3.x*s2.y)+d2.x*(s3.x*s1.y-s1.x*s3.y)+d3.x*(s1.x*s2.y-s2.x*s1.y))/den;
 const f=(d1.y*(s2.x*s3.y-s3.x*s2.y)+d2.y*(s3.x*s1.y-s1.x*s3.y)+d3.y*(s1.x*s2.y-s2.x*s1.y))/den;

 ctx.save();
 ctx.beginPath();
 ctx.moveTo(d1.x,d1.y);
 ctx.lineTo(d2.x,d2.y);
 ctx.lineTo(d3.x,d3.y);
 ctx.closePath();
 ctx.clip();
 ctx.transform(a,b,c,d,e,f);
 ctx.drawImage(img,0,0);
 ctx.restore();
}

function draw(){
 const w=canvas.width;
 const h=canvas.height;

 ctx.fillStyle="black";
 ctx.fillRect(0,0,w,h);

 if(scene.blackout)return;

 for(const m of scene.meshes||[]){
  if(!m.visible)continue;

  const pts=m.points.map(p=>({
   x:p.x*w,
   y:p.y*h
  }));

  const img=getMedia(m);

  if(m.content==="color"||!img){
   const corners=[
    pts[0],
    pts[m.cols-1],
    pts[(m.rows-1)*m.cols+m.cols-1],
    pts[(m.rows-1)*m.cols]
   ];

   ctx.save();
   ctx.globalAlpha=m.opacity;
   ctx.fillStyle=m.color;
   ctx.beginPath();

   corners.forEach((p,i)=>{
    if(i===0)ctx.moveTo(p.x,p.y);
    else ctx.lineTo(p.x,p.y);
   });

   ctx.closePath();
   ctx.fill();
   ctx.restore();
   continue;
  }

  if(
   img.complete===false||
   (img.readyState!==undefined&&img.readyState<2)
  )continue;

  const iw=img.videoWidth||img.naturalWidth;
  const ih=img.videoHeight||img.naturalHeight;

  if(!iw||!ih)continue;

  const sw=iw/(m.cols-1);
  const sh=ih/(m.rows-1);

  for(let y=0;y<m.rows-1;y++){
   for(let x=0;x<m.cols-1;x++){
    const i=y*m.cols+x;

    const a={x:x*sw,y:y*sh};
    const b={x:(x+1)*sw,y:y*sh};
    const c={x:(x+1)*sw,y:(y+1)*sh};
    const d={x:x*sw,y:(y+1)*sh};

    ctx.save();
    ctx.globalAlpha=m.opacity;

    triangle(img,a,b,c,pts[i],pts[i+1],pts[i+m.cols+1]);
    triangle(img,a,c,d,pts[i],pts[i+m.cols+1],pts[i+m.cols]);

    ctx.restore();
   }
  }
 }
}

window.setProjectionData=function(data){
 scene=data||{meshes:[]};
 draw();
};

setInterval(()=>{
 for(const el of media.values()){
  if(el.tagName==="VIDEO"&&el.readyState>=2)draw();
 }
},40);

resize();
