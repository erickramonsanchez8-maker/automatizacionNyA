# Oficina colaborativa de agentes REAS

**Estado de esta fase:** motor de consulta colaborativa implementado en REAS; requiere proveedores/modelos configurados para operar con respuestas reales. Las pruebas automatizadas usan proveedores simulados.

## Objetivo

REAS debe comportarse como una oficina de especialistas, no como un agregador que pregunta lo mismo a varios modelos y concatena sus respuestas. Cada agente aporta desde un rol, comparte su trabajo en un tablero común, revisa a un colega y recibe una síntesis crítica del director.

## Flujo de una consulta

1. **Asignación:** REAS selecciona hasta seis proveedores configurados y asigna perspectivas complementarias: análisis, investigación crítica, técnica, riesgos, abogado del diablo e integración.
2. **Aportaciones:** todos reciben la tarea y producen una propuesta desde su rol. Esta ronda puede ejecutarse en paralelo.
3. **Tablero compartido:** las aportaciones exitosas se reúnen y se hacen visibles a los revisores.
4. **Revisión entre colegas:** cada aporte recibe una revisión independiente de otro agente. Se buscan contradicciones, supuestos débiles, omisiones y verificaciones pendientes.
5. **Aprendizaje dentro de la consulta:** cada agente recibe el tablero y las críticas que recibió, reconsidera su propio análisis y entrega una versión revisada. Así la información circula de vuelta a todos, no solo al director.\n6. **Dirección:** el primer proveedor configurado actúa como director y sintetiza aportaciones y críticas. Debe separar acuerdos, desacuerdos e incertidumbre.
7. **Memoria responsable:** el resultado de la consulta no se convierte automáticamente en verdad ni en memoria permanente. Las conclusiones que deban recordarse necesitan una etapa de validación y aprobación explícita.

## Qué significa “aprender de los otros”

En esta versión, los agentes aprenden **dentro de la consulta** porque reciben las aportaciones de los demás y pueden corregir, ampliar o cuestionar sus propuestas en la revisión cruzada. La sesión devuelve las contribuciones, revisiones y síntesis para que REAS pueda mostrarlas y auditarlas.

Esto no modifica los pesos del modelo ni garantiza que el proveedor recuerde la conversación en futuras sesiones. La transferencia persistente de conocimiento debe implementarse como una biblioteca de conocimiento revisada: cada entrada con contenido, fuente, autor, fecha, evidencia, confianza, estado (propuesta/validada/rechazada) y aprobación humana cuando corresponda. No se debe promover una afirmación solo por consenso.

## API

- `GET /api/office/status`: estado de la oficina, agentes configurados y última sesión.
- `POST /api/office/consult`: cuerpo JSON `{"task":"...","history":[],"debate":true}`; ejecuta el flujo y devuelve `contributions`, `reviews`, `finalAnswer`, rondas y errores.

Las rutas están protegidas por la autenticación existente de REAS. Las llamadas a modelos ocurren en el backend; las claves nunca se exponen al navegador.

## Límites y seguridad

- Máximo seis agentes por consulta.
- Una consulta a la vez por proceso REAS.
- Las respuestas de modelos se tratan como contenido no confiable.
- No se ejecutan herramientas, comandos, pagos, mensajes ni acciones externas por participar en la oficina.
- Un fallo parcial no invalida las contribuciones restantes, pero queda señalado en el resultado.
- La oficina no promete aprendizaje permanente ni autoentrenamiento.

## Pruebas

`node --test` incluye pruebas de rondas, revisión cruzada, síntesis, fallos parciales, validación de entrada y concurrencia. Los tests con mocks comprueban el flujo y no sustituyen una prueba con claves reales y varios proveedores activos.
