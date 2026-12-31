# Zotero Disk2Cloud

This plugin was born because I am sharing many group libraries with students
and the attachment limit of 300 MB is nowhere near my needs. I would love my
university to provide paid upgraded storage. I would need the unlimited plan
for $10/month since my library is > 6 GB. Until that happens, I decided to
use Google Drive to store my attachments. Hence, this Zotero plugin moves
attachment files from your local Zotero storage to Google Drive and replaces
them with public web links. Almost everybody has access to Google Drive, and
its 15 GB of free storage should be enough up to your PhD dissertation.

Select items in Zotero, right-click and choose
**Upload Attachments to Google Drive…**. For every matching attachment file the plugin:

1. uploads the file to the Google Drive folder set in the settings,
2. shares it as *Anyone with the link can view*,
3. adds a linked-URL attachment ("Attached Web Link") pointing to the Drive file, under
   the same parent item, with the same title, tags and attachment note,
4. moves the original attachment to the Zotero trash (can be switched off).

If any step fails for a file, that original is left untouched.

The plugin might be compatible with Zotero 8, 9, 10. But as a matter of fact, I
only test the most recent version of Zotero, which is 11 as am am writing this.

## Features

- File-type filter: choose which types to upload: **PDF**, **video**, **image** and
  **MS Word** files. Other attachments (web snapshots, EPUBs, …) are never touched.
- Target folder given as a path in My Drive (e.g. `Zotero/Shared PDFs`, created
  automatically) or as a folder ID/URL.
- Links can point to the Google Drive preview page or to a direct download.
- Optional tag added to every new link (e.g. `gdrive`).
- Optional handling of linked files (the file on disk is kept).
- Confirmation before uploading, with a warning when attachments carry Zotero
  annotations (these stay with the trashed original).

## Installation

1. Download the latest `zotero-disk2cloud-<version>.xpi` from this repository.
2. In Zotero: **Tools → Plugins → gear icon → Install Plugin From File…** and choose the file.
3. Restart Zotero.

Zotero checks this repository for updates automatically.

## One-time Google setup

The plugin talks to Google Drive with your own OAuth client, so no third party is involved.

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a project
   (project selector at the top → **New project**).
2. **APIs & Services → Library** → enable the **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform): choose *External*,
   enter an app name and your e-mail.
4. **Audience → Test users → Add users**: add your own Google address.
   Without this, sign-in fails with *Error 403: access_denied*.
5. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   application type **Desktop app**. Copy the Client ID and Client secret.
   No redirect URI needs to be registered.
6. Optional: **Audience → Publish app**. In *Testing* mode Google expires the sign-in
   after 7 days. Publishing does not require verification for the default scope; you
   will just see an "unverified app" notice when signing in.

Then, in Zotero: **Edit → Settings → Google Drive Upload**: paste the Client ID and
secret, click **Sign in with Google…**, approve in the browser and set the Drive folder
and file types.

## Notes

- You can specify the Google Drive folder wither by its name, relative to the root of
  your Google Drive (e.g. Science/Bibliography/zotero, without initial and trailing slash)
  or the machine-readable name that yoou get when you "right-click, share, copy link"
  (e.g. https://drive.google.com/drive/folders/1CJdAuBpBjQgQr7f4Wva6762QJH97H2rZ?usp=sharing).
- Default permission scope is `drive.file`: the plugin can only see files and folders it
  created itself. To upload into a folder you created yourself, tick
  *Full Drive access*, sign in again and enter that folder's URL or ID.
- Trashed originals stay in Zotero's trash until you empty it, so they can be restored.
- The sign-in response is received through Zotero's built-in local HTTP server
  (on by default, port 23119).
- The refresh token is stored in Zotero's `prefs.js` in your profile.
- Some Google Workspace (organisation) accounts forbid public sharing; those files fail
  and are left untouched in Zotero.
- If something goes wrong, enable **Help → Debug Output Logging** and look for lines
  starting with `[GDrive Upload]`.

## Building

```bash
./build.sh
```

creates `zotero-disk2cloud-<version>.xpi` and updates `updates.json` with its SHA-256
hash. To release: bump `version` in `manifest.json`, run `./build.sh`, and commit
the new `.xpi`, `manifest.json` and `updates.json`.

## License

[GNU Affero General Public License v3.0](LICENSE)
