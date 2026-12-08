<#
=====================================================================
 Invernadero Inteligente - preparar la microSD de la Raspberry Pi 4
---------------------------------------------------------------------
 Graba Raspberry Pi OS Lite (64-bit) en la microSD y la configura para
 que, en el PRIMER ARRANQUE y sin conectarse por SSH, la Raspberry Pi:
   - se llame "raspberrypi", cree el usuario "pi", active SSH e I2C,
     use la zona horaria America/Mexico_City y se conecte al Wi-Fi
     (cloud-init: user-data y network-config en la partición de arranque);
   - copie el proyecto y ejecute deploy/raspberry/instalar.sh
     (Node.js 24, MariaDB y servicio systemd "invernadero");
   - opcionalmente levante Mockoon CLI en el puerto 3001 (Etapa 2).

 Uso (PowerShell, desde la carpeta del proyecto):
     powershell -ExecutionPolicy Bypass -File deploy\raspberry\preparar_sd.ps1

 Pide permiso de administrador (UAC) para escribir en la microSD. Pide
 las contraseñas al ejecutarse; no se guardan en el repositorio.

 Opciones:
   -Unidad E:        No graba la imagen: solo configura una microSD que
                     ya tiene Raspberry Pi OS (por ejemplo, grabada con
                     Raspberry Pi Imager). E: = partición "bootfs".
   -Simular <dir>    Prueba sin microSD: hace todo (paquete, descargas,
                     archivos de configuración) excepto escribir en un
                     disco; deja los archivos de la partición en <dir>.
   -Imagen <ruta>    Usa una imagen .img.xz o .img ya descargada.
   -Disco <n>        Número de disco (Get-Disk). Aun así se confirma.
   -SinMockoon       No instala Mockoon CLI en la Raspberry Pi.
   -SinVerificar     No vuelve a leer la microSD para comprobarla.
=====================================================================
#>
[CmdletBinding()]
param(
  [int]$Disco = -1,
  [string]$Unidad,
  [string]$Simular,
  [string]$Imagen,
  [string]$NombreEquipo = 'raspberrypi',
  [string]$Usuario = 'pi',
  [string]$ZonaHoraria = 'America/Mexico_City',
  [string]$PaisWifi = 'MX',
  [switch]$SinMockoon,
  [switch]$SinVerificar,
  # Solo para pruebas automatizadas (no las uses en la línea de comandos normal)
  [string]$WifiSsid,
  [System.Security.SecureString]$WifiContrasena,
  [System.Security.SecureString]$ContrasenaPi
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'Continue'
Set-StrictMode -Version 2

# ------------------------------------------------------------------ datos fijos
# Lista oficial que usa Raspberry Pi Imager para saber cuál es la imagen vigente.
$OS_LIST_URL   = 'https://downloads.raspberrypi.com/os_list_imagingutility_v4.json'
$OS_NOMBRE     = 'Raspberry Pi OS Lite (64-bit)'
# xz para Windows (proyecto oficial Tukaani). Versión fija y verificada por SHA-256.
$XZ_URL        = 'https://github.com/tukaani-project/xz/releases/download/v5.8.4/xz-5.8.4-windows.zip'
$XZ_SHA256     = 'f31af7638391ecf286d48bc8555ce6e131691a1c52a9e44303bce57069e9de56'
$XZ_TAMANO     = 1099395

$RAIZ      = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$SD_DIR    = Join-Path $PSScriptRoot 'sd'
$CACHE     = Join-Path $env:LOCALAPPDATA 'InvernaderoSD'
$PAQUETE   = Join-Path ([Environment]::GetFolderPath('Desktop')) 'invernadero.tar.gz'

function Paso([string]$t)  { Write-Host ''; Write-Host "==> $t" -ForegroundColor Green }
function Info([string]$t)  { Write-Host "    $t" }
function Aviso([string]$t) { Write-Host "[aviso] $t" -ForegroundColor Yellow }
function Falla([string]$t) { Write-Host ''; Write-Host "ERROR: $t" -ForegroundColor Red; throw $t }

function Preguntar-SiNo([string]$pregunta, [bool]$porOmision = $true) {
  $op = if ($porOmision) { '[S/n]' } else { '[s/N]' }
  $r = Read-Host "$pregunta $op"
  if ([string]::IsNullOrWhiteSpace($r)) { return $porOmision }
  return $r.Trim().ToLower().StartsWith('s')
}

function Texto-Plano([System.Security.SecureString]$s) {
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}

function Hash-Archivo([string]$ruta) {
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $ruta).Hash.ToLower()
}

