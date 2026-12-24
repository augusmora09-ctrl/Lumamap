const canvas = document.getElementById("output");
const ctx = canvas.getContext("2d");

let scene = { meshes: [], blackout: false, testPattern: false };
let media = new Map();
let textureCache = new Map();

function resize(){
 const d = window.devicePixelRatio || 1;
 canvas.width = innerWidth * d;
 canvas.height = innerHeight * d;
 draw();
}

window.addEventListener("resize", resize);

function getMedia(m){
 if(!m.src) return null;
 let el = media.get(m.id);
 if(el && el._src === m.src) return el;

 if(m.content === "video"){
  el = document.createElement("video");
  el.src = m.src;
  el.loop = true;
  el.muted = true;
  el.autoplay = true;
  el.playsInline = true;
  el.play().catch(()=>{});
 } else {
  el = new Image();
  el.src = m.src;
 }
 el._src = m.src;
 media.set(m.id, el);
 return el;
}

function makeTexture(img, m, pts){
 const xs = pts.map(p=>p.x);
 const ys = pts.map(p=>p.y);
 const boxW = Math.max(1, Math.max(...xs) - Math.min(...xs));
 const boxH = Math.max(1, Math.max(...ys) - Math.min(...ys));
 const aspect = boxW / boxH;
 const cw = 1280;
 const ch = Math.max(180, Math.min(1280, Math.round(cw / aspect)));

 let texture = textureCache.get(m.id);
 if(!texture){
  texture = document.createElement("canvas");
  textureCache.set(m.id, texture);
 }
 if(texture.width !== cw || texture.height !== ch){
  texture.width = cw;
  texture.height = ch;
 }

 const t = texture.getContext("2d");
 const iw = img.videoWidth || img.naturalWidth;
 const ih = img.videoHeight || img.naturalHeight;
 if(!iw || !ih) return img;

 t.clearRect(0,0,cw,ch);
 t.fillStyle = "#000";
 t.fillRect(0,0,cw,ch);

 const mode = m.fit || "contain";
 if(mode === "stretch"){
  t.drawImage(img,0,0,cw,ch);
  return texture;
 }

 const zoom = mode === "zoom" ? Math.max(1, Math.min(3, Number(m.zoom)||1.5)) : 1;
 const scale = (mode === "contain" ? Math.min(cw/iw, ch/ih) : Math.max(cw/iw, ch/ih)) * zoom;
 const dw = iw * scale;
 const dh = ih * scale;
 t.drawImage(img, (cw-dw)/2, (ch-dh)/2, dw, dh);
 return texture;
}

