# Register a Windows scheduled task: hourly DB backup (PC must be on; keep logged in or use service account OAuth on server instead).
$ErrorActionPreference = "Stop"
$Backend = Split-Path $PSScriptRoot -Parent
$Python = Join-Path $Backend ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) { $Python = Join-Path $Backend "venv\Scripts\python.exe" }
if (-not (Test-Path $Python)) {
  Write-Host "Create venv in backend first: python -m venv .venv"
  exit 1
}
$Script = Join-Path $Backend "scripts\hourly_db_backup_to_drive.py"
$Action = New-ScheduledTaskAction -Execute $Python -Argument "`"$Script`"" -WorkingDirectory $Backend
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration ([TimeSpan]::MaxValue)
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd
Register-ScheduledTask -TaskName "CCC-MySQL-Backup-Drive" -Action $Action -Trigger $Trigger -Settings $Settings -Description "Hourly MySQL backup to Google Drive" -Force
Write-Host "Registered task CCC-MySQL-Backup-Drive (hourly). Test: schtasks /Run /TN CCC-MySQL-Backup-Drive"