function Formato-Tamano([double]$b) {
  if ($b -ge 1GB) { return '{0:N2} GB' -f ($b / 1GB) }
  return '{0:N0} MB' -f ($b / 1MB)
}

# Escribe texto en UTF-8 sin BOM y con finales de línea LF (Linux).
function Escribir-Lf([string]$ruta, [string]$texto) {
  $texto = $texto -replace "`r`n", "`n"
  [IO.File]::WriteAllText($ruta, $texto, (New-Object Text.UTF8Encoding($false)))
}

function Yaml-Cadena([string]$s) {
  return '"' + ($s -replace '\\', '\\' -replace '"', '\"') + '"'
}

function Es-Administrador {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Copia la imagen al flujo de destino (la microSD). Escribe primero desde
# 1 MiB hasta el final y al último el primer MiB (tabla de particiones),
# para que Windows no monte la partición a mitad de la grabación.
function Grabar-Flujo([string]$imagen, [IO.Stream]$dest) {
  $BLOQUE = 4MB; $INICIO = 1MB
  $buf = New-Object byte[] $BLOQUE
  $origen = [IO.File]::OpenRead($imagen)
  $total = $origen.Length
  $reloj = [Diagnostics.Stopwatch]::StartNew()
  try {
    $origen.Position = $INICIO; $dest.Position = $INICIO
    $escrito = [long]$INICIO
    while (($n = $origen.Read($buf, 0, $BLOQUE)) -gt 0) {
      if ($n % 512) { [Array]::Clear($buf, $n, 512 - ($n % 512)); $n += 512 - ($n % 512) }
      $dest.Write($buf, 0, $n)
      $escrito += $n
      if (($escrito % 64MB) -lt $BLOQUE) {
        $mbs = [math]::Round($escrito / 1MB / [math]::Max($reloj.Elapsed.TotalSeconds, 1), 1)
        Write-Progress -Activity 'Grabando la microSD' -Status "$(Formato-Tamano $escrito) de $(Formato-Tamano $total) ($mbs MB/s)" -PercentComplete ([math]::Min(100, 100 * $escrito / $total))
      }
    }
    $origen.Position = 0; $dest.Position = 0
    $n = $origen.Read($buf, 0, [int][math]::Min($INICIO, $total))
    $dest.Write($buf, 0, $n)
    $dest.Flush()
    Write-Progress -Activity 'Grabando la microSD' -Completed
  } finally { $origen.Dispose() }
}

# SHA-256 de los primeros $tam bytes de un flujo (para verificar la microSD).
function Sha-Flujo([IO.Stream]$s, [long]$tam) {
  $BLOQUE = 4MB
  $buf = New-Object byte[] $BLOQUE
  $sha = [Security.Cryptography.SHA256]::Create()
  $s.Position = 0
  $leido = [long]0
  while ($leido -lt $tam) {
    $n = $s.Read($buf, 0, [int][math]::Min($BLOQUE, $tam - $leido))
    if ($n -le 0) { Falla 'No se pudo leer la microSD para verificarla.' }
    [void]$sha.TransformBlock($buf, 0, $n, $null, 0)
    $leido += $n
    if (($leido % 64MB) -lt $BLOQUE) {
      Write-Progress -Activity 'Verificando la microSD' -PercentComplete ([math]::Min(100, 100 * $leido / $tam))
    }
  }
  [void]$sha.TransformFinalBlock($buf, 0, 0)
  Write-Progress -Activity 'Verificando la microSD' -Completed
  return (-join ($sha.Hash | ForEach-Object { $_.ToString('x2') }))
}

# Descarga con curl.exe (incluido en Windows 10/11), con reanudación.
function Descargar([string]$url, [string]$destino, [double]$tamano, [string]$motivo) {
  Write-Host ''
  Write-Host "Se necesita descargar $motivo" -ForegroundColor Cyan
  Info "Archivo: $(Split-Path $url -Leaf)"
  Info "Origen:  $url"
  Info "Tamaño:  $(Formato-Tamano $tamano)"
  Info "Destino: $destino"
  if (-not (Preguntar-SiNo '¿Descargar ahora?')) { Falla 'Descarga cancelada por el usuario.' }
  & curl.exe -L --fail --retry 5 --retry-delay 3 -C - -o $destino $url
  if ($LASTEXITCODE -ne 0) { Falla "No se pudo descargar $url (curl $LASTEXITCODE)." }
}

# ============================================================= 0. Arranque
$modoSimular = -not [string]::IsNullOrWhiteSpace($Simular)
$modoUnidad  = -not [string]::IsNullOrWhiteSpace($Unidad)
$grabar      = -not $modoUnidad

Write-Host ''
Write-Host '  Invernadero Inteligente - preparar microSD para Raspberry Pi 4' -ForegroundColor Green
Write-Host '  ---------------------------------------------------------------'
if ($modoSimular) { Aviso "MODO SIMULACIÓN: no se escribirá en ningún disco. Salida: $Simular" }

if ($grabar -and -not $modoSimular -and -not (Es-Administrador)) {
  Write-Host 'Grabar la microSD requiere permiso de administrador.' -ForegroundColor Yellow
  Write-Host 'Se abrirá una ventana nueva; acepta el aviso de Windows (UAC) si estás de acuerdo.'
  $argumentos = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$PSCommandPath`"")
  foreach ($k in $PSBoundParameters.Keys) {
    $v = $PSBoundParameters[$k]
    if ($v -is [System.Management.Automation.SwitchParameter]) { if ($v) { $argumentos += "-$k" } }
    elseif ($v -is [System.Security.SecureString]) { }  # no se pueden pasar; se volverán a pedir
    else { $argumentos += "-$k"; $argumentos += "`"$v`"" }
  }
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argumentos
  return
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Falla 'No encuentro Node.js (se usa para cifrar la contraseña). Instálalo desde https://nodejs.org'
}
foreach ($f in 'primer-arranque.sh', 'invernadero-primer-arranque.service', 'hash_contrasena.js') {
  if (-not (Test-Path (Join-Path $SD_DIR $f))) { Falla "Falta $SD_DIR\$f" }
}
New-Item -ItemType Directory -Force -Path $CACHE | Out-Null

