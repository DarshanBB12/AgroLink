# AgroLink: download real equipment photographs from Wikimedia Commons.
# Run this from the AgroLink project root in PowerShell.
$ErrorActionPreference = "Stop"

$targetDir = Join-Path (Get-Location) "public\images\equipment"
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

$items = @(
  @{ File = "tractor.jpg"; Query = "Indian agricultural tractor" },
  @{ File = "rotavator.jpg"; Query = "agricultural tractor rotavator" },
  @{ File = "paddy-transplanter.jpg"; Query = "rice transplanter India" },
  @{ File = "power-tiller.jpg"; Query = "power tiller agricultural machine" },
  @{ File = "mini-harvester.jpg"; Query = "mini agricultural harvester" },
  @{ File = "boom-sprayer.jpg"; Query = "agricultural boom sprayer tractor" },
  @{ File = "seed-drill.jpg"; Query = "tractor mounted seed drill" },
  @{ File = "disc-plough.jpg"; Query = "agricultural disc plough" },
  @{ File = "coffee-pulper.jpg"; Query = "coffee pulping machine agriculture" },
  @{ File = "mini-tractor.jpg"; Query = "small agricultural tractor India" },
  @{ File = "cultivator.jpg"; Query = "agricultural cultivator tractor implement" },
  @{ File = "water-pump.jpg"; Query = "agricultural irrigation water pump" },
  @{ File = "combine-harvester.jpg"; Query = "combine harvester agricultural field" },
  @{ File = "power-weeder.jpg"; Query = "agricultural power weeder machine" },
  @{ File = "fertilizer-spreader.jpg"; Query = "tractor fertilizer spreader machine" }
)

$credits = @()
$headers = @{ "User-Agent" = "AgroLinkDemoSeeder/1.0 (educational project)" }

foreach ($item in $items) {
  $query = [uri]::EscapeDataString("filetype:bitmap " + $item.Query)
  $api = "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=$query&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=1200&format=json"
  Write-Host "Searching Commons for $($item.Query)..."

  try {
    $result = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 45
    $pages = @()
    if ($result.query.pages) {
      $pages = @($result.query.pages.PSObject.Properties | ForEach-Object { $_.Value })
    }

    $chosen = $null
    foreach ($page in $pages) {
      if (-not $page.imageinfo -or -not $page.imageinfo[0].thumburl) { continue }
      $meta = $page.imageinfo[0].extmetadata
      $license = if ($meta.LicenseShortName) { $meta.LicenseShortName.value } else { "License not stated in API response" }
      if ($license -match "CC0|CC BY|CC-BY|Public domain|PD") {
        $chosen = $page
        break
      }
    }

    if (-not $chosen) {
      Write-Warning "No suitable freely licensed image found for $($item.File). It was skipped."
      continue
    }

    $info = $chosen.imageinfo[0]
    $destination = Join-Path $targetDir $item.File
    Invoke-WebRequest -Uri $info.thumburl -OutFile $destination -Headers $headers -TimeoutSec 60

    $meta = $info.extmetadata
    $author = if ($meta.Artist) { ($meta.Artist.value -replace '<[^>]+>', '' -replace '&nbsp;', ' ').Trim() } else { "Author not listed" }
    $license = if ($meta.LicenseShortName) { $meta.LicenseShortName.value } else { "See source page" }
    $sourcePage = $info.descriptionurl
    $credits += [pscustomobject]@{
      LocalFile = $item.File
      EquipmentSearch = $item.Query
      CommonsFile = $chosen.title
      Author = $author
      License = $license
      SourcePage = $sourcePage
    }
    Write-Host "Downloaded $($item.File) from $($chosen.title)" -ForegroundColor Green
  }
  catch {
    Write-Warning "Could not download $($item.File): $($_.Exception.Message)"
  }
}

$creditsPath = Join-Path $targetDir "IMAGE-CREDITS.csv"
$credits | Export-Csv -Path $creditsPath -NoTypeInformation -Encoding UTF8

Write-Host ""
Write-Host "Finished. Photos saved in: $targetDir" -ForegroundColor Cyan
Write-Host "Attribution list saved in: $creditsPath" -ForegroundColor Cyan
Write-Host "Check the CSV and confirm each image matches its equipment before publishing."
