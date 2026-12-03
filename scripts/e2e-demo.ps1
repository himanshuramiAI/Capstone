# Live demo scenario against a running stack (live model gateway): runs the five demo complaints through POST /v1/demo/run as a
# Manager, polls until each reaches a resting status, prints the outcome and agent latencies, then approves CMP-GOLD-0094 as a
# Team Lead and escalates CMP-900003 as a Manager. Reads no secrets: it uses the development role selector only.
# Run against a fresh seed (the five cases must still be RECEIVED). Usage: powershell -NoProfile -File scripts/e2e-demo.ps1
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:4000'
$ids = @('CMP-GOLD-0412', 'CMP-GOLD-0094', 'CMP-GOLD-1189', 'CMP-900003', 'CMP-900006')
$failures = 0

function Get-Token([string]$role) {
  (Invoke-RestMethod -Method Post -Uri "$base/v1/auth/dev-token" -ContentType 'application/json' -Body (@{ role = $role } | ConvertTo-Json)).token
}
function Invoke-Api([string]$method, [string]$path, [string]$token, $body = $null) {
  $h = @{ Authorization = "Bearer $token" }
  try {
    if ($null -ne $body) { return Invoke-RestMethod -Method $method -Uri "$base$path" -Headers $h -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 6) }
    return Invoke-RestMethod -Method $method -Uri "$base$path" -Headers $h
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    return [pscustomobject]@{ http_error = $code; body = $_.ErrorDetails.Message }
  }
}
function Check([string]$name, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Host "PASS  $name $detail" } else { Write-Host "FAIL  $name $detail"; $script:failures++ }
}

$mgr = Get-Token 'MANAGER'
$lead = Get-Token 'TEAM_LEAD'
$analyst = Get-Token 'ANALYST'

$before = $ids | ForEach-Object { (Invoke-Api GET "/v1/complaints/$_" $mgr).status }
Check 'all five demo cases start RECEIVED' (($before | Where-Object { $_ -ne 'RECEIVED' }).Count -eq 0) "($($before -join ', '))"

$denied = Invoke-Api POST '/v1/demo/run' $analyst @{ complaint_ids = @($ids[0]) }
Check 'Analyst cannot start the demo run (403)' ($denied.http_error -eq 403)

$sw = [Diagnostics.Stopwatch]::StartNew()
$run = Invoke-Api POST '/v1/demo/run' $mgr @{ complaint_ids = $ids }
Check 'Manager starts the five cases (202)' ($run.queued.Count -eq 5)

$rest = @('STP_APPROVED', 'HITL_PENDING', 'DISPATCHED', 'ESCALATED', 'PIPELINE_FAILED', 'IN_REVIEW', 'HUMAN_APPROVED')
$sawRunning = $false
$final = @{}
while ($sw.Elapsed.TotalSeconds -lt 240) {
  $pending = 0
  foreach ($id in $ids) {
    $d = Invoke-Api GET "/v1/complaints/$id" $mgr
    if ($d.agent_timeline | Where-Object { $_.status -eq 'RUNNING' }) { $sawRunning = $true }
    if ($rest -contains $d.status) { $final[$id] = $d } else { $pending++ }
  }
  if ($pending -eq 0) { break }
  Start-Sleep -Milliseconds 1500
}
Write-Host ("Wall time for all five: {0:N0} s" -f $sw.Elapsed.TotalSeconds)
Check 'monitor showed an agent RUNNING while the pipeline was in flight' $sawRunning
Check 'all five reached a resting status' ($final.Count -eq 5)

$expect = @{
  'CMP-GOLD-0412' = @{ status = 'DISPATCHED'; route = 'STP' }
  'CMP-GOLD-0094' = @{ status = 'HITL_PENDING'; route = 'HITL'; priority = 'P1'; vulnerable = $true }
  'CMP-GOLD-1189' = @{ status = 'HITL_PENDING'; route = 'HITL' }
  'CMP-900003'    = @{ status = 'HITL_PENDING'; route = 'HITL'; priority = 'P1' }
  'CMP-900006'    = @{ status = 'HITL_PENDING'; route = 'HITL' }
}
foreach ($id in $ids) {
  $d = $final[$id]
  if (-not $d) { Check "$id outcome" $false '(no result)'; continue }
  $lat = ($d.agent_timeline | ForEach-Object { "$($_.agent_id)=$($_.latency_ms)ms" }) -join ' '
  Write-Host ("  {0}: {1} route={2} prio={3} redress={4} auth={5} conf={6} reasons={7} | {8}" -f $id, $d.status, $d.route, $d.priority, $d.total_redress, $d.required_authority, $d.composite_confidence, ($d.gate.gate_reasons -join ','), $lat)
  $e = $expect[$id]
  Check "$id status/route" (($d.status -eq $e.status) -and ($d.route -eq $e.route)) "(want $($e.status)/$($e.route))"
  if ($e.priority) { Check "$id priority $($e.priority)" ($d.priority -eq $e.priority) }
  if ($e.vulnerable) { Check "$id vulnerable guardrail" (($d.vulnerable -eq $true) -and ($d.guardrails -contains 'VULNERABLE_CUSTOMER')) }
  $a = Invoke-Api GET "/v1/complaints/$id/audit" $mgr
  Check "$id audit chain valid" ($a.verification.valid -eq $true) "($($a.verification.events_checked) events)"
}

# HITL actions: the vulnerable case needs a Team Lead; an Analyst must be refused server-side.
$refused = Invoke-Api POST '/v1/reviews/CMP-GOLD-0094/approve' $analyst @{}
Check 'Analyst approve of CMP-GOLD-0094 refused (403)' ($refused.http_error -eq 403)
$approved = Invoke-Api POST '/v1/reviews/CMP-GOLD-0094/approve' $lead @{}
Check 'Team Lead approves CMP-GOLD-0094 and it is dispatched' ($approved.status -eq 'DISPATCHED') "(status $($approved.status) $($approved.http_error))"
$esc = Invoke-Api POST '/v1/reviews/CMP-900003/escalate' $mgr @{ reason = 'Legal threat: escalate to Investigations' }
Check 'CMP-900003 escalated to Investigations' ($esc.status -eq 'ESCALATED') "(status $($esc.status) $($esc.http_error))"
foreach ($id in @('CMP-GOLD-0094', 'CMP-900003')) {
  $a = Invoke-Api GET "/v1/complaints/$id/audit" $mgr
  Check "$id audit chain still valid after the action" ($a.verification.valid -eq $true)
}

Write-Host "Failures: $failures"
exit $failures
