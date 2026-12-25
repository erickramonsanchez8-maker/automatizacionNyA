# Evaluación técnica de proyectos base para REAS

Fecha de revisión: 25 de diciembre de 2026

## Decisión preliminar

Evaluar **TencentCloud/Octop** como candidato principal para servir de runtime/orquestador de REAS. No reemplazar todavía el código propio ni fusionar este trabajo con `main`. La recomendación es de arquitectura, no una certificación de seguridad ni una prueba de instalación.

Repositorio: https://github.com/TencentCloud/Octop

## Hallazgos verificados en los repositorios

### 1. TencentCloud/Octop — candidato principal

- Descripción: asistente de IA self-hosted, multiusuario y multiagente.
- Licencia declarada: MIT.
- Stack documentado: Python 3.12+, FastAPI, React/TypeScript/Vite, SQLite por defecto y PostgreSQL opcional.
- Runtime basado en Octop Harness; gateway de canales y memoria como proyectos relacionados.
- Canales declarados: Web, Telegram, Discord, Slack, WhatsApp, WeChat, QQ, DingTalk, Feishu, WeCom, entre otros.
- Incluye expertos/agentes especializados, AgentTeams (marcado Beta), memoria portable, base de conocimiento/RAG, conectores OAuth/MCP, plugins, cron y API HTTP/SSE/WebSocket.
- El README declara clientes de escritorio Windows/macOS/Linux y escritorio remoto para Linux/Windows/macOS.
- El README marca el cliente móvil como beta cerrada; no debe asumirse que REAS tendrá una app móvil instalable de inmediato.
- El README incluye controles JWT, aprobación de herramientas, guardas para shell y redacción de PII.

Ventajas para REAS: cubre gran parte de la infraestructura que se estaba programando desde cero; MIT facilita adaptar y distribuir; soporte documentado para Windows y canales de mensajería.

Riesgos/pendientes: AgentTeams sigue en beta; el móvil está en beta cerrada; deben probarse la compatibilidad de canales, permisos, almacenamiento de credenciales y operación real en Windows. No se verificó el código fuente completo ni se realizó una auditoría de seguridad.

### 2. PersonalClaw/PersonalClaw — alternativa personalista

Repositorio: https://github.com/PersonalClaw/PersonalClaw

- Licencia declarada: MIT.
- Arquitectura local-first y agnóstica al proveedor.
- Memoria semántica, episódica y procedimental; aprendizaje de correcciones.
- Goal loops supervisados, skills, automatización, MCP, base de conocimiento y app platform con permisos.
- El README indica versión 0.4.7 y advierte explícitamente que es pre-1.0, con cambios incompatibles y necesidad de respaldos frecuentes.

Ventaja: encaja muy bien con el concepto de asistente personal con memoria, objetivos y permisos.

Riesgo: el propio proyecto advierte que aún no debe ser el único sistema de registro; no se confirmó cliente móvil/Windows equivalente al de Octop. No lo elegiría como base de producción por ahora.

### 3. openensemble/openensemble — alternativa de hogar/dispositivos

Repositorio: https://github.com/openensemble/openensemble

- Licencia declarada: AGPL-3.0.
- Asistente self-hosted con modelos locales y cloud, agentes especialistas, scheduler, panel, Home Assistant, nodos remotos, voz y ESP32.
- El README indica que la ruta principal de instalación está orientada a Linux Debian, Node.js 22.12+; macOS tiene soporte de desarrollo con funciones diferentes.
- Tiene integraciones útiles para domótica y dashboards.

Ventaja: atractivo para integrar controles de hogar y dispositivos.

Riesgos: menos adecuado como base inmediata para el entorno Windows de REAS; AGPL requiere análisis legal antes de modificarlo y ofrecer una versión como servicio de red.

### 4. Kulo — no verificado

Las búsquedas por nombre no permitieron identificar el repositorio de “Kulo — Personal Multi-Agent Hub” descrito en una comparación anterior. Se excluye de la evaluación hasta tener URL verificable. La descripción previa no debe tomarse como hecho.

## Matriz de ajuste a REAS

| Necesidad | Octop | PersonalClaw | OpenEnsemble |
|---|---|---|---|
| Varios modelos/agentes | Sí; AgentTeams Beta | Agentes y subagentes | Agentes especialistas |
| Memoria persistente | Sí | Sí, avanzada | Sí |
| Windows | Cliente y escritorio remoto documentados | Instalación local; validar experiencia Windows | Ruta principal Linux |
| Móvil | Cliente en beta cerrada | No confirmado en esta revisión | Dashboards web adaptables; no app nativa confirmada |
| WhatsApp | Canal declarado | No confirmado | No confirmado |
| MCP/conectores | OAuth + MCP | MCP bidireccional | MCP |
| Domótica | No es su foco principal | Mediante apps/herramientas | Home Assistant |
| Licencia | MIT | MIT | AGPL-3.0 |
| Madurez declarada | Versión 1.0.3 en README | Pre-1.0, v0.4.7 | Proyecto activo, sin versión estable identificada en esta revisión |

## Arquitectura recomendada para REAS

1. Mantener REAS como identidad, interfaz, producto y capa de políticas.
2. Evaluar Octop como runtime de agentes, conectores, canales, memoria operativa y automatización.
3. Mantener NyA como módulo de negocio propio e integrarlo mediante API/MCP con permisos limitados.
4. Mantener una memoria personal de REAS separada y portable, con exportación, borrado y controles explícitos.
5. Conservar un adaptador de modelos independiente para poder cambiar de proveedor.
6. Usar un gateway propio para celular y PC; no depender de que el cliente móvil beta de Octop esté disponible.
7. Exigir aprobación humana para SAT, facturación, pagos, mensajes salientes, borrado, comandos de sistema y acciones externas sensibles.
8. No permitir auto-modificación de código ni ejecución de artefactos generados por agentes sin revisión y pruebas.

## Plan de validación antes de integrar

- Clonar Octop en un entorno aislado de evaluación, sin credenciales reales.
- Revisar árbol del proyecto, dependencias, licencias de componentes, Docker/instalador y configuración de Windows.
- Ejecutar análisis estático y pruebas incluidas por el proyecto.
- Probar el arranque local y autenticación en Windows.
- Probar dos proveedores/modelos con límites de gasto bajos.
- Verificar aislamiento de agentes, memoria, aprobaciones y auditoría.
- Probar canal WhatsApp sólo en un entorno de prueba y sin enviar mensajes reales.
- Evaluar actualización, backup/restore, exportación de datos y recuperación ante fallos.
- Comparar el coste de adaptar Octop frente a conservar el runtime actual de REAS.

## Estado

- [x] Repositorios y README consultados en GitHub.
- [x] Licencias y plataformas declaradas comparadas.
- [x] Rama de evaluación creada.
- [ ] Clonado y revisión completa del código fuente.
- [ ] Instalación y pruebas runtime en Windows.
- [ ] Auditoría de seguridad y permisos.
- [ ] Decisión final de adopción.
- [ ] Integración con REAS y NyA.

**Conclusión:** Octop es el candidato más fuerte para evaluar primero, pero no debe adoptarse en producción hasta superar pruebas aisladas de Windows, seguridad, memoria, canales y recuperación.