$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
python -c "import flask" 2>$null
if ($LASTEXITCODE -ne 0) { python -m pip install -r requirements.txt; if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' } }
function Test-Ollama {
    try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2; return $true }
    catch { return $false }
}
if (-not (Test-Ollama)) {
    $ollama = Get-Command ollama -ErrorAction SilentlyContinue
    if ($ollama) {
        Write-Host 'Starting existing local Ollama installation...' -ForegroundColor Cyan
        $env:OLLAMA_HOST = '127.0.0.1:11434'
        $env:OLLAMA_NO_CLOUD = 'true'
        Start-Process -FilePath $ollama.Source -ArgumentList 'serve' -WindowStyle Hidden
        for ($attempt = 0; $attempt -lt 8; $attempt++) {
            Start-Sleep -Seconds 1
            if (Test-Ollama) { break }
        }
    }
}
if (Test-Ollama) { Write-Host 'Ollama is reachable.' -ForegroundColor Green }
else { Write-Warning 'Ollama was not reachable. Live results need Ollama; fixture mode is available.' }
Write-Host 'Airlock is starting at http://127.0.0.1:8765' -ForegroundColor Green
Write-Host 'Open that URL in your browser. Press Ctrl+C here when finished.'
python app.py
