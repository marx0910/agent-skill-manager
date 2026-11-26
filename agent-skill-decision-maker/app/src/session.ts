const prefix = 'skill-dock-v1:';

export function readSession<T>(name: string, fallback: T): T {
  try {
    const saved = sessionStorage.getItem(prefix + name);
    return saved === null ? fallback : JSON.parse(saved) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveSession(name: string, value: unknown) {
  try {
    sessionStorage.setItem(prefix + name, JSON.stringify(value));
  } catch { /* The workspace still works when storage is unavailable. */ }
}
