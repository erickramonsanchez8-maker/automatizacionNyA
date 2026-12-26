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

## NyA Tasks

`tasks.html` integra el tablero de pendientes del equipo con búsqueda, filtros, responsables, prioridades, fechas límite, subtareas, comentarios e historial. GitHub Pages sirve la interfaz, pero no guarda tareas ni autentica por sí sola; requiere el servicio privado de la oficina descrito en [`server/README.md`](./server/README.md). La base y sus respaldos viven en el disco local del host central, nunca en el repositorio ni en una carpeta SMB. La interfaz rechaza guardar una tarea si detecta que otra computadora cambió esa versión.

El código del módulo está incorporado; la conexión compartida queda pendiente de verificar el host, instalar el servicio y configurar HTTPS interno. No introduzcas datos reales de empleados hasta completar esa instalación.
