# Partituras

Web app (PWA) que lee partituras de piano desde un PDF o una foto, las muestra y las toca.

Estado y próximas tareas: [`TAREAS.md`](TAREAS.md). Reglas y forma de trabajo: [`CLAUDE.md`](CLAUDE.md).

## Requisitos

- Node.js 20.19 o más nuevo (o 22.12+)
- Python 3.12

## Primera vez

En PowerShell, desde la carpeta del proyecto:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
cd ..\frontend
npm install
```

## Levantar la app

Hacen falta dos terminales.

Terminal 1, el servidor de lectura:

```powershell
cd backend
.\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

Si cambia el código del backend, cortalo con Ctrl+C y volvé a levantarlo: en esta compu `--reload` no siempre toma los cambios.

Terminal 2, la app web:

```powershell
cd frontend
npm run dev
```

Abrí http://localhost:5173. Si dice "Servidor de lectura conectado", está todo bien.

## Pruebas

Ver [`docs/pruebas.md`](docs/pruebas.md).

## Probar desde el celular

Con el celular en la misma red WiFi que la compu, levantá la app web con `npm run dev -- --host` y abrí en el celular `http://<IP de la compu>:5173` (la IP sale en la consola de Vite). Si Windows pregunta por el firewall, permitilo en redes privadas.

## Probar MIDI y micrófono desde el celular

El teclado MIDI y el micrófono solo andan en una página segura (https). `npm run dev -- --host` es http, así que para eso usá esta otra forma:

1. Levantá el backend como siempre (Terminal 1).
2. En la Terminal 2:

   ```powershell
   cd frontend
   npm run dev:https
   ```

3. Fijate la IP de la compu: en la consola de Vite, la línea `Network` (por ejemplo `https://192.168.100.6:5173/`). Si no aparece, escribí `ipconfig` en PowerShell y buscá "Dirección IPv4" de tu WiFi o Ethernet.
4. En el celular (en la misma WiFi), abrí `https://<IP de la compu>:5173`. Ojo: es **https**, no http.
5. El celular va a avisar que la conexión no es privada. Es normal: el certificado lo hace la compu sola y no lo firma nadie conocido. Para seguir:
   - **Android (Chrome):** "Configuración avanzada" → "Continuar a … (no seguro)".
   - **iPhone (Safari):** "Mostrar detalles" → "visitar este sitio web" → confirmá.
6. Si Windows pregunta por el firewall, permitilo en redes privadas.

Para el teclado MIDI en el celular hace falta Android con Chrome y un adaptador USB-MIDI con cable OTG. **El iPhone no tiene MIDI en el navegador**: ahí usá el micrófono.

`npm run dev` sigue igual que siempre (http, solo en la compu). No corras los dos a la vez: si el puerto 5173 está ocupado, Vite usa el siguiente (5174) y lo muestra en la consola. El certificado se arma solo la primera vez y se guarda en `frontend/node_modules/.vite/basic-ssl/` (no se sube a git; dura 30 días y después se renueva solo, así que el celular puede volver a avisar).
