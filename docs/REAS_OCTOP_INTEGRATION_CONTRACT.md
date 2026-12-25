# Contrato de integración REAS ↔ Octop (fase 1)

**Estado:** adaptador HTTP de solo lectura implementado, con panel web de consulta; integración de conversación aún no implementada.

## Arquitectura

- REAS conserva identidad, interfaz, memoria propia, coordinación multimodelo y políticas.
- Octop se trata como runtime externo opcional para agentes y capacidades que REAS no debe reimplementar prematuramente.
- NyA permanece como módulo contable independiente. Esta integración no modifica procesos SAT, facturación, Carta Porte ni archivos de clientes.
- El adaptador vive en `server/octop.mjs` y se invoca desde el backend Node de REAS. El navegador nunca recibe el token Octop.

## API de Octop verificada

La documentación oficial actual define:
- `GET /api/health`: comprobación pública de disponibilidad.
- `POST /api/auth/login`: autenticación que devuelve un access token JWT.
- `GET /api/agents`: listado de agentes autenticados.
- `GET /api/agents/{id}/status`: estado de un agente.
- Conversación principal: WebSocket `/api/agents/{id}/chat/ws?token=<jwt>`, con frames `user_turn`, `done` y `error`.

Fuente técnica: https://github.com/TencentCloud/Octop/blob/main/docs/api.md

## Endpoints añadidos en REAS

| REAS | Método | Uso |
|---|---|---|
| `/api/octop/status` | GET | Estado de configuración y disponibilidad |
| `/api/octop/agents` | GET | Lista normalizada de agentes |
| `/api/octop/agents/{id}/status` | GET | Estado de un agente |
| `/api/octop/agents/{id}/sessions` | GET | Sesiones del agente |
| `/api/octop/agents/{id}/sessions/{thread}/history` | GET | Historial de la sesión |

Todas las rutas REAS permanecen bajo la autenticación existente de REAS. El acceso a agentes, sesiones e historial requiere un token Octop válido. El panel Runtime Octop de `reas-multimodelo.html` permite comprobar conexión, cargar agentes, abrir sesiones y consultar el historial; no modifica datos.

## Configuración local

Añadir en `server/.env` (no subirlo a Git):
```dotenv
OCTOP_BASE_URL=http://127.0.0.1:8088
OCTOP_ACCESS_TOKEN=
OCTOP_TIMEOUT_MS=8000
```

El token se obtiene autenticándose localmente en Octop. No se debe copiar a HTML, frontend, repositorio, capturas ni mensajes. No se implementa aquí login por contraseña desde REAS para evitar duplicar credenciales y ampliar superficie de ataque.

## Seguridad y límites

- El adaptador es de solo lectura: no crea, elimina, inicia ni modifica agentes.
- No envía mensajes ni ejecuta herramientas.
- Las sesiones y el historial se consultan en modo lectura; no se archivan ni modifican.
- La URL debe ser HTTP(S) y no puede incluir credenciales, query ni fragmento.
- El token se añade exclusivamente en llamadas backend autenticadas.
- El adaptador conserva la renovación deslizante que Octop devuelve en `X-Octop-Access-Token`.
- HTTP solo se permite para loopback (`localhost`, `127.0.0.1`, `::1`); para otros hosts se exige HTTPS.
- El endpoint de salud es público según la API documentada; la lista y estado de agentes requieren JWT.
- Los errores remotos no incluyen cuerpos de respuesta, para evitar filtrar datos sensibles.
- Se limita el tiempo de espera y se valida el identificador antes de formar la ruta.
- Mantener Octop accesible solo desde localhost o una red privada confiable. No exponer el puerto 8088 directamente a Internet.

## Siguiente fase técnica

1. Ejecutar pruebas unitarias y revisar CI, incluida la validación sintáctica del JavaScript del panel web.
2. Validar en una instalación aislada de Octop en Windows.
3. Añadir transporte WebSocket para chat, reconexión y cancelación, sin saltarse HITL (human-in-the-loop).
4. Definir un esquema de permisos por herramienta y aprobación explícita antes de acciones.
5. Añadir pruebas de integración con datos ficticios y sin claves reales.

## Criterios de aceptación pendientes

- [ ] Octop responde a `/api/health` desde la misma máquina.
- [ ] REAS lista agentes con JWT válido.
- [ ] REAS rechaza token ausente o inválido sin filtrar credenciales.
- [ ] Chat WebSocket funciona y conserva eventos de aprobación.
- [ ] La integración no cambia el comportamiento de NyA ni publica datos contables.
- [ ] Pruebas en Windows completadas.
