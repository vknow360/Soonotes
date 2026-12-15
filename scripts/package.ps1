$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$pkg = Get-Content -Raw 'package.json' | ConvertFrom-Json
$version = $pkg.version
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
& go build -tags production -trimpath "-ldflags=-H windowsgui -s -w -X main.appVersion=$version" -o build/bin/Soonotes.exe .
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
& node scripts/licenses.mjs
if ($LASTEXITCODE -ne 0) { throw 'License collection failed' }
$releaseDir = Join-Path (Get-Location) 'build/portable'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
Copy-Item -LiteralPath 'build/bin/Soonotes.exe' -Destination $releaseDir
Copy-Item -LiteralPath 'README.md' -Destination $releaseDir
Copy-Item -LiteralPath 'src/assets/fonts/OFL.txt' -Destination (Join-Path $releaseDir 'Fonts-OFL.txt')
Copy-Item -LiteralPath 'build/THIRD-PARTY-LICENSES.txt' -Destination $releaseDir
Copy-Item -LiteralPath 'examples/network.soonotes.json' -Destination $releaseDir
Compress-Archive -Path (Join-Path $releaseDir '*') -DestinationPath 'build/Soonotes-windows-x64.zip' -Force
Get-Item -LiteralPath 'build/bin/Soonotes.exe','build/Soonotes-windows-x64.zip' | Select-Object Name,Length
