import { useCallback } from 'react';
import { useLocale } from './locale';

export interface Tool {
  id: string;
  name: string;
  root: string | null;
  displayRoot: string | null;
  installedCount: number;
}

export type Scope = 'native' | 'builtin';

export interface Installation {
  id: string;
  tool: string;
  toolName: string;
  name: string;
  directory: string;
  location: string;
  displayLocation: string;
  scope: Scope;
  linked: boolean;
  description: string;
  version: string;
  revision: string | null;
  updatedAt: string | null;
  errors: string[];
  editable: boolean;
  removable: boolean;
  removalKey?: string;
}

export interface Skill {
  key: string;
  name: string;
  description: string;
  installations: Installation[];
}

export interface Catalog {
  tools: Tool[];
  skills: Skill[];
  issues: { tool: string | null; message: string }[];
}

export interface Detail {
  installation: Installation;
  content: string;
  body: string;
  backup?: string;
}

export interface Preview {
  token: string;
  skills: { name: string; description: string; version: string }[];
}

export interface InstallResult {
  installed: { name: string; tool: string; toolName: string; path: string }[];
}

export interface RemoveResult {
  backup: string;
  tool: string;
  path: string;
}

export interface HistoryRecord {
  id: string;
  name: string;
  tool: string;
  tools: string[];
  path: string;
  destinationKey?: string;
  backup: string;
  removedAt: string;
  restoredAt: string | null;
  linked: boolean;
  status: 'available' | 'restored' | 'occupied' | 'missing' | 'unavailable';
}

export class ApiError extends Error {
  code: string;
  details: string[];

  constructor(message: string, code = '', details: string[] = []) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function useRequest() {
  const { locale, copy } = useLocale();
  const offline = copy.errors.offline;
  return useCallback(async function request<T>(pathname: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    headers.set('X-Skill-Dock', '1');
    headers.set('Accept-Language', locale);
    let response: Response;
    try {
      response = await fetch(`/api${pathname}`, { ...options, headers });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ApiError(offline);
    }
    if (response.status === 204) return undefined as T;
    const type = response.headers.get('Content-Type') ?? '';
    if (!type.includes('application/json')) throw new ApiError(offline);
    const result = await response.json();
    if (!response.ok) throw new ApiError(result.message, result.code, result.details);
    return result as T;
  }, [locale, offline]);
}

export function json(method: 'POST' | 'PUT' | 'DELETE', body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}
