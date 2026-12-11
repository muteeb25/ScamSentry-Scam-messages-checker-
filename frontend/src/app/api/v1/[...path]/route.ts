import { NextRequest } from "next/server";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const base = process.env.BACKEND_URL || "http://localhost:8000";
  const target = `${base}/api/v1/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const key of ["content-type", "x-session-id", "idempotency-key", "x-correlation-id", "accept", "last-event-id"]) { const value = request.headers.get(key); if (value) headers.set(key, value); }
  const upstream = await fetch(target, { method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(), cache: "no-store", signal: request.signal });
  const outHeaders = new Headers();
  for (const key of ["content-type", "cache-control", "x-accel-buffering"]) { const value = upstream.headers.get(key); if (value) outHeaders.set(key, value); }
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
