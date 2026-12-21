/* Perfil operativo local · Transportes La Catedral
   La configuración inicial proviene de la factura folio 49 y debe verificarse.
   Nunca sobrescribe campos ya capturados en la ficha.
*/
(function(global){
 "use strict";
 const KEY="nya_catedral_vehicle_profile_v1";
 const defaults={permitType:"TPAF01",permitNumber:"1431bamr150620260210010000",configuration:"T2S1",tractorPlate:"05BN9G",year:"2013",grossWeight:"9.00",insurer:"Quálitas",policy:"3191013941",trailerType:"CTR004",trailerPlate:"09BN9G"};
 const $=id=>document.getElementById(id),inputs=()=>[...document.querySelectorAll("[data-profile]")],clean=v=>String(v||"").trim();
 function read(){try{const saved=JSON.parse(localStorage.getItem(KEY)||"null");return saved&&typeof saved==="object"?{...defaults,...saved}:{...defaults}}catch(_){return {...defaults}}}
 function showMessage(message,isError){const el=$("vehicleProfileMessage");if(el){el.textContent=message;el.style.color=isError?"#b42318":"#087e5b"}}
 function render(){const p=read();inputs().forEach(el=>{const k=el.dataset.profile;if(p[k]!==undefined)el.value=p[k]});const s=$("vehicleProfileStatus");if(s)s.textContent=localStorage.getItem(KEY)?"Perfil local guardado":"Referencia inicial · folio 49"}
 function collect(){return Object.fromEntries(inputs().map(el=>[el.dataset.profile,clean(el.value)]))}
 function validate(p){if(!/^[A-Z0-9-]{5,10}$/i.test(p.tractorPlate))throw Error("Revisa la placa del tractocamión.");if(!/^[A-Z0-9-]{5,10}$/i.test(p.trailerPlate))throw Error("Revisa la placa del remolque.");if(p.tractorPlate.toUpperCase()===p.trailerPlate.toUpperCase())throw Error("Las placas del tractocamión y remolque no pueden ser iguales.");if(p.year&&!/^\d{4}$/.test(p.year))throw Error("El año modelo debe tener cuatro dígitos.");return p}
 function save(){const p=validate(collect());localStorage.setItem(KEY,JSON.stringify({...p,updatedAt:new Date().toISOString(),source:"confirmed-by-user"}));const s=$("vehicleProfileStatus");if(s)s.textContent="Perfil local guardado";showMessage("Unidad habitual guardada en este navegador.",false);return p}
 const fieldMap={permitType:"vehicle.0",permitNumber:"vehicle.1",configuration:"vehicle.2",tractorPlate:"vehicle.3",year:"vehicle.4",grossWeight:"vehicle.5",insurer:"vehicle.6",policy:"vehicle.7",trailerType:"vehicle.13",trailerPlate:"vehicle.14"};
 function apply(){const p=validate(collect());let applied=0,skipped=0;Object.entries(fieldMap).forEach(([key,field])=>{const el=document.querySelector('[data-field="'+field+'"]');if(!el)return;if(!String(el.value||"").trim()){el.value=p[key];applied++}else skipped++});if(typeof global.audit==="function")global.audit();showMessage(applied+" dato(s) aplicados; "+skipped+" campo(s) conservados porque ya tenían información.",false);return {applied,skipped}}
 function classifyPlate(value){const p=read(),v=clean(value).replace(/[^a-z0-9]/gi,"").toUpperCase();if(v&&v===p.tractorPlate.replace(/[^a-z0-9]/gi,"").toUpperCase())return "tractor";if(v&&v===p.trailerPlate.replace(/[^a-z0-9]/gi,"").toUpperCase())return "trailer";return ""}
 function init(){render();$("saveVehicleProfile")?.addEventListener("click",()=>{try{save()}catch(e){showMessage(e.message,true)}});$("applyVehicleProfile")?.addEventListener("click",()=>{try{const r=apply();if(!r.applied)showMessage("No se modificó ningún campo: todos ya tenían información. Revisa la ficha manualmente.",false)}catch(e){showMessage(e.message,true)}})}
 global.NYACatedralProfile={read,save,apply,classifyPlate,defaults};
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})(window);
