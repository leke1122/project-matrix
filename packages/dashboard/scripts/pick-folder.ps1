param(
  [string]$InitialDir = "",
  [string]$OutFile = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($OutFile)) {
  $OutFile = Join-Path $env:TEMP "project-matrix-folder-pick.txt"
}

if (Test-Path -LiteralPath $OutFile) {
  Remove-Item -LiteralPath $OutFile -Force -ErrorAction SilentlyContinue
}

Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()

$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = "Select project folder (with README)"
$dialog.ShowNewFolderButton = $false

if ($InitialDir -and (Test-Path -LiteralPath $InitialDir)) {
  $dialog.SelectedPath = $InitialDir
}

$result = $dialog.ShowDialog()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  if ($dialog.SelectedPath) {
    [System.IO.File]::WriteAllText($OutFile, $dialog.SelectedPath)
  }
}
