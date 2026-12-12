<#
.SYNOPSIS
Runs Crit's server on this PC with your Riot development key, then opens Crit against it.

.DESCRIPTION
You type the key in hidden. It goes only into the server's environment, and it is never shown,
logged or saved. The server listens on 127.0.0.1 only, so no other computer can reach it.
Keep this window open while you play. Closing it, or Ctrl+C, stops the server.

.PARAMETER Region
The platform the server crawls for stats and builds, such as LA2, BR1, NA1 or EUW1. By default,
the one the open League client is signed in to; without a client, the script asks.

.PARAMETER Server
The path to crit-server.exe. By default, the one next to this script.

.PARAMETER Crit
The path to Crit's program. By default, the installed Crit.
#>
param(
    [string]$Region,
    [string]$Server,
    [string]$Crit
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# The platform the League client is signed in to, such as LA2, from the client's own API. The
# client's port and password are on its command line. curl.exe (built into Windows) talks to it:
# Windows PowerShell's own web client cannot negotiate the client's TLS.
function Get-ClientRegion {
    $client = Get-CimInstance Win32_Process -Filter "Name = 'LeagueClientUx.exe'" -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $client -or -not $client.CommandLine) { return $null }
    $port = [regex]::Match($client.CommandLine, '--app-port=(\d+)').Groups[1].Value
    $token = [regex]::Match($client.CommandLine, '--remoting-auth-token=([^\s"]+)').Groups[1].Value
    if (-not $port -or -not $token) { return $null }
    foreach ($ask in @(
            @{ Path = '/riotclient/region-locale'; Field = 'region' },
            @{ Path = '/lol-chat/v1/me'; Field = 'platformId' })) {
        try {
            $body = curl.exe -sk --max-time 3 -u "riot:$token" "https://127.0.0.1:$port$($ask.Path)"
            $value = ($body | ConvertFrom-Json).($ask.Field)
            if ($value -is [string] -and $value) { return $value.ToUpperInvariant() }
        } catch {
            continue
        }
    }
    return $null
}

if (-not $Region) {
    $Region = Get-ClientRegion
    if ($Region) {
        Write-Host "Your League client is on $Region."
    } else {
        $Region = Read-Host 'Your server (LA2 for LAS, LA1 for LAN, BR1, NA1, EUW1...)'
    }
}
$Region = $Region.Trim().ToUpperInvariant()
if (-not $Region) { throw 'No server given.' }
$url = 'http://127.0.0.1:8787'
$serverProcess = $null

function Test-ServerAnswers {
    try {
        $null = Invoke-WebRequest "$url/healthz" -UseBasicParsing -TimeoutSec 1
        $true
    } catch {
        $false
    }
}

# League's game process also runs replays, and Crit may be working over either.
function Assert-NoGame {
    if (Get-Process -Name 'League of Legends' -ErrorAction SilentlyContinue) {
        throw 'League is in a game. Run this again after the game.'
    }
}

# Crit's per-user installer records where it put Crit's program.
function Find-Crit {
    $entry = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Crit' -ErrorAction SilentlyContinue
    $paths = @()
    if ($entry -and $entry.InstallLocation -and $entry.MainBinaryName) {
        $paths += Join-Path $entry.InstallLocation.Trim('"') $entry.MainBinaryName
    }
    $paths += Join-Path $env:LOCALAPPDATA 'Crit\crit-desktop.exe'
    $paths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}

# Prints what the server logged since the last call, with anything shaped like a key hidden.
function Show-ServerLog {
    foreach ($e in @(Get-Event -ErrorAction SilentlyContinue)) {
        if ($e.SourceIdentifier -like 'CritServer*' -and $e.SourceEventArgs.Data) {
            Write-Host ($e.SourceEventArgs.Data -replace 'RGAPI-[0-9A-Fa-f-]+', 'RGAPI-***')
        }
        Remove-Event -EventIdentifier $e.EventIdentifier
    }
}

