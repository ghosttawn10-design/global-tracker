import * as webpush from "web-push";
import { eq } from "drizzle-orm";
import { db, appConfigTable, pushSubscriptionsTable } from "@workspace/db";
import { ensureExtendedSchema } from "./ensure-schema";
import { logger } from "./logger";

const VAPID_PUBLIC_KEY_CONFIG = "vapid_public_key";
const VAPID_PRIVATE_KEY_CONFIG = "vapid_private_key";

let cachedKeys: { publicKey: string; privateKey: string; subject: string } | null = null;
let keysPromise: Promise<{ publicKey: string; privateKey: string; subject: string }> | null = null;

export async function getVapidKeys(): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  if (cachedKeys) return cachedKeys;
  if (keysPromise) return keysPromise;

  keysPromise = (async () => {
    const subject = (process.env.VAPID_SUBJECT ?? "mailto:support@globaltrack.com").trim();
    const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();

    if (envPublic && envPrivate) {
      webpush.setVapidDetails(subject, envPublic, envPrivate);
      cachedKeys = { publicKey: envPublic, privateKey: envPrivate, subject };
      return cachedKeys;
    }

    await ensureExtendedSchema();

    const [pubRow] = await db
      .select()
      .from(appConfigTable)
      .where(eq(appConfigTable.key, VAPID_PUBLIC_KEY_CONFIG))
      .limit(1);
    const [privRow] = await db
      .select()
      .from(appConfigTable)
      .where(eq(appConfigTable.key, VAPID_PRIVATE_KEY_CONFIG))
      .limit(1);

    if (pubRow?.value && privRow?.value) {
      webpush.setVapidDetails(subject, pubRow.value, privRow.value);
      cachedKeys = { publicKey: pubRow.value, privateKey: privRow.value, subject };
      return cachedKeys;
    }

    const generated = webpush.generateVAPIDKeys();
    const now = new Date();

    await db
      .insert(appConfigTable)
      .values({ key: VAPID_PUBLIC_KEY_CONFIG, value: generated.publicKey, updatedAt: now })
      .onConflictDoUpdate({
        target: appConfigTable.key,
        set: { value: generated.publicKey, updatedAt: now },
      });

    await db
      .insert(appConfigTable)
      .values({ key: VAPID_PRIVATE_KEY_CONFIG, value: generated.privateKey, updatedAt: now })
      .onConflictDoUpdate({
        target: appConfigTable.key,
        set: { value: generated.privateKey, updatedAt: now },
      });

    webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
    cachedKeys = { publicKey: generated.publicKey, privateKey: generated.privateKey, subject };
    logger.info("Generated and persisted new VAPID keypair for Web Push");
    return cachedKeys;
  })();

  try {
    return await keysPromise;
  } finally {
    keysPromise = null;
  }
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export async function sendAdminPushNotification(
  payload: PushPayload,
): Promise<{ sent: number; failed: number; removed: number }> {
  try {
    await ensureExtendedSchema();
    await getVapidKeys();

    const subscriptions = await db.select().from(pushSubscriptionsTable);
    if (subscriptions.length === 0) {
      return { sent: 0, failed: 0, removed: 0 };
    }

    const serialized = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url ?? "/admin/chat",
      tag: payload.tag ?? "globaltrack-chat",
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
    });

    let sent = 0;
    let failed = 0;
    let removed = 0;

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            serialized,
          );
          sent += 1;
        } catch (err: any) {
          const statusCode = err?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await db
              .delete(pushSubscriptionsTable)
              .where(eq(pushSubscriptionsTable.id, sub.id));
            removed += 1;
          } else {
            failed += 1;
            logger.warn({ err, subId: sub.id, statusCode }, "Failed to send Web Push notification");
          }
        }
      }),
    );

    return { sent, failed, removed };
  } catch (err) {
    logger.error({ err }, "Unexpected error sending Web Push notifications");
    return { sent: 0, failed: 0, removed: 0 };
  }
}
