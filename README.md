# NyA · Centro de operaciones

NyA es una **plataforma web** para organizar procesos contables por cliente. Se publica como sitio estático mediante GitHub Pages y puede instalarse desde un navegador compatible como aplicación web progresiva (PWA). No requiere Electron ni un instalador de Windows.

## Acceso

- Panel principal: https://erickramonsanchez8-maker.github.io/automatizacionNyA/
- Repositorio del proyecto: https://github.com/erickramonsanchez8-maker/automatizacionNyA

## Módulos por cliente

| Cliente | Módulo | Función disponible |
|---|---|---|
| Díaz Camacho | \`tickets.html?client=diaz\` | Carga de tickets físicos, OCR asistido, revisión manual, historial y exportación para preparar captura en SAT. |
| Tano Guerrero | \`tickets.html?client=tano\` | Mismo flujo de tickets, con historial separado y salida de apoyo para CONTPAQi Facturación. |
| Transportes La Catedral | \`carta-porte.html\` | Organización de mensajes/documentos y preparación de ficha de Carta Porte para CONTPAQi. |
| César Valtierra | \`complementos.html\` | Importación de Excel, asignación de columnas, validación de relaciones CFDI y cálculo de saldo insoluto cuando los datos lo permiten. |
| David | \`david-folios.html\` | Captura manual de fecha/folio/total, subtotal = total ÷ 1.16, IVA incluido, historial y exportación. |

El OCR de David Quintero usa Tesseract.js y PDF.js cargados desde CDN en la primera lectura; requiere conexión para inicializar esos motores. La lectura se ejecuta en el navegador y los valores deben verificarse contra el folio físico antes de guardarse.

## Herramientas generales

- \`index.html\`: centro de operaciones y procesador de reportes de ventas de mostrador a Excel.
- \`respaldo.html\`: respaldo y restauración de los datos locales de los módulos NyA.
- \`manifest.webmanifest\` y \`sw.js\`: instalación PWA y caché del shell principal para abrir la interfaz sin conexión después de la primera visita.
- \`vendor/xlsx.full.min.js\`: lector y generador de Excel local.

## Datos, privacidad y respaldos

Los módulos guardan sus registros en \`localStorage\` del navegador y del origen de GitHub Pages. Los archivos que el usuario selecciona se procesan en el navegador; no se cargan a un servidor de NyA. El almacenamiento local:

- No se sincroniza automáticamente entre computadoras, usuarios ni navegadores.
- Puede borrarse al limpiar los datos del navegador o cambiar de perfil.
- No sustituye un respaldo; exporta periódicamente desde **Respaldar y restaurar** y conserva el JSON fuera del equipo.

La interfaz principal y el lector/generador de Excel se almacenan en la caché de la PWA. Las funciones OCR y lectura de PDF de los módulos de tickets/Carta Porte cargan bibliotecas desde CDN y requieren conexión para inicializarlas; el OCR no está garantizado sin internet.

## Límites actuales de automatización

NyA ya organiza datos, ayuda a leer documentos, calcula importes, valida campos y genera archivos de apoyo. **Todavía no inicia sesión ni registra/transmite operaciones automáticamente dentro del SAT o CONTPAQi.** La captura definitiva, validación fiscal, timbrado y envío siguen requiriendo revisión y acción en el sistema oficial.

El OCR puede confundir caracteres o importes. Revisa cada resultado contra el documento original antes de utilizarlo. En complementos de pago confirma UUID, fecha, moneda, parcialidad, saldos e importes contra el CFDI y la información bancaria.

## Publicación

GitHub Actions publica los cambios de la rama \`main\` en GitHub Pages. El flujo está definido en \`.github/workflows/static.yml\`.

## Seguridad del repositorio

El código de este repositorio se publica en GitHub Pages. No agregues aquí XML, PDF, tickets, constancias fiscales, estados de cuenta ni documentos reales de clientes. Utiliza archivos sintéticos para las pruebas. Los documentos de ejemplo que ya estén almacenados en el repositorio deben revisarse antes de compartir públicamente el enlace.


## REAS × NyA · Fase 1

La rama `fase-1-reas-nya` incorpora el primer núcleo unificado:

- `reas.html`: centro de control visual para el equipo REAS, trabajos, aprobaciones y actividad.
- `core/store.js`: almacenamiento local IndexedDB con almacenes independientes para mundo, trabajos, aprobaciones, clientes, memoria y auditoría.
- Migración inicial del mundo `reas.v1` desde `localStorage` a IndexedDB cuando existe en el mismo origen del sitio.
- El panel `index.html` enlaza al nuevo centro de control.
- El service worker precarga REAS y el núcleo local para uso PWA.

### Alcance y límites de esta fase

Esta fase registra trabajos y decisiones; **no ejecuta acciones en SAT ni CONTPAQi**. Los módulos contables existentes conservan por ahora sus propios registros en `localStorage`; la migración y conexión de esos módulos al núcleo común corresponde a la siguiente fase de integración. IndexedDB se limita al perfil/origen del navegador y debe respaldarse junto con los datos de cada módulo.

Para probar la rama, abre `reas.html` desde un servidor local o desde GitHub Pages. No abras el archivo directamente con `file://`, porque el service worker y el almacenamiento PWA requieren un origen web.


## REAS × NyA · Fase 2 — Integración operativa supervisada

La rama `reas-integracion-nya-v2` conecta el centro REAS con los módulos existentes sin migrar ni reescribir sus registros:

- `core/bridge.js` lee los historiales locales de tickets (Díaz/Tano), folios (David) y complementos (César), y crea trabajos trazables en IndexedDB.
- Los módulos crean trabajos REAS al guardar tickets, folios, complementos o exportar una ficha de Carta Porte.
- Cada trabajo conserva cliente, módulo de origen, identificador del registro y enlace para volver al módulo NyA.
- REAS permite iniciar y completar trabajos manualmente; la asignación a equipos es una regla de enrutamiento local, no un agente de IA autónomo.
- Los estados de trabajos distinguen recibidos de los que realmente están en proceso.
- El respaldo de NyA ahora puede incluir los almacenes IndexedDB de REAS y restaurarlos.

### Límites de integración

La sincronización es local al mismo navegador/origen y no sincroniza equipos. El directorio fiscal de Carta Porte no se importa como trabajo; se genera un trabajo al guardar/exportar la ficha. Excels Laura sigue siendo un procesador por lote y no se convierte automáticamente en un trabajo porque no conserva historial. La integración no inicia sesión ni captura dentro del SAT o CONTPAQi. La autorización humana sigue siendo obligatoria para cualquier operación sensible.


### Perfil operativo habitual · Transportes La Catedral

La Carta Porte incorpora un perfil local de unidad habitual basado en la factura de referencia folio 49. Incluye permiso SCT, configuración vehicular, placas separadas del tractocamión y remolque, año, aseguradora y póliza. El usuario puede revisar/editar el perfil, guardarlo en el navegador y aplicarlo a una ficha; solo completa campos vacíos y conserva cualquier dato ya capturado.

El analizador distingue placas etiquetadas como tractocamión o remolque. Una placa sin tipo explícito solo se clasifica automáticamente si coincide con una de las placas habituales guardadas; en otro caso pide confirmación. El operador no se precarga porque no se confirmó que sea fijo. El peso bruto vehicular 9.00 de la factura de referencia queda señalado para verificar su unidad antes de utilizarlo.

Este perfil se guarda en el almacenamiento local del navegador y no se sincroniza entre dispositivos. La configuración inicial debe cotejarse contra los documentos vigentes de la unidad antes de emitir una Carta Porte.
