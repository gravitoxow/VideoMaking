# Escreve as fotos do teste no log da execução (JPEG em base64, linhas "FOTO|nome|parte|dados"), pulando as
# fotos quase iguais à anterior. Serve para conferir as telas sem baixar os artifacts.
param([Parameter(Mandatory)] [string] $Dir)
Add-Type -AssemblyName System.Drawing
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 60L
$last = $null
foreach ($f in Get-ChildItem $Dir -Filter '*.png' | Sort-Object Name) {
  $img = [System.Drawing.Image]::FromFile($f.FullName)
  $thumb = New-Object System.Drawing.Bitmap $img, 48, 36
  $sig = New-Object int[] (48 * 36)
  for ($y = 0; $y -lt 36; $y++) { for ($x = 0; $x -lt 48; $x++) { $c = $thumb.GetPixel($x, $y); $sig[$y * 48 + $x] = $c.R + $c.G + $c.B } }
  $thumb.Dispose()
  $diff = 999
  if ($last) { $sum = 0; for ($i = 0; $i -lt $sig.Length; $i++) { $sum += [math]::Abs($sig[$i] - $last[$i]) }; $diff = $sum / $sig.Length }
  if ($diff -lt 0.5) { $img.Dispose(); continue }
  $last = $sig
  $ms = New-Object System.IO.MemoryStream
  $img.Save($ms, $jpeg, $params)
  $img.Dispose()
  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $part = 0
  for ($i = 0; $i -lt $b64.Length; $i += 12000) {
    Write-Host ('FOTO|{0}|{1}|{2}' -f $f.BaseName, $part, $b64.Substring($i, [math]::Min(12000, $b64.Length - $i)))
    $part++
  }
}
