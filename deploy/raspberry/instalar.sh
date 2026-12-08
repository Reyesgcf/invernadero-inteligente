#!/usr/bin/env bash
# =====================================================================
#  Invernadero Inteligente - instalación en Raspberry Pi 4
# ---------------------------------------------------------------------
#  Uso (desde la carpeta del proyecto, con el usuario normal, NO root):
#      bash deploy/raspberry/instalar.sh
#
#  Qué hace:
#    1. Instala Node.js 24 LTS (NodeSource) y MariaDB.
#    2. Crea el usuario "invernadero" de MariaDB con una contraseña
#       aleatoria y la escribe en el archivo .env.
#    3. Instala las dependencias (npm ci), crea la base de datos la
#       primera vez y compila Tailwind.
#    4. Registra el servicio systemd "invernadero" para que el servidor
#       arranque solo cada vez que se enciende la Raspberry Pi.
#
#  Se puede ejecutar de nuevo sin perder datos: la base de datos solo
#  se inicializa si todavía no tiene tablas.
# =====================================================================
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
USUARIO="$(id -un)"
DB_NOMBRE="invernadero"
DB_USUARIO="invernadero"

paso() { printf '\n\033[1;32m==> %s\033[0m\n' "$1"; }
aviso() { printf '\033[1;33m[aviso] %s\033[0m\n' "$1"; }

if [ "$(id -u)" -eq 0 ]; then
  echo "Ejecuta el script con tu usuario normal (sin sudo); él pedirá la contraseña cuando la necesite."
  exit 1
fi

cd "$DIR"
[ -f package.json ] || { echo "No encuentro package.json en $DIR"; exit 1; }

if [ "$(uname -m)" != "aarch64" ]; then
  aviso "Se recomienda Raspberry Pi OS de 64 bits (aarch64). Este sistema es $(uname -m)."
fi

# ---------------------------------------------------------------- 1
paso "1/6 Paquetes del sistema (MariaDB, curl, openssl)"
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg openssl mariadb-server

paso "2/6 Node.js"
VERSION_NODE=0
if command -v node >/dev/null 2>&1; then
  VERSION_NODE="$(node -p 'process.versions.node.split(".")[0]')"
fi
if [ "$VERSION_NODE" -lt 20 ]; then
  echo "Instalando Node.js 24 LTS desde NodeSource..."
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node.js $(node -v) · npm $(npm -v)"

# ---------------------------------------------------------------- 2
paso "3/6 Base de datos MariaDB"
sudo systemctl enable --now mariadb

DB_PASSWORD="$(openssl rand -hex 16)"
sudo mariadb <<SQL
CREATE USER IF NOT EXISTS '${DB_USUARIO}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER '${DB_USUARIO}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${DB_NOMBRE}\`.* TO '${DB_USUARIO}'@'localhost';
FLUSH PRIVILEGES;
SQL

[ -f .env ] || cp .env.example .env
# Quita los retornos de carro si el archivo viene de Windows
sed -i 's/\r$//' .env
sed -i \
  -e "s/^DB_HOST=.*/DB_HOST=localhost/" \
  -e "s/^DB_USER=.*/DB_USER=${DB_USUARIO}/" \
  -e "s/^DB_PASSWORD=.*/DB_PASSWORD=${DB_PASSWORD}/" \
  -e "s/^DB_NAME=.*/DB_NAME=${DB_NOMBRE}/" \
  .env
chmod 600 .env
echo "Usuario de MariaDB \"${DB_USUARIO}\" listo; la contraseña quedó en .env"

# ---------------------------------------------------------------- 3
paso "4/6 Dependencias de Node (npm ci)"
npm ci

TABLAS="$(sudo mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NOMBRE}'")"
if [ "$TABLAS" -eq 0 ]; then
  echo "Creando tablas y datos iniciales..."
  npm run db:init
else
  echo "La base \"${DB_NOMBRE}\" ya tiene ${TABLAS} tablas; se conservan los datos."
fi

paso "5/6 Estilos (Tailwind CSS)"
npm run build:css

# ---------------------------------------------------------------- 4
paso "6/6 Servicio de arranque automático (systemd)"
NODE_BIN="$(command -v node)"
sed \
  -e "s|__USUARIO__|${USUARIO}|g" \
  -e "s|__DIR__|${DIR}|g" \
  -e "s|__NODE__|${NODE_BIN}|g" \
  deploy/raspberry/invernadero.service | sudo tee /etc/systemd/system/invernadero.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable invernadero
sudo systemctl restart invernadero

sleep 4
if systemctl is-active --quiet invernadero; then
  IP="$(hostname -I | awk '{print $1}')"
  printf '\n\033[1;32m✔ Invernadero Inteligente está corriendo en la Raspberry Pi.\033[0m\n'
  echo "  Abre en un navegador de la misma red:  http://${IP}:3000"
  echo "  o bien:                                http://$(hostname).local:3000"
  echo "  Arrancará solo cada vez que enciendas la Raspberry Pi."
else
  echo "✖ El servicio no arrancó. Revisa el registro con:  journalctl -u invernadero -n 50"
  exit 1
fi
