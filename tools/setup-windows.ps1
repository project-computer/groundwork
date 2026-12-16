param(
    [switch]$Android,
    [switch]$SkipBuildTools
)

$ErrorActionPreference = 'Continue'

function Refresh-Path {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$machine;$user"
}

function Test-Cmd([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Install-Winget([string]$Id, [string[]]$ExtraArgs = @()) {
    Write-Host "Installing $Id ..."
    winget install --id $Id -e --accept-package-agreements --accept-source-agreements --silent @ExtraArgs
    Refresh-Path
}

if (-not (Test-Cmd winget)) {
    Write-Host "winget not found. Install 'App Installer' from the Microsoft Store first,"
    Write-Host "then re-run this script. Manual equivalents:"
    Write-Host "  Git          https://git-scm.com/download/win"
    Write-Host "  Node.js LTS  https://nodejs.org/en/download"
    Write-Host "  Rust         https://rustup.rs"
    Write-Host "  MSYS2        https://www.msys2.org"
    exit 1
}

if (-not (Test-Cmd git)) { Install-Winget 'Git.Git' }
if (-not (Test-Cmd node)) { Install-Winget 'OpenJS.NodeJS.LTS' }

if (Test-Cmd corepack) {
    Write-Host "Enabling pnpm via corepack ..."
    corepack enable
    corepack prepare pnpm@latest --activate
}
elseif (-not (Test-Cmd pnpm)) {
    Write-Host "corepack not found; install pnpm with: npm install -g pnpm"
}

if (-not (Test-Cmd cargo)) {
    Install-Winget 'Rustlang.Rustup'
    if (Test-Cmd rustup) {
        rustup default stable
    }
}

if (-not $SkipBuildTools) {
    $vsBuildTools = Test-Path "${env:ProgramFiles}\Microsoft Visual Studio\2022\BuildTools"
    if (-not $vsBuildTools) {
        Install-Winget 'Microsoft.VisualStudio.2022.BuildTools' @(
            '--override', '"--passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
        )
    }
}

Install-Winget 'Microsoft.EdgeWebView2Runtime'

if (-not (Test-Cmd make)) {
    Install-Winget 'MSYS2.MSYS2'
    $msysBash = "$env:SystemRoot\system32\bash.exe"
    $msys2Bash = 'C:\msys64\usr\bin\bash.exe'
    if (Test-Path $msys2Bash) {
        Write-Host "Installing make + zip into MSYS2 (first run can take a few minutes) ..."
        & $msys2Bash -lc 'pacman -Sy --noconfirm make zip'
        Refresh-Path
        $env:Path = "C:\msys64\usr\bin;$env:Path"
    }
    else {
        Write-Host "MSYS2 installed but bash not found yet; open MSYS2 once, then run:"
        Write-Host "  pacman -Sy make zip"
    }
}

try {
    Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' `
        -Name LongPathsEnabled -Value 1 -ErrorAction Stop
    Write-Host "Long paths enabled."
}
catch {
    Write-Host "Could not enable long paths (needs admin). Alternative: clone into a short path like C:\dev\groundwork and/or enable Windows Developer Mode."
}

if ($Android) {
    if (-not (Test-Cmd java)) {
        Install-Winget 'EclipseAdoptium.Temurin.17.JDK'
        $jdkRoot = "${env:ProgramFiles}\Eclipse Adoptium"
        $jdk = Get-ChildItem $jdkRoot -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -like 'jdk-17*' } |
            Sort-Object Name -Descending | Select-Object -First 1
        if ($jdk) {
            [Environment]::SetEnvironmentVariable('JAVA_HOME', $jdk.FullName, 'User')
            $env:JAVA_HOME = $jdk.FullName
            Write-Host "JAVA_HOME set (user) to $($jdk.FullName)"
        }
    }
    if (Test-Cmd rustup) {
        rustup target add aarch64-linux-android x86_64-linux-android
    }
    Write-Host ""
    Write-Host "Android SDK packages (install Android Studio from https://developer.android.com/studio,"
    Write-Host "or the command-line tools, then run):"
    Write-Host "  sdkmanager `"platform-tools`" `"platforms;android-37.1`" `"build-tools;37.0.0`" `"ndk;27.2.12479018`" `"cmdline-tools;latest`""
    Write-Host "Set ANDROID_HOME to your SDK dir (e.g. %LOCALAPPDATA%\Android\Sdk) if not automatic."
    Write-Host "Android Studio (Google.AndroidStudio via winget) is the easy GUI route."
}

Refresh-Path
Write-Host ""
Write-Host "=== Verification ==="
foreach ($pair in @(
    @('git', 'git --version'), @('node', 'node --version'), @('pnpm', 'pnpm --version'),
    @('cargo', 'cargo --version'), @('rustup', 'rustup --version')
)) {
    if (Test-Cmd $pair[0]) {
        $first = (Invoke-Expression $pair[1] 2>$null | Select-Object -First 1)
        Write-Host ("{0,-12} {1}" -f $pair[0], $first)
    }
    else {
        Write-Host ("{0,-12} MISSING" -f $pair[0])
    }
}
if (Test-Cmd make) {
    Write-Host ("{0,-12} {1}" -f 'make', ((make --version 2>$null | Select-Object -First 1)))
}
else {
    Write-Host "make         MISSING - use the MSYS2/Git Bash shell for make targets"
}
if ($Android -and (Test-Cmd java)) {
    Write-Host ("{0,-12} {1}" -f 'java', ((java -version 2>&1 | Select-Object -First 1)))
}

Write-Host ""
Write-Host "Next steps (new Git Bash / MSYS2 shell):"
Write-Host "  cd <repo> && make install && make dev     # web app"
Write-Host "  make tauri                                # desktop window"
if ($Android) {
    Write-Host "  make android                              # debug APK"
}
Write-Host "See docs/RUN.md for all commands and per-OS notes."
