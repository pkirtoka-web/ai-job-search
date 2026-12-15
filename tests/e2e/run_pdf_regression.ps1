#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$OutputDirectory,
    [string]$CvSource,
    [string]$CoverSource,
    [object]$ExpectedCompanies
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$localConfig = Join-Path $PSScriptRoot 'pdf-regression.local.json'
$settings = if (Test-Path -LiteralPath $localConfig) { Get-Content -Raw -Encoding UTF8 -LiteralPath $localConfig | ConvertFrom-Json }
$OutputDirectory = if ($OutputDirectory) { $OutputDirectory } else { Join-Path $PSScriptRoot 'artifacts-v2' }
$CvSource = if ($CvSource) { (Resolve-Path $CvSource).Path } else { Join-Path $repo 'cv\main_example.tex' }
$CoverSource = if ($CoverSource) { (Resolve-Path $CoverSource).Path } elseif ($settings.coverSource) { Join-Path $repo $settings.coverSource } else { throw 'Provide -CoverSource for the document to verify.' }
$cvDir = Split-Path $CvSource -Parent
$coverDir = Split-Path $CoverSource -Parent
$cvName = Split-Path $CvSource -Leaf
$coverName = Split-Path $CoverSource -Leaf

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$OutputDirectory = (Resolve-Path $OutputDirectory).Path
$texmfVar = Join-Path $OutputDirectory 'texmf-var'
New-Item -ItemType Directory -Force -Path $texmfVar | Out-Null
$env:TEXMFVAR = $texmfVar

function Read-Utf8([string]$Path) { Get-Content -LiteralPath $Path -Raw -Encoding UTF8 }
function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw "FAIL: $Message" }
    Write-Output "PASS: $Message"
}
function Run-External([string]$File, [string[]]$ArgList) {
    & $File @ArgList
    if ($LASTEXITCODE -ne 0) { throw "FAIL: $File exited with $LASTEXITCODE" }
}

$cvFiles = @(Get-Item -LiteralPath $CvSource)
foreach ($file in $cvFiles) {
    $text = Read-Utf8 $file.FullName
    Assert-True ($text -notmatch '\\phone\b|\\email\b') "$($file.Name) has no FontAwesome contact macros"
    Assert-True ($text -match '\\input\{ats-contact\.tex\}') "$($file.Name) uses shared ATS contact block"
    Assert-True (($text | Select-String -Pattern '\\needspace\{[0-9]+\\baselineskip\}' -AllMatches).Matches.Count -ge 1) "$($file.Name) contains orphan protection"
}

$coverFiles = @(Get-Item -LiteralPath $CoverSource)
foreach ($file in $coverFiles) {
    $text = Read-Utf8 $file.FullName
    Assert-True (-not (($text.ToCharArray() | Where-Object { [int]$_ -eq 0x2014 }).Count)) "$($file.Name) has no em-dash"
}

Push-Location $cvDir
try { Run-External 'lualatex' @('-interaction=nonstopmode','-halt-on-error',"-output-directory=$OutputDirectory",$cvName) }
finally { Pop-Location }
Push-Location $coverDir
try { Run-External 'xelatex' @('-interaction=nonstopmode','-halt-on-error',"-output-directory=$OutputDirectory",$coverName) }
finally { Pop-Location }

$cvPdf = Join-Path $OutputDirectory ([IO.Path]::ChangeExtension($cvName, '.pdf'))
$coverPdf = Join-Path $OutputDirectory ([IO.Path]::ChangeExtension($coverName, '.pdf'))
foreach ($pdf in @($cvPdf,$coverPdf)) {
    Assert-True (Test-Path $pdf) "generated $([IO.Path]::GetFileName($pdf))"
    $stem = [IO.Path]::Combine($OutputDirectory, [IO.Path]::GetFileNameWithoutExtension($pdf))
    $txt = "$stem.txt"; $layout = "$stem.layout.txt"; $raw = "$stem.raw.txt"; $fonts = "$stem.fonts.txt"
    & pdffonts $pdf | Set-Content -LiteralPath $fonts -Encoding UTF8
    & pdftotext -enc UTF-8 $pdf $txt
    & pdftotext -layout -enc UTF-8 $pdf $layout
    & pdftotext -raw -enc UTF-8 $pdf $raw
    Assert-True ((Read-Utf8 $txt).Length -gt 100) "UTF-8 text extraction for $([IO.Path]::GetFileName($pdf))"
    Assert-True ((Read-Utf8 $layout).Length -gt 100) "layout extraction for $([IO.Path]::GetFileName($pdf))"
    Assert-True ((Read-Utf8 $raw).Length -gt 100) "raw extraction for $([IO.Path]::GetFileName($pdf))"
    Assert-True ((Read-Utf8 $fonts) -match 'emb') "pdffonts executed for $([IO.Path]::GetFileName($pdf))"
    Assert-True ((Read-Utf8 $txt) -notmatch 'MOBILE-ANDROID-ALT|Envelope') "no decorative contact glyph names in $([IO.Path]::GetFileName($pdf))"
}

$cvText = Read-Utf8 (Join-Path $OutputDirectory ([IO.Path]::ChangeExtension($cvName, '.layout.txt')))
if ($settings.phonePattern -and $settings.emailPattern) {
    Assert-True ($cvText -match $settings.phonePattern -and $cvText -match $settings.emailPattern) 'literal phone and email survive ATS extraction'
} else {
    Assert-True ($cvText -match 'Phone:\s*\+?[\d(]' -and $cvText -match 'Email:\s*[^\s@]+@[^\s@]+') 'phone and email survive ATS extraction'
}
if ($ExpectedCompanies) { $ExpectedCompanies = $ExpectedCompanies -split ';' } else { $ExpectedCompanies = $settings.companies }
$positions = @()
foreach ($company in $ExpectedCompanies) {
    Assert-True ($cvText -match [regex]::Escape($company)) "experience contains $company"
    $positions += $cvText.IndexOf($company)
}
$ordered = $true
for($j=1; $j -lt $positions.Count; $j++) { if($positions[$j] -le $positions[$j-1]) { $ordered = $false } }
Assert-True $ordered 'experience employers extract in declared order'
for($i=0; $i -lt $positions.Count; $i++) {
    $end = if($i -lt $positions.Count-1) { $positions[$i+1] } else { $cvText.Length }
    $segment = $cvText.Substring($positions[$i], $end-$positions[$i])
    Assert-True ($segment -match '(?m)\b(19|20)\d{2}\b|Present') "$($ExpectedCompanies[$i]) has period in extraction segment"
    Assert-True ($segment -match '(?m)^\s*[-•]' -or $segment -match '(?mi)\b(built|led|designed|delivered|defined|introduced|created|launched|owned)\b') "$($ExpectedCompanies[$i]) has achievement text in extraction segment"
}
if (Get-Command pdftoppm -ErrorAction SilentlyContinue) {
    & pdftoppm -png -r 120 $cvPdf (Join-Path $OutputDirectory 'cv-page')
    & pdftoppm -png -r 120 $coverPdf (Join-Path $OutputDirectory 'cover-page')
    Assert-True ((Get-ChildItem $OutputDirectory -Filter '*.png').Count -gt 0) 'rendered PDF pages for visual review'
} else { Write-Output 'PARTIAL: pdftoppm unavailable; visual rendering not executed' }

Write-Output 'PDF regression suite completed.'
Set-Content -LiteralPath (Join-Path $OutputDirectory 'QUALITY_GATE_READY.txt') -Value 'READY' -Encoding UTF8