# ============================================================= 1. Datos
Paso '1/6 Datos de la Raspberry Pi y del Wi-Fi'
Info "Nombre del equipo: $NombreEquipo   Usuario: $Usuario   Zona horaria: $ZonaHoraria"
Info 'Las contraseñas no se guardan en el proyecto: solo se escriben en la microSD'
Info '(la de la Raspberry Pi, cifrada con SHA-512).'
Write-Host ''

if (-not $ContrasenaPi) {
  while ($true) {
    $c1 = Read-Host "Contraseña para el usuario '$Usuario' de la Raspberry Pi" -AsSecureString
    $c2 = Read-Host 'Repite la contraseña' -AsSecureString
    $p1 = Texto-Plano $c1; $p2 = Texto-Plano $c2
    if ($p1.Length -lt 4) { Aviso 'Usa al menos 4 caracteres.'; continue }
    if ($p1 -ne $p2) { Aviso 'No coinciden; intenta de nuevo.'; continue }
    $ContrasenaPi = $c1; break
  }
}

$redes = New-Object System.Collections.ArrayList
if ($WifiSsid -and $WifiContrasena) {
  [void]$redes.Add(@{ Ssid = $WifiSsid; Clave = (Texto-Plano $WifiContrasena) })
} else {
  Info 'Red Wi-Fi a la que se conectará la Raspberry Pi (la misma de tu computadora).'
  Info 'Puedes agregar una segunda red, por ejemplo el hotspot de tu teléfono para la escuela.'
  while ($true) {
    $ssid = Read-Host "Nombre (SSID) de la red Wi-Fi $($redes.Count + 1) (Enter para terminar)"
    if ([string]::IsNullOrWhiteSpace($ssid)) {
      if ($redes.Count -eq 0 -and -not (Preguntar-SiNo '¿Continuar SIN Wi-Fi (solo cable de red)?' $false)) { continue }
      break
    }
    $clave = Texto-Plano (Read-Host "Contraseña de '$ssid'" -AsSecureString)
    if ($clave.Length -lt 8 -or $clave.Length -gt 63) { Aviso 'Una contraseña WPA2/WPA3 tiene de 8 a 63 caracteres.'; continue }
    [void]$redes.Add(@{ Ssid = $ssid.Trim(); Clave = $clave })
    if ($redes.Count -ge 3) { break }
  }
}

$mockoon = -not $SinMockoon
if (-not $SinMockoon -and -not $PSBoundParameters.ContainsKey('WifiSsid')) {
  $mockoon = Preguntar-SiNo '¿Instalar también Mockoon CLI en la Raspberry Pi (puerto 3001, Etapa 2)?' $true
}

