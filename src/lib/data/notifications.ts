import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notificationChannels, notificationLog, users } from "@/lib/db/schema";

export type ChannelRow = {
  id: number;
  name: string;
  topic: string;
  createdByName: string | null;
  createdAt: Date;
};

export async function getChannels(): Promise<ChannelRow[]> {
  return db
    .select({
      id: notificationChannels.id,
      name: notificationChannels.name,
      topic: notificationChannels.topic,
      createdByName: users.name,
      createdAt: notificationChannels.createdAt,
    })
    .from(notificationChannels)
    .leftJoin(users, eq(notificationChannels.createdBy, users.id))
    .orderBy(desc(notificationChannels.createdAt));
}

export type LogRow = {
  id: number;
  channelId: number | null;
  channelName: string | null;
  title: string | null;
  message: string;
  priority: number;
  sentByName: string | null;
  sentAt: Date;
};

export async function getRecentLog(limit = 30): Promise<LogRow[]> {
  return db
    .select({
      id: notificationLog.id,
      channelId: notificationLog.channelId,
      channelName: notificationChannels.name,
      title: notificationLog.title,
      message: notificationLog.message,
      priority: notificationLog.priority,
      sentByName: users.name,
      sentAt: notificationLog.sentAt,
    })
    .from(notificationLog)
    .leftJoin(notificationChannels, eq(notificationLog.channelId, notificationChannels.id))
    .leftJoin(users, eq(notificationLog.sentBy, users.id))
    .orderBy(desc(notificationLog.sentAt))
    .limit(limit);
}
