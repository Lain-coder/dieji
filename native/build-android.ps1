[CmdletBinding()]
param([string]$Jdk = $env:JAVA_HOME)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not $Jdk) {
    $Jdk = (Get-ChildItem -LiteralPath HKLM:\SOFTWARE\JavaSoft\JDK -ErrorAction SilentlyContinue |
        ForEach-Object { (Get-ItemProperty -LiteralPath $_.PSPath).JavaHome } | Select-Object -Last 1)
}
if (-not $Jdk -or !(Test-Path -LiteralPath (Join-Path $Jdk 'bin/javac.exe'))) {
    throw 'Specify a JDK 21 home with -Jdk.'
}
$base = Join-Path $PWD 'work/native'
$cache = Join-Path $base 'cache'
$sign = Join-Path $base 'signing'
$build = Join-Path $base ('apk-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $cache,$sign,$build,"$build/classes","$build/dex","$build/tools",outputs | Out-Null
function Invoke-CheckedTool($tool, [string[]]$arguments) {
    & $tool @arguments
    if ($LASTEXITCODE -ne 0) { throw "Failed $tool (exit $LASTEXITCODE)" }
}
function Get-VerifiedFile($name, $url, $sha) {
    $dest = Join-Path $cache $name
    if (!(Test-Path -LiteralPath $dest)) {
        Invoke-CheckedTool curl.exe @('--fail','--show-error','--silent','--retry','2','--location','--max-time','900','--output',$dest,$url)
    }
    if ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $sha) {throw "Verify or replace $name in $cache"}
}
$google = 'https://dl.google.com/dl/android/maven2/com/android/tools'
Get-VerifiedFile 'aapt2.jar' "$google/build/aapt2/8.13.2-14304508/aapt2-8.13.2-14304508-windows.jar" '5DC730C3DC454B76D779A46036C06FD9C874039A31E22214434ECDBE64C3300A'
Get-VerifiedFile 'apksig.jar' "$google/build/apksig/8.13.2/apksig-8.13.2.jar" 'C070ED1394629D74641AA0906F60B2FFA1EE77E6366A1F93437F59717B1AEB89'
Get-VerifiedFile 'r8.jar' "$google/r8/8.13.25/r8-8.13.25.jar" '0D4F2F68C4FCBC9434EFF122F41FEB6FB1D98EFD2FAA530CEC1ABACAB1CEA03D'
Get-VerifiedFile 'android.jar' 'https://repo.maven.apache.org/maven2/org/robolectric/android-all/15-robolectric-12650502/android-all-15-robolectric-12650502.jar' '6C0670454F6FCEE9F1B17AA393E81D71BF26E7E6AE7C5777ED3924B062191D5B'
Invoke-CheckedTool node @('build.mjs','--native')
Invoke-CheckedTool tar.exe @('-xf',"$cache/aapt2.jar",'-C',$build,'aapt2.exe')
$aapt = Join-Path $build 'aapt2.exe'
Invoke-CheckedTool $aapt @('compile','--dir','native/android/res','-o',"$build/resources.zip")
Invoke-CheckedTool $aapt @('compile','--dir',"$base/res",'-o',"$build/icons.zip")
Invoke-CheckedTool $aapt @('link','-o',"$build/base.apk",'-I',"$cache/android.jar",'--manifest','native/android/AndroidManifest.xml','-A',"$base/android-assets","$build/resources.zip","$build/icons.zip")
$javac = Join-Path $Jdk 'bin/javac.exe'
$java = Join-Path $Jdk 'bin/java.exe'
$jar = Join-Path $Jdk 'bin/jar.exe'
Invoke-CheckedTool $javac @('-J-Duser.language=en','-encoding','UTF-8','--release','11','-classpath',"$cache/android.jar",'-d',"$build/classes",'native/android/MainActivity.java','native/android/Exports.java','native/android/DocumentWriter.java')
Invoke-CheckedTool $jar @('--create','--file',"$build/classes.jar",'-C',"$build/classes",'.')
Invoke-CheckedTool $java @('-Xmx1400m','-cp',"$cache/r8.jar",'com.android.tools.r8.D8','--min-api','28','--output',"$build/dex",'--lib',"$cache/android.jar",'--lib',$Jdk,"$build/classes.jar")
Invoke-CheckedTool $jar @('--update','--file',"$build/base.apk",'-C',"$build/dex",'classes.dex')
Invoke-CheckedTool $javac @('-encoding','UTF-8','-classpath',"$cache/apksig.jar;$build/classes",'-d',"$build/tools",'native/tools/SignPreview.java','native/tests/DocumentWriterTest.java')
Invoke-CheckedTool $java @('-cp',"$build/tools;$build/classes",'io.github.laincoder.dieji.preview.DocumentWriterTest')
# A separate preview key per Windows account, never an existing release credential.
$key = Join-Path $sign 'preview.p12'
$secret = Join-Path $sign 'password.dpapi'
if ((Test-Path -LiteralPath $secret) -and !(Test-Path -LiteralPath $key)) {
    throw 'Missing signing key. Recover the original preview key pair before building an upgrade.'
}
if (!(Test-Path -LiteralPath $secret)) {
    if (Test-Path -LiteralPath $key) {throw 'Missing password file. Recover the original preview key pair.'}
    $random = [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
    $encrypted = [System.Security.Cryptography.ProtectedData]::Protect($random,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($secret,$encrypted)
}
$pass = [System.Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($secret),$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
$env:DIEJI_PREVIEW_KEY = [Convert]::ToBase64String($pass)
try {
    if (!(Test-Path -LiteralPath $key)) {
        Invoke-CheckedTool (Join-Path $Jdk 'bin/keytool.exe') @('-genkeypair','-alias','dieji-local-preview','-keyalg','RSA','-keysize','3072','-validity','3650','-dname','CN=Dieji Local Preview','-keystore',$key,'-storetype','PKCS12','-storepass:env','DIEJI_PREVIEW_KEY','-keypass:env','DIEJI_PREVIEW_KEY')
    }
    Invoke-CheckedTool $java @('-cp',"$build/tools;$cache/apksig.jar",'SignPreview',"$build/base.apk","$build/signed.apk",$key)
} finally {
    $env:DIEJI_PREVIEW_KEY=$null
    [array]::Clear($pass,0,$pass.Length)
}
Invoke-CheckedTool $aapt @('dump','permissions',"$build/signed.apk")
Invoke-CheckedTool node @('native/tests/check-apk.mjs',"$build/signed.apk")
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
Copy-Item -LiteralPath "$build/signed.apk" -Destination "outputs/Dieji-$version-Android-preview.apk" -Force
Get-FileHash "outputs/Dieji-$version-Android-preview.apk"
