import { cookies } from "next/headers";
import { z } from "zod";
import { getCurrentSession } from "@/auth/session";
import { getDb } from "@/core/db";
import { DEVICE_COOKIE, deviceOrigin, parseDeviceCookie } from "@/core/devices";
import { submitCrashReport } from "@/core/feedback";
import { getEnv } from "@/lib/env";
import { readBody, sameOrigin, status } from "../request";

/** Most a report can be: far more than a trimmed one. */
const MAX_BODY_BYTES = 32 * 1024;

const line = (max: number) => z.string().max(max);
// What may be missing: Swift's Codable leaves out a nil.
const optionalLine = (max: number) =>
  line(max)
    .nullish()
    .transform((v) => v ?? null);
const Report = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  signature: line(200).min(1),
  appVersion: line(32),
  build: line(32),
  os: line(64),
  cpu: line(32),
  exception: z.object({ type: line(64).min(1), signal: optionalLine(32), subtype: optionalLine(200) }),
  frames: z.array(line(300)).max(80),
  totalFrames: z.number().int().min(0).max(10_000_000),
});

/**
 * A crash report from the Mac app (apps/mac CrashReports.swift), which the
 * user agreed to send: filed in the feedback list, one item per bug
 * (submitCrashReport). The app sends it from its own signed-in page, so
 * this is the session's, and only the app's: the request must carry its
 * device cookie. As /api/ai's reads: same origin, signed in, a small valid
 * body, and a bare status back; 201 once it's filed, which the app takes as
 * sent.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return status(403);
  const session = await getCurrentSession();
  if (!session) return status(401);
  const userId = session.user.id;
  const cookie = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!parseDeviceCookie(cookie)) return status(403);
  const listId = getEnv().FEEDBACK_LIST_ID;
  if (!listId) return status(404);
  const body = await readBody(request, MAX_BODY_BYTES);
  if (body === null) return status(413);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return status(400);
  }
  const report = Report.safeParse(json);
  if (!report.success) return status(400);
  const { db } = getDb();
  try {
    submitCrashReport(db, userId, { listId, report: report.data }, deviceOrigin(db, userId, cookie));
  } catch (error) {
    if (error instanceof Error && /too many crash reports/.test(error.message)) return status(429);
    throw error;
  }
  return status(201);
}