# Hash SHA-512 crypt de la contraseña (por la entrada estándar de Node, en UTF-8)
$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Get-Command node).Source
$psi.Arguments = "`"$(Join-Path $SD_DIR 'hash_contrasena.js')`""
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$proc = [Diagnostics.Process]::Start($psi)
$entrada = New-Object IO.StreamWriter($proc.StandardInput.BaseStream, (New-Object Text.UTF8Encoding($false)))
$entrada.Write((Texto-Plano $ContrasenaPi)); $entrada.Close()
$hashPi = $proc.StandardOutput.ReadToEnd().Trim()
$proc.WaitForExit()
if ($proc.ExitCode -ne 0 -or $hashPi -notmatch '^\$6\$[./0-9A-Za-z]{1,16}\$[./0-9A-Za-z]{86}$') {
  Falla "No se pudo cifrar la contraseña: $($proc.StandardError.ReadToEnd())"
}
Info 'Contraseña cifrada (SHA-512).'

# ============================================================= 2. Paquete
Paso '2/6 Empaquetando el proyecto (sin node_modules ni .env)'
& (Join-Path $PSScriptRoot 'empaquetar.ps1') | Out-Host
if (-not (Test-Path $PAQUETE)) { Falla "No se generó $PAQUETE" }
$listado = & tar.exe -tzf $PAQUETE
if ($LASTEXITCODE -ne 0) { Falla 'El paquete está dañado.' }
foreach ($req in './package.json', './package-lock.json', './deploy/raspberry/instalar.sh', './server.js') {
  if ($listado -notcontains $req) { Falla "El paquete no contiene $req" }
}
if ($listado | Where-Object { $_ -match '^\./(node_modules|\.env)(/|$)' }) { Falla 'El paquete incluye node_modules o .env.' }
Info "Paquete verificado: $($listado.Count) entradas, $(Formato-Tamano (Get-Item $PAQUETE).Length)."

# ============================================================= 3. Imagen
$img = $null
$imgSha = $null
if ($grabar -and $modoSimular -and -not $Imagen) {
  Paso "3/6 Imagen de $OS_NOMBRE (simulación: solo se consulta, no se descarga)"
  $lista = Invoke-RestMethod -Uri $OS_LIST_URL -UseBasicParsing
  $os = $lista.os_list | ForEach-Object { $_; if ($_.PSObject.Properties['subitems']) { $_.subitems } } |
    Where-Object { $_.PSObject.Properties['devices'] -and $_.name -eq $OS_NOMBRE -and $_.devices -contains 'pi4-64bit' } | Select-Object -First 1
  if (-not $os) { Falla "No encontré '$OS_NOMBRE' en la lista oficial." }
  Info "Versión vigente: $($os.release_date)  primer arranque: $($os.init_format)"
  Info "Se descargaría: $($os.url) ($(Formato-Tamano $os.image_download_size))"
  if ($os.init_format -ne 'cloudinit-rpi') { Falla "La versión vigente usa '$($os.init_format)', no cloud-init." }
} elseif ($grabar) {
  Paso "3/6 Imagen de $OS_NOMBRE"
  if ($Imagen) {
    if (-not (Test-Path $Imagen)) { Falla "No existe $Imagen" }
    $xzRuta = (Resolve-Path $Imagen).Path
    Info "Usando la imagen local $xzRuta"
  } else {
    Info "Consultando la versión vigente en $OS_LIST_URL ..."
    $lista = Invoke-RestMethod -Uri $OS_LIST_URL -UseBasicParsing
    $sistemas = New-Object System.Collections.ArrayList
    $pend = New-Object System.Collections.Stack
    $pend.Push($lista.os_list)
    while ($pend.Count) {
      foreach ($o in $pend.Pop()) {
        if ($o.PSObject.Properties['subitems']) { $pend.Push($o.subitems) } else { [void]$sistemas.Add($o) }
      }
    }
    $os = $sistemas | Where-Object { $_.name -eq $OS_NOMBRE -and $_.devices -contains 'pi4-64bit' } | Select-Object -First 1
    if (-not $os) { Falla "No encontré '$OS_NOMBRE' en la lista oficial." }
    Info "Versión vigente: $($os.release_date)  ($(Split-Path $os.url -Leaf))"
    if ($os.init_format -ne 'cloudinit-rpi') {
      Falla "Esta versión usa '$($os.init_format)' para el primer arranque, no cloud-init. Actualiza este script."
    }
    $xzRuta = Join-Path $CACHE (Split-Path $os.url -Leaf)
    $shaEsperado = ((Invoke-WebRequest -Uri ($os.url + '.sha256') -UseBasicParsing).Content -split '\s+')[0].ToLower()
    if (-not (Test-Path $xzRuta) -or (Get-Item $xzRuta).Length -lt $os.image_download_size) {
      Descargar $os.url $xzRuta $os.image_download_size 'la imagen de Raspberry Pi OS'
    } else { Info "Ya descargada: $xzRuta" }
    Info 'Verificando SHA-256 de la descarga...'
    if ((Hash-Archivo $xzRuta) -ne $shaEsperado) {
      Remove-Item $xzRuta -Force
      Falla 'La descarga no coincide con el SHA-256 oficial (se borró). Vuelve a ejecutar el script.'
    }
    Info 'SHA-256 correcto.'
    $imgSha = $os.extract_sha256
  }

  if ($xzRuta -like '*.img') {
    $img = $xzRuta
  } else {
    # --- xz.exe (Windows no trae un descompresor de .xz "suelto")
    $xzExe = Get-ChildItem -Path (Join-Path $CACHE 'xz') -Recurse -Filter xz.exe -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match 'bin_x86-64' } | Select-Object -First 1
    if (-not $xzExe) {
      $zip = Join-Path $CACHE (Split-Path $XZ_URL -Leaf)
      if (-not (Test-Path $zip) -or (Hash-Archivo $zip) -ne $XZ_SHA256) {
        Descargar $XZ_URL $zip $XZ_TAMANO 'xz para Windows (descompresor oficial de Tukaani)'
      }
      if ((Hash-Archivo $zip) -ne $XZ_SHA256) { Remove-Item $zip -Force; Falla 'xz para Windows no coincide con el SHA-256 esperado.' }
      Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $CACHE 'xz') -Force
      $xzExe = Get-ChildItem -Path (Join-Path $CACHE 'xz') -Recurse -Filter xz.exe | Where-Object { $_.FullName -match 'bin_x86-64' } | Select-Object -First 1
      if (-not $xzExe) { Falla 'No encontré xz.exe dentro del zip.' }
    }

    $img = [IO.Path]::ChangeExtension($xzRuta, $null).TrimEnd('.')   # quita .xz
    $marca = "$img.sha256ok"
    $listo = (Test-Path $img) -and (Test-Path $marca) -and ((Get-Content $marca -Raw).Trim() -eq "$((Get-Item $img).Length)")
    if (-not $listo) {
      $libre = (Get-PSDrive -Name ($CACHE.Substring(0, 1))).Free
      if ($libre -lt 4GB) { Falla "Se necesitan unos 4 GB libres en $($CACHE.Substring(0,2)) para descomprimir la imagen." }
      Info 'Descomprimiendo la imagen (1-3 minutos)...'
      & $xzExe.FullName -d -k -f -T0 $xzRuta
      if ($LASTEXITCODE -ne 0) { Falla 'xz no pudo descomprimir la imagen.' }
      if ($imgSha) {
        Info 'Verificando SHA-256 de la imagen descomprimida...'
        if ((Hash-Archivo $img) -ne $imgSha) { Remove-Item $img -Force; Falla 'La imagen descomprimida no coincide con el SHA-256 oficial.' }
      }
      Set-Content -Path $marca -Value "$((Get-Item $img).Length)"
    }
    Info "Imagen lista: $img ($(Formato-Tamano (Get-Item $img).Length))"
  }
  if (-not $imgSha) { $imgSha = Hash-Archivo $img }
} else {
  Paso '3/6 Imagen: se omite (la microSD ya tiene Raspberry Pi OS)'
}

# ============================================================= 4. Grabar
$bootfs = $null
if ($modoSimular) {
  Paso '4/6 Grabar la microSD: OMITIDO (simulación)'
  $candidatos = @(Get-Disk | Where-Object { -not $_.IsSystem -and -not $_.IsBoot -and $_.BusType -in 'USB', 'SD', 'MMC' })
  Info "Discos removibles detectados ahora: $($candidatos.Count)"
  foreach ($d in $candidatos) { Info ("  Disco {0}: {1} ({2}, {3})" -f $d.Number, $d.FriendlyName, $d.BusType, (Formato-Tamano $d.Size)) }
  $bootfs = $Simular
  New-Item -ItemType Directory -Force -Path $bootfs | Out-Null
  # Archivos que trae la imagen y que el script conserva
  foreach ($f in 'meta-data', 'cmdline.txt', 'config.txt') {
    if (-not (Test-Path (Join-Path $bootfs $f))) { Escribir-Lf (Join-Path $bootfs $f) "# (simulado) $f de la imagen`n" }
  }
} elseif ($modoUnidad) {
  Paso "4/6 Usando la microSD ya grabada en $Unidad"
  $bootfs = $Unidad.TrimEnd('\', ':') + ':\'
  if (-not (Test-Path (Join-Path $bootfs 'cmdline.txt'))) { Falla "$Unidad no parece la partición de arranque de Raspberry Pi OS (falta cmdline.txt)." }
  if (-not (Test-Path (Join-Path $bootfs 'meta-data'))) {
    Aviso 'Esta microSD no tiene meta-data: puede ser una versión anterior (Bookworm) que no usa cloud-init.'
    Aviso 'Grábala con la versión vigente (ejecuta el script sin -Unidad) o con Raspberry Pi Imager 2.'
    if (-not (Preguntar-SiNo '¿Continuar de todos modos?' $false)) { Falla 'Cancelado.' }
  }
} else {
  Paso '4/6 Grabar la microSD'
  Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class DiscoCrudo {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string nombre, uint acceso, uint compartir, IntPtr seg,
                                          uint disposicion, uint banderas, IntPtr plantilla);
  public static FileStream Abrir(int numero) {
    // GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, OPEN_EXISTING, FILE_FLAG_WRITE_THROUGH
    SafeFileHandle h = CreateFile(@"\\.\PhysicalDrive" + numero, 0xC0000000, 3, IntPtr.Zero, 3, 0x80000000, IntPtr.Zero);
    if (h.IsInvalid) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    return new FileStream(h, FileAccess.ReadWrite, 4096, false);
  }
}
'@
  $tamImg = (Get-Item $img).Length

  # --- Elegir el disco: SOLO removibles (USB / SD / MMC), nunca el del sistema
  function Candidatos {
    @(Get-Disk | Where-Object {
        -not $_.IsSystem -and -not $_.IsBoot -and $_.BusType -in 'USB', 'SD', 'MMC' -and
        $_.Size -ge $tamImg -and $_.Size -le 600GB })
  }
  $lista = Candidatos
  if ($lista.Count -eq 0) {
    Write-Host ''
    Write-Host '  Inserta la microSD en la computadora (lector SD o adaptador USB)...' -ForegroundColor Cyan
    Write-Host '  (Ctrl+C para cancelar)'
    while ($lista.Count -eq 0) { Start-Sleep -Seconds 2; $lista = Candidatos }
    Start-Sleep -Seconds 3
    $lista = Candidatos
  }
  Write-Host ''
  Write-Host '  Discos removibles encontrados:' -ForegroundColor Cyan
  foreach ($d in $lista) {
    $vols = @(Get-Partition -DiskNumber $d.Number -ErrorAction SilentlyContinue | Where-Object { "$($_.DriveLetter)" -match '^[A-Za-z]$' } |
      ForEach-Object { $v = Get-Volume -Partition $_ -ErrorAction SilentlyContinue; "$($_.DriveLetter): '$($v.FileSystemLabel)'" })
    Write-Host ("    Disco {0}: {1}  [{2}]  {3}  {4}" -f $d.Number, $d.FriendlyName, $d.BusType, (Formato-Tamano $d.Size), ($vols -join ', '))
  }
  if ($Disco -ge 0) {
    $elegido = $lista | Where-Object Number -eq $Disco
    if (-not $elegido) { Falla "El disco $Disco no es un disco removible válido." }
  } elseif ($lista.Count -eq 1) {
    $elegido = $lista[0]
  } else {
    $n = Read-Host '  Escribe el número del disco de la microSD'
    $elegido = $lista | Where-Object { "$($_.Number)" -eq $n.Trim() }
    if (-not $elegido) { Falla 'Número de disco no válido.' }
  }
  $sistema = Get-Disk | Where-Object { $_.IsSystem -or $_.IsBoot }
  if ($sistema.Number -contains $elegido.Number) { Falla 'Ese es el disco del sistema. Cancelado.' }

  Write-Host ''
  Write-Host ("  SE BORRARÁ TODO el disco {0}: {1} ({2}, {3})." -f $elegido.Number, $elegido.FriendlyName, $elegido.BusType, (Formato-Tamano $elegido.Size)) -ForegroundColor Red
  $conf = Read-Host "  Para confirmar escribe BORRAR $($elegido.Number)"
  if ($conf.Trim() -ne "BORRAR $($elegido.Number)") { Falla 'Cancelado: no se tocó ningún disco.' }
  $numDisco = [int]$elegido.Number

  Info 'Borrando la tabla de particiones...'
  try {
    Clear-Disk -Number $numDisco -RemoveData -RemoveOEM -Confirm:$false
  } catch {
    Aviso "Clear-Disk falló ($($_.Exception.Message)); uso diskpart."
    $dp = Join-Path $env:TEMP 'invernadero-diskpart.txt'
    Set-Content -Path $dp -Value "select disk $numDisco`r`nclean`r`nexit" -Encoding ASCII
    & diskpart.exe /s $dp | Out-Host
    Remove-Item $dp -Force
  }
  Start-Sleep -Seconds 2

  $dest = [DiscoCrudo]::Abrir($numDisco)
  $reloj = [Diagnostics.Stopwatch]::StartNew()
  try {
    Grabar-Flujo $img $dest
    Info ("Grabación terminada en {0:N0} s." -f $reloj.Elapsed.TotalSeconds)
    if (-not $SinVerificar) {
      Info 'Verificando (leyendo de nuevo la microSD)...'
      if ((Sha-Flujo $dest $tamImg) -ne $imgSha.ToLower()) {
        Falla 'La verificación falló: la microSD puede estar dañada o ser falsa. Prueba con otra.'
      }
      Info 'Verificación correcta (SHA-256 idéntico a la imagen).'
    }
  } finally {
    $dest.Dispose()
  }

  Info 'Esperando a que Windows monte la partición de arranque (bootfs)...'
  Update-Disk -Number $numDisco -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 30 -and -not $bootfs; $i++) {
    Start-Sleep -Seconds 1
    $p = Get-Partition -DiskNumber $numDisco -PartitionNumber 1 -ErrorAction SilentlyContinue
    if ($p -and "$($p.DriveLetter)" -match '^[A-Za-z]$') { $bootfs = "$($p.DriveLetter):\" }
    elseif ($p -and $i -eq 8) { $p | Add-PartitionAccessPath -AssignDriveLetter -ErrorAction SilentlyContinue }
  }
  if (-not $bootfs) { Falla 'La imagen se grabó pero Windows no montó "bootfs". Saca y vuelve a meter la microSD y ejecuta:  preparar_sd.ps1 -Unidad X:' }
  if (-not (Test-Path (Join-Path $bootfs 'cmdline.txt'))) { Falla "$bootfs no parece la partición de arranque." }
  Info "Partición de arranque montada en $bootfs"
}

