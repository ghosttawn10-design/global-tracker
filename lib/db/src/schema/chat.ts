import { pgTable, serial, text, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { shipmentsTable } from "./shipments";

export const shipmentChatMessagesTable = pgTable("shipment_chat_messages", {
  id: serial("id").primaryKey(),
  shipmentId: integer("shipment_id")
    .notNull()
    .references(() => shipmentsTable.id, { onDelete: "cascade" }),
  trackingNumber: text("tracking_number").notNull(),
  senderType: text("sender_type").notNull(), // "customer" | "support"
  message: text("message").notNull(),
  readByCustomer: boolean("read_by_customer").notNull().default(false),
  readByAdmin: boolean("read_by_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptionsTable = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appConfigTable = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ShipmentChatMessage = typeof shipmentChatMessagesTable.$inferSelect;
export type PushSubscription = typeof pushSubscriptionsTable.$inferSelect;
export type AppConfig = typeof appConfigTable.$inferSelect;
