import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';

/**
 * Runs the Netlify functions inside the Express server (`server.ts`, used for
 * local development and self-hosting), so both serve the same code. Two shapes
 * exist: v2 functions take a web `Request`, v1 functions take an event.
 */

type FetchHandler = (request: Request, context?: any) => Promise<Response>;
type EventHandler = (event: any, context: any, callback?: any) => unknown;

/** Only the headers the functions read. The client address is Express's own (`trust proxy`), never one the caller typed. */
const forwardedHeaders = (req: ExpressRequest): Record<string, string> => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (req.ip) {
    headers['x-nf-client-connection-ip'] = req.ip;
    headers['x-real-ip'] = req.ip;
  }
  for (const name of ['authorization', 'x-firebase-appcheck']) {
    const value = req.headers[name];
    if (typeof value === 'string') headers[name] = value;
  }
  return headers;
};

const bodyOf = (req: ExpressRequest): string | undefined =>
  req.method === 'GET' || req.method === 'HEAD' ? undefined : JSON.stringify(req.body ?? null);

const fail = (res: ExpressResponse, error: unknown): void => {
  console.error('[server] The function failed:', error);
  if (res.headersSent) res.end();
  else res.status(500).json({ error: 'request_failed' });
};

/** A v2 function. The answer is passed on piece by piece, so AI text still streams. */
export const callFetchHandler = async (handler: FetchHandler, req: ExpressRequest, res: ExpressResponse): Promise<void> => {
  try {
    const response = await handler(
      new Request(`http://localhost${req.originalUrl}`, {
        method: req.method,
        headers: forwardedHeaders(req),
        body: bodyOf(req),
      }),
      {}
    );
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (!response.body) {
      res.end();
      return;
    }
    const reader = response.body.getReader();
    // The caller went away: stop the work behind the stream.
    res.on('close', () => void reader.cancel().catch(() => {}));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
      // `compression` holds small pieces back until it is told to send them.
      (res as { flush?: () => void }).flush?.();
    }
    res.end();
  } catch (error) {
    fail(res, error);
  }
};

/** A v1 function (`export const handler`). */
export const callEventHandler = async (handler: EventHandler, req: ExpressRequest, res: ExpressResponse): Promise<void> => {
  try {
    const url = new URL(req.originalUrl, 'http://localhost');
    const result = (await handler(
      {
        httpMethod: req.method,
        path: url.pathname,
        rawUrl: url.href,
        rawQuery: url.search.slice(1),
        headers: forwardedHeaders(req),
        queryStringParameters: Object.fromEntries(url.searchParams),
        body: bodyOf(req) ?? null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; headers?: Record<string, string | number | boolean>; body?: string };
    res.status(result.statusCode);
    for (const [key, value] of Object.entries(result.headers ?? {})) res.setHeader(key, String(value));
    res.end(result.body ?? '');
  } catch (error) {
    fail(res, error);
  }
};
