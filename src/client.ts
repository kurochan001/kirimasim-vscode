// The connection to one reader service process (IPC-01). It has no dependency on VS Code,
// so that it can be tested with Node.js alone.

import { ChildProcess, spawn as nodeSpawn, SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { delimiter, isAbsolute } from 'node:path';
import { LineDecoder } from './framing';
import {
  CLIENT_CODES,
  ErrorBody,
  HelloResult,
  isObject,
  Json,
  logCode,
  PROTOCOL_VERSION,
  ServiceError,
} from './protocol';

export interface ClientOptions {
  /** The Python interpreter. Never taken from a path written in a report. */
  python: string;
  /** The service entry point, main.py inside the extension. */
  script: string;
  /** The workspace folder this service reads. */
  root: string;
  maxFrameBytes: number;
  maxFileBytes?: number;
  /** Defined only for a dedicated execution connection. Empty selects the tool for this run kind from PATH. */
  runner?: string;
  /** A single local viewer. The reader never receives this path. */
  viewer?: string;
  /** Empty for project identification only. */
  uvm?: string;
  /** One inspection of a netlist. An empty path searches PATH for kirimaspice. */
  spice?: { path: string; libraries: string[] };
  /** The waveforms of one SPICE result. */
  waves?: boolean;
  /** A function is read for each request, so a changed setting needs no new connection. */
  timeoutMs: number | (() => number);
  log?: (line: string) => void;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
}

interface Pending {
  method: string;
  resolve: (value: Json) => void;
  reject: (error: ServiceError) => void;
  timer: NodeJS.Timeout;
}

export type ClientState = 'new' | 'starting' | 'ready' | 'closed';

let connections = 0;

export class ServiceClient {
  /** Changes for every process, so that answers from an old connection are told apart. */
  readonly connection = ++connections;
  state: ClientState = 'new';
  capabilities: string[] = [];
  features: string[] = [];
  private child: ChildProcess | undefined;
  private readonly pending = new Map<string, Pending>();
  private readonly expiredOpens = new Set<string>();
  private nextId = 1;
  private closeReason: ServiceError | undefined;
  private readonly closeListeners: Array<(reason: ServiceError) => void> = [];
  private starting: Promise<HelloResult> | undefined;

  constructor(private readonly options: ClientOptions) {}

  onClose(listener: (reason: ServiceError) => void): void {
    this.closeListeners.push(listener);
  }

  get closed(): ServiceError | undefined {
    return this.closeReason;
  }

  get maxFileBytes(): number | undefined {
    return this.options.maxFileBytes;
  }

  start(): Promise<HelloResult> {
    if (!this.starting) {
      this.starting = this.launch();
    }
    return this.starting;
  }

  private async launch(): Promise<HelloResult> {
    const o = this.options;
    this.state = 'starting';
    const args = ['-I', '-B', o.script, '--root', o.root, '--max-frame-bytes', String(o.maxFrameBytes)];
    if (o.maxFileBytes !== undefined) {
      args.push('--max-file-bytes', String(o.maxFileBytes));
    }
    if (o.runner !== undefined) {
      args.push(`--runner=${o.runner}`);
    }
    if (o.viewer !== undefined) {
      args.push('--viewer=' + o.viewer);
    }
    if (o.uvm !== undefined) {
      args.push('--uvm=' + o.uvm);
    }
    if (o.spice !== undefined) {
      args.push('--spice=' + o.spice.path, ...o.spice.libraries.map((folder) => '--spice-library=' + folder));
    }
    if (o.waves) {
      args.push('--waves');
    }
    const spawn = o.spawn ?? nodeSpawn;
    let child: ChildProcess;
    try {
      const options: SpawnOptions = { cwd: o.root, stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true };
      if (o.uvm !== undefined) {
        // Resolve a bare interpreter name only in absolute host PATH entries.
        if (!isAbsolute(o.python) && o.python.includes('/')) { throw new Error('Expected an absolute Python path'); }
        const search = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
        if (!search.length && !isAbsolute(o.python)) { throw new Error('Python path unavailable'); }
        options.env = { ...process.env, PATH: search.join(delimiter) };
      }
      child = spawn(o.python, args, options);
    } catch (error) {
      throw this.fail(ServiceError.of(CLIENT_CODES.unavailable, `Python could not be started: ${String(error)}`));
    }
    this.child = child;
    const decoder = new LineDecoder(o.maxFrameBytes);
    child.stdout?.on('data', (chunk: Buffer) => {
      for (const event of decoder.push(chunk)) {
        if (event.kind === 'overflow') {
          this.fail(ServiceError.of(CLIENT_CODES.limitExceeded,
            `a response is larger than ${o.maxFrameBytes} bytes; the connection was closed`));
          return;
        }
        this.receive(event.text);
      }
    });
    // Interpreter warnings and tracebacks can contain local paths and input data.
    // Only recognize the reader's bounded startup messages, even across chunks.
    const diagnostics = new LineDecoder(256);
    let tooOld: string | undefined;
    let omitted = false;
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const event of diagnostics.push(chunk)) {
        const line = event.kind === 'line' ? event.text.replace(/\r$/, '') : '';
        const version = /^kirimasim-reader: (Python \d+\.\d+ or later is required); this is (\d+\.\d+\.\d+(?:(?:a|b|rc)\d+)?)$/.exec(line);
        if (version) {
          tooOld = `${version[1]}; this is ${version[2]}`;
        } else if (/^kirimasim-reader: \d+\.\d+\.\d+(?:\.dev\d+)? protocol \d+ on Python \d+\.\d+\.\d+$/.test(line)) {
          o.log?.(`[service ${this.connection}] ${line}`);
        } else if (!omitted) {
          omitted = true;
          o.log?.(`[service ${this.connection}] additional diagnostics omitted for privacy`);
        }
      }
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      const message = error.code === 'ENOENT'
        ? `Python was not found: ${o.python}`
        : `the service could not be started: ${error.message}`;
      this.fail(ServiceError.of(CLIENT_CODES.unavailable, message, { cause: error.code ?? null }));
    });
    child.on('close', (code, signal) => {
      if (decoder.pending) {
        o.log?.(`[service ${this.connection}] ${decoder.pending} bytes without a newline were discarded`);
      }
      if (tooOld) {
        this.fail(ServiceError.of(CLIENT_CODES.unavailable, tooOld));
      } else {
        const how = signal ? `signal ${signal}` : `exit code ${code}`;
        this.fail(ServiceError.of(CLIENT_CODES.disconnected, `the reader service ended (${how})`, { retryable: true }));
      }
    });
    child.stdin?.on('error', () => {
      // A closed pipe is reported by the close event.
    });
    let hello: HelloResult;
    try {
      // A failed spawn can still return a stdin pipe. Writing hello before
      // the spawn event sends SIGPIPE to the extension host on ENOENT.
      await once(child, 'spawn');
      hello = await this.request<HelloResult>('hello', {});
    } catch (error) {
      // A connection that cannot negotiate is closed, so that the next use starts a new one.
      throw this.fail(error instanceof ServiceError ? error
        : ServiceError.of(CLIENT_CODES.disconnected, `hello failed: ${String(error)}`));
    }
    if (!isObject(hello) || !Array.isArray(hello.capabilities)) {
      throw this.fail(ServiceError.of(CLIENT_CODES.unsupportedProtocol, 'hello did not return capabilities'));
    }
    this.features = Array.isArray(hello.features) ? hello.features.filter((v): v is string => typeof v === 'string') : [];
    this.capabilities = hello.capabilities.filter((c): c is string => typeof c === 'string');
    this.state = 'ready';
    return hello;
  }

  /** The time limit of a request without one of its own. */
  deadline(): number {
    const { timeoutMs } = this.options;
    return typeof timeoutMs === 'function' ? timeoutMs() : timeoutMs;
  }

  /** Send one request. Over-limit requests are refused here, and nothing is left pending. */
  request<T>(method: string, params: { [key: string]: Json }, timeoutMs = this.deadline()): Promise<T> {
    if (this.closeReason) {
      return Promise.reject(this.closeReason);
    }
    if (method !== 'hello' && this.state === 'ready' && !this.capabilities.includes(method)) {
      return Promise.reject(ServiceError.of(CLIENT_CODES.unavailable, `the service does not offer ${method}`));
    }
    const id = `q${this.nextId++}`;
    const line = JSON.stringify({ v: PROTOCOL_VERSION, id, method, params });
    const bytes = Buffer.byteLength(line, 'utf8');
    if (bytes > this.options.maxFrameBytes) {
      return Promise.reject(ServiceError.of(CLIENT_CODES.limitExceeded,
        `the request is ${bytes} bytes; the limit is ${this.options.maxFrameBytes}`,
        { limit: this.options.maxFrameBytes }));
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          if (method === 'results.open') {
            this.expiredOpens.add(id);
          }
          this.options.log?.(`${method} ${id} timed out after ${timeoutMs} ms; the request was released`);
          reject(ServiceError.of(CLIENT_CODES.timeout, `no response to ${method} within ${timeoutMs / 1000} s`,
            { retryable: true }));
        }
      }, timeoutMs);
      this.pending.set(id, { method, resolve: resolve as (v: Json) => void, reject, timer });
      this.child?.stdin?.write(line + '\n');
    });
  }

  private receive(text: string): void {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      this.fail(ServiceError.of(CLIENT_CODES.disconnected, 'the service sent a broken frame; the connection was closed'));
      return;
    }
    if (!isObject(message) || message.v !== PROTOCOL_VERSION) {
      const v = isObject(message) ? JSON.stringify(message.v ?? null) : '?';
      this.fail(ServiceError.of(CLIENT_CODES.unsupportedProtocol,
        `the service speaks protocol version ${v}; this extension speaks ${PROTOCOL_VERSION}`));
      return;
    }
    const id = message.id;
    const entry = typeof id === 'string' ? this.pending.get(id) : undefined;
    if (!entry || typeof id !== 'string') {
      // Only a timed-out open can leave an unseen run in this process. Never
      // close a live run in response to a duplicate, an unknown id or a list.
      if (typeof id === 'string' && this.expiredOpens.delete(id) && !this.closeReason
        && isObject(message.result) && typeof message.result.runId === 'string' && !('error' in message)) {
        void this.request('results.close', { runId: message.result.runId }).catch(() =>
          this.options.log?.('could not release a late results.open response'));
      }
      // A late answer after a timeout, a duplicate, or an unknown id: never applied.
      const known = typeof id === 'string' && /^q[1-9]\d{0,15}$/.test(id) && Number(id.slice(1)) < this.nextId;
      this.options.log?.(`ignored a response for ${known ? JSON.stringify(id) : 'an unknown request'}`);
      return;
    }
    if (('result' in message) === ('error' in message) || ('error' in message && !isObject(message.error))) {
      this.fail(ServiceError.of(CLIENT_CODES.disconnected, `invalid response to ${entry.method}`));
      return;
    }
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (isObject(message.error)) {
      const body = message.error as unknown as ErrorBody;
      entry.reject(new ServiceError({
        ...body,
        code: String(body.code),
        message: String(body.message),
        retryable: body.retryable === true,
      }));
    } else {
      entry.resolve(message.result as Json);
    }
  }

  /** End the connection: every pending request fails with `reason`, and nothing is resent. */
  private fail(reason: ServiceError): ServiceError {
    if (this.closeReason) {
      return this.closeReason;
    }
    this.closeReason = reason;
    this.state = 'closed';
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      this.options.log?.(`${entry.method} ${id} ended: ${logCode(reason.code)}`);
      entry.reject(reason);
    }
    this.pending.clear();
    this.expiredOpens.clear();
    if (this.child && this.child.exitCode === null && !this.child.killed) {
      const { runner, viewer, uvm, spice } = this.options;
      if ([runner, viewer, uvm, spice].every((tool) => tool === undefined)) {
        this.child.kill();
      } else {
        // EOF lets the runner retain partial logs, the viewer remove its private snapshot and an inspection end its program.
        this.child.stdin?.end();
      }
    }
    for (const listener of this.closeListeners) {
      listener(reason);
    }
    return reason;
  }

  /** Whether a request of this method still has no reply. */
  awaits(method: string): boolean {
    return [...this.pending.values()].some((entry) => entry.method === method);
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  dispose(reason?: ServiceError): void {
    this.fail(reason ?? ServiceError.of(CLIENT_CODES.disconnected, 'the reader service was stopped', { retryable: true }));
  }
}
