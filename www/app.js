const canvas = document.getElementById("editor");
const ctx = canvas.getContext("2d");
const $ = id => document.getElementById(id);

const Native = window.Capacitor?.Plugins?.ExternalDisplay;

const STORAGE_KEY = "lumamap_v2_projects";
const AUTOSAVE_KEY = "lumamap_v2_autosave";
const PALETTE = [
 "#ff4545","#35a7ff","#32d583","#ffd43b",
 "#b77bff","#ff8c42","#27d6c5","#ff66ad",
 "#c5e84b","#a0a0ff","#f5a3d7","#a4e3ff"
];

let projectId = uid();
let projectName = "Mi proyecto";
let meshes = [];
let cues = [];
let activeCueId = null;
let selected = null;
let activePoint = 0;

let guides = true;
let snapEnabled = true;
let dark = false;
let testPattern = false;
let drag = -1;

let media = new Map();
let textureCache = new Map();

let history = [];
let historyIndex = -1;
let autosaveTimer = null;

function uid(){
 return Math.random().toString(36).slice(2,10);
}

function setStatus(msg){
 const el = $("status");
 if(el) el.textContent = msg;
}

function deepClone(obj){
 return JSON.parse(JSON.stringify(obj));
}

function pushHistory(){
 const snapshot = JSON.stringify({ meshes, cues, dark, testPattern, selected });
 if(history[historyIndex] === snapshot) return;
 history = history.slice(0, historyIndex + 1);
 history.push(snapshot);
 if(history.length > 40) history.shift();
 historyIndex = history.length - 1;
 updateHistoryButtons();
 scheduleAutosave();
}

function updateHistoryButtons(){
 if($("btnUndo")) $("btnUndo").disabled = historyIndex <= 0;
 if($("btnRedo")) $("btnRedo").disabled = historyIndex >= history.length - 1;
}

function undo(){
 if(historyIndex <= 0) return;
 historyIndex--;
 restoreSnapshot(history[historyIndex]);
}

function redo(){
 if(historyIndex >= history.length - 1) return;
 historyIndex++;
 restoreSnapshot(history[historyIndex]);
}

function restoreSnapshot(str){
 try{
  const data = JSON.parse(str);
  meshes = data.meshes || [];
  cues = data.cues || [];
  dark = !!data.dark;
  testPattern = !!data.testPattern;
  selected = data.selected || meshes[0]?.id || null;
  updateToggleButtons();
  updateHistoryButtons();
  renderAll();
  send();
  scheduleAutosave();
 }catch(e){
  console.error("Error restaurando historial:", e);
 }
}

function makeDefaultPoints(type){
 if(type === "tri"){
  return [
   {x:0.5, y:0.18},
   {x:0.78, y:0.78},
   {x:0.22, y:0.78}
  ];
 }
 const cols = type === "grid" ? 5 : 2;
 const rows = type === "grid" ? 5 : 2;
 const pts = [];
 for(let y=0; y<rows; y++){
  for(let x=0; x<cols; x++){
   pts.push({
    x: 0.2 + (x/(cols-1))*0.6,
    y: 0.2 + (y/(rows-1))*0.6
   });
  }
 }
 return pts;
}

function addMesh(type="quad"){
 const cols = type === "grid" ? 5 : (type === "tri" ? 3 : 2);
 const rows = type === "grid" ? 5 : (type === "tri" ? 1 : 2);
 const color = PALETTE[meshes.length % PALETTE.length];

 const m = {
  id: uid(),
  name: (type==="tri" ? "Triángulo " : type==="grid" ? "Malla " : "Superficie ") + (meshes.length + 1),
  type,
  cols,
  rows,
  points: makeDefaultPoints(type),
  color,
  color2: "#35a7ff",
  content: "color",
  src: null,
  visible: true,
  locked: false,
  opacity: 1,
  fit: "contain",
  zoom: 1.5
 };

 meshes.push(m);
 selected = m.id;
 activePoint = 0;
 renderAll();
 send();
 pushHistory();
 return m;
}

function current(){
 return meshes.find(m => m.id === selected) || null;
}

