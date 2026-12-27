[CmdletBinding()]
param([string]$DotNet, [switch]$NoRestore)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$base = Join-Path $PWD 'work/native'
New-Item -ItemType Directory -Force $base,outputs | Out-Null
if (-not $DotNet) {
    $local = Join-Path $base 'sdk/dotnet.exe'
    $DotNet = if (Test-Path -LiteralPath $local) { $local } else { (Get-Command dotnet.exe).Source }
}
$env:DOTNET_ROOT = Split-Path (Resolve-Path -LiteralPath $DotNet) -Parent
$env:DOTNET_CLI_HOME = Join-Path $base 'cli-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$env:DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE = '1'
$env:NUGET_PACKAGES = Join-Path $base 'packages'
$env:NUGET_HTTP_CACHE_PATH = Join-Path $base 'http-cache'
$project = 'native/windows/Dieji.csproj'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -ne ([xml](Get-Content -LiteralPath $project -Raw)).Project.PropertyGroup.Version) {
    throw 'Check the Windows version against package.json.'
}
& node build.mjs --native
if ($LASTEXITCODE) { throw 'Native frontend build failed.' }
if (!$NoRestore) {
    & $DotNet restore $project --configfile native/windows/NuGet.Config --runtime win-x64
    if ($LASTEXITCODE) { throw 'Windows restore failed.' }
}
# Include licenses for the exact set of restored runtime packages, inside the single EXE.
$assets = Get-Content native/windows/obj/project.assets.json -Raw | ConvertFrom-Json -AsHashtable
$runtime = $assets.project.frameworks['net10.0-windows'].downloadDependencies
$webview = $assets.libraries.Keys | Where-Object { $_ -like 'Microsoft.Web.WebView2/*' }
$notices = Join-Path $base 'windows-assets/notices.txt'
function Add-License($folder, $files) {
    foreach ($name in $files) {
        $file = Join-Path $env:NUGET_PACKAGES $folder $name
        $text = Get-Content -LiteralPath $file -Raw
        Add-Content -LiteralPath $notices -Encoding utf8NoBOM -Value ("`n`n" + $folder + '/' + $name + "`n`n" + $text)
    }
}
Add-License $webview @('LICENSE.txt','NOTICE.txt')
foreach ($pkg in $runtime) {
    $pinned = $pkg.version.TrimStart('[').Split(',')[0]
    $folder = $pkg.name + '/' + $pinned
    if ($pkg.name -eq 'Microsoft.NETCore.App.Runtime.win-x64') {
        Add-License $folder @('LICENSE.TXT','THIRD-PARTY-NOTICES.TXT')
    } elseif ($pkg.name -eq 'Microsoft.WindowsDesktop.App.Runtime.win-x64') {
        Add-License $folder @('LICENSE')
    }
}
if (!(Select-String -LiteralPath $notices -SimpleMatch 'Microsoft.NETCore.App.Runtime.win-x64/')) { throw 'Missing runtime notices.' }
& $DotNet publish $project --configuration Release --runtime win-x64 --self-contained true --no-restore --output "$base/publish" -p:UseSharedCompilation=false
if ($LASTEXITCODE) { throw 'Windows publish failed.' }
$out = "outputs/Dieji-$version-Windows-x64-preview.exe"
Copy-Item -LiteralPath "$base/publish/Dieji.exe" -Destination $out -Force
Copy-Item -LiteralPath $notices -Destination "outputs/Dieji-$version-NOTICES.txt" -Force
Get-FileHash $out
