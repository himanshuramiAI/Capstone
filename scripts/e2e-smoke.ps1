# End-to-end smoke test against the running compose stack (127.0.0.1 only). Live model gateway, synthetic data.
# Usage: powershell -File scripts/e2e-smoke.ps1
$ErrorActionPreference = 'Stop'
$b = 'http://127.0.0.1:4000'
$fail = 0
function Check($name, $ok, $detail = '') {
  if ($ok) { Write-Host "PASS  $name $detail" } else { Write-Host "FAIL  $name $detail"; $script:fail++ }
}
function Tok($role) { @{ Authorization = "Bearer $((Invoke-RestMethod -Method Post "$b/v1/auth/dev-token" -ContentType 'application/json' -Body (@{ role = $role } | ConvertTo-Json)).token)" } }
function Api($method, $path, $h, $body = $null) {
  $p = @{ Method = $method; Uri = "$b$path"; Headers = $h; ContentType = 'application/json' }
  if ($null -ne $body) { $p.Body = ($body | ConvertTo-Json -Depth 5) }
  Invoke-RestMethod @p
}

$mgr = Tok 'MANAGER'; $tl = Tok 'TEAM_LEAD'; $an = Tok 'ANALYST'
Check 'API health' ((Invoke-RestMethod "$b/healthz").status -eq 'ok')
Check 'Workbench up' ((Invoke-WebRequest http://127.0.0.1:3000 -UseBasicParsing).StatusCode -eq 200)
Check 'unauthenticated request refused' ($(try { Invoke-RestMethod "$b/v1/complaints"; $false } catch { $_.Exception.Response.StatusCode.value__ -eq 401 }))

$gold = (Api GET '/v1/complaints?q=CMP-GOLD&page_size=20' $mgr).items
Check 'gold cases seeded' ($gold.Count -ge 3) "($($gold.Count) found)"

$null = Api POST '/v1/batch/run' $mgr @{ limit = 300; concurrency = 4 }
$deadline = (Get-Date).AddSeconds(240)
do {
  Start-Sleep 5
  $inflight = 0
  foreach ($st in 'RECEIVED', 'TRIAGED', 'EVIDENCED', 'POLICY_ASSESSED', 'DRAFTED', 'GATE_EVALUATED') {
    $inflight += (Api GET "/v1/complaints?status=$st&page_size=1" $mgr).total
  }
} while ($inflight -gt 0 -and (Get-Date) -lt $deadline)
Check 'batch pipeline drained' ($inflight -eq 0) "(in-flight=$inflight)"

$s = Api GET '/v1/summary' $mgr
Write-Host ($s | ConvertTo-Json -Depth 4 -Compress)

foreach ($id in 'CMP-GOLD-0412', 'CMP-GOLD-1189', 'CMP-GOLD-0094') {
  $d = Api GET "/v1/complaints/$id" $mgr
  Write-Host "      $id status=$($d.status) route=$($d.route) priority=$($d.priority) redress=$($d.total_redress) authority=$($d.required_authority)"
}
$g1 = Api GET '/v1/complaints/CMP-GOLD-0412' $mgr
Check 'GOLD-0412 straight-through' ($g1.status -eq 'DISPATCHED')
$g94 = Api GET '/v1/complaints/CMP-GOLD-0094' $mgr
Check 'GOLD-0094 hard stop to human, P1' ($g94.status -eq 'HITL_PENDING' -and $g94.priority -eq 'P1')

foreach ($id in 'CMP-GOLD-0412', 'CMP-GOLD-1189', 'CMP-GOLD-0094') {
  $a = Api GET "/v1/complaints/$id/audit" $mgr
  Check "$id audit chain valid" ($a.verification.valid -eq $true) "(events=$($a.verification.events_checked))"
}

# Role enforcement on the review path
$refused = try { Api POST '/v1/reviews/CMP-GOLD-0094/approve' $an @{}; $false } catch { $_.Exception.Response.StatusCode.value__ -in 403, 409 }
Check 'Analyst cannot approve a TEAM_LEAD case' $refused
$ok = try { $r = Api POST '/v1/reviews/CMP-GOLD-0094/approve' $tl @{}; $true } catch { Write-Host "      approve error: $($_.Exception.Message)"; $false }
Check 'Team Lead approves and dispatches GOLD-0094' $ok

# New complaint through intake
$new = Api POST '/v1/complaints' $mgr @{ customer_id = 'CUST-000412'; channel = 'EMAIL'; raw_text = 'I was charged an overdraft fee of 35 pounds although my account was in credit. Please refund it.' }
Start-Sleep 8
$nd = Api GET "/v1/complaints/$($new.complaint_id)" $mgr
Check 'new complaint processed' ($nd.status -ne 'RECEIVED') "($($new.complaint_id) -> $($nd.status))"

Write-Host "`nFailures: $fail"
exit $fail
