# Builds wifora-capture.exe next to its source. Needs Visual Studio with the C++ tools.
$ErrorActionPreference = 'Stop'

$installer = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$found = if (Test-Path $installer) { & $installer -latest -products * -find 'Common7\Tools\VsDevCmd.bat' }
if (-not $found) {
    $folders = Get-PSDrive -PSProvider FileSystem | ForEach-Object {
        "$($_.Root)Microsoft Visual Studio", "$($_.Root)Program Files\Microsoft Visual Studio"
    } | Where-Object { Test-Path $_ }
    $found = $folders | ForEach-Object { Get-ChildItem $_ -Filter VsDevCmd.bat -Recurse -Depth 6 -ErrorAction SilentlyContinue }
    $found = $found | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $found) { throw 'Visual Studio with the C++ tools was not found.' }

$objects = Join-Path ([IO.Path]::GetTempPath()) 'wifora-capture.obj'
$command = 'call "{0}" -arch=x64 >nul 2>nul && cl /nologo /std:c++17 /O2 /W4 /MT /EHsc /DNOMINMAX /DUNICODE "/Fo{1}" "/Fe{2}\wifora-capture.exe" "{2}\wifora-capture.cpp" ole32.lib avrt.lib' -f @($found)[0], $objects, $PSScriptRoot
$script = Join-Path ([IO.Path]::GetTempPath()) 'wifora-build.cmd'
Set-Content -Path $script -Value $command -Encoding ascii
cmd /d /c $script
if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
Write-Host "Built $PSScriptRoot\wifora-capture.exe"
