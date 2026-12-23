# Installs the Aavin plant agent on this PC (started by the setup .bat that Aavin gives: Admin > Plant Agent). Needs administrator rights.
param(
  [Parameter(Mandatory = $true)][string]$ApiUrl,
  [Parameter(Mandatory = $true)][string]$ApiKey,
  [Parameter(Mandatory = $true)][string]$SiteUrl,
  [Parameter(Mandatory = $true)][string]$Watch,
  [string]$Filter = '*.xml',
  [int]$SinceDays = 3,
  [string]$Folder = 'C:\AavinAgent'
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this as administrator.'
}
$Watch = [Environment]::ExpandEnvironmentVariables($Watch.Trim().Trim('"'))
if (-not (Test-Path -LiteralPath $Watch)) { throw "The folder $Watch was not found on this PC. Check the path in Aavin (Admin > Plant Agent) and make the setup file again." }
if (-not (Test-Path $Folder)) { New-Item -ItemType Directory -Path $Folder -Force | Out-Null }

Write-Host 'Checking the key with Aavin...'
try {
  Invoke-RestMethod -Uri ($ApiUrl.TrimEnd('/') + '/agent/heartbeat') -Method Post -Headers @{ Authorization = "Bearer $ApiKey" } -ContentType 'application/json' -Body '{"version":"install"}' -TimeoutSec 30 | Out-Null
} catch { throw "Aavin did not accept the key or could not be reached: $($_.Exception.Message)" }

Write-Host 'Downloading the agent...'
Invoke-WebRequest -Uri ($SiteUrl.TrimEnd('/') + '/agent/aavin-agent.ps1') -OutFile (Join-Path $Folder 'aavin-agent.ps1') -UseBasicParsing
$since = if ($SinceDays -gt 0) { (Get-Date).AddDays(-$SinceDays).ToString('o') } else { $null }
@{ apiUrl = $ApiUrl; apiKey = $ApiKey; watch = $Watch; filter = $Filter; since = $since; intervalSeconds = 30 } | ConvertTo-Json | Set-Content -Path (Join-Path $Folder 'config.json') -Encoding UTF8
# the key is in config.json: only Administrators and SYSTEM may read it
icacls (Join-Path $Folder 'config.json') /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null

$name = 'AavinPlantAgent'
if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $name -Confirm:$false }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f (Join-Path $Folder 'aavin-agent.ps1'))
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
Start-ScheduledTask -TaskName $name

Write-Host ''
Write-Host 'Done. The agent is running and starts by itself whenever this PC starts.'
Write-Host "  Watching : $Watch  ($Filter, files changed in the last $SinceDays days and every new one)"
Write-Host "  Files stay where they are; nothing is moved or deleted."
Write-Host "  Log      : $(Join-Path $Folder 'agent.log')"
