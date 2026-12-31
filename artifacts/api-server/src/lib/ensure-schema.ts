import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

let initialized: Promise<void> | null = null;

export function ensureExtendedSchema(): Promise<void> {
  if (initialized) return initialized;

  initialized = (async () => {
    try {
      await db.execute(sql`
        ALTER TABLE "shipments"
        ADD COLUMN IF NOT EXISTS "package_photos" text
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "shipment_chat_messages" (
          "id" serial PRIMARY KEY NOT NULL,
          "shipment_id" integer NOT NULL REFERENCES "shipments"("id") ON DELETE cascade,
          "tracking_number" text NOT NULL,
          "sender_type" text NOT NULL,
          "message" text NOT NULL,
          "read_by_customer" boolean DEFAULT false NOT NULL,
          "read_by_admin" boolean DEFAULT false NOT NULL,
          "created_at" timestamp with time zone DEFAULT now() NOT NULL
        )
      `);

      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS "idx_shipment_chat_tracking"
        ON "shipment_chat_messages" ("tracking_number")
      `);

      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS "idx_shipment_chat_shipment_id"
        ON "shipment_chat_messages" ("shipment_id")
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "push_subscriptions" (
          "id" serial PRIMARY KEY NOT NULL,
          "endpoint" text NOT NULL UNIQUE,
          "p256dh" text NOT NULL,
          "auth" text NOT NULL,
          "user_agent" text,
          "created_at" timestamp with time zone DEFAULT now() NOT NULL,
          "updated_at" timestamp with time zone DEFAULT now() NOT NULL
        )
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "app_config" (
          "key" text PRIMARY KEY NOT NULL,
          "value" text NOT NULL,
          "updated_at" timestamp with time zone DEFAULT now() NOT NULL
        )
      `);
    } catch (err) {
      initialized = null;
      throw err;
    }
  })();

  return initialized;
}
