# Aavin plant agent. Sends every new file that appears in the watch folder to Aavin. The files are left where they are
# (the machine software keeps using them); a list of what was sent is kept in sent.json so nothing is sent twice.
# Runs forever (started by the scheduled task made by the setup file). Config: C:\AavinAgent\config.json
$ErrorActionPreference = 'Stop'
$Version = '2.0'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Cfg = Get-Content (Join-Path $Root 'config.json') -Raw | ConvertFrom-Json
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Api = ([string]$Cfg.apiUrl).TrimEnd('/')
$Headers = @{ Authorization = "Bearer $($Cfg.apiKey)" }
$Interval = [int]$Cfg.intervalSeconds; if ($Interval -lt 5) { $Interval = 30 }
$Filter = if ($Cfg.filter) { [string]$Cfg.filter } else { '*.xml' }
$Since = if ($Cfg.since) { [DateTime]::Parse([string]$Cfg.since).ToUniversalTime() } else { [DateTime]::MinValue }
$LogFile = Join-Path $Root 'agent.log'
$StateFile = Join-Path $Root 'sent.json'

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

# what has been sent: "full path|size|last write ticks" -> $true
$Sent = @{}
if (Test-Path $StateFile) { try { foreach ($k in (Get-Content $StateFile -Raw | ConvertFrom-Json)) { $Sent[[string]$k] = $true } } catch { Log 'sent.json could not be read; starting the list again (Aavin ignores files it already has).' } }
function Save-State { try { ConvertTo-Json -InputObject @($Sent.Keys) | Set-Content -Path $StateFile -Encoding UTF8 } catch { Log "Could not save sent.json: $($_.Exception.Message)" } }

function Status-Of($err) { try { return [int]$err.Exception.Response.StatusCode } catch { return 0 } }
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

Log "Agent $Version started. Watching $($Cfg.watch) for $Filter (files changed since $($Since.ToLocalTime().ToString('yyyy-MM-dd HH:mm')))"
$lastBeat = [DateTime]::MinValue
while ($true) {
  $pending = 0
  try {
    $files = @(Get-ChildItem -LiteralPath $Cfg.watch -Filter $Filter -File -Recurse -ErrorAction Stop | Where-Object { $_.LastWriteTimeUtc -ge $Since -and $_.Name -notlike '~$*' })
    $changed = $false
    foreach ($f in $files) {
      $key = '{0}|{1}|{2}' -f $f.FullName, $f.Length, $f.LastWriteTimeUtc.Ticks
      if ($Sent.ContainsKey($key)) { continue }
      # still being written? wait until it is quiet for 5 seconds and not locked
      if (((Get-Date) - $f.LastWriteTime).TotalSeconds -lt 5) { $pending++; continue }
      try { $s = [IO.File]::Open($f.FullName, 'Open', 'Read', 'ReadWrite'); $s.Close() } catch { $pending++; continue }
      try {
        $r = Send-File $f
        Log "Sent $($f.Name): $($r.status) - $($r.message)"
        $Sent[$key] = $true; $changed = $true
      } catch {
        $code = Status-Of $_
        $why = Message-Of $_
        if ($code -ge 400 -and $code -lt 500 -and $code -ne 401 -and $code -ne 403 -and $code -ne 408 -and $code -ne 429) {
          # the server refused this file for good (empty, too big, ...): do not try it again
          Log "Refused $($f.Name) ($code): $why - skipped"
          $Sent[$key] = $true; $changed = $true
        } else {
          # key problem, server down, no internet: try again next round
          Log "Could not send $($f.Name) ($code): $why - will retry"
          $pending++
        }
      }
    }
    if ($changed) { Save-State }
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
