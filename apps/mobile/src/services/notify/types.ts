/**
 * Notification implementation-internal types (adapters, jobs, errors).
 * Plugin-facing contracts live in @family-ai/plugin-sdk.
 */
export type {
  NotifyContract,
  NotifyPermission,
  ScheduleNotificationInput,
} from '@family-ai/plugin-sdk';

import type {
  NotifyPermission,
  ScheduleNotificationInput,
} from '@family-ai/plugin-sdk';

export interface ScheduledNotification extends ScheduleNotificationInput {
  id: string;
  pluginId: string;
}

/** Platform notification binding (expo-notifications in production). */
export interface NotifyAdapter {
  requestPermission(): Promise<NotifyPermission>;
  schedule(notification: ScheduledNotification): Promise<void>;
  cancel(id: string): Promise<void>;
}

export interface BackgroundJobDescriptor {
  id: string;
  pluginId: string;
  intervalMs: number;
}

export type BackgroundJobHandler = () => void | Promise<void>;

export class NotifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotifyError';
  }
}

export class NotificationNotOwnedError extends NotifyError {
  constructor(pluginId: string, notificationId: string) {
    super(
      `Plugin "${pluginId}" does not own notification "${notificationId}"`,
    );
    this.name = 'NotificationNotOwnedError';
  }
}
