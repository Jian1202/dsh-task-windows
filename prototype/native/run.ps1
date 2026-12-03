param(
  [string]$ElectronPath,
  [string]$ElectronArchive
)

$ErrorActionPreference = 'Stop'
$runDir = Join-Path $PSScriptRoot ('.native-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $runDir
$currentResult = Join-Path $runDir 'result.json'

try {
  if (!$ElectronPath) {
    if (!$ElectronArchive) {
      $cache = Join-Path $env:LOCALAPPDATA 'electron\Cache'
      $cached = Get-ChildItem -LiteralPath $cache -Filter 'electron-v43.0.0-win32-x64.zip' -File -Recurse |
        Select-Object -First 1
      if ($null -eq $cached) { throw '请通过 -ElectronPath 指定开发版 electron.exe，或通过 -ElectronArchive 指定本地 zip。' }
      $ElectronArchive = $cached.FullName
    }
    $runtime = Join-Path $runDir 'runtime'
    Expand-Archive -LiteralPath $ElectronArchive -DestinationPath $runtime
    $ElectronPath = Join-Path $runtime 'electron.exe'
  }

  $electron = Get-Item -LiteralPath $ElectronPath
  if ($electron.Name -ine 'electron.exe' -or $electron.PSIsContainer) {
    throw '请选择开发版 electron.exe。'
  }
  $entrypoint = Join-Path $PSScriptRoot 'window-probe.cjs'
  $start = [System.Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $electron.FullName
  $start.Arguments = '"' + $entrypoint + '"'
  $start.WorkingDirectory = $runDir
  $start.UseShellExecute = $false
  $start.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
  $start.EnvironmentVariables['DSH_TASK_WINDOW_PROBE_DIR'] = $runDir
  $process = [System.Diagnostics.Process]::Start($start)
  try {
    if (!$process.WaitForExit(20000)) {
      $process.Kill($true)
      $process.WaitForExit()
      throw '原生窗口实验在 20 秒内没有结束。'
    }
    if (!(Test-Path -LiteralPath $currentResult)) {
      throw "Electron 未写入结果，退出码 $($process.ExitCode)。"
    }
    $complete = Join-Path $PSScriptRoot 'result.json'
    Copy-Item -LiteralPath $currentResult -Destination $complete -Force
    Get-Content -LiteralPath $complete -Encoding utf8
    if ($process.ExitCode -ne 0) { throw "实验失败，详细信息见 $complete。" }
  } finally {
    $process.Dispose()
  }
} finally {
  $resolved = (Resolve-Path -LiteralPath $runDir).ProviderPath
  $expectedParent = (Resolve-Path -LiteralPath $PSScriptRoot).ProviderPath
  if ((Split-Path -Path $resolved -Parent) -ne $expectedParent -or (Split-Path -Path $resolved -Leaf) -notmatch '^\.native-[0-9a-f]{32}$') {
    throw '临时路径校验失败。'
  }
  Remove-Item -LiteralPath $resolved -Recurse -Force
}
