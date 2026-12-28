# Ejecutar con PowerShell 7 después de compilar finance-preview.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 5174
$listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($listeners.Port -contains $port) {
    throw "El puerto $port está en uso. Se conserva el servidor existente."
}

$originalUrl = $env:WEEKORA_TEST_URL
Push-Location -LiteralPath $root
try {
    $env:WEEKORA_TEST_URL = "http://127.0.0.1:$port/"
    $server = Start-Process -FilePath node.exe -WindowStyle Hidden -PassThru -ArgumentList @(
        'node_modules/vite/bin/vite.js', '--mode', 'pulso-demo',
        '--host', '127.0.0.1', '--port', $port, '--strictPort', '--force'
    )
    try {
        $ready = $false
        for ($i = 0; $i -lt 60; $i++) {
            if ($server.HasExited) { throw 'Vite terminó antes de iniciar la demo.' }
            try {
                $response = Invoke-WebRequest -Uri $env:WEEKORA_TEST_URL -TimeoutSec 3 -NoProxy
                $ready = $response.StatusCode -eq 200
            } catch [System.Net.Http.HttpRequestException] {
                $ready = $false
            }
            if ($ready) { break }
            Start-Sleep -Milliseconds 500
        }
        if (!$ready) { throw 'La demo no respondió a tiempo.' }
        foreach ($test in @('bienvenida', 'iconos', 'productividad_pulso', 'finanzas_modelo')) {
            if ($server.HasExited) { throw 'Se cerró la demo.' }
            node "scripts/verificar_$test.mjs"
            if ($LASTEXITCODE -ne 0) { throw "Falló el recorrido de $test." }
        }
    } finally {
        if (!$server.HasExited) {
            Stop-Process -InputObject $server
            $server.WaitForExit()
        }
    }
} finally {
    $env:WEEKORA_TEST_URL = $originalUrl
    Pop-Location
}
