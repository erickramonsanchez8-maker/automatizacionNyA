/* NyA ↔ REAS · Adaptador de módulos existentes
   Lee el almacenamiento local actual sin moverlo ni modificarlo.
   Cada registro guardado puede generar un trabajo trazable en IndexedDB.
*/
(function(global){
 "use strict";
 const CLIENTS={
  diaz:{name:"Díaz Camacho",agent:"ocr",href:"./tickets.html?client=diaz",module:"tickets"},
  tano:{name:"Tano Guerrero",agent:"ocr",href:"./tickets.html?client=tano",module:"tickets"},
  catedral:{name:"Transportes La Catedral",agent:"carta_porte",href:"./carta-porte.html",module:"carta-porte"},
  cesar:{name:"César Valtierra",agent:"contabilidad",href:"./complementos.html",module:"complementos"},
  david:{name:"David Quintero",agent:"ocr",href:"./david-folios.html",module:"folios"}
 };
 const SOURCES=[
  {key:"nya_tickets_diaz_v1",clientId:"diaz",module:"tickets"},
  {key:"nya_tickets_tano_v1",clientId:"tano",module:"tickets"},
  {key:"nya_david_folios_v1",clientId:"david",module:"folios"},
  {key:"nya_cesar_complementos_v1",clientId:"cesar",module:"complementos"}
 ];
 function read(key){try{const value=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(value)?value:[]}catch(_){return []}}
 function recordId(record,index){
  if(record&&record.id)return String(record.id);
  if(record&&record.uuid)return String(record.uuid);
  if(record&&record.folio)return String(record.folio)+"-"+String(record.date||"");
  return String(record&&record.date||"row")+"-"+index;
 }
 function titleFor(clientId,module,record,index){
  const client=CLIENTS[clientId],folio=record&&record.folio;
  if(module==="tickets")return "Revisar ticket "+(folio||("#"+(index+1)))+" · "+client.name;
  if(module==="folios")return "Revisar folio "+(folio||("#"+(index+1)))+" · David Quintero";
  if(module==="complementos")return "Revisar complemento de pago · César Valtierra";
  return "Revisar trabajo NyA · "+client.name;
 }
 function safePayload(module,record){
  if(module==="tickets"||module==="folios")return {date:record.date||"",folio:record.folio||"",total:Number(record.total)||0,source:record.source||""};
  if(module==="complementos")return {date:record.date||"",records:1,hasAlerts:Array.isArray(record.errors)&&record.errors.length>0,sourceRow:record.sourceRow||null};
  return {};
 }
 async function capture(input){
  if(!global.NYACore)throw new Error("El núcleo REAS no está cargado.");
  const client=CLIENTS[input.clientId];if(!client)throw new Error("Cliente NyA no reconocido.");
  const module=input.module||client.module,sourceRecordId=String(input.recordId||("manual-"+Date.now()));
  const id="nya:"+input.clientId+":"+module+":"+sourceRecordId;
  const existing=await global.NYACore.get("jobs",id);
  if(existing)return existing;
  return global.NYACore.createJob({
   id,title:input.title||"Trabajo NyA · "+client.name,clientId:input.clientId,
   kind:"nya-"+module,assignedAgent:client.agent,payload:input.payload||{},
   source:{app:"NyA",module,recordId:sourceRecordId,href:input.href||client.href,createdAt:new Date().toISOString()}
  });
 }
 async function syncExisting(){
  if(!global.NYACore)return {created:0,scanned:0};
  await global.NYACore.ready;
  let created=0,scanned=0;
  for(const source of SOURCES){
   const records=read(source.key);
   for(let i=0;i<records.length;i++){
    const record=records[i]||{},rid=recordId(record,i);scanned++;
    const before=await global.NYACore.get("jobs","nya:"+source.clientId+":"+source.module+":"+rid);
    if(before)continue;
    await capture({clientId:source.clientId,module:source.module,recordId:rid,title:titleFor(source.clientId,source.module,record,i),payload:safePayload(source.module,record)});
    created++;
   }
  }
  if(created)await global.NYACore.audit("nya.sync.imported",{created,scanned});
  return {created,scanned};
 }
 global.NYAReasBridge={clients:CLIENTS,capture,syncExisting};
})(window);
