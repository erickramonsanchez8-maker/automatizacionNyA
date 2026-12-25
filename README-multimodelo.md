# REAS Multimodelo 0.1

Primera base funcional del orquestador multimodelo. Se mantiene separada de la aplicación NyA existente y no cambia sus procesos.

## Qué incluye
- Panel web adaptable a celular y computadora.
- Backend local Node.js 20+, sin dependencias externas.
- Adaptadores para OpenAI, Anthropic y Google Gemini.
- Adaptador OpenAI-compatible para Groq, Mistral, DeepSeek, Together, xAI u otro proveedor con Chat Completions compatible.
- Integración OpenRouter para acceder a un catálogo amplio de modelos con una sola API key.
- Explorador de catálogo de modelos, con modalidades y contexto.
- Consejo multimodelo: varios modelos revisan la misma solicitud en paralelo y un coordinador sintetiza coincidencias y discrepancias.
- Memoria local persistente solo mediante confirmación explícita.
- Consejo autónomo periódico: cada modelo describe sus habilidades y límites, y otro modelo revisa ese perfil. REAS registra las evaluaciones y las habilidades complementarias.
- Estado de proveedores configurados y modelos activos.
- No guarda automáticamente conversaciones ni claves en el navegador.
- El servidor escucha en 127.0.0.1 por defecto.

## Requisitos
Node.js 20 o superior. Las llamadas a proveedores generan costos según sus tarifas y límites. Configura solo proveedores cuyas cuentas y claves tengas.

## Inicio en Windows
1. Instala Node.js 20+.
2. Abre PowerShell en la carpeta del repositorio.
3. Ejecuta:
   ```powershell
   Copy-Item server/.env.example server/.env
   notepad server/.env
   ```
4. Añade al menos una clave API y el modelo correspondiente. Para activar el consejo multimodelo configura dos o más proveedores.
5. Ejecuta:
   ```powershell
   cd server
   npm start
   ```
6. Abre http://127.0.0.1:8787

## Proveedores y configuración
- OpenAI: OPENAI_API_KEY + OPENAI_MODEL.
- Anthropic: ANTHROPIC_API_KEY + ANTHROPIC_MODEL.
- Gemini: GEMINI_API_KEY + GEMINI_MODEL.
- Proveedor compatible: OPENAI_COMPAT_API_KEY, OPENAI_COMPAT_BASE_URL y OPENAI_COMPAT_MODEL.
- OpenRouter: OPENROUTER_API_KEY y OPENROUTER_MODELS (IDs separados por comas). Una sola clave permite conectar varios modelos de distintos proveedores; selecciona sus IDs desde el catálogo y verifica disponibilidad y precio.

REAS solo puede usar proveedores para los que se hayan configurado claves válidas. "Todos los modelos posibles" no es una lista finita: hay modelos, versiones y condiciones de acceso que cambian. La arquitectura admite un proveedor compatible adicional sin exponer secretos.

## Consejo autónomo y auto-mejora responsable

El consejo autónomo está desactivado por defecto. Para habilitar ciclos programados, establece `REAS_AUTONOMY_ENABLED=true` y configura `REAS_AUTONOMY_INTERVAL_MINUTES=60` (mínimo 60 minutos). El límite es de 8 ciclos por día y hasta 6 modelos por ciclo. Las revisiones cruzadas rotan entre modelos en ciclos sucesivos. También puedes ejecutar un ciclo manual desde la interfaz; cada ciclo puede generar cargos de API. Los perfiles y revisiones se guardan en `server/data/capabilities.json`.

Los modelos pueden conversar mediante autoevaluación y revisión cruzada, reconocer habilidades complementarias y registrar hipótesis de capacidad. No pueden conocer capacidades internas ocultas de otros modelos; sus afirmaciones se deben validar con pruebas. REAS no entrena pesos, no ejecuta código propuesto por modelos y no se modifica automáticamente.

## Memoria y auto-mejora responsable
La memoria no entrena ni modifica los modelos fundacionales. Guarda notas explícitamente confirmadas y las incorpora como contexto en solicitudes futuras. No aprende de forma autónoma de cada respuesta ni reescribe su propio código. Las mejoras de software deben probarse y aprobarse antes de desplegarse.

## Seguridad y limitaciones de esta fase
- No pongas claves API en HTML, JavaScript del navegador, repositorios ni capturas.
- No publiques `server/.env` ni `server/data/memory.json`.
- Por defecto el servidor solo escucha en localhost. No lo expongas directamente a Internet.
- Para acceso remoto/multidispositivo hará falta una fase posterior: autenticación de usuario, HTTPS, gestión segura de secretos, sincronización cifrada y despliegue privado.
- No controla todavía Windows, WhatsApp, la TV Vios ni Xbox.
- El consejo multimodelo aumenta latencia y consumo; limita modelos con REAS_MAX_MODELS.
- La memoria actual es local a la computadora donde corre el servidor.

## Integración opcional con Octop

Se añadió una primera integración backend de solo lectura:
- Estado de conectividad: `GET /api/octop/status`.
- Listado de agentes: `GET /api/octop/agents`.
- Estado de agente: `GET /api/octop/agents/{id}/status`.
- Sesiones e historial de chat en modo lectura.
- Panel Runtime Octop en la interfaz web para consultar agentes, sesiones e historial.
- El token Octop se conserva en `server/.env`; nunca se envía al navegador.
- No crea agentes, no envía mensajes y no ejecuta herramientas.

Configura `OCTOP_BASE_URL` y `OCTOP_ACCESS_TOKEN` en `server/.env`. Consulta el contrato y los límites en `docs/REAS_OCTOP_INTEGRATION_CONTRACT.md`.

Pruebas locales:
```powershell
cd server
npm test
node --check server.mjs
node --check autonomy.mjs
node --check octop.mjs
```

La conversación con Octop por WebSocket y la instalación/validación en Windows siguen pendientes. No se debe considerar esta fase como una integración de chat terminada.
