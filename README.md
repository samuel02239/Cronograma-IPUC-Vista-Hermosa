# IPUC Vista Hermosa · Cronograma y Asistencia

Sitio web de la iglesia con dos secciones:

- **Cronograma** (`index.html`): cualquier persona puede ver el plan anual de actividades (vista por mes, agenda y año), buscar, filtrar, agregar una actividad a su Google Calendar y compartirla por WhatsApp.
- **Asistencia** (`asistencia.html`): panel privado con dos apartados:
  - **Análisis**: registrar la asistencia de cada culto (día, concepto y cantidad por población) y analizar el flujo de personas: promedio por culto, día de la semana con más asistencia, composición de la congregación, tendencia mensual, promedio por concepto y tabla exportable a Excel (CSV).
  - **Configuración**: crear y borrar las **poblaciones** que se cuentan (con casillas para elegir cuáles aparecen al registrar; máximo 8) y los **conceptos de culto** (Culto de oración, Damas Dorcas, Escuela dominical, etc.). Se debe guardar antes del primer registro.

## Niveles de acceso

| Contraseña | Qué desbloquea |
|---|---|
| Administración general | Editar el cronograma, el panel de asistencia **y confirmar cambios de configuración** |
| Asistencia | Registrar y analizar asistencia (los cambios de configuración piden la contraseña general) |

Las contraseñas no están escritas en el código: solo se guardan huellas cifradas (PBKDF2‑SHA256). La sesión dura mientras la pestaña del navegador esté abierta; el botón **Salir** la cierra.

## Datos

Firebase Realtime Database, con actualización en tiempo real:

- `activities/` → actividades del cronograma
- `attendanceConfig/` → poblaciones (`groups`) y conceptos de culto (`concepts`)
- `attendance/` → registros de asistencia (`date`, `service`, `conceptId`, `counts` por población, `total`, `notes`)

## Archivos

| Archivo | Contenido |
|---|---|
| `index.html` | Página del cronograma |
| `asistencia.html` | Página del panel de asistencia |
| `assets/css/base.css` | Diseño compartido |
| `assets/css/asistencia.css` | Diseño del panel de asistencia |
| `assets/js/core.js` | Conexión a Firebase, acceso por roles, ventanas, avisos y tema |
| `assets/js/cronograma.js` | Lógica del cronograma |
| `assets/js/asistencia.js` | Registro y análisis de asistencia (gráficas con Chart.js) |
| `assets/logo.png` | Logo de la Iglesia Pentecostal Unida de Colombia |

## Publicación

El sitio se publica con GitHub Pages desde la rama `main`. Cualquier cambio que se suba a `main` queda en línea en uno o dos minutos.
