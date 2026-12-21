# IPUC Vista Hermosa · Cronograma y Asistencia

Sitio web de la iglesia con dos secciones:

- **Cronograma** (`index.html`): cualquier persona puede ver el plan anual de actividades (vista por mes, agenda y año), buscar, filtrar, agregar una actividad a su Google Calendar y compartirla por WhatsApp.
- **Asistencia** (`asistencia.html`): panel privado para registrar la asistencia de cada culto (caballeros, damas, adolescentes, niños y visitas) y analizar el flujo de personas: promedio por culto, día de la semana con más asistencia, composición de la congregación, tendencia mensual, promedio por tipo de culto y tabla exportable a Excel (CSV).

## Niveles de acceso

| Contraseña | Qué desbloquea |
|---|---|
| Administración general | Editar el cronograma **y** el panel de asistencia |
| Asistencia | Solo el panel de asistencia |

Las contraseñas no están escritas en el código: solo se guardan huellas cifradas (PBKDF2‑SHA256). La sesión dura mientras la pestaña del navegador esté abierta; el botón **Salir** la cierra.

## Datos

Firebase Realtime Database, con actualización en tiempo real:

- `activities/` → actividades del cronograma
- `attendance/` → registros de asistencia (`date`, `service`, `caballeros`, `damas`, `adolescentes`, `ninos`, `visitas`, `total`, `notes`)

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