function duplicateMesh(id){
 const src = meshes.find(m => m.id === id);
 if(!src) return;
 const copy = deepClone(src);
 copy.id = uid();
 copy.name = src.name + " (copia)";
 copy.points = copy.points.map(p => ({
  x: Math.min(0.98, p.x + 0.03),
  y: Math.min(0.98, p.y + 0.03)
 }));
 meshes.push(copy);
 selected = copy.id;
 renderAll();
 send();
 pushHistory();
}

function moveMeshOrder(id, delta){
 const idx = meshes.findIndex(m => m.id === id);
 if(idx < 0) return;
 const target = idx + delta;
 if(target < 0 || target >= meshes.length) return;
 const [item] = meshes.splice(idx, 1);
 meshes.splice(target, 0, item);
 renderAll();
 send();
 pushHistory();
}

function resetSelectedPoints(){
 const m = current();
 if(!m || m.locked) return;
 m.points = makeDefaultPoints(m.type);
 activePoint = 0;
 renderAll();
 send();
 pushHistory();
}

function applyPaletteAll(){
 meshes.forEach((m, i) => {
  m.color = PALETTE[i % PALETTE.length];
 });
 renderAll();
 send();
 pushHistory();
}

function mediaFor(m){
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

function triangle(img,s1,s2,s3,d1,d2,d3,target){
 const den = s1.x*(s2.y-s3.y) + s2.x*(s3.y-s1.y) + s3.x*(s1.y-s2.y);
 if(Math.abs(den) < 0.001) return;

 const a = (d1.x*(s2.y-s3.y) + d2.x*(s3.y-s1.y) + d3.x*(s1.y-s2.y))/den;
 const b = (d1.y*(s2.y-s3.y) + d2.y*(s3.y-s1.y) + d3.y*(s1.y-s2.y))/den;
 const c = (d1.x*(s3.x-s2.x) + d2.x*(s1.x-s3.x) + d3.x*(s2.x-s1.x))/den;
 const d = (d1.y*(s3.x-s2.x) + d2.y*(s1.x-s3.x) + d3.y*(s2.x-s1.x))/den;
 const e = (d1.x*(s2.x*s3.y-s3.x*s2.y) + d2.x*(s3.x*s1.y-s1.x*s3.y) + d3.x*(s1.x*s2.y-s2.x*s1.y))/den;
 const f = (d1.y*(s2.x*s3.y-s3.x*s2.y) + d2.y*(s3.x*s1.y-s1.x*s3.y) + d3.y*(s1.x*s2.y-s2.x*s1.y))/den;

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

function makeTexture(img,m,pts){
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

function drawPolygonPath(target, corners){
 target.beginPath();
 corners.forEach((p,i)=> i===0 ? target.moveTo(p.x,p.y) : target.lineTo(p.x,p.y));
 target.closePath();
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

function drawTestPattern(target, w, h){
 target.fillStyle = "#0a0a0a";
 target.fillRect(0,0,w,h);
 target.strokeStyle = "#333";
 target.lineWidth = 2;
 const step = Math.round(w/16);
 for(let x=0; x<=w; x+=step){
  target.beginPath(); target.moveTo(x,0); target.lineTo(x,h); target.stroke();
 }
 for(let y=0; y<=h; y+=step){
  target.beginPath(); target.moveTo(0,y); target.lineTo(w,y); target.stroke();
 }
 target.strokeStyle = "#00ffaa";
 target.lineWidth = 4;
 target.strokeRect(4,4,w-8,h-8);
 target.beginPath();
 target.arc(w/2, h/2, Math.min(w,h)*0.22, 0, Math.PI*2);
 target.stroke();
 target.beginPath();
 target.moveTo(w/2,0); target.lineTo(w/2,h);
 target.moveTo(0,h/2); target.lineTo(w,h/2);
 target.stroke();
 target.fillStyle = "#fff";
 target.font = "bold 36px Arial";
 target.textAlign = "center";
 target.fillText(`LumaMap Test ${w}×${h}`, w/2, h/2 - 14);
 target.textAlign = "left";
}

function paint(target, w, h, show=false){
 target.fillStyle = "#000";
 target.fillRect(0,0,w,h);

 if(dark) return;
 if(testPattern){
  drawTestPattern(target, w, h);
  return;
 }

 const now = performance.now() * 0.001;

 meshes.forEach(m => {
  if(!m.visible) return;
  const pts = m.points.map(p => ({ x: p.x*w, y: p.y*h }));
  const corners = getMeshCorners(m, pts);
  const img = mediaFor(m);

  if(m.content === "gradient"){
   const grad = target.createLinearGradient(
    corners[0].x, corners[0].y,
    corners[Math.min(2, corners.length-1)].x, corners[Math.min(2, corners.length-1)].y
   );
   const shift = (Math.sin(now) + 1) * 0.5;
   grad.addColorStop(0, m.color || "#7549d8");
   grad.addColorStop(Math.max(0.1, Math.min(0.9, shift)), m.color2 || "#35a7ff");
   grad.addColorStop(1, m.color || "#7549d8");
   target.save();
   target.globalAlpha = m.opacity;
   target.fillStyle = grad;
   drawPolygonPath(target, corners);
   target.fill();
   target.restore();
  } else if(m.content === "color" || !img){
   target.save();
   target.globalAlpha = m.opacity;
   target.fillStyle = m.color;
   drawPolygonPath(target, corners);
   target.fill();
   target.restore();
  } else if(
   img.complete !== false &&
   (img.readyState === undefined || img.readyState >= 2) &&
   m.type !== "tri"
  ){
   const texture = makeTexture(img, m, pts);
   const iw = texture.width;
   const ih = texture.height;
   if(iw && ih){
    const sw = iw / (m.cols-1);
    const sh = ih / (m.rows-1);
    for(let y=0; y<m.rows-1; y++){
     for(let x=0; x<m.cols-1; x++){
      const i = y*m.cols + x;
      const a = {x:x*sw, y:y*sh};
      const b = {x:(x+1)*sw, y:y*sh};
      const c = {x:(x+1)*sw, y:(y+1)*sh};
      const d = {x:x*sw, y:(y+1)*sh};
      target.save();
      target.globalAlpha = m.opacity;
      triangle(texture,a,b,c,pts[i],pts[i+1],pts[i+m.cols+1],target);
      triangle(texture,a,c,d,pts[i],pts[i+m.cols+1],pts[i+m.cols],target);
      target.restore();
     }
    }
   }
  }

  if(show){
   target.save();
   target.strokeStyle = m.id===selected ? "#a78bfa" : "#ffffff88";
   target.lineWidth = m.id===selected ? 3 : 2;

   if(m.type === "tri" || pts.length === 3){
    drawPolygonPath(target, corners);
    target.stroke();
   } else {
    for(let y=0; y<m.rows; y++){
     target.beginPath();
     for(let x=0; x<m.cols; x++){
      const p = pts[y*m.cols+x];
      x ? target.lineTo(p.x,p.y) : target.moveTo(p.x,p.y);
     }
     target.stroke();
    }
    for(let x=0; x<m.cols; x++){
     target.beginPath();
     for(let y=0; y<m.rows; y++){
      const p = pts[y*m.cols+x];
      y ? target.lineTo(p.x,p.y) : target.moveTo(p.x,p.y);
     }
     target.stroke();
    }
   }

   if(m.id === selected){
    pts.forEach((p, i) => {
     target.beginPath();
     target.arc(p.x, p.y, i===activePoint ? 12 : 9, 0, Math.PI*2);
     target.fillStyle = i===activePoint ? "#ffd43b" : "#ffffff";
     target.fill();
     target.strokeStyle = "#000";
     target.lineWidth = 2;
     target.stroke();
    });
   }
   target.restore();
  }
 });
}

function render(){
 paint(ctx, canvas.width, canvas.height, guides);
}

function renderAll(){
 render();
 renderProjectList();
 renderCueList();
 renderList();
 renderProperties();
}

function renderList(){
 const box = $("meshList");
 box.innerHTML = "";
 if($("meshCount")) $("meshCount").textContent = `${meshes.length} capas`;

 meshes.forEach((m, idx) => {
  const div = document.createElement("div");
  div.className = "mesh " + (m.id===selected ? "active" : "");

  const swatch = document.createElement("span");
  swatch.className = "mesh-swatch";
  swatch.style.background = m.color;

  const name = document.createElement("span");
  name.className = "mesh-name";
  name.textContent = (m.visible ? "" : "🚫 ") + (m.locked ? "🔒 " : "") + m.name;
  name.onclick = () => { selected = m.id; activePoint = 0; renderAll(); };

  const actions = document.createElement("div");
  actions.className = "mesh-actions";

  const up = document.createElement("button");
  up.className = "sm";
  up.textContent = "↑";
  up.title = "Subir capa";
  up.disabled = idx === 0;
  up.onclick = () => moveMeshOrder(m.id, -1);

  const down = document.createElement("button");
  down.className = "sm";
  down.textContent = "↓";
  down.title = "Bajar capa";
  down.disabled = idx === meshes.length - 1;
  down.onclick = () => moveMeshOrder(m.id, 1);

  const dup = document.createElement("button");
  dup.className = "sm";
  dup.textContent = "⧉";
  dup.title = "Duplicar";
  dup.onclick = () => duplicateMesh(m.id);

  const del = document.createElement("button");
  del.className = "sm danger";
  del.textContent = "×";
  del.title = "Eliminar";
  del.onclick = () => {
   meshes = meshes.filter(x => x.id !== m.id);
   media.delete(m.id);
   textureCache.delete(m.id);
   if(selected === m.id) selected = meshes[0]?.id || null;
   renderAll();
   send();
   pushHistory();
  };

  actions.append(up, down, dup, del);
  div.append(swatch, name, actions);
  box.append(div);
 });
}

function addProperty(box, label, element){
 const row = document.createElement("div");
 row.className = "prop";
 const text = document.createElement("label");
 text.textContent = label;
 row.append(text, element);
 box.append(row);
}

function renderProperties(){
 const box = $("properties");
 const m = current();
 box.innerHTML = "";

 if(!m){
  box.textContent = "Selecciona una superficie.";
  return;
 }

 const name = document.createElement("input");
 name.value = m.name;
 name.onchange = () => {
  m.name = name.value || m.name;
  renderList();
  send();
  pushHistory();
 };

 const contentSel = document.createElement("select");
 contentSel.innerHTML = `
  <option value="color">Color sólido</option>
  <option value="gradient">Degradado animado</option>
  <option value="image">Imagen</option>
  <option value="video">Video</option>
 `;
 contentSel.value = m.content;
 contentSel.onchange = () => {
  m.content = contentSel.value;
  if(m.content === "color" || m.content === "gradient"){
   m.src = null;
   media.delete(m.id);
   textureCache.delete(m.id);
  }
  renderAll();
  send();
  pushHistory();
 };

 const color = document.createElement("input");
 color.type = "color";
 color.value = m.color || "#ffffff";
 color.oninput = () => {
  m.color = color.value;
  render();
  renderList();
  send();
 };
 color.onchange = () => pushHistory();

 const opacity = document.createElement("input");
 opacity.type = "range";
 opacity.min = 0; opacity.max = 1; opacity.step = 0.01;
 opacity.value = m.opacity;
 opacity.oninput = () => { m.opacity = +opacity.value; render(); send(); };
 opacity.onchange = () => pushHistory();

 const visible = document.createElement("input");
 visible.type = "checkbox";
 visible.checked = m.visible;
 visible.onchange = () => { m.visible = visible.checked; renderAll(); send(); pushHistory(); };

 const locked = document.createElement("input");
 locked.type = "checkbox";
 locked.checked = !!m.locked;
 locked.onchange = () => { m.locked = locked.checked; renderAll(); pushHistory(); };

 addProperty(box, "Nombre", name);
 addProperty(box, "Relleno", contentSel);
 addProperty(box, "Color principal", color);

 if(m.content === "gradient"){
  const color2 = document.createElement("input");
  color2.type = "color";
  color2.value = m.color2 || "#35a7ff";
  color2.oninput = () => { m.color2 = color2.value; render(); send(); };
  color2.onchange = () => pushHistory();
  addProperty(box, "Color secundario", color2);
 }

 if(m.content === "image" || m.content === "video"){
  const fit = document.createElement("select");
  fit.innerHTML = `
   <option value="contain">Ajustar (contain)</option>
   <option value="cover">Rellenar (cover)</option>
   <option value="stretch">Estirar (stretch)</option>
   <option value="zoom">Zoom</option>
  `;
  fit.value = m.fit || "contain";
  fit.onchange = () => { m.fit = fit.value; renderAll(); send(); pushHistory(); };
  addProperty(box, "Modo de ajuste", fit);

  if((m.fit || "contain") === "zoom"){
   const zoom = document.createElement("input");
   zoom.type = "range";
   zoom.min = "1"; zoom.max = "3"; zoom.step = "0.1";
   zoom.value = m.zoom || 1.5;
   zoom.oninput = () => { m.zoom = Number(zoom.value); render(); send(); };
   zoom.onchange = () => pushHistory();
   addProperty(box, "Nivel de zoom", zoom);
  }
 }

 addProperty(box, "Opacidad", opacity);
 addProperty(box, "Visible", visible);
 addProperty(box, "Bloquear puntos", locked);

 const nudgeTitle = document.createElement("h3");
 nudgeTitle.textContent = `Ajuste fino vértice #${activePoint + 1}`;
 box.append(nudgeTitle);

 const pad = document.createElement("div");
 pad.className = "nudge-pad";
 const step = 0.0025;
 const makeBtn = (txt, dx, dy) => {
  const b = document.createElement("button");
  b.textContent = txt;
  b.disabled = !!m.locked;
  b.onclick = () => nudgePoint(dx, dy);
  return b;
 };
 const spacer1 = document.createElement("div");
 const spacer2 = document.createElement("div");
 const spacer3 = document.createElement("div");
 pad.append(
  spacer1, makeBtn("↑", 0, -step), spacer2,
  makeBtn("←", -step, 0), makeBtn("•", 0, 0), makeBtn("→", step, 0),
  spacer3, makeBtn("↓", 0, step)
 );
 box.append(pad);
}

function nudgePoint(dx, dy){
 const m = current();
 if(!m || m.locked || !m.points[activePoint]) return;
 if(dx === 0 && dy === 0){
  activePoint = (activePoint + 1) % m.points.length;
  renderAll();
  return;
 }
 const p = m.points[activePoint];
 m.points[activePoint] = {
  x: Math.max(0, Math.min(1, p.x + dx)),
  y: Math.max(0, Math.min(1, p.y + dy))
 };
 render();
 send();
 pushHistory();
}

function addImage(){ $("imageFile").click(); }
function addVideo(){ $("videoFile").click(); }

function loadMedia(file, type){
 if(!file) return;
 const m = current() || addMesh("quad");
 const reader = new FileReader();
 reader.onload = () => {
  m.content = type;
  m.src = reader.result;
  media.delete(m.id);
  textureCache.delete(m.id);
  renderAll();
  send();
  pushHistory();
 };
 reader.readAsDataURL(file);
}

$("imageFile").onchange = e => loadMedia(e.target.files[0], "image");
$("videoFile").onchange = e => loadMedia(e.target.files[0], "video");

async function saveCanvasPng(outCanvas, filename, okMsg){
 const dataUrl = outCanvas.toDataURL("image/png");
 if(Native?.savePng){
  setStatus("Guardando PNG...");
  const result = await Native.savePng({ dataUrl, filename });
  if(!result?.saved) throw new Error(result?.error || "Android no pudo guardar la imagen.");
  setStatus(okMsg);
  alert(okMsg + " (Álbum Pictures/LumaMap)");
 } else {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
  setStatus("PNG descargado");
 }
}

async function exportSurfacesOnlyPNG(){
 try{
  const out = document.createElement("canvas");
  out.width = 1920;
  out.height = 1080;
  const c = out.getContext("2d");

  c.clearRect(0, 0, out.width, out.height);

  meshes.forEach((m, index) => {
   if(!m.visible || !m.points?.length) return;
   const pts = m.points.map(p => ({ x: p.x * out.width, y: p.y * out.height }));
   const corners = getMeshCorners(m, pts);
   const fillColor = m.color || PALETTE[index % PALETTE.length];

   c.save();
   c.globalAlpha = 1;
   c.fillStyle = fillColor;
   drawPolygonPath(c, corners);
   c.fill();
   c.restore();
  });

  await saveCanvasPng(
   out,
   `lumamap-superficies-${Date.now()}.png`,
   "PNG de superficies guardado en Pictures/LumaMap"
  );
 }catch(error){
  console.error("Error exportando PNG de superficies:", error);
  setStatus("Error al exportar PNG");
  alert("No se pudo exportar el PNG:\n" + (error.message || error));
 }
}

async function exportMappingPNG(){
 try{
  const out = document.createElement("canvas");
  out.width = 1920;
  out.height = 1080;
  const c = out.getContext("2d");
  c.fillStyle = "#101010";
  c.fillRect(0,0,out.width,out.height);

  meshes.forEach((m, index) => {
   if(!m.visible || !m.points?.length) return;
   const pts = m.points.map(p => ({ x: p.x * out.width, y: p.y * out.height }));
   const corners = getMeshCorners(m, pts);
   const color = PALETTE[index % PALETTE.length];

   c.save();
   drawPolygonPath(c, corners);
   c.globalAlpha = 0.28;
   c.fillStyle = color;
   c.fill();
   c.globalAlpha = 1;
   c.strokeStyle = color;
   c.lineWidth = 5;
   c.stroke();

   pts.forEach(p => {
    c.beginPath();
    c.arc(p.x, p.y, 7, 0, Math.PI*2);
    c.fillStyle = "#fff";
    c.fill();
   });
   const minX = Math.min(...corners.map(p=>p.x));
   const minY = Math.min(...corners.map(p=>p.y));
   c.font = "bold 25px Arial";
   c.fillStyle = color;
   c.fillText(m.name || ("Superficie " + (index+1)), minX+10, Math.max(28, minY-12));
   c.restore();
  });

  c.fillStyle = "#fff";
  c.font = "bold 28px Arial";
  c.fillText("LumaMap - Plano de mapping", 30, 42);

  await saveCanvasPng(
   out,
   `lumamap-plano-${Date.now()}.png`,
   "Plano con guías guardado en Pictures/LumaMap"
  );
 }catch(error){
  console.error("Error exportando plano PNG:", error);
  setStatus("Error al exportar PNG");
  alert("No se pudo exportar el PNG:\n" + (error.message || error));
 }
}

function saveCue(){
 const name = prompt("Nombre de la escena:", "Escena " + (cues.length + 1));
 if(!name) return;
 const cue = {
  id: uid(),
  name,
  dark,
  meshes: deepClone(meshes)
 };
 cues.push(cue);
 activeCueId = cue.id;
 renderCueList();
 pushHistory();
}

function loadCue(id){
 const cue = cues.find(c => c.id === id);
 if(!cue) return;
 meshes = deepClone(cue.meshes);
 dark = !!cue.dark;
 activeCueId = cue.id;
 selected = meshes[0]?.id || null;
 activePoint = 0;
 updateToggleButtons();
 renderAll();
 send();
 pushHistory();
}

function deleteCue(id){
 cues = cues.filter(c => c.id !== id);
 if(activeCueId === id) activeCueId = null;
 renderCueList();
 pushHistory();
}

function renderCueList(){
 const box = $("cueList");
 if(!box) return;
 box.innerHTML = "";
 if(cues.length === 0){
  box.innerHTML = `<span class="status">Sin escenas guardadas.</span>`;
  return;
 }
 cues.forEach(c => {
  const chip = document.createElement("div");
  chip.className = "chip " + (c.id===activeCueId ? "active" : "");
  const label = document.createElement("span");
  label.textContent = c.name;
  label.style.cursor = "pointer";
  label.onclick = () => loadCue(c.id);
  const del = document.createElement("span");
  del.textContent = "×";
  del.style.cursor = "pointer";
  del.style.opacity = ".7";
  del.onclick = e => { e.stopPropagation(); deleteCue(c.id); };
  chip.append(label, del);
  box.append(chip);
 });
}

function getProjectPayload(){
 projectName = $("projectName")?.value.trim() || projectName || "Mi proyecto";
 return {
  schema: "lumamap.project",
  version: 2,
  id: projectId,
  name: projectName,
  updatedAt: new Date().toISOString(),
  blackout: dark,
  meshes: deepClone(meshes),
  cues: deepClone(cues)
 };
}

function loadProjectPayload(data){
 if(!data || !Array.isArray(data.meshes)){
  throw new Error("Archivo de proyecto no válido.");
 }
 projectId = data.id || uid();
 projectName = data.name || "Proyecto importado";
 if($("projectName")) $("projectName").value = projectName;
 meshes = deepClone(data.meshes);
 cues = Array.isArray(data.cues) ? deepClone(data.cues) : [];
 dark = !!data.blackout;
 selected = meshes[0]?.id || null;
 activePoint = 0;
 media.clear();
 textureCache.clear();
 updateToggleButtons();
 renderAll();
 send();
 pushHistory();
 if($("projectBadge")) $("projectBadge").textContent = "Cargado";
}

function getAllProjects(){
 try{
  return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
 }catch{
  return [];
 }
}

function saveCurrentProject(){
 try{
  const payload = getProjectPayload();
  const list = getAllProjects().filter(p => p.id !== payload.id);
  list.unshift(payload);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 15)));
  localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
  if($("projectBadge")) $("projectBadge").textContent = "Guardado ✓";
  renderProjectList();
  setStatus("Proyecto guardado");
 }catch(e){
  alert("No se pudo guardar localmente (posiblemente hay un video muy pesado): " + (e.message || e));
 }
}

function scheduleAutosave(){
 clearTimeout(autosaveTimer);
 autosaveTimer = setTimeout(() => {
  try{
   const payload = getProjectPayload();
   localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
   if($("projectBadge")) $("projectBadge").textContent = "Autoguardado";
  }catch{
  }
 }, 600);
}

function newProject(){
 if(!confirm("¿Crear un proyecto nuevo? Asegúrate de haber guardado el actual.")) return;
 projectId = uid();
 projectName = "Proyecto " + new Date().toLocaleDateString();
 if($("projectName")) $("projectName").value = projectName;
 meshes = [];
 cues = [];
 activeCueId = null;
 dark = false;
 testPattern = false;
 media.clear();
 textureCache.clear();
 addMesh("quad");
 if($("projectBadge")) $("projectBadge").textContent = "Nuevo";
}

function renderProjectList(){
 const box = $("projectList");
 if(!box) return;
 box.innerHTML = "";
 const list = getAllProjects();
 list.forEach(p => {
  const chip = document.createElement("div");
  chip.className = "chip " + (p.id === projectId ? "active" : "");
  const label = document.createElement("span");
  label.textContent = p.name;
  label.style.cursor = "pointer";
  label.onclick = () => loadProjectPayload(p);
  const del = document.createElement("span");
  del.textContent = "×";
  del.style.cursor = "pointer";
  del.style.opacity = ".7";
  del.onclick = e => {
   e.stopPropagation();
   const next = getAllProjects().filter(x => x.id !== p.id);
   localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
   renderProjectList();
  };
  chip.append(label, del);
  box.append(chip);
 });
}

function exportProjectJSON(){
 const payload = getProjectPayload();
 const json = JSON.stringify(payload, null, 2);
 const blob = new Blob([json], { type: "application/json" });
 const url = URL.createObjectURL(blob);
 const link = document.createElement("a");
 const safeName = (payload.name || "lumamap").replace(/[^a-z0-9_-]/gi, "_");
 link.href = url;
 link.download = `${safeName}.lumamap.json`;
 link.click();
 URL.revokeObjectURL(url);
 setStatus("JSON exportado");
}

function triggerImportJSON(){
 $("projectFile").click();
}

$("projectFile").onchange = e => {
 const file = e.target.files[0];
 if(!file) return;
 const reader = new FileReader();
 reader.onload = () => {
  try{
   const parsed = JSON.parse(reader.result);
   loadProjectPayload(parsed);
   setStatus("Proyecto importado");
  }catch(err){
   alert("No se pudo importar el JSON:\n" + (err.message || err));
  }
 };
 reader.readAsText(file);
 e.target.value = "";
};

function changeColor(){
 const m = current() || addMesh("quad");
 m.content = "color";
 m.src = null;
 media.delete(m.id);
 textureCache.delete(m.id);
 renderAll();
 send();
 pushHistory();
}

function updateToggleButtons(){
 $("btnGuides")?.classList.toggle("active", guides);
 $("btnSnap")?.classList.toggle("active", snapEnabled);
 $("btnTest")?.classList.toggle("active", testPattern);
 $("btnBlackout")?.classList.toggle("danger", dark);
}

function toggleGuides(){ guides = !guides; updateToggleButtons(); render(); }
function toggleSnap(){ snapEnabled = !snapEnabled; updateToggleButtons(); }
function toggleTestPattern(){ testPattern = !testPattern; updateToggleButtons(); render(); send(); }
function blackout(){ dark = !dark; updateToggleButtons(); render(); send(); pushHistory(); }

function serialize(){
 return {
  blackout: dark,
  testPattern,
  meshes
 };
}

function send(){
 if(!Native) return;
 Native.update({ scene: serialize() }).catch(e => console.error("Error enviando escena:", e));
}

function position(e){
 const r = canvas.getBoundingClientRect();
 return {
  x: (e.clientX - r.left) / r.width,
  y: (e.clientY - r.top) / r.height
 };
}

function applySnap(p, currentMeshId){
 if(!snapEnabled) return p;
 let sx = p.x, sy = p.y;
 const thr = 0.015;

 [0, 0.5, 1].forEach(v => {
  if(Math.abs(sx - v) < thr) sx = v;
  if(Math.abs(sy - v) < thr) sy = v;
 });

 meshes.forEach(other => {
  if(other.id === currentMeshId || !other.visible) return;
  other.points.forEach(q => {
   if(Math.hypot(q.x - p.x, q.y - p.y) < thr * 1.4){
    sx = q.x;
    sy = q.y;
   }
  });
 });

 return { x: sx, y: sy };
}

canvas.onpointerdown = e => {
 const m = current();
 if(!m || m.locked) return;
 const p = position(e);
 let best = 0.045;
 drag = -1;

 m.points.forEach((q, i) => {
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  if(d < best){ best = d; drag = i; }
 });

 if(drag >= 0){
  activePoint = drag;
  canvas.setPointerCapture(e.pointerId);
  renderProperties();
 }
};

canvas.onpointermove = e => {
 if(drag < 0) return;
 const m = current();
 if(!m || m.locked) return;
 const raw = position(e);
 const clamped = {
  x: Math.max(0, Math.min(1, raw.x)),
  y: Math.max(0, Math.min(1, raw.y))
 };
 m.points[drag] = applySnap(clamped, m.id);
 render();
 send();
};

canvas.onpointerup = () => {
 if(drag >= 0){ drag = -1; pushHistory(); }
};
canvas.onpointercancel = () => { drag = -1; };

window.addEventListener("keydown", e => {
 if(e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
 if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z"){
  e.preventDefault();
  e.shiftKey ? redo() : undo();
 } else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y"){
  e.preventDefault();
  redo();
 }
});

