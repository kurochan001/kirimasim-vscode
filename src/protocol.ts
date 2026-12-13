// Messages of IPC-01 (docs/interfaces.md, section 4). Only what the extension reads is typed.

export const PROTOCOL_VERSION = 1;

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Issue {
  code: string;
  message: string;
  [key: string]: unknown;
}

export interface HelloResult {
  capabilities: string[];
}

export interface OpenResult {
  runId: string;
  kind: 'formal' | 'simulation' | 'coverage' | 'unr' | string;
  total: number;
  warnings: Issue[];
  observedExitCode: number | null;
  [key: string]: unknown;
}

export interface ListItem {
  itemId: string;
  issues?: Issue[];
  [key: string]: unknown;
}

export interface ListResult {
  runId: string;
  total: number;
  matched: number;
  items: ListItem[];
  next: string | null;
}

export interface DetailResult {
  runId: string;
  itemId: string;
  origin: string;
  changed?: { path: string; reason: string };
  [key: string]: unknown;
}

export interface ErrorBody {
  code: string;
  message: string;
  retryable: boolean;
  path?: string;
  field?: string;
  [key: string]: unknown;
}

/** Codes made by the extension itself, besides those the service sends. */
export const CLIENT_CODES = {
  timeout: 'TIMEOUT',
  disconnected: 'DISCONNECTED',
  limitExceeded: 'LIMIT_EXCEEDED',
  unsupportedProtocol: 'UNSUPPORTED_PROTOCOL',
  unavailable: 'UNAVAILABLE',
} as const;

export class ServiceError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly body: ErrorBody;

  constructor(body: ErrorBody) {
    super(body.message);
    this.name = 'ServiceError';
    this.code = body.code;
    this.retryable = body.retryable;
    this.body = body;
  }

  static of(code: string, message: string, extra: Partial<ErrorBody> = {}): ServiceError {
    return new ServiceError({ code, message, retryable: false, ...extra } as ErrorBody);
  }
}

export function isObject(value: unknown): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
