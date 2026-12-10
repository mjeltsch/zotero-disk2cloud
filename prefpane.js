/* global Zotero, document, window */
// No inline event handlers: Zotero 8+ panes run scripts in their own scope,
// so we find our elements and attach listeners from here.
(function () {
	const g = () => Zotero.GDriveUpload;
	const $ = id => document.getElementById(id);
	const later = (fn, ms) => (typeof setTimeout == "function" ? setTimeout : window.setTimeout)(fn, ms);

	function setStatus(message) {
		const status = $("gdrive-upload-status");
		const signedIn = g().isSignedIn();
		if (status) {
			status.textContent = message || (signedIn
				? "✔ Signed in" + (g().getPref("account") ? " as " + g().getPref("account") : "")
				: "Not signed in");
		}
		const out = $("gdrive-upload-signout");
		if (out) out.disabled = !signedIn;
	}

	async function signIn() {
		const btn = $("gdrive-upload-signin");
		btn.disabled = true;
		setStatus("Opening Google sign-in in your web browser…\n"
			+ "If no browser window appears, the sign-in link has been copied to the clipboard – "
			+ "paste it into your browser's address bar.");
		try {
			await g().signIn();
			setStatus();
		}
		catch (e) {
			Zotero.logError(e);
			setStatus("✖ Sign-in failed: " + e.message);
		}
		finally {
			btn.disabled = false;
		}
	}

	async function signOut() {
		await g().signOut();
		setStatus();
	}

	let tries = 0;
	function attach() {
		const btn = $("gdrive-upload-signin");
		if (!btn) {
			// Pane content may not be in the DOM yet when this script runs
			if (tries++ < 100) later(attach, 100);
			return;
		}
		if (btn.dataset.gduBound) return;
		btn.dataset.gduBound = "1";
		btn.addEventListener("command", signIn);
		$("gdrive-upload-signout").addEventListener("command", signOut);
		const r = $("gdrive-upload-redirect");
		if (r) r.value = "Redirect URI used: " + g().getRedirectURI();
		setStatus();
	}
	attach();
})();
