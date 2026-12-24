
const canvas=document.getElementById("editor");
const ctx=canvas.getContext("2d");

const $=id=>document.getElementById(id);

const Native=window.Capacitor?.Plugins?.ExternalDisplay;

let meshes=[];
let selected=null;
let guides=true;
let dark=false;
let drag=-1;
let media=new Map();
let textureCache=new Map();

function id(){
 return Math.random().toString(36).slice(2,10);
}

function addMesh(type){
 const cols=type==="grid"?5:2;
 const rows=type==="grid"?5:2;

 const points=[];

 for(let y=0;y<rows;y++){
  for(let x=0;x<cols;x++){
   points.push({
    x:.2+x/(cols-1)*.6,
    y:.2+y/(rows-1)*.6
   });
  }
 }

 const m={
  id:id(),
  name:"Superficie "+(meshes.length+1),
  cols,rows,type,
  points,
  color:"#ffffff",
  content:"color",
  src:null,
  visible:true,
  opacity:1,
  fit:"contain",
  zoom:1.5
 };

 meshes.push(m);
 selected=m.id;
 renderAll();
 send();

 return m;
}

function current(){
 return meshes.find(m=>m.id===selected);
}

function mediaFor(m){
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

function triangle(img,s1,s2,s3,d1,d2,d3,target){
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

 target.save();
 target.beginPath();
 target.moveTo(d1.x,d1.y);
 target.lineTo(d2.x,d2.y);
 target.lineTo(d3.x,d3.y);
 target.closePath();
 target.clip();
 target.transform(a,b,c,d,e,f);
 target.drawImage(img,0,0);
 target.restore();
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

function paint(target,w,h,show=false){
 target.fillStyle="#000";
 target.fillRect(0,0,w,h);

 if(dark)return;

 meshes.forEach(m=>{
  if(!m.visible)return;

  const pts=m.points.map(p=>({
   x:p.x*w,y:p.y*h
  }));

  const img=mediaFor(m);

  if(m.content==="color"||!img){
   const corners=[
    pts[0],
    pts[m.cols-1],
    pts[(m.rows-1)*m.cols+m.cols-1],
    pts[(m.rows-1)*m.cols]
   ];

   target.save();
   target.globalAlpha=m.opacity;
   target.fillStyle=m.color;
   target.beginPath();

   corners.forEach((p,i)=>{
    if(i===0)target.moveTo(p.x,p.y);
    else target.lineTo(p.x,p.y);
   });

   target.closePath();
   target.fill();
   target.restore();

  }else if(
   img.complete!==false&&
   (img.readyState===undefined||img.readyState>=2)
  ){
   const texture=makeTexture(img,m,w,h,pts);
   const iw=texture.width;
   const ih=texture.height;

   if(iw&&ih){
    const sw=iw/(m.cols-1);
    const sh=ih/(m.rows-1);

    for(let y=0;y<m.rows-1;y++){
     for(let x=0;x<m.cols-1;x++){
      const i=y*m.cols+x;

      const a={x:x*sw,y:y*sh};
      const b={x:(x+1)*sw,y:y*sh};
      const c={x:(x+1)*sw,y:(y+1)*sh};
      const d={x:x*sw,y:(y+1)*sh};

      target.save();
      target.globalAlpha=m.opacity;

      triangle(texture,a,b,c,pts[i],pts[i+1],pts[i+m.cols+1],target);
      triangle(texture,a,c,d,pts[i],pts[i+m.cols+1],pts[i+m.cols],target);

      target.restore();
     }
    }
   }
  }

  if(show){
   target.save();
   target.strokeStyle=m.id===selected?"#a78bfa":"#ffffff88";
   target.lineWidth=3;

   for(let y=0;y<m.rows;y++){
    target.beginPath();

    for(let x=0;x<m.cols;x++){
     const p=pts[y*m.cols+x];
     x?target.lineTo(p.x,p.y):target.moveTo(p.x,p.y);
    }

    target.stroke();
   }

   for(let x=0;x<m.cols;x++){
    target.beginPath();

    for(let y=0;y<m.rows;y++){
     const p=pts[y*m.cols+x];
     y?target.lineTo(p.x,p.y):target.moveTo(p.x,p.y);
    }

    target.stroke();
   }

   if(m.id===selected){
    pts.forEach(p=>{
     target.beginPath();
     target.arc(p.x,p.y,10,0,Math.PI*2);
     target.fillStyle="white";
     target.fill();
    });
   }

   target.restore();
  }
 });
}

function render(){
 paint(ctx,canvas.width,canvas.height,guides);
}

function renderAll(){
 render();
 renderList();
 renderProperties();
}

function renderList(){
 const box=$("meshList");
 box.innerHTML="";

 meshes.forEach(m=>{
  const div=document.createElement("div");
  div.className="mesh "+(m.id===selected?"active":"");

  const name=document.createElement("span");
  name.textContent=m.name;

  const choose=document.createElement("button");
  choose.textContent="Editar";
  choose.onclick=()=>{
   selected=m.id;
   renderAll();
  };

  const del=document.createElement("button");
  del.textContent="×";
  del.onclick=()=>{
   meshes=meshes.filter(x=>x.id!==m.id);
   media.delete(m.id);
   textureCache.delete(m.id);

   if(selected===m.id){
    selected=meshes[0]?.id||null;
   }

   renderAll();
   send();
  };

  div.append(name,choose,del);
  box.append(div);
 });
}

function renderProperties(){
 const box=$("properties");
 const m=current();

 box.innerHTML="";

 if(!m){
  box.textContent="Selecciona una superficie.";
  return;
 }

 const name=document.createElement("input");
 name.value=m.name;

 name.onchange=()=>{
  m.name=name.value;
  renderList();
  send();
 };

 const color=document.createElement("input");
 color.type="color";
 color.value=m.color;

 color.oninput=()=>{
  m.color=color.value;
  m.content="color";
  m.src=null;
  media.delete(m.id);
  textureCache.delete(m.id);
  renderAll();
  send();
 };

 const opacity=document.createElement("input");
 opacity.type="range";
 opacity.min=0;
 opacity.max=1;
 opacity.step=.01;
 opacity.value=m.opacity;

 opacity.oninput=()=>{
  m.opacity=+opacity.value;
  render();
  send();
 };

 const visible=document.createElement("input");
 visible.type="checkbox";
 visible.checked=m.visible;

 visible.onchange=()=>{
  m.visible=visible.checked;
  render();
  send();
 };

 const type=document.createElement("select");
 type.innerHTML=`
  <option value="quad">4 puntos</option>
  <option value="grid">Malla 5×5</option>
 `;

 type.value=m.type;

 type.onchange=()=>{
  const old=m;

  const replacement={
   ...old,
   type:type.value,
   cols:type.value==="grid"?5:2,
   rows:type.value==="grid"?5:2
  };

  replacement.points=[];

  for(let y=0;y<replacement.rows;y++){
   for(let x=0;x<replacement.cols;x++){
    replacement.points.push({
     x:.2+x/(replacement.cols-1)*.6,
     y:.2+y/(replacement.rows-1)*.6
    });
   }
  }

  meshes=meshes.map(x=>x.id===old.id?replacement:x);

  renderAll();
  send();
 };

 const fit=document.createElement("select");
 fit.innerHTML=`
  <option value="contain">Ajustar</option>
  <option value="cover">Rellenar</option>
  <option value="stretch">Estirar</option>
  <option value="zoom">Zoom</option>
 `;
 fit.value=m.fit||"contain";
 fit.onchange=()=>{
  m.fit=fit.value;
  renderAll();
  send();
 };

 addProperty(box,"Nombre",name);
 addProperty(box,"Tipo",type);
 if(m.content==="image"||m.content==="video"){
  addProperty(box,"Modo de imagen/video",fit);
  if((m.fit||"contain")==="zoom"){
   const zoom=document.createElement("input");
   zoom.type="range";
   zoom.min="1";
   zoom.max="3";
   zoom.step="0.1";
   zoom.value=m.zoom||1.5;
   zoom.oninput=()=>{
    m.zoom=Number(zoom.value);
    render();
    send();
   };
   addProperty(box,"Nivel de zoom",zoom);
  }
 }
 addProperty(box,"Color",color);
 addProperty(box,"Opacidad",opacity);
 addProperty(box,"Visible",visible);
}

function addProperty(box,label,element){
 const row=document.createElement("div");
 row.className="prop";

 const text=document.createElement("label");
 text.textContent=label;

 row.append(text,element);
 box.append(row);
}

function addImage(){
 $("imageFile").click();
}

function addVideo(){
 $("videoFile").click();
}

function loadMedia(file,type){
 if(!file)return;

 const m=current()||addMesh("quad");

 const reader=new FileReader();

 reader.onload=()=>{
  m.content=type;
  m.src=reader.result;

  media.delete(m.id);
  textureCache.delete(m.id);

  renderAll();
  send();
 };

 reader.readAsDataURL(file);
}

$("imageFile").onchange=e=>{
 loadMedia(e.target.files[0],"image");
};

$("videoFile").onchange=e=>{
 loadMedia(e.target.files[0],"video");
};


async function exportMappingPNG(){
 try{
  const out=document.createElement("canvas");
  out.width=1920;
  out.height=1080;
  const c=out.getContext("2d");
  c.fillStyle="#101010";
  c.fillRect(0,0,out.width,out.height);

  const palette=["#ff4545","#35a7ff","#32d583","#ffd43b",
   "#b77bff","#ff8c42","#27d6c5","#ff66ad","#c5e84b",
   "#a0a0ff","#f5a3d7","#a4e3ff"];

  meshes.forEach((m,index)=>{
   if(!m.visible||!m.points?.length)return;
   const pts=m.points.map(p=>({x:p.x*out.width,y:p.y*out.height}));
   const corners=[pts[0],pts[m.cols-1],
    pts[(m.rows-1)*m.cols+m.cols-1],pts[(m.rows-1)*m.cols]];
   const color=palette[index%palette.length];

   c.save();
   c.beginPath();
   corners.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
   c.closePath();
   c.globalAlpha=.28;
   c.fillStyle=color;
   c.fill();
   c.globalAlpha=1;
   c.strokeStyle=color;
   c.lineWidth=5;
   c.stroke();

   c.lineWidth=2;
   for(let y=0;y<m.rows;y++){
    c.beginPath();
    for(let x=0;x<m.cols;x++){
     const p=pts[y*m.cols+x];
     x?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);
    }
    c.stroke();
   }
   for(let x=0;x<m.cols;x++){
    c.beginPath();
    for(let y=0;y<m.rows;y++){
     const p=pts[y*m.cols+x];
     y?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);
    }
    c.stroke();
   }
   pts.forEach(p=>{
    c.beginPath();
    c.arc(p.x,p.y,7,0,Math.PI*2);
    c.fillStyle="#fff";
    c.fill();
   });
   const minX=Math.min(...corners.map(p=>p.x));
   const minY=Math.min(...corners.map(p=>p.y));
   c.font="bold 25px Arial";
   c.fillStyle=color;
   c.fillText(m.name||("Superficie "+(index+1)),minX+10,Math.max(28,minY-12));
   c.restore();
  });

  c.fillStyle="#fff";
  c.font="bold 28px Arial";
  c.fillText("LumaMap - Plano de mapping",30,42);

  const dataUrl=out.toDataURL("image/png");
  if(Native?.savePng){
   $("status").textContent="Guardando plano...";
   const result=await Native.savePng({
    dataUrl,
    filename:"lumamap-plano-"+Date.now()+".png"
   });
   if(!result?.saved)throw new Error(result?.error||"Android no pudo guardar la imagen.");
   $("status").textContent="Plano guardado en Pictures/LumaMap";
   alert("Plano exportado correctamente. Busca la imagen en la galería, álbum Pictures/LumaMap.");
  }else{
   const link=document.createElement("a");
   link.href=dataUrl;
   link.download="lumamap-plano.png";
   link.click();
   $("status").textContent="PNG generado";
   alert("PNG generado como descarga del navegador.");
  }
 }catch(error){
  console.error("Error exportando PNG:",error);
  $("status").textContent="Error al exportar PNG";
  alert("No se pudo exportar el PNG:\\n"+(error.message||error));
 }
}

