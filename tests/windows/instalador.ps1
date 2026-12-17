# Teste de ponta a ponta do instalador e da atualização no Windows (roda no GitHub Actions, veja
# .github/workflows/instalador.yml). Nada é publicado: a "atualização" vem de um servidor local.
#
#  1. Instala a versão A pela tela própria (clica em "Instalar") e espera o app abrir sozinho.
#  2. Abre o app A apontando para um servidor local que oferece a versão B. A tela de abertura tem que baixar,
#     instalar e reabrir o app já na versão B, antes de mostrar a janela principal.
#  3. Abre o desinstalador só para fotografar a tela dele (e cancela).
# Tira fotos da tela o tempo todo (pasta -Out) e falha se o app não terminar na versão B.
param(
  [Parameter(Mandatory)] [string] $A,
  [Parameter(Mandatory)] [string] $B,
  [Parameter(Mandatory)] [string] $Next,
  [Parameter(Mandatory)] [string] $Out
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int flags, int x, int y, int data, IntPtr extra);
}
'@

$script:n = 0
function Shot([string] $name) {
  $script:n++
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save((Join-Path $Out ('{0:D3}-{1}.png' -f $script:n, $name)), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
function Burst([string] $name, [double] $seconds, [int] $everyMs = 600, [scriptblock] $until = $null) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    Shot $name
    if ($until -and (& $until)) { return $true }
    Start-Sleep -Milliseconds $everyMs
  }
  return $false
}
function Log([string] $msg) { Write-Host "[teste] $msg" }

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\VideoMaking'
$appExe = Join-Path $installDir 'VideoMaking.exe'
$appPkg = Join-Path $installDir 'resources\app\package.json'
function InstalledVersion { if (Test-Path $appPkg) { (Get-Content $appPkg -Raw | ConvertFrom-Json).version } else { $null } }
function AppWindows { Get-Process VideoMaking -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } }

$dpi = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero).DpiX
Log "tela: $([System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Size) · DPI $dpi"
Shot 'area-de-trabalho'

# ---- 1. instalação nova --------------------------------------------------------------------------------------
$setupA = (Get-ChildItem $A -Filter '*.exe' | Select-Object -First 1).FullName
Log "instalando $setupA"
$p = Start-Process $setupA -PassThru
$hwnd = [IntPtr]::Zero
for ($i = 0; $i -lt 40 -and $hwnd -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 250; $p.Refresh(); $hwnd = $p.MainWindowHandle }
if ($hwnd -eq [IntPtr]::Zero) { Shot 'sem-janela'; throw 'A janela do instalador não apareceu.' }
Start-Sleep -Milliseconds 1200
Shot 'boas-vindas'
$r = New-Object Win+RECT
[void][Win]::GetWindowRect($hwnd, [ref] $r)
$w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
Log "janela do instalador: ${w}x${h} em ($($r.Left), $($r.Top))"
$scale = $w / 600.0
# clica no botão "Instalar" (centro em 300,276 na escala 100%)
[void][Win]::SetForegroundWindow($hwnd)
[void][Win]::SetCursorPos([int]($r.Left + 300 * $scale), [int]($r.Top + 276 * $scale))
Start-Sleep -Milliseconds 300
[Win]::mouse_event(0x2, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 80; [Win]::mouse_event(0x4, 0, 0, 0, [IntPtr]::Zero)
[void][Win]::SetCursorPos(5, 5)
$opened = Burst 'instalando' 90 500 { $p.HasExited -and (AppWindows) }
if (-not $p.HasExited) { Shot 'instalador-travado'; throw 'O instalador não terminou em 90 s (o botão Instalar funcionou?).' }
Log "instalador saiu com código $($p.ExitCode); versão instalada: $(InstalledVersion)"
if (-not (Test-Path $appExe)) { throw "O app não foi instalado em $installDir" }
if (-not $opened) { [void](Burst 'abrindo' 30 600 { AppWindows }) }
if (-not (AppWindows)) { throw 'O app não abriu sozinho depois de instalar.' }
Start-Sleep -Seconds 4
Shot 'app-aberto-apos-instalar'
Get-Process VideoMaking -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

# ---- 2. atualização antes de abrir ---------------------------------------------------------------------------
# Os nomes no latest.yml usam "-" no lugar de espaço (como na release do GitHub).
Get-ChildItem $B | Where-Object { $_.Name -like '* *' } | Rename-Item -NewName { $_.Name -replace ' ', '-' }
$server = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1' -WorkingDirectory $B -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2
$code = (Invoke-WebRequest 'http://127.0.0.1:8099/latest.yml' -UseBasicParsing).StatusCode
Log "servidor de atualização: HTTP $code`n$(Get-Content (Join-Path $B 'latest.yml') -Raw)"

$env:VM_UPDATE_URL = 'http://127.0.0.1:8099/'
Log "abrindo o app $(InstalledVersion) com atualização $Next disponível"
Start-Process $appExe
Remove-Item Env:VM_UPDATE_URL
$updated = Burst 'atualizando' 150 500 { ((InstalledVersion) -eq $Next) -and (AppWindows) -and -not (Get-Process 'VideoMaking*Setup*' -ErrorAction SilentlyContinue) }
if ($updated) { [void](Burst 'reaberto' 6 600) }
Shot 'depois-da-atualizacao'
$final = InstalledVersion
Log "versão instalada no fim: $final (esperado $Next)"
Get-ChildItem $env:APPDATA -Recurse -Filter 'updates.log' -ErrorAction SilentlyContinue | ForEach-Object { Log "---- $($_.FullName)"; Get-Content $_.FullName | ForEach-Object { Log $_ } }
Stop-Process $server -Force -ErrorAction SilentlyContinue
Get-Process VideoMaking -ErrorAction SilentlyContinue | Stop-Process -Force
if ($final -ne $Next) { throw "A atualização não aconteceu: ficou na versão $final." }
if (-not $updated) { throw 'Atualizou, mas o app não reabriu sozinho.' }
$logs = Get-ChildItem $env:APPDATA -Recurse -Filter 'updates.log' -ErrorAction SilentlyContinue | Get-Content -Raw
if ($logs -notmatch "aberto já atualizado para $([regex]::Escape($Next))") { throw 'O app reabriu, mas não percebeu que tinha acabado de atualizar (tela "Atualizado para a versão").' }

# ---- 3. desinstalador (só a foto) ----------------------------------------------------------------------------
try {
  $un = Get-ChildItem $installDir -Filter 'Uninstall*.exe' | Select-Object -First 1
  Start-Process $un.FullName
  Start-Sleep -Seconds 4
  Shot 'desinstalador'
  Get-Process 'Un_*', 'Au_*', 'Uninstall*' -ErrorAction SilentlyContinue | Stop-Process -Force
} catch { Log "desinstalador: $_" }
Log 'tudo certo'
