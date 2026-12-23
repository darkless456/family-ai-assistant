import { generateId } from '../storage/types';
import {
  NotificationNotOwnedError,
  NotifyAdapter,
  NotifyContract,
  NotifyError,
  NotifyPermission,
  ScheduleNotificationInput,
  ScheduledNotification,
} from './types';

/**
 * Host-owned notification scheduling. Plugins schedule through the
 * plugin-scoped wrapper in PluginContext (which binds the owner);
 * `scheduleFor`/`cancelFor` keep ownership records so a plugin cannot
 * cancel another plugin's (or the host's) notifications.
 */
export class NotifyService implements NotifyContract {
  private readonly records = new Map<string, ScheduledNotification>();
  private permissionCache: NotifyPermission | null = null;

  constructor(private readonly adapter: NotifyAdapter | null) {}

  schedule(input: ScheduleNotificationInput): Promise<string> {
    return this.scheduleFor('host', input);
  }

  cancel(id: string): Promise<void> {
    return this.cancelFor('host', id);
  }

  async scheduleFor(
    pluginId: string,
    input: ScheduleNotificationInput,
  ): Promise<string> {
    const adapter = this.requireAdapter();
    if (!input.title) {
      throw new NotifyError('Notification title must not be empty');
    }
    const permission = await this.ensurePermission();
    if (permission !== 'granted') {
      throw new NotifyError('Notification permission is not granted');
    }
    const notification: ScheduledNotification = {
      ...input,
      id: generateId('ntf'),
      pluginId,
    };
    await adapter.schedule(notification);
    this.records.set(notification.id, notification);
    return notification.id;
  }

  async cancelFor(pluginId: string, id: string): Promise<void> {
    const adapter = this.requireAdapter();
    const record = this.records.get(id);
    if (!record || record.pluginId !== pluginId) {
      throw new NotificationNotOwnedError(pluginId, id);
    }
    await adapter.cancel(id);
    this.records.delete(id);
  }

  async requestPermission(): Promise<NotifyPermission> {
    const adapter = this.requireAdapter();
    this.permissionCache = await adapter.requestPermission();
    return this.permissionCache;
  }

  listFor(pluginId: string): ScheduledNotification[] {
    return [...this.records.values()].filter(
      (record) => record.pluginId === pluginId,
    );
  }

  private async ensurePermission(): Promise<NotifyPermission> {
    if (this.permissionCache === 'granted') {
      return this.permissionCache;
    }
    return this.requestPermission();
  }

  private requireAdapter(): NotifyAdapter {
    if (!this.adapter) {
      throw new NotifyError('Notification adapter is not configured');
    }
    return this.adapter;
  }
}
