AgroLink equipment photo setup

1. Extract this package into your AgroLink project root (same folder as package.json).
2. Open PowerShell in the project root.
3. Run: Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
4. Run: .\downloadEquipmentPhotos.ps1
5. The downloader retrieves real, freely licensed photographs from Wikimedia Commons,
   saves them to public\images\equipment, and writes IMAGE-CREDITS.csv.
6. Copy the updated seedDemoData.js to backend\scripts\seedDemoData.js, replacing
   the previous seeder file.
7. Run: node backend/scripts/seedDemoData.js

The seeder stores frontend-relative image paths such as /images/equipment/tractor.jpg.
The download script can skip any search if it cannot find a suitable openly licensed image;
check IMAGE-CREDITS.csv and the folder before running the seeder.
The photo files are public sample imagery, not photographs of the actual listed owners'
machines. Verify license and attribution details before public/commercial use.
