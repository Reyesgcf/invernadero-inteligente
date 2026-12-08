# Invernadero Inteligente

Sistema de información web para **visualizar un panel de control con sensores y actuadores emulados**.
Proyecto final de *Sistemas de Información Web* (Ingeniería en Comunicaciones y Electrónica).

| Requisito del instructivo | Cómo se cumple |
|---|---|
| Marco de trabajo | **Express 5** (Node.js) + vistas **EJS** + **Tailwind CSS v4** |
| Panel con sensores emulados | Temperatura, humedad relativa, iluminancia, humedad del suelo, voltaje y corriente |
| Panel con actuadores emulados | Bomba de riego (relevador), ventilador (motor PWM), lámpara LED (PWM) y alarma |
| Simulación en el **servidor**, no en el navegador | `app/services/simuladorInvernadero.js` (el navegador solo consulta y muestra) |
| Interacción con actuadores | Interruptores, control deslizante de nivel, modo manual/automático y restablecer fallas |
| Tiempo semirreal por **poleo (polling)** | El panel consulta `GET /api/estado` cada 2 s |
| Base de datos relacional | **MySQL / MariaDB**: sensores, lecturas, actuadores, comandos y eventos |
| Estados OK / alerta / fuera de rango | Clasificación según la hoja de datos de cada sensor, con colores e indicadores tipo *gauge* |
| MVC estricto | `app/models`, `app/views`, `app/controllers` (+ `routes` y `services`) |
| Documentación del código | Comentarios en todos los módulos y este README |
| Control de versiones | Git (ver sección "Git") |
| Servidor en Raspberry Pi 4 | `deploy/raspberry/`: instalación automática y arranque con systemd (sección 4) |
| Etapa 2: Mockoon + Postman/Insomnia | `mockoon/invernadero-mockoon.json` y `postman/Invernadero.postman_collection.json` |

---

## 1. Requisitos

