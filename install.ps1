param(
	[string]$AgentDir = "$env:USERPROFILE\.omp\agent"
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$hookDir = Join-Path $AgentDir "hooks\pre"
$moduleDir = Join-Path $hookDir "oh-my-omp"
$agentTarget = Join-Path $AgentDir "agents"

New-Item -ItemType Directory -Force -Path $moduleDir, $agentTarget | Out-Null

Copy-Item (Join-Path $root "src\oh-my-omp.ts") (Join-Path $hookDir "oh-my-omp.ts") -Force
Copy-Item (Join-Path $root "src\oh-my-omp\*.ts") $moduleDir -Force
Copy-Item (Join-Path $root "prompts\ultrawork.md") (Join-Path $moduleDir "ultrawork.md") -Force
Copy-Item (Join-Path $root "agents\planner.md") (Join-Path $agentTarget "planner.md") -Force

Write-Output "installed oh-my-omp into $AgentDir"
Write-Output "restart OMP, then run: /ulw status"
