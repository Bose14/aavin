# Aavin plant agent. Sends every file that appears in the watch folder to Aavin, then moves it to the archive folder.
# Runs forever (started by the scheduled task made by install-aavin-agent.ps1). Config: C:\AavinAgent\config.json
$ErrorActionPreference = 'Stop'
$Version = '1.0'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Cfg = Get-Content (Join-Path $Root 'config.json') -Raw | ConvertFrom-Json
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Api = ([string]$Cfg.apiUrl).TrimEnd('/')
$Headers = @{ Authorization = "Bearer $($Cfg.apiKey)" }
$Interval = [int]$Cfg.intervalSeconds; if ($Interval -lt 5) { $Interval = 30 }
$LogFile = Join-Path $Root 'agent.log'

function Log([string]$m) {
  $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $m
  try {
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 2MB) { Move-Item $LogFile "$LogFile.old" -Force }
    Add-Content -Path $LogFile -Value $line
  } catch { }
}

# only one copy at a time
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\AavinPlantAgent', [ref]$created)
if (-not $created) { Log 'Another copy is already running. Exiting.'; exit 0 }

foreach ($d in @($Cfg.watch, $Cfg.archive, $Cfg.errors)) { if ($d -and -not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null } }

# move a file into a folder without overwriting: report.csv -> report_20261222-101500.csv when the name is taken
function Move-Safe([string]$src, [string]$dir) {
  $name = [IO.Path]::GetFileName($src)
  $dest = Join-Path $dir $name
  if (Test-Path $dest) {
    $dest = Join-Path $dir ('{0}_{1:yyyyMMdd-HHmmss}{2}' -f [IO.Path]::GetFileNameWithoutExtension($name), (Get-Date), [IO.Path]::GetExtension($name))
  }
  Move-Item -LiteralPath $src -Destination $dest -Force
}

# the status code of a failed web call (0 when the server could not be reached)
function Status-Of($err) {
  try { return [int]$err.Exception.Response.StatusCode } catch { return 0 }
}
function Message-Of($err) {
  try {
    $sr = New-Object IO.StreamReader($err.Exception.Response.GetResponseStream())
    $j = $sr.ReadToEnd() | ConvertFrom-Json
    if ($j.error) { return [string]$j.error }
  } catch { }
  return $err.Exception.Message
}

function Send-File([IO.FileInfo]$f) {
  $bytes = [IO.File]::ReadAllBytes($f.FullName)
  $h = @{ Authorization = $Headers.Authorization; 'X-File-Name' = [Uri]::EscapeDataString($f.Name); 'X-File-Modified' = $f.LastWriteTimeUtc.ToString('o') }
  return Invoke-RestMethod -Uri "$Api/agent/files" -Method Post -Headers $h -ContentType 'application/octet-stream' -Body $bytes -TimeoutSec 120
}

Log "Agent $Version started. Watching $($Cfg.watch) -> $($Cfg.archive)"
$lastBeat = [DateTime]::MinValue
while ($true) {
  $pending = 0
  try {
    $files = @(Get-ChildItem -LiteralPath $Cfg.watch -File -ErrorAction Stop | Where-Object { $_.Name -notlike '~$*' -and $_.Name -notlike '*.tmp' -and $_.Name -notlike '*.part' })
    foreach ($f in $files) {
      # still being written? wait until it is quiet for 10 seconds and not locked
      if (((Get-Date) - $f.LastWriteTime).TotalSeconds -lt 10) { $pending++; continue }
      try { $s = [IO.File]::Open($f.FullName, 'Open', 'Read', 'None'); $s.Close() } catch { $pending++; continue }
      try {
        $r = Send-File $f
        Log "Sent $($f.Name): $($r.status) - $($r.message)"
        Move-Safe $f.FullName $Cfg.archive
      } catch {
        $code = Status-Of $_
        $why = Message-Of $_
        if ($code -ge 400 -and $code -lt 500 -and $code -ne 401 -and $code -ne 403 -and $code -ne 408 -and $code -ne 429) {
          # the server refused this file for good (empty, too big, ...): set it aside so it does not block the rest
          Log "Refused $($f.Name) ($code): $why - moved to the errors folder"
          Move-Safe $f.FullName $Cfg.errors
        } else {
          # key problem, server down, no internet: keep the file and try again next round
          Log "Could not send $($f.Name) ($code): $why - will retry"
          $pending++
        }
      }
    }
  } catch { Log "Watch folder problem: $($_.Exception.Message)" }

  if (((Get-Date) - $lastBeat).TotalSeconds -ge 60) {
    try {
      $body = @{ version = $Version; host = $env:COMPUTERNAME; pending = $pending } | ConvertTo-Json
      Invoke-RestMethod -Uri "$Api/agent/heartbeat" -Method Post -Headers $Headers -ContentType 'application/json' -Body $body -TimeoutSec 30 | Out-Null
      $lastBeat = Get-Date
    } catch { Log "Heartbeat failed ($(Status-Of $_)): $(Message-Of $_)" }
  }
  Start-Sleep -Seconds $Interval
}
