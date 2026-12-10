/* global Zotero, Services, ChromeUtils, IOUtils, PathUtils, crypto */
/* exported GDriveUpload */

GDriveUpload = {
	id: null,
	version: null,
	rootURI: null,

	PREF: "extensions.gdrive-upload.",
	ENDPOINT: "/gdrive-upload/oauth",
	MENU_ID: "gdrive-upload-item-menu",
	TITLE: "Google Drive Upload",

	menuID: null,
	_fallbackMenuItems: new Map(),
	_accessToken: null,
	_accessTokenExpiry: 0,
	_pendingAuth: null,
	_running: false,

	// ------------------------------------------------------------------
	// Lifecycle
	// ------------------------------------------------------------------

	init({ id, version, rootURI }) {
		this.id = id;
		this.version = version;
		this.rootURI = rootURI;
		this.registerEndpoint();
		this.registerMenu();
		this.log(`Started v${version}`);
	},

	shutdown() {
		if (this.menuID && Zotero.MenuManager) {
			try {
				Zotero.MenuManager.unregisterMenu(this.menuID);
			}
			catch (e) {}
		}
		delete Zotero.Server.Endpoints[this.ENDPOINT];
		if (this._pendingAuth) {
			this._pendingAuth.reject(new Error("Plugin was shut down"));
			this._pendingAuth = null;
		}
	},

	log(msg) {
		Zotero.debug(`[GDrive Upload] ${msg}`);
	},

	// ------------------------------------------------------------------
	// Prefs & platform helpers
	// ------------------------------------------------------------------

	getPref(key) {
		return Zotero.Prefs.get(this.PREF + key, true);
	},

	setPref(key, value) {
		Zotero.Prefs.set(this.PREF + key, value, true);
	},

	_win() {
		return Zotero.getMainWindow();
	},

	_io() {
		return typeof IOUtils != "undefined" ? IOUtils : this._win().IOUtils;
	},

	_paths() {
		return typeof PathUtils != "undefined" ? PathUtils : this._win().PathUtils;
	},

	_crypto() {
		return (typeof crypto != "undefined" && crypto.subtle) ? crypto : this._win().crypto;
	},

	_alert(text) {
		Services.prompt.alert(this._win(), this.TITLE, text);
	},

	// ------------------------------------------------------------------
	// UI: context menu
	// ------------------------------------------------------------------

	registerMenu() {
		if (!Zotero.MenuManager) return;
		this.menuID = Zotero.MenuManager.registerMenu({
			menuID: this.MENU_ID,
			pluginID: this.id,
			target: "main/library/item",
			menus: [
				{
					menuType: "menuitem",
					l10nID: "gdrive-upload-menuitem",
					onShowing: (event, context) => {
						let items = context?.items || [];
						let relevant = items.some(i => !i.deleted
							&& (i.isRegularItem() || i.isFileAttachment()));
						if (typeof context?.setVisible == "function") {
							context.setVisible(relevant);
						}
					},
					onCommand: (event, context) => {
						this.uploadSelected(context?.items);
					},
				},
			],
		});
	},

	addToWindow(window) {
		window.MozXULElement?.insertFTLIfNeeded("gdrive-upload.ftl");

		// Fallback for builds without MenuManager
		if (Zotero.MenuManager) return;
		let doc = window.document;
		let menu = doc.getElementById("zotero-itemmenu");
		if (!menu) return;
		let item = doc.createXULElement("menuitem");
		item.id = "gdrive-upload-fallback-menuitem";
		item.setAttribute("label", "Upload Attachments to Google Drive…");
		item.addEventListener("command", () => this.uploadSelected());
		menu.appendChild(item);
		this._fallbackMenuItems.set(window, item);
	},

	addToAllWindows() {
		for (let win of Zotero.getMainWindows()) {
			if (!win.ZoteroPane) continue;
			this.addToWindow(win);
		}
	},

	removeFromWindow(window) {
		window.document.querySelector('[href="gdrive-upload.ftl"]')?.remove();
		let item = this._fallbackMenuItems.get(window);
		if (item) {
			item.remove();
			this._fallbackMenuItems.delete(window);
		}
	},

	removeFromAllWindows() {
		for (let win of Zotero.getMainWindows()) {
			if (!win.ZoteroPane) continue;
			this.removeFromWindow(win);
		}
	},

	// ------------------------------------------------------------------
	// Main action
	// ------------------------------------------------------------------

	FILE_TYPES: {
		PDF: {
			label: "PDF",
			mimes: ["application/pdf", "application/x-pdf"],
			mimePrefixes: [],
			exts: ["pdf"],
		},
		Video: {
			label: "video",
			mimes: ["application/x-matroska", "application/vnd.rn-realmedia"],
			mimePrefixes: ["video/"],
			exts: ["mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "flv", "mpg", "mpeg",
				"3gp", "3g2", "ogv", "ts", "mts", "m2ts", "vob", "rm", "rmvb", "asf"],
		},
		Image: {
			label: "image",
			mimes: [],
			mimePrefixes: ["image/"],
			exts: ["jpg", "jpeg", "png", "gif", "bmp", "tif", "tiff", "webp", "svg", "heic", "heif",
				"avif", "ico", "jxl", "raw", "cr2", "nef", "arw", "dng"],
		},
		Word: {
			label: "Word",
			mimes: [
				"application/msword",
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				"application/vnd.openxmlformats-officedocument.wordprocessingml.template",
				"application/vnd.ms-word.document.macroenabled.12",
				"application/vnd.ms-word.template.macroenabled.12",
			],
			mimePrefixes: [],
			exts: ["doc", "docx", "docm", "dot", "dotx", "dotm"],
		},
	},

	enabledFileTypes() {
		return Object.keys(this.FILE_TYPES).filter(k => this.getPref("type" + k));
	},

	matchesEnabledType(att, enabled) {
		const mime = (att.attachmentContentType || "").toLowerCase();
		const name = (att.attachmentFilename || "").toLowerCase();
		const ext = name.includes(".") ? name.split(".").pop() : "";
		return enabled.some((k) => {
			const t = this.FILE_TYPES[k];
			return (mime && (t.mimes.includes(mime) || t.mimePrefixes.some(p => mime.startsWith(p))))
				|| (ext && t.exts.includes(ext));
		});
	},

	collectAttachments(items) {
		const enabledTypes = this.enabledFileTypes();
		const includeLinked = !!this.getPref("includeLinkedFiles");
		const modes = [
			Zotero.Attachments.LINK_MODE_IMPORTED_FILE,
			Zotero.Attachments.LINK_MODE_IMPORTED_URL,
		];
		if (includeLinked) modes.push(Zotero.Attachments.LINK_MODE_LINKED_FILE);

		let seen = new Set();
		let result = [];
		const consider = (att) => {
			if (!att || seen.has(att.id) || att.deleted) return;
			if (!att.isAttachment() || !modes.includes(att.attachmentLinkMode)) return;
			if (!att.library?.editable) return;
			if (!this.matchesEnabledType(att, enabledTypes)) return;
			seen.add(att.id);
			result.push(att);
		};
		for (let item of items) {
			if (item.deleted) continue;
			if (item.isRegularItem()) {
				for (let att of Zotero.Items.get(item.getAttachments())) consider(att);
			}
			else if (item.isAttachment()) {
				consider(item);
			}
		}
		return result;
	},

	async uploadSelected(items) {
		const win = this._win();
		if (this._running) {
			this._alert("An upload is already in progress.");
			return;
		}
		if (!items || !items.length) {
			items = Zotero.getActiveZoteroPane()?.getSelectedItems() || [];
		}

		const enabledTypes = this.enabledFileTypes();
		if (!enabledTypes.length) {
			this._alert("No file types are enabled. Tick PDF, video, image and/or Word files in "
				+ "Zotero Settings → Google Drive Upload.");
			return;
		}
		const attachments = this.collectAttachments(items);
		if (!attachments.length) {
			const labels = enabledTypes.map(k => this.FILE_TYPES[k].label).join(", ");
			this._alert(`The selected items have no attachment files of the enabled types (${labels}).`);
			return;
		}

		const folder = (this.getPref("folder") || "").trim();
		if (!folder) {
			this._alert("Please set a Google Drive folder in Zotero Settings → Google Drive Upload.");
			return;
		}
		if (!this.getPref("refreshToken")) {
			this._alert("Please sign in to Google first (Zotero Settings → Google Drive Upload).");
			return;
		}

		if (this.getPref("confirm")) {
			const trash = this.getPref("trashOriginal");
			let msg = `Upload ${attachments.length} attachment file(s) to the Google Drive folder "${folder}"?\n\n`
				+ "Each file will be shared so that ANYONE WITH THE LINK can view it, "
				+ "and a web link to it will be added to Zotero.";
			if (trash) msg += "\n\nThe original attachments will then be moved to the Zotero trash.";
			const annotated = attachments.filter(a => a.isFileAttachment()
				&& typeof a.getAnnotations == "function" && a.getAnnotations().length);
			if (trash && annotated.length) {
				msg += `\n\nWarning: ${annotated.length} of these attachment(s) have Zotero annotations `
					+ "(highlights/notes in the PDF reader). They stay with the trashed original "
					+ "and will not appear on the Google Drive copy.";
			}
			if (!Services.prompt.confirm(win, this.TITLE, msg)) return;
		}

		this._running = true;
		const progress = new Zotero.ProgressWindow({ closeOnClick: false });
		progress.changeHeadline(this.TITLE);
		const line = new progress.ItemProgress(null, `Preparing folder "${folder}"…`);
		progress.show();

		let ok = 0;
		let failures = [];
		try {
			const folderId = await this.resolveFolder(folder);
			for (let i = 0; i < attachments.length; i++) {
				const att = attachments[i];
				const name = att.attachmentFilename || att.getDisplayTitle();
				line.setText(`(${i + 1}/${attachments.length}) ${name}`);
				line.setProgress(Math.round((i / attachments.length) * 100));
				try {
					await this.processAttachment(att, folderId);
					ok++;
				}
				catch (e) {
					Zotero.logError(e);
					failures.push(`${name}: ${e.message}`);
				}
			}
			line.setProgress(100);
		}
		catch (e) {
			Zotero.logError(e);
			failures.push(e.message);
		}
		finally {
			this._running = false;
		}

		line.setText(`Uploaded ${ok} of ${attachments.length} file(s).`);
		if (failures.length) {
			line.setError();
			progress.addDescription(`${failures.length} failed – see details dialog.`);
			progress.startCloseTimer(8000);
			this._alert(`Uploaded ${ok} of ${attachments.length} file(s).\n\nFailures:\n`
				+ failures.slice(0, 15).join("\n")
				+ (failures.length > 15 ? `\n…and ${failures.length - 15} more` : ""));
		}
		else {
			progress.startCloseTimer(4000);
		}
	},

	async processAttachment(att, folderId) {
		const path = await att.getFilePathAsync();
		if (!path) throw new Error("File not found on disk (not downloaded or missing)");

		const bytes = await this._io().read(path);
		const fileName = att.attachmentFilename || this._paths().filename(path);
		const mime = att.attachmentContentType || "application/octet-stream";

		// 1. Upload
		const file = await this.driveUpload(bytes, fileName, mime, folderId);

		// 2. Make public (anyone with the link can view)
		try {
			await this.driveMakePublic(file.id);
		}
		catch (e) {
			// Don't leave a private orphan behind and don't trash the original
			try {
				await this.api("DELETE", `https://www.googleapis.com/drive/v3/files/${file.id}?supportsAllDrives=true`);
			}
			catch (e2) {}
			throw new Error(`Could not make file public: ${e.message}`);
		}

		const url = this.getPref("linkType") == "download"
			? `https://drive.google.com/uc?export=download&id=${file.id}`
			: (file.webViewLink || `https://drive.google.com/file/d/${file.id}/view?usp=sharing`);

		// 3. Create linked-URL attachment
		const link = new Zotero.Item("attachment");
		link.libraryID = att.libraryID;
		if (att.parentItemID) {
			link.parentID = att.parentItemID;
		}
		else {
			link.setCollections(att.getCollections());
		}
		link.attachmentLinkMode = Zotero.Attachments.LINK_MODE_LINKED_URL;
		link.setField("title", att.getField("title") || fileName);
		link.setField("url", url);
		link.setField("accessDate", "CURRENT_TIMESTAMP");
		const note = att.getNote();
		if (note) link.setNote(note);
		for (let t of att.getTags()) link.addTag(t.tag, t.type);
		const extraTag = (this.getPref("tag") || "").trim();
		if (extraTag) link.addTag(extraTag);
		await link.saveTx();

		// 4. Move original to trash
		if (this.getPref("trashOriginal")) {
			await Zotero.Items.trashTx([att.id]);
		}
		this.log(`Uploaded ${fileName} → ${url}`);
	},

	// ------------------------------------------------------------------
	// Google Drive API
	// ------------------------------------------------------------------

	async api(method, url, { headers = {}, body = null, timeout = 60000, auth = true } = {}, _retried = false) {
		let h = Object.assign({}, headers);
		if (auth) h.Authorization = `Bearer ${await this.getAccessToken()}`;
		const xhr = await Zotero.HTTP.request(method, url, {
			headers: h,
			body,
			successCodes: false,
			timeout,
			responseType: "text",
		});
		if (auth && xhr.status == 401 && !_retried) {
			this._accessToken = null;
			return this.api(method, url, { headers, body, timeout, auth }, true);
		}
		if (xhr.status < 200 || xhr.status >= 300) {
			let detail = xhr.responseText;
			try {
				const j = JSON.parse(xhr.responseText);
				detail = j.error?.message || j.error_description || j.error || detail;
			}
			catch (e) {}
			const err = new Error(`HTTP ${xhr.status}: ${detail}`);
			err.status = xhr.status;
			throw err;
		}
		return xhr;
	},

	async apiJSON(method, url, opts) {
		const xhr = await this.api(method, url, opts);
		return xhr.responseText ? JSON.parse(xhr.responseText) : {};
	},

	_q(s) {
		return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
	},

	_extractFolderId(value) {
		let m = value.match(/drive\.google\.com\/.*folders\/([\w-]+)/);
		if (m) return m[1];
		if (/^[\w-]{25,}$/.test(value)) return value;
		return null;
	},

	async resolveFolder(value) {
		const directId = this._extractFolderId(value);
		if (directId) {
			try {
				const f = await this.apiJSON("GET",
					`https://www.googleapis.com/drive/v3/files/${directId}?fields=id,mimeType,trashed&supportsAllDrives=true`);
				if (f.mimeType != "application/vnd.google-apps.folder") throw new Error("Not a folder");
				if (f.trashed) throw new Error("Folder is in the Google Drive trash");
				return f.id;
			}
			catch (e) {
				if (e.status == 404) {
					throw new Error("The configured Drive folder ID was not found. To use an existing folder "
						+ "that the plugin did not create, enable \"Full Drive access\" in the settings and sign in again.");
				}
				throw e;
			}
		}

		let cache = {};
		try {
			cache = JSON.parse(this.getPref("folderCache") || "{}");
		}
		catch (e) {}
		if (cache[value]) {
			try {
				const f = await this.apiJSON("GET",
					`https://www.googleapis.com/drive/v3/files/${cache[value]}?fields=id,trashed`);
				if (!f.trashed) return f.id;
			}
			catch (e) {
				if (e.status != 404) throw e;
			}
		}

		let parent = "root";
		for (let segment of value.split("/").map(s => s.trim()).filter(Boolean)) {
			const q = `name = '${this._q(segment)}' and mimeType = 'application/vnd.google-apps.folder' `
				+ `and '${parent}' in parents and trashed = false`;
			const res = await this.apiJSON("GET",
				`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}`
				+ "&fields=files(id,name)&pageSize=10&spaces=drive");
			if (res.files && res.files.length) {
				parent = res.files[0].id;
			}
			else {
				const created = await this.apiJSON("POST",
					"https://www.googleapis.com/drive/v3/files?fields=id", {
						headers: { "Content-Type": "application/json; charset=UTF-8" },
						body: JSON.stringify({
							name: segment,
							mimeType: "application/vnd.google-apps.folder",
							parents: [parent],
						}),
					});
				parent = created.id;
			}
		}
		if (parent == "root") throw new Error("Invalid folder name");
		cache[value] = parent;
		this.setPref("folderCache", JSON.stringify(cache));
		return parent;
	},

	async driveUpload(bytes, name, mime, folderId) {
		const init = await this.api("POST",
			"https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable"
			+ "&supportsAllDrives=true&fields=id,name,webViewLink,webContentLink", {
				headers: {
					"Content-Type": "application/json; charset=UTF-8",
					"X-Upload-Content-Type": mime,
					"X-Upload-Content-Length": String(bytes.byteLength),
				},
				body: JSON.stringify({ name, parents: [folderId], mimeType: mime }),
			});
		const location = init.getResponseHeader("Location");
		if (!location) throw new Error("Google Drive did not return an upload URL");

		// Generous timeout for big files: 1 min + 1 min per 5 MB
		const timeout = 60000 + Math.ceil(bytes.byteLength / (5 * 1024 * 1024)) * 60000;
		const xhr = await this.api("PUT", location, {
			headers: { "Content-Type": mime },
			body: bytes,
			timeout,
		});
		const file = JSON.parse(xhr.responseText);
		if (!file.id) throw new Error("Upload finished without a file ID");
		return file;
	},

	async driveMakePublic(fileId) {
		await this.api("POST",
			`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?supportsAllDrives=true`, {
				headers: { "Content-Type": "application/json; charset=UTF-8" },
				body: JSON.stringify({ role: "reader", type: "anyone" }),
			});
	},

	// ------------------------------------------------------------------
	// OAuth 2.0 (installed-app loopback flow with PKCE, via Zotero's local server)
	// ------------------------------------------------------------------

	getRedirectURI() {
		const port = Zotero.Prefs.get("httpServer.port") || 23119;
		return `http://127.0.0.1:${port}${this.ENDPOINT}`;
	},

	isSignedIn() {
		return !!this.getPref("refreshToken");
	},

	_randomString(bytes = 32) {
		const arr = new Uint8Array(bytes);
		this._crypto().getRandomValues(arr);
		return this._b64url(arr);
	},

	_b64url(arr) {
		let s = "";
		for (let b of arr) s += String.fromCharCode(b);
		return this._win().btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	},

	async _sha256(str) {
		const data = new TextEncoder().encode(str);
		const hash = await this._crypto().subtle.digest("SHA-256", data);
		return new Uint8Array(hash);
	},

	_form(obj) {
		return Object.entries(obj)
			.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
	},

	registerEndpoint() {
		const self = this;
		const Endpoint = function () {};
		Endpoint.prototype = {
			supportedMethods: ["GET"],
			// Zotero 10 drops browser-originated requests unless this is set;
			// the OAuth redirect comes from the user's browser.
			allowRequestsFromUnsafeWebContent: true,
			init: async function (req) {
				return self.handleOAuthCallback(req);
			},
		};
		Zotero.Server.Endpoints[this.ENDPOINT] = Endpoint;
	},

	handleOAuthCallback(req) {
		const get = (k) => {
			if (req?.searchParams && typeof req.searchParams.get == "function") return req.searchParams.get(k);
			return req?.query?.[k] ?? null;
		};
		const page = (msg) => [200, "text/html; charset=utf-8",
			`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Zotero</title></head>`
			+ `<body style="font-family:sans-serif;margin:3em"><h2>Zotero – Google Drive Upload</h2>`
			+ `<p>${msg}</p></body></html>`];

		const pending = this._pendingAuth;
		if (!pending) return page("No sign-in is in progress. You can close this tab.");
		if (get("state") != pending.state) return page("Invalid state parameter. Please try again from Zotero.");

		this._pendingAuth = null;
		const error = get("error");
		if (error) {
			pending.reject(new Error(`Google returned: ${error}`));
			return page("Sign-in was cancelled or failed. You can close this tab.");
		}
		const code = get("code");
		if (!code) {
			pending.reject(new Error("No authorization code received"));
			return page("No authorization code received.");
		}
		pending.resolve(code);
		return page("Signed in successfully. You can close this tab and return to Zotero.");
	},

	async signIn() {
		const clientID = (this.getPref("clientID") || "").trim();
		const clientSecret = (this.getPref("clientSecret") || "").trim();
		if (!clientID || !clientSecret) {
			throw new Error("Enter your Google OAuth Client ID and Client Secret first.");
		}
		if (Zotero.Prefs.get("httpServer.enabled") === false) {
			throw new Error("Zotero's local HTTP server is disabled (extensions.zotero.httpServer.enabled). "
				+ "It is needed to receive the Google sign-in response.");
		}
		if (this._pendingAuth) {
			this._pendingAuth.reject(new Error("Superseded by a new sign-in attempt"));
			this._pendingAuth = null;
		}

		const redirectURI = this.getRedirectURI();
		const verifier = this._randomString(48);
		const challenge = this._b64url(await this._sha256(verifier));
		const state = this._randomString(16);
		const scope = this.getPref("fullDriveScope")
			? "https://www.googleapis.com/auth/drive"
			: "https://www.googleapis.com/auth/drive.file";

		const { setTimeout: gduSetTimeout, clearTimeout: gduClearTimeout }
			= ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
		const codePromise = new Promise((resolve, reject) => {
			const timer = gduSetTimeout(() => {
				if (this._pendingAuth?.state == state) {
					this._pendingAuth = null;
					reject(new Error("Timed out waiting for Google sign-in (5 minutes)."));
				}
			}, 5 * 60 * 1000);
			this._pendingAuth = {
				state,
				resolve: (v) => { gduClearTimeout(timer); resolve(v); },
				reject: (e) => { gduClearTimeout(timer); reject(e); },
			};
		});

		const authURL = "https://accounts.google.com/o/oauth2/v2/auth?" + this._form({
			client_id: clientID,
			redirect_uri: redirectURI,
			response_type: "code",
			scope,
			code_challenge: challenge,
			code_challenge_method: "S256",
			access_type: "offline",
			prompt: "consent",
			state,
		});
		this.log("Auth URL: " + authURL);
		try {
			Zotero.Utilities.Internal.copyTextToClipboard(authURL);
		}
		catch (e) {
			this.log("Could not copy auth URL to clipboard: " + e);
		}
		try {
			Zotero.launchURL(authURL);
		}
		catch (e) {
			this.log("launchURL failed: " + e);
		}

		const code = await codePromise;
		const tok = await this.apiJSON("POST", "https://oauth2.googleapis.com/token", {
			auth: false,
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: this._form({
				code,
				client_id: clientID,
				client_secret: clientSecret,
				redirect_uri: redirectURI,
				grant_type: "authorization_code",
				code_verifier: verifier,
			}),
		});
		if (!tok.refresh_token) throw new Error("Google did not return a refresh token.");

		this.setPref("refreshToken", tok.refresh_token);
		this.setPref("folderCache", "{}");
		this._accessToken = tok.access_token;
		this._accessTokenExpiry = Date.now() + (tok.expires_in - 60) * 1000;

		try {
			const about = await this.apiJSON("GET",
				"https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)");
			this.setPref("account", about.user?.emailAddress || "");
		}
		catch (e) {
			this.setPref("account", "");
		}
		return this.getPref("account");
	},

	async signOut() {
		const token = this.getPref("refreshToken");
		this.setPref("refreshToken", "");
		this.setPref("account", "");
		this.setPref("folderCache", "{}");
		this._accessToken = null;
		if (token) {
			try {
				await Zotero.HTTP.request("POST", "https://oauth2.googleapis.com/revoke", {
					headers: { "Content-Type": "application/x-www-form-urlencoded" },
					body: this._form({ token }),
					successCodes: false,
				});
			}
			catch (e) {}
		}
	},

	async getAccessToken() {
		if (this._accessToken && Date.now() < this._accessTokenExpiry) return this._accessToken;
		const refreshToken = this.getPref("refreshToken");
		if (!refreshToken) throw new Error("Not signed in to Google (see Zotero Settings → Google Drive Upload).");
		let tok;
		try {
			tok = await this.apiJSON("POST", "https://oauth2.googleapis.com/token", {
				auth: false,
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
				body: this._form({
					client_id: (this.getPref("clientID") || "").trim(),
					client_secret: (this.getPref("clientSecret") || "").trim(),
					refresh_token: refreshToken,
					grant_type: "refresh_token",
				}),
			});
		}
		catch (e) {
			if (/invalid_grant/i.test(e.message) || e.status == 400) {
				this.setPref("refreshToken", "");
				throw new Error("Google sign-in expired or was revoked. Please sign in again in the settings.");
			}
			throw e;
		}
		this._accessToken = tok.access_token;
		this._accessTokenExpiry = Date.now() + ((tok.expires_in || 3600) - 60) * 1000;
		return this._accessToken;
	},
};