# ============================================================= 5. Configuración
Paso "5/6 Configuración de primer arranque (cloud-init) en $bootfs"

$userData = @"
#cloud-config
# Generado por deploy/raspberry/preparar_sd.ps1 (Invernadero Inteligente)
# Lo procesa cloud-init SOLO en el primer arranque.

hostname: $NombreEquipo
manage_etc_hosts: true
timezone: $ZonaHoraria

users:
  - name: $Usuario
    groups: users,adm,dialout,audio,netdev,video,plugdev,cdrom,games,input,gpio,spi,i2c,render,sudo
    shell: /bin/bash
    lock_passwd: false
    passwd: "$hashPi"
    sudo: ALL=(ALL) NOPASSWD:ALL

# Extensiones de Raspberry Pi OS: SSH e I2C (BH1750, INA219, ADS1115)
enable_ssh: true
ssh_pwauth: true
rpi:
  interfaces:
    i2c: true

# Instala el proyecto con un servicio de un solo uso (ver invernadero/primer-arranque.sh)
runcmd:
  - [cp, /boot/firmware/invernadero/invernadero-primer-arranque.service, /etc/systemd/system/]
  - [systemctl, daemon-reload]
  - [systemctl, enable, invernadero-primer-arranque.service]
  - [systemctl, start, --no-block, invernadero-primer-arranque.service]
