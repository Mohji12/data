# Install CCC Learn dev client on a USB-connected Android phone (bypasses broken browser downloads).
# Prerequisites: USB debugging ON, phone unlocked, "Allow USB debugging" confirmed.

$ErrorActionPreference = "Stop"
$Adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
$Apk = if ($args[0]) { $args[0] } else { Join-Path (Split-Path $PSScriptRoot -Parent | Split-Path -Parent) "CCC-Learn-dev-client.apk" }

if (-not (Test-Path $Adb)) {
  Write-Host "adb not found. Install Android SDK Platform-Tools or Android Studio."
  exit 1
}
if (-not (Test-Path $Apk)) {
  Write-Host "APK not found: $Apk"
  Write-Host "Usage: .\scripts\install-dev-apk.ps1 [path\to\app.apk]"
  exit 1
}

$len = (Get-Item $Apk).Length
Write-Host "APK: $Apk ($len bytes)"
if ($len -lt 30MB) {
  Write-Host "WARNING: file looks too small — download may be incomplete."
}

$devices = & $Adb devices | Select-String "device$"
if (-not $devices) {
  Write-Host @"

No phone detected.
1. On phone: Settings → About → tap Build number 7× → Developer options.
2. Enable USB debugging.
3. Connect USB cable; on phone tap Allow USB debugging.
4. Run this script again.

If you use Windows and the phone only charges: install OEM USB drivers or try another cable/port.
"@
  exit 1
}

Write-Host "Installing (this may take a minute)..."
& $Adb install -r $Apk
if ($LASTEXITCODE -ne 0) {
  Write-Host "If you see INSTALL_FAILED_UPDATE_INCOMPATIBLE, uninstall any old CCC Learn / Expo Go test build first."
  exit $LASTEXITCODE
}
Write-Host "Done. Open CCC Learn on the phone, then on PC run: npx expo start --dev-client"