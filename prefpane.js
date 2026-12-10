/* global Zotero, document */
var GDriveUploadPrefs = {
	init() {
		this.update();
		const r = document.getElementById("gdrive-upload-redirect");
		if (r) r.value = "Redirect URI used: " + Zotero.GDriveUpload.getRedirectURI();
	},

	update(message) {
		const g = Zotero.GDriveUpload;
		const status = document.getElementById("gdrive-upload-status");
		const signedIn = g.isSignedIn();
		if (status) {
			status.value = message || (signedIn
				? "Signed in" + (g.getPref("account") ? " as " + g.getPref("account") : "")
				: "Not signed in");
		}
		const out = document.getElementById("gdrive-upload-signout");
		if (out) out.disabled = !signedIn;
	},

	async signIn() {
		const btn = document.getElementById("gdrive-upload-signin");
		btn.disabled = true;
		this.update("Waiting for sign-in in your web browser…");
		try {
			await Zotero.GDriveUpload.signIn();
			this.update();
		}
		catch (e) {
			Zotero.logError(e);
			this.update("Sign-in failed: " + e.message);
		}
		finally {
			btn.disabled = false;
		}
	},

	async signOut() {
		await Zotero.GDriveUpload.signOut();
		this.update();
	},
};