"@

$net = New-Object Text.StringBuilder
[void]$net.AppendLine('# Generado por deploy/raspberry/preparar_sd.ps1 (Invernadero Inteligente)')
[void]$net.AppendLine('network:')
[void]$net.AppendLine('  version: 2')
[void]$net.AppendLine('  renderer: NetworkManager')
[void]$net.AppendLine('  ethernets:')
[void]$net.AppendLine('    eth0:')
[void]$net.AppendLine('      dhcp4: true')
[void]$net.AppendLine('      optional: true')
if ($redes.Count -gt 0) {
  [void]$net.AppendLine('  wifis:')
  [void]$net.AppendLine('    wlan0:')
  [void]$net.AppendLine('      dhcp4: true')
  [void]$net.AppendLine("      regulatory-domain: $(Yaml-Cadena $PaisWifi)")
  [void]$net.AppendLine('      access-points:')
  foreach ($r in $redes) {
    [void]$net.AppendLine("        $(Yaml-Cadena $r.Ssid):")
    [void]$net.AppendLine("          password: $(Yaml-Cadena $r.Clave)")
  }
  [void]$net.AppendLine('      optional: true')
}

$cfg = "USUARIO=$Usuario`nMOCKOON=$(if ($mockoon) { 1 } else { 0 })`n"