try {
    if (-not $Server) { $Server = Join-Path $PSScriptRoot 'crit-server.exe' }
    if (-not (Test-Path -LiteralPath $Server -PathType Leaf)) {
        throw 'crit-server.exe is not next to this script. Unzip the whole crit-server-windows download into one folder, or pass -Server <path>.'
    }
    if (-not $Crit) { $Crit = Find-Crit }
    if (-not $Crit) {
        throw 'Crit is not installed. Install it, or pass -Crit <path to crit-desktop.exe>.'
    }
    if (Test-ServerAnswers) {
        throw "Something already answers on $url. Close the other server window, then run this again."
    }

    # Closing Crit waits until the server answers, so a server that fails leaves Crit as it was.
    $critName = [IO.Path]::GetFileNameWithoutExtension($Crit)
    $restart = [bool](Get-Process -Name $critName -ErrorAction SilentlyContinue)
    if ($restart) {
        Assert-NoGame
        if ((Read-Host 'Crit is running. Restart it with your server? [y/N]') -notmatch '^\s*y') {
            throw 'Crit was left running. Nothing changed.'
        }
    }

    $secure = Read-Host 'Riot development key (hidden)' -AsSecureString
    $key = (New-Object System.Net.NetworkCredential('', $secure)).Password.Trim()
    $secure.Dispose()
    if ($key -cnotmatch '^RGAPI-[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$') {
        throw 'That is not a Riot key. Copy the key that starts with RGAPI- from developer.riotgames.com.'
    }

    $data = Join-Path $env:LOCALAPPDATA 'Crit\dev'
    # Games crawled when Crit was called Rift come along.
    $before = Join-Path $env:LOCALAPPDATA 'Rift\dev'
    if ((Test-Path -LiteralPath $before) -and -not (Test-Path -LiteralPath $data)) {
        $null = New-Item -ItemType Directory -Force -Path (Split-Path $data)
        Move-Item -LiteralPath $before -Destination $data
        $db = Join-Path $data 'rift.db'
        if (Test-Path -LiteralPath $db) { Rename-Item -LiteralPath $db -NewName 'crit.db' }
    }
    $null = New-Item -ItemType Directory -Force -Path $data

    # The key goes into the server's environment only, never onto its command line or into a file.
    $start = New-Object System.Diagnostics.ProcessStartInfo $Server
    $start.WorkingDirectory = $data
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.EnvironmentVariables['RIOT_API_KEY'] = $key
    $start.EnvironmentVariables['CRIT_BIND'] = '127.0.0.1:8787'
    $start.EnvironmentVariables['CRIT_DB'] = Join-Path $data 'crit.db'
    $start.EnvironmentVariables['CRIT_CRAWL_REGION'] = $Region
    $start.EnvironmentVariables['NO_COLOR'] = '1'
    # Unset, RIOT_RATE_LIMITS falls back to a development key's limits.
    $start.EnvironmentVariables.Remove('RIOT_RATE_LIMITS')
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    $null = Register-ObjectEvent $process OutputDataReceived -SourceIdentifier CritServerOut
    $null = Register-ObjectEvent $process ErrorDataReceived -SourceIdentifier CritServerErr
    $null = $process.Start()
    $serverProcess = $process
    $start.EnvironmentVariables.Remove('RIOT_API_KEY')
    $key = $null
    $serverProcess.BeginOutputReadLine()
    $serverProcess.BeginErrorReadLine()

    Write-Host 'Starting the server...'
    $ready = $false
    for ($i = 0; $i -lt 60 -and -not $serverProcess.HasExited; $i++) {
        if (Test-ServerAnswers) { $ready = $true; break }
        Show-ServerLog
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) {
        if ($serverProcess.HasExited) { $serverProcess.WaitForExit() }
        Show-ServerLog
        throw 'The server did not start. Its log above says why.'
    }

    if ($restart) {
        Assert-NoGame
        Write-Host 'Closing Crit...'
        Get-Process -Name $critName -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Get-Process -Name $critName -ErrorAction SilentlyContinue | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
    }

    # Only this Crit gets the server's address, and never a RIOT_API_KEY set elsewhere on the PC.
    $open = New-Object System.Diagnostics.ProcessStartInfo $Crit
    $open.WorkingDirectory = Split-Path -Parent $Crit
    $open.UseShellExecute = $false
    $open.EnvironmentVariables['CRIT_STATS_URL'] = $url
    $open.EnvironmentVariables['CRIT_SERVER_URL'] = $url
    $open.EnvironmentVariables.Remove('RIOT_API_KEY')
    $null = [System.Diagnostics.Process]::Start($open)
    Write-Host "Crit is open with your server, which crawls $Region." -ForegroundColor Green
    Write-Host 'Keep this window open while you play. Close it, or press Ctrl+C, to stop the server.' -ForegroundColor Green

    while (-not $serverProcess.HasExited) {
        Show-ServerLog
        Start-Sleep -Milliseconds 500
    }
    $serverProcess.WaitForExit()
    Show-ServerLog
    throw 'The server stopped. Its log above says why.'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    # Closing the window stops the server too, because Windows ends every program attached to it.
    if ($serverProcess -and -not $serverProcess.HasExited) {
        try { $serverProcess.Kill() } catch { }
        Write-Host 'Server stopped.'
    }
}
