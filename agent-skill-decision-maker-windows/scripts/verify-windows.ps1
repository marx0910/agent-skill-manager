[CmdletBinding()]
param(
    [string] $AppPath,
    [ValidateSet('x64', 'arm64')]
    [string] $Architecture = $(if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' })
)

$ErrorActionPreference = 'Stop'
if (-not $AppPath) {
    $AppPath = Join-Path $PSScriptRoot "..\dist\win-$Architecture-unpacked\Agent skill manager.exe"
}
$AppPath = (Resolve-Path -LiteralPath $AppPath).Path
$Report = Join-Path ([IO.Path]::GetTempPath()) ('agent-skill-manager-' + [guid]::NewGuid().ToString('N') + '.json')

try {
    # Start-Process builds one command-line string, so quote the report argument for profiles with spaces.
    $ArgumentList = @('--smoke-test', ('"--smoke-report={0}"' -f $Report))
    $Process = Start-Process -FilePath $AppPath -ArgumentList $ArgumentList -PassThru
    if (-not $Process.WaitForExit(35000)) {
        $Process.Kill()
        throw 'The packaged application did not exit within 35 seconds.'
    }
    if (-not (Test-Path -LiteralPath $Report)) {
        throw "The packaged application did not write a report. Exit code $($Process.ExitCode)."
    }
    $Result = Get-Content -LiteralPath $Report -Raw | ConvertFrom-Json
    if ($Process.ExitCode -ne 0 -or $Result.event -ne 'smoke_passed' -or $Result.tools -ne 15) {
        throw "The packaged application reported $($Result.event) $($Result.code). Exit code $($Process.ExitCode)."
    }
    Write-Output 'PASS packaged Windows executable started its embedded runtime and found 15 Agent adapters.'
}
finally {
    if (Test-Path -LiteralPath $Report) { Remove-Item -LiteralPath $Report -Force }
}
