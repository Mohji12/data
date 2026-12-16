$ErrorActionPreference = "Stop"
$Backend = Split-Path $PSScriptRoot -Parent
$Python = Join-Path $Backend ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) { $Python = Join-Path $Backend "venv\Scripts\python.exe" }
$Script = Join-Path $Backend "scripts\scheduled_db_backup_cloudinary.py"
$Action = New-ScheduledTaskAction -Execute $Python -Argument "`"$Script`"" -WorkingDirectory $Backend
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Hours 4) -RepetitionDuration ([TimeSpan]::MaxValue)
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd
Register-ScheduledTask -TaskName "CCC-MySQL-Backup-Cloudinary" -Action $Action -Trigger $Trigger -Settings $Settings -Description "MySQL SQL backup to Cloudinary every 4 hours" -Force
Write-Host "Registered CCC-MySQL-Backup-Cloudinary (every 4 hours)."