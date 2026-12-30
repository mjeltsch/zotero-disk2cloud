#!/usr/bin/env bash
# Builds zotero-disk2cloud-<version>.xpi and updates updates.json.
# Usage: ./build.sh
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
ID=$(python3 -c "import json;print(json.load(open('manifest.json'))['applications']['zotero']['id'])")
MIN=$(python3 -c "import json;print(json.load(open('manifest.json'))['applications']['zotero']['strict_min_version'])")
MAX=$(python3 -c "import json;print(json.load(open('manifest.json'))['applications']['zotero']['strict_max_version'])")
XPI="zotero-disk2cloud-${VERSION}.xpi"

rm -f "$XPI"
zip -q -r -X "$XPI" manifest.json bootstrap.js gdrive-upload.js prefs.js \
    prefpane.xhtml prefpane.js locale
HASH=$(sha256sum "$XPI" | cut -d' ' -f1)

cat > updates.json <<JSON
{
  "addons": {
    "${ID}": {
      "updates": [
        {
          "version": "${VERSION}",
          "update_link": "https://raw.githubusercontent.com/mjeltsch/zotero-disk2cloud/main/${XPI}",
          "update_hash": "sha256:${HASH}",
          "applications": {
            "zotero": {
              "strict_min_version": "${MIN}",
              "strict_max_version": "${MAX}"
            }
          }
        }
      ]
    }
  }
}
JSON

echo "Built ${XPI} (sha256 ${HASH}) and updated updates.json"
