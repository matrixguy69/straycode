# Runs everything CI runs, in the same order. Usage: ./scripts/check.ps1 [-SkipApp]
param([switch]$SkipApp)
$steps = @(
  @('Versions agree', { node scripts/version.mjs check }),
  @('Licences in the app', { node scripts/licences.mjs check }),
  @('Interface lint', { npm run --silent lint }),
  @('Interface types', { npm run --silent typecheck }),
  @('Interface tests', { npm test --silent }),
  @('Rust format', { cargo fmt --all --check }),
  @('Rust lint', { cargo clippy --locked --workspace --all-targets -- -D warnings }),
  @('Rust tests', { cargo test --locked --workspace }),
  @('npm audit', { npm audit --audit-level=moderate }),
  @('Rust dependencies', { cargo deny check })
)
if (-not $SkipApp) {
  $steps += , @('Build app', { npm run tauri build })
  $steps += , @('Test the real app', { npm run --silent test:e2e })
}
$failed = @()
foreach ($step in $steps) {
  Write-Host "`n== $($step[0])" -ForegroundColor Cyan
  & $step[1]
  if ($LASTEXITCODE -ne 0) { $failed += $step[0] }
}
if ($failed) { Write-Host "`nFailed: $($failed -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host "`nAll checks passed." -ForegroundColor Green
