import { NextResponse } from "next/server";
import { prisma } from "../../../lib/prisma";
import type { HealthResponse } from "../../../lib/types";

export const dynamic = "force-dynamic";
const INFERENCE_URL = process.env.INFERENCE_URL ?? "http://127.0.0.1:8000";

export async function GET() {
  const [inference, database] = await Promise.all([
    fetch(`${INFERENCE_URL}/health`, { signal: AbortSignal.timeout(8_000), cache: "no-store" }) // allows for a serverless cold start
      .then((r) => r.ok)
      .catch(() => false),
    prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
  ]);
  const body: HealthResponse = { inference, database };
  return NextResponse.json(body);
}