$dirInv = Join-Path $bootfs 'invernadero'
New-Item -ItemType Directory -Force -Path $dirInv | Out-Null
Escribir-Lf (Join-Path $bootfs 'user-data') $userData
Escribir-Lf (Join-Path $bootfs 'network-config') $net.ToString()
Escribir-Lf (Join-Path $dirInv 'config.env') $cfg
foreach ($f in 'primer-arranque.sh', 'invernadero-primer-arranque.service') {
  Escribir-Lf (Join-Path $dirInv $f) ([IO.File]::ReadAllText((Join-Path $SD_DIR $f)))
}
Copy-Item -LiteralPath $PAQUETE -Destination (Join-Path $dirInv 'invernadero.tar.gz') -Force
Remove-Item -LiteralPath (Join-Path $dirInv 'instalacion.log'), (Join-Path $dirInv 'LISTO.txt') -ErrorAction SilentlyContinue

# Comprobación de lo escrito
foreach ($f in 'user-data', 'network-config', 'invernadero\primer-arranque.sh', 'invernadero\invernadero-primer-arranque.service', 'invernadero\invernadero.tar.gz', 'invernadero\config.env') {
  if (-not (Test-Path (Join-Path $bootfs $f))) { Falla "No se escribió $f" }
}
if ([IO.File]::ReadAllText((Join-Path $dirInv 'primer-arranque.sh')).Contains("`r")) { Falla 'primer-arranque.sh quedó con finales CRLF.' }
if (-not ([IO.File]::ReadAllText((Join-Path $bootfs 'user-data'))).StartsWith('#cloud-config')) { Falla 'user-data no empieza con #cloud-config.' }
Info 'user-data, network-config y la carpeta invernadero\ listos.'
Info ("Redes Wi-Fi configuradas: {0}" -f $(if ($redes.Count) { ($redes | ForEach-Object { $_.Ssid }) -join ', ' } else { 'ninguna (solo cable)' }))
Info "Mockoon en el puerto 3001: $(if ($mockoon) { 'sí' } else { 'no' })"

