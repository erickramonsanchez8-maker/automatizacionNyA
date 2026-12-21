import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = process.cwd();
const htmlFiles = ["index.html","reas.html","tickets.html","carta-porte.html","complementos.html","david-folios.html","respaldo.html","excels-laura.html"];
let errors = [];
for (const file of htmlFiles) {
  const source = fs.readFileSync(path.join(root,file),"utf8");
  const blocks = [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  for (let i=0;i<blocks.length;i++) {
    const attrs=blocks[i][1], code=blocks[i][2];
    if (/\bsrc\s*=/.test(attrs) || !code.trim()) continue;
    if (/type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;
    try { new vm.Script(code,{filename:file+"#inline-"+(i+1)}); }
    catch (error) { errors.push(file+" inline script "+(i+1)+": "+error.message); }
  }
  for (const match of source.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']\.\/([^"']+)["'][^>]*>/gi)) {
    const asset=match[1].split(/[?#]/)[0];
    if (!fs.existsSync(path.join(root,asset))) errors.push(file+" references missing asset: "+asset);
  }
}
for (const file of ["core/store.js","core/bridge.js","core/catedral-profile.js","sw.js"]) {
  try { new vm.Script(fs.readFileSync(path.join(root,file),"utf8"),{filename:file}); }
  catch(error){ errors.push(file+": "+error.message); }
}
const bridge=fs.readFileSync(path.join(root,"core/bridge.js"),"utf8");
for (const key of ["nya_tickets_diaz_v1","nya_tickets_tano_v1","nya_david_folios_v1","nya_cesar_complementos_v1"]) {
  if (!bridge.includes(key)) errors.push("Bridge missing source key: "+key);
}
const reas=fs.readFileSync(path.join(root,"reas.html"),"utf8");
if (!reas.includes("./core/bridge.js")) errors.push("REAS does not load the NyA bridge.");
if (!reas.includes("NYAReasBridge.syncExisting")) errors.push("REAS does not synchronize existing module records.");
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("NyA × REAS validation passed: inline JavaScript syntax, local asset references, bridge keys, and REAS wiring.");