async function connectDisplay(){
 if(!Native){
  alert("El módulo Android no está disponible en navegador.");
  return;
 }
 setStatus("Conectando proyector...");
 try{
  const diagnostic = await Native.listDisplays();
  const displays = diagnostic.displays || [];
  if(displays.length === 0){
   setStatus("No hay pantallas detectadas");
   alert("Android no detecta ninguna pantalla.");
   return;
  }
  const external = displays.find(d => d.valid && d.presentation && d.id !== 0);
  if(!external){
   setStatus("No hay pantalla compatible");
   alert("No se encontró una pantalla compatible.");
   return;
  }
  const result = await Native.start();
  if(result.connected){
   setStatus("Proyector conectado");
   send();
  } else {
   setStatus("Error de proyección");
   alert("Android detectó el proyector, pero no pudo abrirlo.\n\n" + (result.error || "Error desconocido"));
  }
 }catch(e){
  setStatus("Error de conexión");
  alert("Error al conectar la pantalla:\n\n" + (e.message || e));
 }
}

window.addEventListener("load", () => {
 updateToggleButtons();
 try{
  const saved = localStorage.getItem(AUTOSAVE_KEY);
  if(saved){
   loadProjectPayload(JSON.parse(saved));
   return;
  }
 }catch{}
 addMesh("quad");
});

setInterval(() => {
 let needsFrame = false;
 for(const m of meshes){
  if(m.visible && m.content === "gradient") needsFrame = true;
 }
 for(const el of media.values()){
  if(el.tagName === "VIDEO" && el.readyState >= 2) needsFrame = true;
 }
 if(needsFrame && !dark && !testPattern) render();
}, 40);
