import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  shipmentsTable,
  shipmentChatMessagesTable,
  siteSettingsTable,
} from "@workspace/db";
import { ensureExtendedSchema } from "../lib/ensure-schema";
import { sendAdminPushNotification } from "../lib/web-push";
import { requireAdmin } from "./admin";

const router = Router();

const MessageBodySchema = z.object({
  message: z.string().trim().min(1, "Message cannot be empty").max(2000, "Message is too long"),
});

async function getCompanyName(): Promise<string> {
  try {
    const [settings] = await db
      .select({ companyName: siteSettingsTable.companyName })
      .from(siteSettingsTable)
      .limit(1);
    return settings?.companyName?.trim() || "GlobalTrack Support";
  } catch {
    return "GlobalTrack Support";
  }
}

async function findShipmentByTracking(trackingNumber: string) {
  const normalized = trackingNumber.trim();
  if (!normalized) return null;
  const [shipment] = await db
    .select()
    .from(shipmentsTable)
    .where(eq(shipmentsTable.trackingNumber, normalized))
    .limit(1);
  return shipment ?? null;
}

function formatMessage(m: typeof shipmentChatMessagesTable.$inferSelect) {
  return {
    id: m.id,
    shipmentId: m.shipmentId,
    trackingNumber: m.trackingNumber,
    senderType: m.senderType, // "customer" | "support"
    message: m.message,
    readByCustomer: m.readByCustomer,
    readByAdmin: m.readByAdmin,
    createdAt: m.createdAt.toISOString(),
  };
}

// ── Admin Endpoints ──────────────────────────────────────────────────────────

router.get("/admin/unread-count", requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(shipmentChatMessagesTable)
    .where(
      and(
        eq(shipmentChatMessagesTable.senderType, "customer"),
        eq(shipmentChatMessagesTable.readByAdmin, false),
      ),
    );
  res.json({ unreadCount: Number(rows[0]?.count ?? 0) });
});

router.get("/admin/conversations", requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();

  const [shipments, messages] = await Promise.all([
    db.select().from(shipmentsTable).orderBy(desc(shipmentsTable.createdAt)).limit(200),
    db
      .select()
      .from(shipmentChatMessagesTable)
      .orderBy(desc(shipmentChatMessagesTable.createdAt)),
  ]);

  const byShipment = new Map<
    number,
    {
      unreadCount: number;
      messageCount: number;
      lastMessage: string | null;
      lastSenderType: string | null;
      lastMessageAt: string | null;
    }
  >();

  for (const m of messages) {
    let entry = byShipment.get(m.shipmentId);
    if (!entry) {
      entry = {
        unreadCount: 0,
        messageCount: 0,
        lastMessage: m.message,
        lastSenderType: m.senderType,
        lastMessageAt: m.createdAt.toISOString(),
      };
      byShipment.set(m.shipmentId, entry);
    }
    entry.messageCount += 1;
    if (m.senderType === "customer" && !m.readByAdmin) {
      entry.unreadCount += 1;
    }
  }

  const conversations = shipments.map((s) => {
    const info = byShipment.get(s.id);
    return {
      shipmentId: s.id,
      trackingNumber: s.trackingNumber,
      recipientName: s.recipientName,
      senderName: s.senderName,
      origin: s.origin,
      destination: s.destination,
      currentStatus: s.currentStatus,
      currentLocation: s.currentLocation,
      unreadCount: info?.unreadCount ?? 0,
      messageCount: info?.messageCount ?? 0,
      lastMessage: info?.lastMessage ?? null,
      lastSenderType: info?.lastSenderType ?? null,
      lastMessageAt: info?.lastMessageAt ?? null,
      updatedAt: s.updatedAt.toISOString(),
    };
  });

  conversations.sort((a, b) => {
    if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
    if (b.unreadCount > 0 && a.unreadCount === 0) return 1;
    if (a.lastMessageAt && b.lastMessageAt) {
      return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    }
    if (a.lastMessageAt && !b.lastMessageAt) return -1;
    if (!a.lastMessageAt && b.lastMessageAt) return 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  res.json({ conversations });
});

router.get("/admin/threads/:trackingNumber", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const shipment = await findShipmentByTracking(trackingNumber);

  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  const shouldMarkRead = req.query.markRead === "1" || req.query.markRead === "true";
  if (shouldMarkRead) {
    await db
      .update(shipmentChatMessagesTable)
      .set({ readByAdmin: true })
      .where(
        and(
          eq(shipmentChatMessagesTable.shipmentId, shipment.id),
          eq(shipmentChatMessagesTable.senderType, "customer"),
          eq(shipmentChatMessagesTable.readByAdmin, false),
        ),
      );
  }

  const messages = await db
    .select()
    .from(shipmentChatMessagesTable)
    .where(eq(shipmentChatMessagesTable.shipmentId, shipment.id))
    .orderBy(asc(shipmentChatMessagesTable.createdAt));

  res.json({
    shipment: {
      id: shipment.id,
      trackingNumber: shipment.trackingNumber,
      recipientName: shipment.recipientName,
      senderName: shipment.senderName,
      origin: shipment.origin,
      destination: shipment.destination,
      currentStatus: shipment.currentStatus,
      currentLocation: shipment.currentLocation,
    },
    messages: messages.map(formatMessage),
  });
});

