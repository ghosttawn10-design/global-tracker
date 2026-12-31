import { Router, type Request, type Response } from "express";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pushSubscriptionsTable } from "@workspace/db";
import { ensureExtendedSchema } from "../lib/ensure-schema";
import { getVapidKeys, sendAdminPushNotification } from "../lib/web-push";
import { requireAdmin } from "./admin";

const router = Router();

const SubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

router.get("/public-key", async (_req: Request, res: Response): Promise<void> => {
  try {
    const { publicKey } = await getVapidKeys();
    res.json({ publicKey });
  } catch {
    res.status(500).json({ error: "Failed to load VAPID public key" });
  }
});

router.get("/status", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const { publicKey } = await getVapidKeys();
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pushSubscriptionsTable);

  const endpoint = typeof req.query.endpoint === "string" ? req.query.endpoint.trim() : "";
  let currentSubscribed = false;
  if (endpoint) {
    const [existing] = await db
      .select({ id: pushSubscriptionsTable.id })
      .from(pushSubscriptionsTable)
      .where(eq(pushSubscriptionsTable.endpoint, endpoint))
      .limit(1);
    currentSubscribed = Boolean(existing);
  }

  res.json({
    configured: true,
    publicKey,
    subscriptionCount: Number(rows[0]?.count ?? 0),
    currentSubscribed,
  });
});

router.post("/subscribe", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const parsed = SubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "validation_error", message: "Invalid push subscription" });
    return;
  }

  const now = new Date();
  const userAgent = String(req.headers["user-agent"] ?? "").slice(0, 500) || null;

  await db
    .insert(pushSubscriptionsTable)
    .values({
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptionsTable.endpoint,
      set: {
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
        updatedAt: now,
      },
    });

  res.status(201).json({ success: true });
});

router.post("/unsubscribe", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
  if (!endpoint) {
    res.status(400).json({ error: "Missing endpoint" });
    return;
  }

  await db
    .delete(pushSubscriptionsTable)
    .where(eq(pushSubscriptionsTable.endpoint, endpoint));

  res.json({ success: true });
});

router.post("/test", requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  const result = await sendAdminPushNotification({
    title: "GlobalTrack Notifications Active",
    body: "You will receive alerts here whenever a customer sends a message.",
    url: "/admin/chat",
    tag: "globaltrack-test",
  });

  res.json({ success: true, ...result });
});

export default router;
