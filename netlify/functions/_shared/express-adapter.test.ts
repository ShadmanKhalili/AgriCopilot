import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import compression from 'compression';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { callEventHandler, callFetchHandler } from './express-adapter.ts';

let server: Server;
let base = '';
let releaseSecondPiece: () => void = () => {};

beforeAll(async () => {
  const app = express();
  app.use(compression());
  app.use(express.json());
  app.all('/fetch', (req, res) =>
    callFetchHandler(
      async (request) =>
        Response.json(
          {
            method: request.method,
            q: new URL(request.url).searchParams.getAll('q'),
            ip: request.headers.get('x-nf-client-connection-ip'),
            auth: request.headers.get('authorization'),
            appCheck: request.headers.get('x-firebase-appcheck'),
            cookie: request.headers.get('cookie'),
            body: request.method === 'GET' ? null : await request.json(),
          },
          { status: 201, headers: { 'cache-control': 'no-store' } }
        ),
      req,
      res
    )
  );
  app.get('/stream', (req, res) =>
    callFetchHandler(
      async () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(new TextEncoder().encode('one\n'));
              await new Promise<void>((resolve) => (releaseSecondPiece = resolve));
              controller.enqueue(new TextEncoder().encode('two\n'));
              controller.close();
            },
          }),
          { headers: { 'content-type': 'application/x-ndjson' } }
        ),
      req,
      res
    )
  );
  app.all('/event', (req, res) =>
    callEventHandler(async (event) => ({ statusCode: 202, headers: { 'x-a': 'b' }, body: JSON.stringify(event) }), req, res)
  );
  app.get('/broken', (req, res) =>
    callEventHandler(async () => { throw new Error('secret detail'); }, req, res)
  );
  await new Promise<void>((resolve) => (server = app.listen(0, '127.0.0.1', resolve)));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    authorization: 'Bearer t',
    'x-firebase-appcheck': 'ac',
    cookie: 'a=b',
    'x-nf-client-connection-ip': '8.8.8.8',
  },
  body: '{"a":1}',
};

describe('callFetchHandler', () => {
  it('passes the request on with the sign-in headers and the real client address only', async () => {
    const response = await fetch(`${base}/fetch?q=1&q=2`, post);
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      method: 'POST', q: ['1', '2'], ip: '127.0.0.1', auth: 'Bearer t', appCheck: 'ac', cookie: null, body: { a: 1 },
    });
  });
  it('sends a streamed answer piece by piece', async () => {
    const reader = (await fetch(`${base}/stream`)).body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe('one\n');
    releaseSecondPiece();
    const second = await reader.read();
    expect(new TextDecoder().decode(second.value)).toBe('two\n');
  });
});

describe('callEventHandler', () => {
  it('builds the event a v1 function reads and returns its answer', async () => {
    const response = await fetch(`${base}/event?url=x`, post);
    expect(response.status).toBe(202);
    expect(response.headers.get('x-a')).toBe('b');
    const event = await response.json();
    expect(event).toMatchObject({ httpMethod: 'POST', queryStringParameters: { url: 'x' }, body: '{"a":1}' });
    expect(event.headers).toMatchObject({ authorization: 'Bearer t', 'x-nf-client-connection-ip': '127.0.0.1' });
  });
  it('hides the reason when the function throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await fetch(`${base}/broken`);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');
    log.mockRestore();
  });
});
