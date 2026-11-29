import { NextResponse } from "next/server";

// Proxy to the FastAPI inference microservice, so the browser only ever talks to this app.
const INFERENCE_URL = process.env.INFERENCE_URL ?? "http://127.0.0.1:8000";

export async function POST(req: Request) {
  const payload = await req.text();
  try {
    const res = await fetch(`${INFERENCE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      signal: AbortSignal.timeout(20_000), // first request after idle includes the Python cold start
      cache: "no-store",
    });
    return new NextResponse(await res.text(), { status: res.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return NextResponse.json(
      { error: "Inference service unavailable. Start it with `uvicorn main:app --port 8000` in server/." },
      { status: 502 },
    );
  }
}