# ============================================================= 6. Expulsar
Paso '6/6 Terminar'
if (-not $modoSimular) {
  $letra = $bootfs.Substring(0, 1)
  Write-VolumeCache -DriveLetter $letra -ErrorAction SilentlyContinue
  try {
    (New-Object -ComObject Shell.Application).Namespace(17).ParseName("${letra}:").InvokeVerb('Eject')
    Start-Sleep -Seconds 2
    Info "Microsd expulsada ($letra`:). Ya puedes sacarla."
  } catch {
    Aviso "Expulsa la unidad $letra`: desde el Explorador antes de sacarla."
  }
}

Write-Host ''
Write-Host '  Listo. Siguientes pasos:' -ForegroundColor Green
Write-Host '   1. Coloca la microSD en la Raspberry Pi 4 y conéctala a la corriente (USB-C 5 V 3 A).'
Write-Host '   2. Espera de 10 a 20 minutos: instala el sistema, Node.js, MariaDB y el proyecto.'
Write-Host "   3. En una computadora o teléfono de la MISMA red abre  http://$NombreEquipo.local:3000"
if ($mockoon) { Write-Host "      Mockoon (Etapa 2):  http://$NombreEquipo.local:3001/api/estado" }
Write-Host "   4. Si no abre: ssh $Usuario@$NombreEquipo.local  y  journalctl -u invernadero-primer-arranque -f"
Write-Host '      o mete la microSD en la PC y abre invernadero\instalacion.log de la unidad "bootfs".'
Write-Host ''