function changeColor(){
 const m=current()||addMesh("quad");

 m.content="color";
 m.src=null;

 renderAll();
 send();
}

function toggleGuides(){
 guides=!guides;
 render();
}

function blackout(){
 dark=!dark;
 render();
 send();
}

function serialize(){
 return {
  blackout:dark,
  meshes:meshes
 };
}

function send(){
 if(!Native)return;

 Native.update({
  scene:serialize()
 }).catch(e=>{
  console.error("Error enviando escena:",e);
 });
}

function position(e){
 const r=canvas.getBoundingClientRect();

 return {
  x:(e.clientX-r.left)/r.width,
  y:(e.clientY-r.top)/r.height
 };
}

canvas.onpointerdown=e=>{
 const m=current();
 if(!m)return;

 const p=position(e);
 let best=.04;

 drag=-1;

 m.points.forEach((q,i)=>{
  const d=Math.hypot(q.x-p.x,q.y-p.y);

  if(d<best){
   best=d;
   drag=i;
  }
 });

 if(drag>=0){
  canvas.setPointerCapture(e.pointerId);
 }
};

canvas.onpointermove=e=>{
 if(drag<0)return;

 const m=current();
 if(!m)return;

 const p=position(e);

 m.points[drag]={
  x:Math.max(0,Math.min(1,p.x)),
  y:Math.max(0,Math.min(1,p.y))
 };

 render();
 send();
};

