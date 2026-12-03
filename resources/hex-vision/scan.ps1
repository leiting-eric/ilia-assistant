param([string]$ImagePath, [int]$OverlayProcessId = 0)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)

function Emit($frame) {
    [Console]::WriteLine((ConvertTo-Json -InputObject $frame -Depth 6 -Compress))
}

try {
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName Microsoft.VisualBasic
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    Add-Type -Path (Join-Path $PSScriptRoot 'VisibleCards.cs') -ReferencedAssemblies System.Drawing
    $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
    $language = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages |
        Where-Object { $_.LanguageTag -match '^zh-(Hans|CN)' } | Select-Object -First 1
    if (!$language) { Emit @{error='missing-chinese-ocr'}; exit 1 }
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if (!$engine) { Emit @{error='missing-chinese-ocr'}; exit 1 }
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
} catch {
    Emit @{error='ocr-initialization'; detail=$_.Exception.Message}; exit 1
}

function Await($operation, [Type]$resultType) {
    $task=$asTask.MakeGenericMethod($resultType).Invoke($null,@($operation))
    if (!$task.Wait(8000)) { throw 'OCR timed out' }
    return $task.Result
}

function Read-Titles($strip, [int]$count) {
    $bytes = New-Object IO.MemoryStream
    try {
        $strip.Save($bytes,[Drawing.Imaging.ImageFormat]::Bmp)
        $bytes.Position = 0
        $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($bytes)
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        try {
            $ocr = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
            $rows = @(); for ($i=0; $i -lt $count; $i++) { $rows += '' }
            foreach ($line in $ocr.Lines) {
                foreach ($word in $line.Words) {
                    $index = [Math]::Floor(($word.BoundingRect.Y+$word.BoundingRect.Height/2)*$count/$strip.Height)
                    if ($index -ge 0 -and $index -lt $count) { $rows[$index] += $word.Text }
                }
            }
            for ($i=0; $i -lt $count; $i++) {
                $rows[$i]=[Microsoft.VisualBasic.Strings]::StrConv($rows[$i],[Microsoft.VisualBasic.VbStrConv]::SimplifiedChinese,2052)
            }
            return ,$rows
        } finally { $bitmap.Dispose() }
    } finally {
        if ($ras) { $ras.Dispose() }
        $bytes.Dispose()
    }
}

function Read-Panel($screen, [int]$height, [int]$offset) {
    $centers = @([VisibleCards]::Find($screen,$height,$offset))
    if ($centers.Count -eq 0) { $script:cachedKey=$null; return @{titles=@()} }
    $key=[VisibleCards]::TitleKey($screen,$height,$offset,$centers)
    if ($key -eq $script:cachedKey) { return $script:cachedFrame }
    $strip = [VisibleCards]::Titles($screen,$height,$offset,$centers,560)
    try {
        $rows=Read-Titles $strip $centers.Length
        $alternate=@()
        if ($height -lt 720) {
            $small=[VisibleCards]::Titles($screen,$height,$offset,$centers,420)
            try { $alternate=Read-Titles $small $centers.Length } finally { $small.Dispose() }
        }
        $focusedStrip=[VisibleCards]::FocusedTitles($screen,$height,$offset,$centers)
        try { $focused=Read-Titles $focusedStrip $centers.Length } finally { $focusedStrip.Dispose() }
        $script:cachedFrame=@{titles=$rows;alternate=$alternate;focused=$focused}
        $script:cachedKey=$key
        return $script:cachedFrame
    } finally { $strip.Dispose() }
}

if ($ImagePath) {
    $screen = [Drawing.Bitmap]::FromFile((Resolve-Path -LiteralPath $ImagePath).Path)
    try { Emit (Read-Panel $screen $screen.Height 0) } finally { $screen.Dispose() }
    exit 0
}
$owner=if ($OverlayProcessId) { [Diagnostics.Process]::GetProcessById($OverlayProcessId) }
while (!$owner -or !$owner.HasExited) {
    try {
        $bounds = [VisibleCards]::Client($OverlayProcessId)
        if ($bounds.IsEmpty) { $script:cachedKey=$null; Emit @{titles=@()}; Start-Sleep -Milliseconds 1000; continue }
        $screen=[VisibleCards]::Capture($bounds)
        try { $frame=Read-Panel $screen $bounds.Height ([VisibleCards]::Offset($bounds.Height)) }
        finally { $screen.Dispose() }
        $frame.bounds=@{x=$bounds.X; y=$bounds.Y; width=$bounds.Width; height=$bounds.Height}
        Emit $frame
        if ($frame.titles.Count) { Start-Sleep -Milliseconds 470 } else { Start-Sleep -Milliseconds 850 }
    } catch {
        Emit @{error='capture'; detail=$_.Exception.Message}
        Start-Sleep -Seconds 2
    }
}
