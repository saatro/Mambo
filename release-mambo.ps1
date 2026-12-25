# ==============================================================================
# MAMBO - Script de mise a jour (Front + Firebase Hosting + APK Release)
# Exemple v1.0.3 (front modifie) : .\release-mambo.ps1 -VersionName "1.0.3" -VersionCode 103 -DeployHosting
# Exemple finalisation v1.1.0     : .\release-mambo.ps1 -VersionName "1.1.0" -VersionCode 110 -DeployHosting
# ==============================================================================
param(
    [string]$VersionName = "1.0.3",
    [int]$VersionCode = 103,
    [switch]$DeployHosting,
    [switch]$SkipApk
)

$ErrorActionPreference = "Stop"

$RootDir     = "C:\mambo-livraison"
$ClientDir   = Join-Path $RootDir "client"
$AndroidDir  = Join-Path $ClientDir "android"
$JavaHome    = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
$TagName     = "v$VersionName"
$ReleaseDir  = Join-Path $RootDir "releases\$TagName"

Write-Host "=== 1. Build React (client) ===" -ForegroundColor Cyan
Set-Location $ClientDir
npm run build

$oldMatches = Select-String -Path (Join-Path $ClientDir "build\static\js\*.js") -Pattern "v1\.0\.0-android" -ErrorAction SilentlyContinue
if ($oldMatches) {
    throw "Reference v1.0.0-android detectee dans build\static\js."
}

if ($DeployHosting) {
    Write-Host "=== 2. Deploiement Firebase Hosting ===" -ForegroundColor Cyan
    Set-Location $RootDir
    firebase deploy --only hosting
}

if (-not $SkipApk) {
    Write-Host "=== 3. Configuration Java 17 ===" -ForegroundColor Cyan
    if (-not (Test-Path $JavaHome)) {
        throw "JDK 17 introuvable : $JavaHome"
    }
    $env:JAVA_HOME = $JavaHome
    $env:Path = "$env:JAVA_HOME\bin;$env:Path"
    java -version

    Write-Host "=== 4. Sync Capacitor & nettoyage lecture seule ===" -ForegroundColor Cyan
    Set-Location $ClientDir
    npx cap sync android

    $capBuildPath = Join-Path $ClientDir "node_modules\@capacitor\android\capacitor\build"
    if (Test-Path $capBuildPath) {
        attrib -R /S /D "$capBuildPath\*"
    }

    Write-Host "=== 5. Compilation Gradle assembleRelease ($TagName) ===" -ForegroundColor Cyan
    Set-Location $AndroidDir
    .\gradlew.bat --stop | Out-Null
    .\gradlew.bat clean assembleRelease `
        -PversionName=$VersionName `
        -PversionCode=$VersionCode `
        --no-daemon

    Write-Host "=== 6. Export APK ===" -ForegroundColor Cyan
    $apkCandidates = Get-ChildItem -Path (Join-Path $AndroidDir "app\build\outputs\apk\release") -Filter "*.apk" -Recurse -ErrorAction SilentlyContinue
    if (-not $apkCandidates -or $apkCandidates.Count -eq 0) {
        throw "Aucun APK release trouve."
    }

    New-Item -ItemType Directory -Path $ReleaseDir -Force | Out-Null
    $sourceApk = $apkCandidates | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $destApk   = Join-Path $ReleaseDir "app-release.apk"
    Copy-Item -Path $sourceApk.FullName -Destination $destApk -Force

    $hash   = (Get-FileHash -Path $destApk -Algorithm SHA256).Hash
    $sizeMB = [math]::Round((Get-Item $destApk).Length / 1MB, 2)

    Write-Host ""
    Write-Host "OK : $TagName pret ($sizeMB Mo)" -ForegroundColor Green
    Write-Host "Fichier : $destApk"
    Write-Host "SHA256  : $hash"
    Write-Host "URL GitHub Release attendue :"
    Write-Host "https://github.com/saatro/mambo-releases/releases/download/$TagName/app-release.apk"
}

Set-Location $RootDir