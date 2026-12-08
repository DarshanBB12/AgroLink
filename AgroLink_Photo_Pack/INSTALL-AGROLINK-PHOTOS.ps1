$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot 'public\images\equipment'
New-Item -ItemType Directory -Force -Path $target | Out-Null

# Wikimedia Commons file titles. The script asks Commons for each original URL
# and license metadata, downloads to a temporary file, then replaces the target.
$items = @(
    @{ Name='fertilizer-spreader.jpg'; Title='Ford Tractor with Cavallo pxt 490 Fertilizer Spreader.jpg'; Note='Fertilizer spreader attached to a tractor' },
    @{ Name='power-weeder.jpg'; Title='Power tiller or cultivator.jpg'; Note='Motorized power tiller/cultivator reference; not a verified exact power-weeder model' },
    @{ Name='combine-harvester.jpg'; Title='Combine harvester.jpg'; Note='New Holland TC56 combine harvester; public domain' },
    @{ Name='water-pump.jpg'; Title='Water pumping machine.jpg'; Note='Petrol-powered agricultural irrigation pump' },
    @{ Name='cultivator.jpg'; Title='Agriculture Cultivator 01.jpg'; Note='Agricultural cultivator; tine count not verified as nine' },
    @{ Name='coffee-pulper.jpg'; Title='Coffee pulper machine-1-keeraikkadu puthur-yercaud-salem-India.jpg'; Note='Coffee pulper machine, Yercaud, India' },
    @{ Name='tractor.jpg'; Title='Mahindra 575 Di -Tamil girl watching sunset at a village sugar cane field and palm trees sitting barefoot in pink Sari on a red tractor - Tamil Nadu village gas station with her mobile phone - myindiaexperience -feature story photo.jpg'; Note='Mahindra 575 DI tractor, Wikimedia Commons category/file metadata identifies exact model' }
)

$credits = @('Filename,Commons file title,Author,License,License URL,Source page,Notes')
$headers = @{ 'User-Agent' = 'AgroLink educational demo photo installer/1.0 (PowerShell)' }
foreach ($item in $items) {
    Write-Host "Downloading $($item.Name)..." -ForegroundColor Cyan
    $api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata&titles=' + [uri]::EscapeDataString('File:' + $item.Title)
    $metaResponse = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 45
    $page = $metaResponse.query.pages.PSObject.Properties.Value | Select-Object -First 1
    if (-not $page.imageinfo -or -not $page.imageinfo[0].url) { throw "Could not find image on Commons: $($item.Title)" }
    $info = $page.imageinfo[0]
    $ext = $info.extmetadata
    $author = if ($ext.Artist) { ($ext.Artist.value -replace '<[^>]+>','' -replace '\s+',' ').Trim() } else { 'Not listed' }
    $license = if ($ext.LicenseShortName) { $ext.LicenseShortName.value } else { 'Check source page' }
    $licenseUrl = if ($ext.LicenseUrl) { $ext.LicenseUrl.value } else { '' }
    $sourcePage = 'https://commons.wikimedia.org/wiki/' + [uri]::EscapeDataString('File:' + $item.Title).Replace('%3A', ':')
    $temp = Join-Path $target ($item.Name + '.download')
    Invoke-WebRequest -Uri $info.url -OutFile $temp -Headers $headers -TimeoutSec 90
    $bytes = [System.IO.File]::ReadAllBytes($temp)
    if ($bytes.Length -lt 5000 -or ($bytes[0] -ne 0xFF -or $bytes[1] -ne 0xD8)) {
        Remove-Item $temp -Force -ErrorAction SilentlyContinue
        throw "Downloaded file did not look like a JPEG: $($item.Name)"
    }
    Move-Item $temp (Join-Path $target $item.Name) -Force
    $credits += '"{0}","{1}","{2}","{3}","{4}","{5}","{6}"' -f $item.Name,$item.Title.Replace('"','""'),$author.Replace('"','""'),$license,$licenseUrl,$sourcePage,$item.Note
    Write-Host "Saved $($item.Name) ($license)" -ForegroundColor Green
}
$credits | Set-Content -Path (Join-Path $target 'IMAGE-CREDITS.csv') -Encoding UTF8
Write-Host "`nAll 7 images installed in: $target" -ForegroundColor Green
Write-Host 'Review IMAGE-CREDITS.csv and verify image suitability before publishing.' -ForegroundColor Yellow
