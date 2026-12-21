# IPUC Vista Hermosa · Cronograma de Actividades

Página web con el plan anual de actividades de la iglesia.

- **Cualquier persona** puede ver el cronograma (vista por mes, agenda y año), buscar, filtrar por tipo o responsable, agregar una actividad a su Google Calendar y compartirla por WhatsApp.
- **Solo quien tiene la contraseña** puede crear, editar, duplicar o eliminar actividades (botón **Administrar**). La contraseña no está escrita en el código: solo se guarda una huella cifrada (PBKDF2‑SHA256).
- Los datos se guardan en Firebase Realtime Database (`activities`) y se actualizan en tiempo real para todos.

## Archivos

| Archivo | Contenido |
|---|---|
| `index.html` | Toda la aplicación (diseño, lógica y conexión a Firebase) |
| `assets/logo.png` | Logo de la Iglesia Pentecostal Unida de Colombia |

## Publicación

El sitio se publica con GitHub Pages desde la rama `main`. Cualquier cambio que se suba a `main` queda en línea en uno o dos minutos.