function triangle(img,s1,s2,s3,d1,d2,d3){
 const den = s1.x*(s2.y-s3.y) + s2.x*(s3.y-s1.y) + s3.x*(s1.y-s2.y);
 if(Math.abs(den) < 0.001) return;

 const a = (d1.x*(s2.y-s3.y) + d2.x*(s3.y-s1.y) + d3.x*(s1.y-s2.y))/den;
 const b = (d1.y*(s2.y-s3.y) + d2.y*(s3.y-s1.y) + d3.y*(s1.y-s2.y))/den;
 const c = (d1.x*(s3.x-s2.x) + d2.x*(s1.x-s3.x) + d3.x*(s2.x-s1.x))/den;
 const d = (d1.y*(s3.x-s2.x) + d2.y*(s1.x-s3.x) + d3.y*(s2.x-s1.x))/den;
 const e = (d1.x*(s2.x*s3.y-s3.x*s2.y) + d2.x*(s3.x*s1.y-s1.x*s3.y) + d3.x*(s1.x*s2.y-s2.x*s1.y))/den;
 const f = (d1.y*(s2.x*s3.y-s3.x*s2.y) + d2.y*(s3.x*s1.y-s1.x*s3.y) + d3.y*(s1.x*s2.y-s2.x*s1.y))/den;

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

function getMeshCorners(m, pts){
 if(m.type === "tri" || pts.length === 3){
  return [pts[0], pts[1], pts[2]];
 }
 return [
  pts[0],
  pts[m.cols-1],
  pts[(m.rows-1)*m.cols + m.cols-1],
  pts[(m.rows-1)*m.cols]
 ];
}

function drawPolygonPath(corners){
 ctx.beginPath();
 corners.forEach((p,i)=> i===0 ? ctx.moveTo(p.x,p.y) : ctx.lineTo(p.x,p.y));
 ctx.closePath();
}

function drawTestPattern(w, h){
 ctx.fillStyle = "#0a0a0a";
 ctx.fillRect(0,0,w,h);
 ctx.strokeStyle = "#333";
 ctx.lineWidth = 2;
 const step = Math.round(w/16);
 for(let x=0; x<=w; x+=step){
  ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke();
 }
 for(let y=0; y<=h; y+=step){
  ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke();
 }
 ctx.strokeStyle = "#00ffaa";
 ctx.lineWidth = 4;
 ctx.strokeRect(4,4,w-8,h-8);
 ctx.beginPath();
 ctx.arc(w/2, h/2, Math.min(w,h)*0.22, 0, Math.PI*2);
 ctx.stroke();
 ctx.beginPath();
 ctx.moveTo(w/2,0); ctx.lineTo(w/2,h);
 ctx.moveTo(0,h/2); ctx.lineTo(w,h/2);
 ctx.stroke();
 ctx.fillStyle = "#fff";
 ctx.font = "bold 36px Arial";
 ctx.textAlign = "center";
 ctx.fillText(`LumaMap Test ${w}×${h}`, w/2, h/2 - 14);
 ctx.textAlign = "left";
}

function draw(){
 const w = canvas.width;
 const h = canvas.height;
 ctx.fillStyle = "black";
 ctx.fillRect(0,0,w,h);

 if(scene.blackout) return;
 if(scene.testPattern){
  drawTestPattern(w, h);
  return;
 }

 const now = performance.now() * 0.001;

 for(const m of scene.meshes || []){
  if(!m.visible) continue;
  const pts = m.points.map(p => ({ x: p.x*w, y: p.y*h }));
  const corners = getMeshCorners(m, pts);
  const img = getMedia(m);

  if(m.content === "gradient"){
   const grad = ctx.createLinearGradient(
    corners[0].x, corners[0].y,
    corners[Math.min(2, corners.length-1)].x, corners[Math.min(2, corners.length-1)].y
   );
   const shift = (Math.sin(now) + 1) * 0.5;
   grad.addColorStop(0, m.color || "#7549d8");
   grad.addColorStop(Math.max(0.1, Math.min(0.9, shift)), m.color2 || "#35a7ff");
   grad.addColorStop(1, m.color || "#7549d8");
   ctx.save();
   ctx.globalAlpha = m.opacity;
   ctx.fillStyle = grad;
   drawPolygonPath(corners);
   ctx.fill();
   ctx.restore();
   continue;
  }

  if(m.content === "color" || !img){
   ctx.save();
   ctx.globalAlpha = m.opacity;
   ctx.fillStyle = m.color;
   drawPolygonPath(corners);
   ctx.fill();
   ctx.restore();
   continue;
  }

  if(img.complete === false || (img.readyState !== undefined && img.readyState < 2)) continue;
  if(m.type === "tri") continue;

  const texture = makeTexture(img, m, pts);
  const iw = texture.width;
  const ih = texture.height;
  if(!iw || !ih) continue;

  const sw = iw / (m.cols-1);
  const sh = ih / (m.rows-1);

  for(let y=0; y<m.rows-1; y++){
   for(let x=0; x<m.cols-1; x++){
    const i = y*m.cols + x;
    const a = {x:x*sw, y:y*sh};
    const b = {x:(x+1)*sw, y:y*sh};
    const c = {x:(x+1)*sw, y:(y+1)*sh};
    const d = {x:x*sw, y:(y+1)*sh};
    ctx.save();
    ctx.globalAlpha = m.opacity;
    triangle(texture,a,b,c,pts[i],pts[i+1],pts[i+m.cols+1]);
    triangle(texture,a,c,d,pts[i],pts[i+m.cols+1],pts[i+m.cols]);
    ctx.restore();
   }
  }
 }
}

window.setProjectionData = function(data){
 scene = data || { meshes: [], blackout: false, testPattern: false };
 draw();
};

setInterval(() => {
 let needsFrame = false;
 for(const m of scene.meshes || []){
  if(m.visible && m.content === "gradient") needsFrame = true;
 }
 for(const el of media.values()){
  if(el.tagName === "VIDEO" && el.readyState >= 2) needsFrame = true;
 }
 if(needsFrame && !scene.blackout && !scene.testPattern) draw();
}, 40);

resize();
