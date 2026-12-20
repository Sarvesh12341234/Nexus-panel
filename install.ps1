$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host 'NexusPanel Windows installer'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js >=22.5.0 and <25.0.0 is required. Install a supported Node.js version and rerun this installer.' }
$nodeVersion = [version]((node -p "process.versions.node").Trim())
if ($nodeVersion -lt [version]'22.5.0' -or $nodeVersion -ge [version]'25.0.0') { throw "Node.js >=22.5.0 and <25.0.0 required; detected $nodeVersion" }
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { throw 'npm 10 or later is required. Reinstall Node.js with npm and rerun this installer.' }
$npmVersion = ((& $npm.Source --version) -split '\.')[0]
if ($LASTEXITCODE -ne 0 -or $npmVersion -notmatch '^\d+$' -or [int]$npmVersion -lt 10) { throw 'npm 10 or later is required.' }
Write-Host "Using Node.js $nodeVersion"
& $npm.Source ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
New-Item -ItemType Directory -Force -Path '.\data','.\servers','.\software','.\backups' | Out-Null
Write-Host 'Running NexusPanel first-run setup preparation...'
& $node.Source backend/cli.js setup-url --if-needed
if ($LASTEXITCODE -ne 0) { throw 'NexusPanel setup preparation failed.' }
Write-Host ''
Write-Host 'Start NexusPanel with: npm start'
Write-Host 'Windows supports panel management; game-server starts require Linux with ASF isolation.'
