# =====================================================================
#  Empaqueta el proyecto (en Windows) para copiarlo a la Raspberry Pi.
#  Uso, desde la carpeta del proyecto en PowerShell:
#      powershell -ExecutionPolicy Bypass -File deploy\raspberry\empaquetar.ps1
#  Crea "invernadero.tar.gz" en el Escritorio, sin node_modules ni .env
#  (en la Raspberry Pi se instalan las dependencias para ARM y se genera
#  su propio .env).
# =====================================================================
$proyecto = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$salida = Join-Path ([Environment]::GetFolderPath('Desktop')) 'invernadero.tar.gz'

Push-Location $proyecto
try {
  tar.exe -czf $salida --exclude=node_modules --exclude=.env --exclude=public/css/styles.css --exclude=.claude --exclude=*.log .
  if ($LASTEXITCODE -ne 0) { throw 'tar terminó con error' }
} finally {
  Pop-Location
}

$mb = [math]::Round((Get-Item $salida).Length / 1MB, 1)
Write-Host "Paquete listo: $salida ($mb MB)" -ForegroundColor Green
Write-Host ''
Write-Host 'Siguiente paso (cambia "pi" por tu usuario de la Raspberry Pi):'
Write-Host "  scp `"$salida`" pi@raspberrypi.local:~"
