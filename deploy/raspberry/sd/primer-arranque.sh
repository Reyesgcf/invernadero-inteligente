#!/usr/bin/env bash
# =====================================================================
#  Invernadero Inteligente - instalación automática en el PRIMER ARRANQUE
# ---------------------------------------------------------------------
#  preparar_sd.ps1 copia este archivo a la partición de arranque de la
#  microSD (/boot/firmware/invernadero/). cloud-init (user-data, runcmd)
#  registra el servicio "invernadero-primer-arranque", que ejecuta este
#  script como root cuando ya hay red:
#
#    1. Espera a que haya Internet y la hora esté sincronizada (la Pi 4
#       no tiene reloj de tiempo real y apt rechaza firmas "del futuro").
#    2. Extrae invernadero.tar.gz en /home/<usuario>/invernadero.
#    3. Ejecuta deploy/raspberry/instalar.sh con el usuario normal
#       (Node.js 24, MariaDB, npm ci, db:init, Tailwind y servicio
#       systemd "invernadero").
#    4. (Opcional) Instala @mockoon/cli como servicio en el puerto 3001.
#    5. Se desactiva a sí mismo. Si algo falla, lo reintenta en el
#       siguiente encendido.
#
#  Registro:  /boot/firmware/invernadero/instalacion.log  (se puede leer
#             desde Windows metiendo la microSD en la computadora) y
#             journalctl -u invernadero-primer-arranque
# =====================================================================
set -uo pipefail

BOOT=/boot/firmware
SRC="$BOOT/invernadero"
LOG="$SRC/instalacion.log"
MARCA=/var/lib/invernadero/instalado

# Valores por omisión; preparar_sd.ps1 los sobrescribe en config.env
USUARIO=pi
MOCKOON=1
# shellcheck disable=SC1091
[ -f "$SRC/config.env" ] && . <(tr -d '\r' < "$SRC/config.env")

exec > >(tee -a "$LOG") 2>&1
echo
echo "=================================================================="
echo " Invernadero Inteligente - primer arranque  $(date '+%F %T')"
echo "=================================================================="

terminar() {
  echo "[$(date '+%T')] $1"
  sync
  exit "${2:-0}"
}

if [ -f "$MARCA" ]; then
  systemctl disable invernadero-primer-arranque.service >/dev/null 2>&1 || true
  terminar "Ya estaba instalado ($MARCA). Nada que hacer."
fi

id "$USUARIO" >/dev/null 2>&1 || terminar "No existe el usuario $USUARIO (¿falló cloud-init?)." 1
CASA="$(getent passwd "$USUARIO" | cut -d: -f6)"
DESTINO="$CASA/invernadero"

# ------------------------------------------------------------ 1. Red
echo "[$(date '+%T')] Esperando conexión a Internet..."
for i in $(seq 1 120); do
  if curl -fsS --max-time 8 -o /dev/null https://deb.debian.org/; then
    echo "[$(date '+%T')] Internet disponible. IP: $(hostname -I)"
    break
  fi
  [ "$i" -eq 120 ] && terminar "Sin Internet después de 10 minutos. Revisa el Wi-Fi (network-config) o conecta un cable de red y reinicia." 1
  sleep 5
done

echo "[$(date '+%T')] Esperando sincronización del reloj (NTP)..."
timedatectl set-ntp true 2>/dev/null || true
for i in $(seq 1 60); do
  [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = "yes" ] && break
  sleep 3
done
echo "[$(date '+%T')] Hora del sistema: $(date '+%F %T %Z')"

# ------------------------------------------------- 2. Interfaces y SSH
# I2C para BH1750, INA219 y ADS1115 (por si cloud-init no lo activó).
if command -v raspi-config >/dev/null 2>&1; then
  raspi-config nonint do_i2c 0 || true
fi
systemctl enable --now ssh >/dev/null 2>&1 || true

# ------------------------------------------------------- 3. Proyecto
[ -f "$SRC/invernadero.tar.gz" ] || terminar "Falta $SRC/invernadero.tar.gz" 1
echo "[$(date '+%T')] Extrayendo el proyecto en $DESTINO ..."
install -d -o "$USUARIO" -g "$USUARIO" "$DESTINO"
tar -xzf "$SRC/invernadero.tar.gz" -C "$DESTINO" || terminar "No se pudo extraer el proyecto." 1
chown -R "$USUARIO:$USUARIO" "$DESTINO"
# Los archivos vienen de Windows: asegura finales de línea LF en los scripts
find "$DESTINO/deploy" -type f \( -name '*.sh' -o -name '*.service' \) -exec sed -i 's/\r$//' {} +

INSTALADO=0
for intento in 1 2 3; do
  echo "[$(date '+%T')] Ejecutando instalar.sh (intento $intento de 3)..."
  if sudo -u "$USUARIO" -H env HOME="$CASA" bash -c "cd '$DESTINO' && bash deploy/raspberry/instalar.sh"; then
    INSTALADO=1
    break
  fi
  echo "[$(date '+%T')] instalar.sh falló; reintento en 60 s."
  sleep 60
done
[ "$INSTALADO" -eq 1 ] || terminar "instalar.sh falló 3 veces. Se reintentará en el próximo encendido." 1

# ---------------------------------------------- 4. Mockoon (opcional)
if [ "$MOCKOON" = "1" ]; then
  echo "[$(date '+%T')] Instalando @mockoon/cli (Etapa 2, puerto 3001)..."
  if npm install -g @mockoon/cli@9 --no-fund --no-audit; then
    MOCKOON_BIN="$(command -v mockoon-cli)"
    sed -e "s|__USUARIO__|$USUARIO|g" \
        -e "s|__DIR__|$DESTINO|g" \
        -e "s|__MOCKOON__|$MOCKOON_BIN|g" \
        "$DESTINO/deploy/raspberry/mockoon.service" > /etc/systemd/system/mockoon.service
    systemctl daemon-reload
    systemctl enable --now mockoon.service || echo "[aviso] mockoon.service no arrancó (journalctl -u mockoon)."
  else
    echo "[aviso] No se pudo instalar @mockoon/cli; el panel principal no se ve afectado."
  fi
fi

# ----------------------------------------------------------- 5. Final
install -d /var/lib/invernadero
date '+%F %T' > "$MARCA"
systemctl disable invernadero-primer-arranque.service >/dev/null 2>&1 || true

IP="$(hostname -I | awk '{print $1}')"
{
  echo "LISTO $(date '+%F %T')"
  echo "Panel:   http://$(hostname).local:3000   o   http://$IP:3000"
  [ "$MOCKOON" = "1" ] && echo "Mockoon: http://$(hostname).local:3001/api/estado"
} > "$SRC/LISTO.txt"
terminar "Instalación terminada. Panel en http://$(hostname).local:3000 (IP $IP)."
