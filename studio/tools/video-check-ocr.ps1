# 프레임 그림(jpg) 폴더를 읽어 글자 상자(윈도우 한국어 글자 인식)와 얼굴 상자(윈도우 얼굴 찾기)를 JSON으로 출력합니다. 인터넷을 쓰지 않습니다.
param([string]$Dir)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
foreach ($t in 'Windows.Media.Ocr.OcrEngine,Windows.Foundation','Windows.Media.FaceAnalysis.FaceDetector,Windows.Foundation','Windows.Storage.StorageFile,Windows.Storage','Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics','Windows.Globalization.Language,Windows.Globalization','Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics','Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics','Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams','Windows.Media.FaceAnalysis.DetectedFace,Windows.Foundation') { [void][Type]::GetType("$t,ContentType=WindowsRuntime") }
$m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $k = $m.MakeGenericMethod($type).Invoke($null, @($op)); [void]$k.Wait(-1); $k.Result }
$ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('ko'))
if (-not $ocr) { throw '한국어 글자 인식이 없습니다' }
$fd = Wait-Op ([Windows.Media.FaceAnalysis.FaceDetector]::CreateAsync()) ([Windows.Media.FaceAnalysis.FaceDetector])
$gray = [Windows.Graphics.Imaging.BitmapPixelFormat]::Gray8
$out = @()
foreach ($f in Get-ChildItem -LiteralPath $Dir -Filter *.jpg | Sort-Object Name) {
  $sf = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
  $st = Wait-Op ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = Wait-Op ($ocr.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $words = @(foreach ($l in $res.Lines) { foreach ($w in $l.Words) { @{ t = $w.Text; x = [int]$w.BoundingRect.X; y = [int]$w.BoundingRect.Y; w = [int]$w.BoundingRect.Width; h = [int]$w.BoundingRect.Height } } })
  $g = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert($bmp, $gray)
  $faces = @(foreach ($x in (Wait-Op ($fd.DetectFacesAsync($g)) ([System.Collections.Generic.IList[Windows.Media.FaceAnalysis.DetectedFace]]))) { $b = $x.FaceBox; @{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height } })
  $out += @{ f = $f.Name; W = $bmp.PixelWidth; H = $bmp.PixelHeight; words = $words; faces = $faces }
  $st.Dispose()
}
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
ConvertTo-Json @($out) -Depth 5 -Compress
