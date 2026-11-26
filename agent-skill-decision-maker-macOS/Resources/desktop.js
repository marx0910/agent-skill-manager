(() => {
  const preferences = globalThis.skillDockDesktopPreferences;
  delete globalThis.skillDockDesktopPreferences;

  try {
    const storage = window.localStorage;
    const setItem = Storage.prototype.setItem;
    for (const [key, value] of Object.entries(preferences)) {
      setItem.call(storage, key, value);
    }
    Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value);
      if (this === storage && Object.hasOwn(preferences, key)) {
        window.webkit.messageHandlers.desktopPreference.postMessage({ key, value: String(value) });
      }
    };
  } catch {
    // The shared dashboard can still hold preferences in memory.
  }

  const clipboard = navigator.clipboard;
  const originalWrite = clipboard?.writeText.bind(clipboard);
  const writeText = async (value) => {
    try {
      await window.webkit.messageHandlers.desktopCopy.postMessage(String(value));
    } catch (error) {
      if (!originalWrite) throw error;
      await originalWrite(value);
    }
  };
  if (clipboard) {
    clipboard.writeText = writeText;
  } else {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
  }
})();
