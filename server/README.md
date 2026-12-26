# Servicio central de NyA Tasks

NyA Pages sirve la interfaz. Este servicio FastAPI mantiene una única base SQLite en el disco local de **un servidor central**. Las computadoras cliente nunca abren el archivo de base de datos; consultan este servicio por HTTPS en la red de la oficina. No pongas la base en `\\IMPRESORA\...` ni la publiques en GitHub.

## Estado de despliegue

El código está preparado, pero el servicio todavía no se instaló ni se inició en IMPRESORA. Antes de hacerlo hay que confirmar con el administrador que ese equipo admite un servicio Python permanente, definir un nombre interno y configurar un certificado TLS confiable para los equipos de la oficina. El puerto 80 de IIS observado durante la inspección no confirma por sí solo permisos ni capacidad para alojar este servicio.

## Requisitos del host

- Windows 11 o Windows Server encendido durante el horario de uso.
- Python 3.11 o posterior, con acceso de escritura solo para la cuenta del servicio en `C:\ProgramData\NyA\Tasks`.
- Dirección IP estable o nombre DNS interno.
- Terminación TLS con certificado confiable en la red interna. GitHub Pages es HTTPS y el navegador bloqueará una API HTTP en la red.
- Firewall limitado a la subred de la oficina. No abrir el servicio en el router ni publicarlo en Internet.

## Instalación controlada

Desde esta carpeta, en PowerShell elevado por la persona administradora del host:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:NYA_TASKS_CORS_ORIGINS = 'https://erickramonsanchez8-maker.github.io'
$env:NYA_TASKS_DATA_DIR = 'C:\ProgramData\NyA\Tasks'
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8765
```

El ejemplo escucha únicamente en el host local. IIS u otro proxy interno debe reenviar `/api/` y `/health` a `127.0.0.1:8765` y presentar el certificado HTTPS; no se incluye configuración de proxy porque depende de la instalación real de IMPRESORA. Para prestar servicio sin iniciar sesión, la organización tendrá que crear un servicio de Windows con esa cuenta y conservar sus permisos mínimos. No configures dos procesos Uvicorn contra la misma base.

Comprueba `https://nya-tasks.interna/health` desde otra computadora de la oficina. En `tasks.html`, escribe esa URL HTTPS. La primera persona que abra NyA Tasks crea la cuenta administradora; después el administrador da de alta las cuentas del equipo. No compartas contraseñas por el repositorio.

## Datos y respaldo

El archivo `nya-tasks.sqlite3` reside en el disco del servidor, no en la carpeta compartida ni en cada navegador. SQLite serializa las escrituras de la API y la aplicación rechaza guardar una edición basada en una versión vieja de la tarea. Se genera una copia consistente al arrancar y cada 24 horas en `backups`. Los respaldos también requieren una política de copia externa del servidor, custodia y prueba de restauración por parte de la oficina.

El frontend guarda la URL de la API en `localStorage` y el token de sesión en `sessionStorage`; no guarda tareas localmente. CORS permite el origen de GitHub Pages configurado arriba. CORS no es una barrera de red: el firewall y TLS interno son necesarios.
