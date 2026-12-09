param([ValidateSet('Install', 'Open')][string]$Action = 'Install', [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$Distro = 'Ubuntu-24.04'
$Port = 8765
$Caption = 'Flow Reels'

function Invoke-Linux {
    param([string[]]$LinuxArguments)
    & wsl.exe --distribution $Distro --cd '~' --exec @LinuxArguments
    if ($LASTEXITCODE -ne 0) {
        throw "Ubuntu завершилась с кодом $LASTEXITCODE. Подробности выше."
    }
}

function Get-StudioAddress {
    param([string]$StateFile)
    try {
        $url = (Get-Content -LiteralPath $StateFile -Raw).Trim()
        if ($url -match '^http://127\.0\.0\.1:[0-9]{1,5}$') {
            $response = Invoke-WebRequest -UseBasicParsing -Uri "$url/review.html" -TimeoutSec 2
            if ($response.StatusCode -eq 200 -and $response.Headers['Server'] -like 'FlowReelsStudio/*') {
                return "$url/"
            }
        }
    } catch {
        return
    }
}

try {
    $build = [int](Get-ItemPropertyValue -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name CurrentBuildNumber)
    if (($build -lt 19045) -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
        throw 'Нужна Windows 10 22H2 или Windows 11 на 64-разрядном компьютере с Intel или AMD.'
    }
    if ($Action -eq 'Install') {
        $archive = Join-Path $PSScriptRoot 'flow-reels.tar.gz'
        $installer = Join-Path $PSScriptRoot 'install.sh'
        if (!(Test-Path -LiteralPath $archive) -or !(Test-Path -LiteralPath $installer)) {
            throw 'Распакуйте весь ZIP и запустите Install-Flow-Reels из распакованной папки.'
        }
        $list = & wsl.exe --list --quiet
        $names = @($list | ForEach-Object { ($_ -replace "`0", '').Trim() })
        if ($Distro -notin $names) {
            Write-Host 'Windows запросит разрешение на установку Ubuntu. Нажмите «Да».'
            Write-Host 'Если Ubuntu попросит имя пользователя и пароль, придумайте их в её окне.'
            $process = Start-Process -FilePath wsl.exe -ArgumentList @('--install', '-d', $Distro) -Verb RunAs -Wait -PassThru
            if ($process.ExitCode -notin @(0, 3010)) {
                throw "Установка Ubuntu завершилась с кодом $($process.ExitCode)."
            }
            Write-Host 'Перезагрузите Windows, если она попросит. Откройте Ubuntu 24.04 через «Пуск», затем снова запустите Install-Flow-Reels.'
            exit 0
        }
        & wsl.exe --distribution $Distro --cd $PSScriptRoot --exec bash ./install.sh ./flow-reels.tar.gz
        if ($LASTEXITCODE -ne 0) {
            throw "Установка Flow Reels остановилась с кодом $LASTEXITCODE. Подробности выше."
        }
    }

    & wsl.exe --distribution $Distro --cd '~' --exec test -f flow-reels/.flow-reels-ready
    if ($LASTEXITCODE -ne 0) {
        throw 'Сначала запустите Install-Flow-Reels.cmd и дождитесь завершения установки.'
    }
    $linuxFolder = (Invoke-Linux -LinuxArguments @('realpath', 'flow-reels') | Select-Object -Last 1).Trim()
    $windowsFolder = (Invoke-Linux -LinuxArguments @('wslpath', '-w', $linuxFolder) | Select-Object -Last 1).Trim()
    $stateFile = Join-Path $windowsFolder 'exports\.studio\server.lock'
    $address = Get-StudioAddress -StateFile $stateFile
    if ($address) {
        Write-Host $address
        if (!$NoBrowser) { Start-Process $address }
        exit 0
    }

    $process = Start-Process -FilePath wsl.exe -ArgumentList @(
        '--distribution', $Distro, '--cd', '~', '--exec',
        './flow-reels/reel', 'studio', '--port', "$Port", '--no-open'
    ) -PassThru
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        $address = Get-StudioAddress -StateFile $stateFile
        if ($address) {
            Write-Host $address
            if (!$NoBrowser) { Start-Process $address }
            exit 0
        }
        if ($process.HasExited) {
            throw 'Студия остановилась при запуске. Посмотрите сообщение в окне Ubuntu.'
        }
        Start-Sleep -Seconds 1
    }
    throw "Студия не открылась. Посмотрите сообщение в окне Ubuntu."
} catch {
    Write-Host "$Caption - $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
