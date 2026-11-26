import { AsyncLocalStorage } from 'node:async_hooks';
import { defaultLocale, locales } from '../app/src/locales/index.mjs';

const requestDiagnostics = new AsyncLocalStorage();
const defaultDiagnostics = locales[defaultLocale].diagnostics;

export function withDiagnostics(diagnostics, run) {
  return requestDiagnostics.run(diagnostics, run);
}

export function getDiagnostics() {
  return requestDiagnostics.getStore() ?? defaultDiagnostics;
}

export class DockError extends Error {
  constructor(code, message, { status = 400, details } = {}) {
    super(message);
    this.name = 'DockError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function errorPayload(error, diagnostics = getDiagnostics()) {
  if (error instanceof DockError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
    return { code: 'PERMISSION_DENIED', message: diagnostics.permissionDenied };
  }
  if (error.code === 'ENOSPC') {
    return { code: 'DISK_FULL', message: diagnostics.diskFull };
  }
  return { code: 'FILESYSTEM_ERROR', message: diagnostics.filesystem };
}

export function isMissing(error) {
  return ['ENOENT', 'ENOTDIR'].includes(error.code);
}
