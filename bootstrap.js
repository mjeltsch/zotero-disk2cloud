/* global Zotero, Services */
var GDriveUpload;

function install() {}

async function startup({ id, version, rootURI }) {
	Services.scriptloader.loadSubScript(rootURI + "gdrive-upload.js");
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
