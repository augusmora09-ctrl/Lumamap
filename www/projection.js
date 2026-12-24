
const canvas=document.getElementById("output");
const ctx=canvas.getContext("2d");

let scene={meshes:[],blackout:false};
let media=new Map();

let syncTimer=null;
let animationFrame=null;
let playbackStarted=false;

const SYNC_INTERVAL=1000;
const DRIFT_LIMIT=.12;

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

 if(el){
  if(el.tagName==="VIDEO"){
   el.pause();
   el.removeAttribute("src");
   el.load();
  }
 }

 if(m.content==="video"){

  el=document.createElement("video");

  el.src=m.src;
  el.loop=true;
  el.muted=true;
  el.autoplay=false;
  el.playsInline=true;
  el.preload="auto";

  el.addEventListener("loadeddata",()=>{
   draw();
   prepareVideos();
  });

  el.addEventListener("seeked",draw);

  el.addEventListener("error",()=>{
   console.error("Error cargando video:",m.name);
  });

 }else{

  el=new Image();

  el.onload=draw;
  el.src=m.src;
 }

 el._src=m.src;

 media.set(m.id,el);

 return el;
}

function getVideos(){

 const videos=[];

 for(const m of scene.meshes||[]){

  if(m.content!=="video"||!m.src)continue;

  const el=getMedia(m);

  if(el&&el.tagName==="VIDEO"){
   videos.push(el);
  }
 }

 return videos;
}

function prepareVideos(){

 const videos=getVideos();

 if(videos.length===0)return;

 if(videos.every(v=>v.readyState>=2)){
  startSynchronized();
 }
}

async function startSynchronized(){

 const videos=getVideos();

 if(!videos.length)return;

 if(!videos.every(v=>v.readyState>=2))return;

 if(playbackStarted){

  const playing=videos.every(v=>!v.paused);

  if(playing)return;
 }

 playbackStarted=true;

 const startAt=performance.now()+600;

 for(const video of videos){
  video.pause();
  try{
   video.currentTime=0;
  }catch(e){}
 }

 const wait=Math.max(0,startAt-performance.now());

 setTimeout(async()=>{

  const results=await Promise.allSettled(
   videos.map(video=>video.play())
  );

  const failed=results.some(r=>r.status==="rejected");

  if(failed){
   console.warn(
    "Algún video no pudo iniciar automáticamente."
   );
  }

  startSyncMonitor();

 },wait);
}

function startSyncMonitor(){

 if(syncTimer)clearInterval(syncTimer);

 syncTimer=setInterval(()=>{

  const videos=getVideos();

  if(videos.length<2)return;

  const active=videos.filter(v=>
   v.readyState>=2&&!v.paused&&!v.ended
  );

  if(active.length<2)return;

  const reference=active[0].currentTime;

  for(let i=1;i<active.length;i++){

   const video=active[i];

   const difference=video.currentTime-reference;

   if(Math.abs(difference)>DRIFT_LIMIT){

    try{
     video.currentTime=reference;
    }catch(e){
     console.warn("No se pudo corregir el desfase",e);
    }
   }
  }

 },SYNC_INTERVAL);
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

function renderVideoFrame(){

 draw();

 animationFrame=requestAnimationFrame(renderVideoFrame);
}

function updateVideoRendering(){

 const videos=getVideos();

 if(videos.length>0){

  if(animationFrame===null){
   animationFrame=requestAnimationFrame(renderVideoFrame);
  }

 }else{

  if(animationFrame!==null){
   cancelAnimationFrame(animationFrame);
   animationFrame=null;
  }

  draw();
 }
}

window.setProjectionData=function(data){

 const previous=scene;

 scene=data||{meshes:[],blackout:false};

 // Mantener los videos que no hayan cambiado.
 for(const [key,el] of media.entries()){

  const next=(scene.meshes||[]).find(m=>m.id===key);

  if(!next||next.src!==el._src){

   if(el.tagName==="VIDEO"){
    el.pause();
    el.removeAttribute("src");
    el.load();
   }

   media.delete(key);
  }
 }

 const videos=getVideos();

 if(videos.length===0){
  playbackStarted=false;

  if(syncTimer){
   clearInterval(syncTimer);
   syncTimer=null;
  }
 }else{
  prepareVideos();
 }

 updateVideoRendering();
};

resize();
