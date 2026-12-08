type SettingsContent = typeof import("./BrowserSettingsDialogContent");

let loaded: SettingsContent | undefined;
let loading: Promise<SettingsContent> | undefined;

export function getBrowserSettingsDialogContent() {
  return loaded;
}

export function importBrowserSettingsDialogContent() {
  return (loading ??= import("./BrowserSettingsDialogContent").then(
    (module) => (loaded = module),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  ));
}
