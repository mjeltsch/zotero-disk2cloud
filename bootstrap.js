/* global Zotero, Services */
var GDriveUpload;

function install() {}

async function startup({ id, version, rootURI }) {
	// Zotero 11 (Firefox 153) refuses jar:/file: subscript URLs unless
	// allowUnsafeURL is passed; older versions simply ignore the option.
	const url = rootURI + "gdrive-upload.js";
	try {
		Services.scriptloader.loadSubScriptWithOptions(url, {
			target: globalThis,
			allowUnsafeURL: true,
			ignoreCache: true,
		});
	}
	catch (e) {
		Zotero.logError(e);
		Services.scriptloader.loadSubScript(url, globalThis);
	}
	GDriveUpload.init({ id, version, rootURI });
	Zotero.GDriveUpload = GDriveUpload;

	Zotero.PreferencePanes.register({
		pluginID: id,
		src: rootURI + "prefpane.xhtml",
		scripts: [rootURI + "prefpane.js"],
		label: "Google Drive Upload",
	});

	GDriveUpload.addToAllWindows();
}

function onMainWindowLoad({ window }) {
	GDriveUpload?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
	GDriveUpload?.removeFromWindow(window);
}

function shutdown() {
	if (GDriveUpload) {
		GDriveUpload.removeFromAllWindows();
		GDriveUpload.shutdown();
	}
	delete Zotero.GDriveUpload;
	GDriveUpload = undefined;
}

function uninstall() {}
