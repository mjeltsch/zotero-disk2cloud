# Google Drive Attachment Uploader for Zotero (8 – 10)

Right-click selected items → **Upload Attachments to Google Drive…**

For every stored attachment file of the selected items (or selected attachments) the plugin:
1. uploads the file to the Google Drive folder set in Settings,
2. shares it as "Anyone with the link can view",
3. adds a *Linked URL* attachment ("Attached Web Link") pointing to it, under the same parent
   item, with the same title, tags and attachment note,
4. moves the original attachment to the Zotero trash (can be turned off).
If a step fails for a file, that original is NOT trashed.

## One-time Google setup (about 5 minutes)
1. Go to https://console.cloud.google.com/ → create (or pick) a project.
2. APIs & Services → Library → enable **Google Drive API**.
3. APIs & Services → OAuth consent screen (Google Auth Platform) → User type *External*,
   fill in app name + your email; under *Audience / Test users* add your own Google address.
4. APIs & Services → Credentials → Create credentials → **OAuth client ID** →
   Application type **Desktop app**. Copy the Client ID and Client secret.
   (No redirect URI needs registering: desktop clients accept the loopback
   address http://127.0.0.1:23119/gdrive-upload/oauth that the plugin uses.)
5. Optional: publish the consent screen "In production" – in "Testing" mode Google
   expires the sign-in after 7 days and you must sign in again.

## Install
Zotero → Tools → Plugins → gear icon → *Install Plugin From File…* → choose the .xpi.
Then Zotero → Edit → Settings → **Google Drive Upload**: paste Client ID/secret,
click *Sign in with Google…*, approve in the browser, set the folder.

## Notes
- Default permission scope is `drive.file` (the plugin can only see files/folders it
  created itself). Folder paths like `Zotero/Shared` are created by the plugin. To upload
  into a folder you created yourself, tick *Full Drive access*, sign in again, and enter
  the folder's URL or ID.
- Trashed originals stay in Zotero's trash until you empty it, so you can restore them.
  PDF annotations made in Zotero's reader belong to the original and are not transferred.
- The refresh token is stored in Zotero's prefs.js in your profile.
- Requires Zotero's local HTTP server (on by default) to receive the sign-in response.
- Some Google Workspace (organization) accounts forbid public sharing; those files fail
  and are left untouched in Zotero.