router.post("/admin/threads/:trackingNumber/messages", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const parsed = MessageBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "validation_error", message: parsed.error.issues[0]?.message ?? "Invalid message" });
    return;
  }

  const shipment = await findShipmentByTracking(trackingNumber);
  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  const [created] = await db
    .insert(shipmentChatMessagesTable)
    .values({
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      senderType: "support",
      message: parsed.data.message,
      readByCustomer: false,
      readByAdmin: true,
    })
    .returning();

  // Sending a reply also acknowledges any pending customer messages.
  await db
    .update(shipmentChatMessagesTable)
    .set({ readByAdmin: true })
    .where(
      and(
        eq(shipmentChatMessagesTable.shipmentId, shipment.id),
        eq(shipmentChatMessagesTable.senderType, "customer"),
        eq(shipmentChatMessagesTable.readByAdmin, false),
      ),
    );

  res.status(201).json({ message: formatMessage(created!) });
});

router.post("/admin/threads/:trackingNumber/read", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const shipment = await findShipmentByTracking(trackingNumber);
  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  await db
    .update(shipmentChatMessagesTable)
    .set({ readByAdmin: true })
    .where(
      and(
        eq(shipmentChatMessagesTable.shipmentId, shipment.id),
        eq(shipmentChatMessagesTable.senderType, "customer"),
        eq(shipmentChatMessagesTable.readByAdmin, false),
      ),
    );

  res.json({ success: true });
});

router.delete("/admin/messages/:id", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: "Invalid message id" });
    return;
  }

  await db
    .delete(shipmentChatMessagesTable)
    .where(eq(shipmentChatMessagesTable.id, id));
  res.status(204).send();
});

// ── Public Customer Endpoints (scoped by tracking number) ────────────────────

router.get("/:trackingNumber", async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const shipment = await findShipmentByTracking(trackingNumber);

  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  const shouldMarkRead = req.query.markRead === "1" || req.query.markRead === "true";
  if (shouldMarkRead) {
    await db
      .update(shipmentChatMessagesTable)
      .set({ readByCustomer: true })
      .where(
        and(
          eq(shipmentChatMessagesTable.shipmentId, shipment.id),
          eq(shipmentChatMessagesTable.senderType, "support"),
          eq(shipmentChatMessagesTable.readByCustomer, false),
        ),
      );
  }

  const [messages, companyName] = await Promise.all([
    db
      .select()
      .from(shipmentChatMessagesTable)
      .where(eq(shipmentChatMessagesTable.shipmentId, shipment.id))
      .orderBy(asc(shipmentChatMessagesTable.createdAt)),
    getCompanyName(),
  ]);

  const unreadCount = messages.filter(
    (m) => m.senderType === "support" && !m.readByCustomer,
  ).length;

  res.json({
    trackingNumber: shipment.trackingNumber,
    shipmentId: shipment.id,
    companyName,
    unreadCount,
    messages: messages.map(formatMessage),
  });
});

router.post("/:trackingNumber/messages", async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const parsed = MessageBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "validation_error", message: parsed.error.issues[0]?.message ?? "Invalid message" });
    return;
  }

  const shipment = await findShipmentByTracking(trackingNumber);
  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  const [created] = await db
    .insert(shipmentChatMessagesTable)
    .values({
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      senderType: "customer",
      message: parsed.data.message,
      readByCustomer: true,
      readByAdmin: false,
    })
    .returning();

  // Also mark waiting support replies as read since the customer engaged.
  await db
    .update(shipmentChatMessagesTable)
    .set({ readByCustomer: true })
    .where(
      and(
        eq(shipmentChatMessagesTable.shipmentId, shipment.id),
        eq(shipmentChatMessagesTable.senderType, "support"),
        eq(shipmentChatMessagesTable.readByCustomer, false),
      ),
    );

  const preview =
    parsed.data.message.length > 100
      ? `${parsed.data.message.slice(0, 97)}...`
      : parsed.data.message;

  void sendAdminPushNotification({
    title: `New message · ${shipment.trackingNumber}`,
    body: `${shipment.recipientName}: ${preview}`,
    url: `/admin/chat?number=${encodeURIComponent(shipment.trackingNumber)}`,
    tag: `chat-${shipment.trackingNumber}`,
  });

  res.status(201).json({ message: formatMessage(created!) });
});

router.post("/:trackingNumber/read", async (req: Request, res: Response): Promise<void> => {
  await ensureExtendedSchema();
  const trackingNumber = String(req.params.trackingNumber ?? "").trim();
  const shipment = await findShipmentByTracking(trackingNumber);
  if (!shipment) {
    res.status(404).json({ error: "not_found", message: "Shipment not found" });
    return;
  }

  await db
    .update(shipmentChatMessagesTable)
    .set({ readByCustomer: true })
    .where(
      and(
        eq(shipmentChatMessagesTable.shipmentId, shipment.id),
        eq(shipmentChatMessagesTable.senderType, "support"),
        eq(shipmentChatMessagesTable.readByCustomer, false),
      ),
    );

  res.json({ success: true });
});

export default router;
