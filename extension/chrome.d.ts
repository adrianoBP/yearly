/** The few Chrome extension calls used here, so @types/chrome isn't needed */
declare const chrome: {
  runtime: {
    /** Missing once the extension was reloaded or removed */
    id?: string;
    getManifest(): { oauth2?: { client_id: string } };
    onInstalled: ChromeEvent<() => void>;
    onStartup: ChromeEvent<() => void>;
  };
  identity: {
    getAuthToken(details: { interactive: boolean }): Promise<{ token?: string }>;
    removeCachedAuthToken(details: { token: string }): Promise<void>;
    clearAllCachedAuthTokens(): Promise<void>;
  };
  storage: Record<'local' | 'session', ChromeStorage> & { onChanged: ChromeEvent<(changes: Record<string, unknown>) => void> };
  contextMenus: {
    create(menu: { id: string; title: string; contexts: string[] }): void;
    onClicked: ChromeEvent<(info: { selectionText?: string }) => void>;
  };
  action: {
    openPopup(): Promise<void>;
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
  };
  alarms: {
    create(name: string, details: { periodInMinutes: number }): Promise<void>;
    onAlarm: ChromeEvent<() => void>;
  };
  windows: { create(details: { url: string; type: 'popup'; width: number; height: number }): Promise<unknown> };
};

interface ChromeEvent<T> {
  addListener(listener: T): void;
}

interface ChromeStorage {
  get(key: string): Promise<Record<string, any>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}
