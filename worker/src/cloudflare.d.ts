/**
 * The few Workers runtime types the worker refers to. The worker is
 * type-checked with the DOM lib (like the shared code under src/, which is
 * also compiled for Next), so the full generated runtime types
 * (`wrangler types`) are not used: they redeclare fetch/Response and make
 * `Response#json()` return `unknown`, which the shared code does not expect.
 */
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  readonly props: unknown;
}
interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
  noRetry(): void;
}
interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}
interface Hyperdrive {
  readonly connectionString: string;
}
interface ExportedHandler<E = unknown> {
  fetch?: (request: Request, env: E, ctx: ExecutionContext) => Response | Promise<Response>;
  scheduled?: (controller: ScheduledController, env: E, ctx: ExecutionContext) => void | Promise<void>;
}
