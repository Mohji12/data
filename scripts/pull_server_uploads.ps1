# Download entire backend/uploads from EC2 (api.harishcriticalcareclasses.com → 16.171.69.143).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\pull_server_uploads.ps1 -KeyPath "C:\path\to\your-key.pem"
#
# Optional:
#   -Server ubuntu@16.171.69.143
#   -RemotePath /home/ubuntu/data/backend/uploads
#   -LocalPath e:\data-main\server-mirror\uploads

param(
    [Parameter(Mandatory = $true)]
    [string]$KeyPath,
    [string]$Server = "ubuntu@16.171.69.143",
    [string]$RemotePath = "/home/ubuntu/data/backend/uploads",
    [string]$LocalPath = "e:\data-main\server-mirror\uploads"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $KeyPath)) {
    Write-Error "SSH key not found: $KeyPath"
}
$resolved = Resolve-Path $KeyPath
$destParent = Split-Path $LocalPath -Parent
if ($destParent -and -not (Test-Path $destParent)) {
    New-Item -ItemType Directory -Path $destParent -Force | Out-Null
}

Write-Host "Testing SSH to $Server ..."
ssh -i $resolved -o BatchMode=yes -o StrictHostKeyChecking=accept-new $Server "test -d $RemotePath && du -sh $RemotePath || ls -d /home/ubuntu/*/backend/uploads 2>/dev/null | head -3"

Write-Host "Downloading (recursive scp) to $LocalPath ..."
# scp -r needs parent dir to exist; copies into uploads/
if (Test-Path $LocalPath) {
    Write-Host "Merging into existing $LocalPath"
}
scp -i $resolved -r "${Server}:${RemotePath}" $destParent
Write-Host "Done. Files under: $LocalPath (or $destParent\uploads)"