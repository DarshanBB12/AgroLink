AGROLINK EQUIPMENT PHOTO PACK
============================

This pack installs seven JPEGs into:
public\images\equipment\

Files:
- fertilizer-spreader.jpg
- power-weeder.jpg
- combine-harvester.jpg
- water-pump.jpg
- cultivator.jpg
- coffee-pulper.jpg
- tractor.jpg  (Mahindra 575 DI reference)

INSTALL
1. Extract this ZIP directly into the AgroLink project root (the folder that contains package.json and public\).
2. Open PowerShell in that project root.
3. Run:
   powershell -ExecutionPolicy Bypass -File .\INSTALL-AGROLINK-PHOTOS.ps1
4. The script downloads the source images from Wikimedia Commons, retrieves license/author metadata, and writes IMAGE-CREDITS.csv.
5. Review the photos and credits before committing/publishing.

IMPORTANT ACCURACY NOTES
- power-weeder.jpg uses a Commons image titled "Power tiller or cultivator" as a close motorized tillage reference; it is NOT verified as the exact power-weeder model.
- cultivator.jpg is an agricultural cultivator image; its tine count is NOT verified as nine.
- tractor.jpg is identified on Commons as a Mahindra 575 DI, but inspect the image before publishing.
- The script only replaces each target after the download succeeds. It does not modify code or database records.
- Internet access is required when running the installer.
