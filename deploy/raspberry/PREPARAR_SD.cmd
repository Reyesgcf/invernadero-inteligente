@echo off
rem ===================================================================
rem  Invernadero Inteligente - preparar la microSD de la Raspberry Pi 4
rem  Doble clic en este archivo. Pedira permiso de administrador (UAC),
rem  las contrasenas y confirmacion antes de borrar la microSD.
rem ===================================================================
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0preparar_sd.ps1" %*
