# Launches the live pilot/300 run. Copies the working gateway key from .env into this process only; never prints it.
# Usage: powershell -NoProfile -File scripts/live-run.ps1 -Out <dir> [-Preset pilot|all] [-Repeat N] [-Concurrency N] [-PromptSet v2|v3]
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Preset = 'pilot',
  [int]$Repeat = 1,
  [int]$Concurrency = 2,
  [string]$PromptSet = 'v3'
)
$ErrorActionPreference = 'Stop'
$line = Select-String -Path .env -Pattern '^GATEWAY_KEY_TEST=(.*)$' | Select-Object -First 1
if (-not $line) { throw 'GATEWAY_KEY_TEST is not set in .env' }
$env:MODEL_GATEWAY_TOKEN = $line.Matches[0].Groups[1].Value.Trim()
$env:MODEL_MODE = 'gateway'
$env:PROMPT_SET = $PromptSet
$env:MODEL_NO_TEMPERATURE = 'claude-sonnet-5-5'
node --env-file=.env --import tsx scripts/live-eval.ts --preset $Preset --repeat $Repeat --concurrency $Concurrency --out $Out
exit $LASTEXITCODE