canvas.onpointerup=()=>drag=-1;
canvas.onpointercancel=()=>drag=-1;

// CONEXIÓN DE PANTALLAS

async function connectDisplay(){

 if(!Native){
  alert("El módulo Android no está disponible.");
  return;
 }

 $("status").textContent="Conectando proyector...";

 try{

  const diagnostic=await Native.listDisplays();
  const displays=diagnostic.displays||[];

  console.log("Pantallas detectadas:",displays);

  if(displays.length===0){

   $("status").textContent="No hay pantallas detectadas";

   alert("Android no detecta ninguna pantalla.");

   return;
  }

  const external=displays.find(d=>
   d.valid &&
   d.presentation &&
   d.id!==0
  );

  if(!external){

   $("status").textContent="No hay pantalla compatible";

   alert("No se encontró una pantalla compatible.");

   return;
  }

  const result=await Native.start();

  console.log("Resultado de conexión:",result);

  if(result.connected){

   $("status").textContent="Proyector conectado";

   send();

  }else{

   $("status").textContent="Error de proyección";

   alert(
    "Android detectó el proyector, pero no pudo abrirlo.\n\n"+
    (result.error||"Error desconocido")
   );
  }

 }catch(e){

  $("status").textContent="Error de conexión";

  console.error("Error conectando pantalla:",e);

  alert(
   "Error al conectar la pantalla:\n\n"+
   (e.message||e)
  );
 }
}

// INICIO

window.addEventListener("load",()=>{
 addMesh("quad");
});

setInterval(()=>{
 for(const el of media.values()){
  if(el.tagName==="VIDEO"&&el.readyState>=2){
   render();
  }
 }
},40);