- [Node.js 20.12 o superior](https://nodejs.org) (probado con 26 LTS)
- [XAMPP](https://www.apachefriends.org) (MySQL/MariaDB) o MySQL 8
- [Git](https://git-scm.com)
- [Mockoon](https://mockoon.com) y [Postman](https://www.postman.com) (Etapa 2)

## 2. Instalación

```bash
npm install
```

1. Abre el **XAMPP Control Panel** y pulsa **Start** en **MySQL**.
2. Revisa el archivo `.env` (por defecto: usuario `root` sin contraseña, base `invernadero`).
3. Crea la base de datos con sus tablas y datos iniciales:

```bash
npm run db:init
```

> También puedes importar `database/schema.sql` desde phpMyAdmin.

## 3. Ejecución

```bash
npm start
```

Abre <http://localhost:3000>.

Para desarrollo (recarga automática del servidor y de los estilos), usa dos terminales:

```bash
npm run watch:css
```

```bash
npm run dev
```

## 4. Servidor en Raspberry Pi 4

El servidor (Node.js + Express + MariaDB) se ejecuta en una **Raspberry Pi 4** y arranca solo al encenderla. El panel se abre desde cualquier computadora o teléfono de la misma red.

**Requisitos:** Raspberry Pi 4 (2 GB de RAM o más), microSD de 16 GB o más, **Raspberry Pi OS Lite de 64 bits** y conexión a la misma red (Wi-Fi o cable) que la computadora.

### 4.0 Opción automática (recomendada): microSD lista en un paso

En Windows, con la microSD en el lector, da doble clic en `deploy\raspberry\PREPARAR_SD.cmd` o ejecuta:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\raspberry\preparar_sd.ps1
```

El script descarga la versión vigente de Raspberry Pi OS Lite (64-bit) y verifica su SHA-256. Pide las contraseñas (la de la Raspberry Pi y la del Wi-Fi) y confirma el disco antes de borrarlo. Después graba y verifica la microSD y deja la configuración de **cloud-init** (`user-data` y `network-config`) con el equipo `raspberrypi`, el usuario `pi`, SSH, I2C, la zona horaria `America/Mexico_City` y el Wi-Fi. En el **primer arranque** la Raspberry Pi instala el proyecto sola (`deploy/raspberry/sd/primer-arranque.sh` → `instalar.sh`), sin SSH; también puede levantar Mockoon CLI en el puerto 3001. Unos 10 a 20 minutos después abre <http://raspberrypi.local:3000>.

Guía con imágenes: `docs/Guia_Raspberry_Pi4.pdf`. Diagrama de conexiones del hardware: `docs/conexiones_raspberry_pi4.png` (o `.svg`).

Las secciones 4.1 a 4.3 describen el método manual.

### 4.1 Preparar la microSD

1. En la computadora, instala [Raspberry Pi Imager](https://www.raspberrypi.com/software/).
2. Elige **Raspberry Pi 4** → **Raspberry Pi OS Lite (64-bit)** → tu microSD.
3. En **Editar ajustes**: nombre del equipo `raspberrypi`, usuario y contraseña, red Wi-Fi y, en la pestaña **Servicios**, **activar SSH**.
4. Graba la tarjeta, colócala en la Raspberry Pi y enciéndela (tarda unos 2 minutos la primera vez).

### 4.2 Copiar el proyecto (desde Windows)

```bash
powershell -ExecutionPolicy Bypass -File deploy\raspberry\empaquetar.ps1
```

Esto crea `invernadero.tar.gz` en el Escritorio (sin `node_modules` ni `.env`). Cópialo a la Raspberry Pi (cambia `pi` por tu usuario):

```bash
scp "$env:USERPROFILE\Desktop\invernadero.tar.gz" pi@raspberrypi.local:~
```

> Cuando el proyecto esté en GitHub también puedes usar `git clone` en la Raspberry Pi.

### 4.3 Instalar y arrancar (en la Raspberry Pi)

Conéctate por SSH:

```bash
ssh pi@raspberrypi.local
```

Y ejecuta:

```bash
mkdir -p ~/invernadero && tar -xzf ~/invernadero.tar.gz -C ~/invernadero && cd ~/invernadero && bash deploy/raspberry/instalar.sh
```

El script `deploy/raspberry/instalar.sh` instala Node.js 24 LTS y MariaDB, crea el usuario de base de datos `invernadero` con una contraseña aleatoria (la guarda en `.env`), instala las dependencias, crea las tablas, compila Tailwind y registra el servicio **systemd** `invernadero`. Al terminar muestra la dirección del panel, por ejemplo `http://192.168.1.80:3000` o `http://raspberrypi.local:3000`.

### 4.4 Administrar el servicio

| Acción | Comando |
|---|---|
| Ver el estado | `sudo systemctl status invernadero` |
| Ver los mensajes en vivo | `journalctl -u invernadero -f` |
| Reiniciar / detener | `sudo systemctl restart invernadero` · `sudo systemctl stop invernadero` |
| Reiniciar los datos (antes de la demo) | `cd ~/invernadero && npm run db:init && sudo systemctl restart invernadero` |
| Apagar la Raspberry Pi con seguridad | `sudo poweroff` |

Para actualizar el código: vuelve a empaquetar y copiar, extrae encima de `~/invernadero` y ejecuta otra vez `bash deploy/raspberry/instalar.sh` (conserva los datos).

## 5. Etapa 2: panel con servidor emulado en Mockoon

1. Abre Mockoon → **File → Open environment** → `mockoon/invernadero-mockoon.json` → pulsa ▶ (puerto **3001**).
2. En `.env` escribe `API_BASE_URL=http://localhost:3001`.
3. Ejecuta `npm start` (en este modo **no se necesita MySQL**). El encabezado muestra la etiqueta *Mockoon*.
4. Para volver a la lógica real (Etapa 3), deja `API_BASE_URL=` vacío.

Pruebas de la salida JSON:

- **Postman:** *Import* → `postman/Invernadero.postman_collection.json`. Cambia la variable `baseUrl` a 3000 o 3001.
- **curl** (PowerShell: usa `curl.exe`):

```bash
curl.exe http://localhost:3000/api/estado
```

```bash
curl.exe -X POST http://localhost:3000/api/actuadores/LED/comando -H "Content-Type: application/json" -d "{\"accion\":\"MODO\",\"valor\":\"MANUAL\"}"
```

```bash
curl.exe -X POST http://localhost:3000/api/actuadores/LED/comando -H "Content-Type: application/json" -d "{\"accion\":\"ENCENDER\"}"
```

## 6. Pruebas automatizadas

Con el servidor en ejecución (`npm start` en otra terminal):

```bash
npm test
```

Ejecuta 18 pruebas: 5 unitarias de la capa Modelo y 13 de integración de la API (comandos, validaciones 400/404/409, sobrecarga, desconexión, eventos). Las pruebas cambian el estado de algunos actuadores; para regresar a los datos de fábrica usa `npm run db:init`.

## 7. Documentos del proyecto (`docs/`)

| Archivo | Etapa |
|---|---|
| `Etapa1_Planeacion_y_Diseno.docx / .pdf` | 1: planeación, análisis, diagramas y wireframes |
| `Etapa2_Panel_Web.docx / .pdf` | 2: manual de usuario, pruebas JSON, lecciones aprendidas, anexo y guion del video |
| `Etapa3_Informe_Final.docx / .pdf` | 3: informe final (máx. 5 cuartillas) |
| `evidencias/` | Capturas de pantalla del sistema funcionando |

## 8. API REST

Todas las respuestas tienen el formato `{ "ok": true, "datos": ... }` o `{ "ok": false, "error": "..." }`.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/estado` | Estado completo: sensores, actuadores, resumen y eventos recientes |
| GET | `/api/salud` | Comprobación del servidor |
| GET | `/api/sensores` | Sensores con su última lectura |
| GET | `/api/sensores/:clave` | Un sensor (`TEMP`, `HUM`, `LUZ`, `SUELO`, `VOLT`, `CORR`) |
| GET | `/api/sensores/:clave/lecturas?limite=60&minutos=60` | Histórico y estadísticas |
| GET | `/api/actuadores` | Actuadores (`BOMBA`, `VENT`, `LED`, `ALARMA`) |
| GET | `/api/actuadores/:clave` | Un actuador y sus últimos comandos |
| POST | `/api/actuadores/:clave/comando` | `{ "accion": "ENCENDER" \| "APAGAR" \| "ALTERNAR" \| "NIVEL" \| "MODO" \| "RESET", "valor": ... }` |
| PUT | `/api/actuadores/:clave` | `{ "estado": "ENCENDIDO" \| "APAGADO", "nivel": 0-100, "modo": "MANUAL" \| "AUTOMATICO" }` |
| GET | `/api/eventos?limite=50&pendientes=1` | Eventos |
| PATCH | `/api/eventos/:id/atender` | Marcar un evento como atendido |
| PATCH | `/api/eventos/atender-todos` | Marcar todos como atendidos |
| POST | `/api/simulacion/falla` | `{ "tipo": "SOBRECARGA" \| "DESCONEXION" \| "FALLA" \| "CAIDA_TENSION" }` |

Reglas de los comandos:
- Un actuador en modo **AUTOMATICO** solo acepta `MODO` (responde 409 a los demás).
- Un actuador en **FALLA** debe recibir `RESET` antes de operarse.
- `NIVEL` solo aplica a actuadores regulables (ventilador y LED).

## 9. Modelo de simulación (servidor)

- **Día simulado:** 24 h en `SIM_CICLO_DIA_MIN` minutos (10 por defecto); el sol sigue una curva senoidal entre 06:00 y 18:00.
- **Dinámica de primer orden:** cada magnitud tiende a un valor objetivo, con ruido gaussiano proporcional al sensor.
- **Acoplamiento actuador → sensor:** la bomba sube la humedad del suelo; el ventilador baja la temperatura y la humedad del aire; el LED aumenta la iluminancia; la corriente total produce una caída de voltaje en la fuente.
- **Control automático con histéresis:** riego (< 38 % → encender, > 62 % → apagar), ventilación proporcional (> 27 °C), LED de 06:00 a 20:00 con poca luz natural, y alarma ante condiciones críticas.
- **Protección por sobrecarga:** si la corriente supera 3 A, el actuador responsable pasa a **FALLA** y se registra un evento.
- **Eventos:** se registran solo los cambios de estado sostenidos (2 ciclos), para no saturar la bitácora con ruido.

## 10. Estructura del proyecto

```
├── server.js                 Punto de entrada
├── app/
│   ├── app.js                Configuración de Express
│   ├── config/               Variables de entorno y conexión a MySQL
│   ├── models/               MODELO: Sensor, Lectura, Actuador, Evento
│   ├── services/             MODELO (lógica): simulador del invernadero
│   ├── controllers/          CONTROLADOR: vistas, sistema, sensores, actuadores, eventos
│   ├── routes/               Rutas web y API REST
│   ├── utils/                Utilidades (errores HTTP, números)
│   └── views/                VISTA: plantillas EJS + Tailwind
├── public/
│   ├── css/input.css         Fuente de Tailwind (genera styles.css)
│   └── js/                   ECMAScript del navegador (poleo, gráficas, controles)
├── database/                 schema.sql e init.js
├── deploy/raspberry/         Instalación y servicio systemd para la Raspberry Pi 4
├── mockoon/                  Entorno de Mockoon (Etapa 2)
└── postman/                  Colección de pruebas de la API
```

## 11. Git

```bash
git init
```

```bash
git add .
```

```bash
git commit -m "Versión inicial del sistema Invernadero Inteligente"
```

> `.env`, `node_modules/` y `public/css/styles.css` se excluyen con `.gitignore`.
