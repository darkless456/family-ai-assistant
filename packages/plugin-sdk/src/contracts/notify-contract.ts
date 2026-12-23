export type NotifyPermission = 'granted' | 'denied' | 'undetermined';

export interface ScheduleNotificationInput {
  title: string;
  body?: string;
  /** Epoch milliseconds at which to fire; omit for immediate delivery. */
  at?: number;
  channelId?: string;
  data?: Record<string, unknown>;
}

/** Plugin-facing notification capability. */
export interface NotifyContract {
  schedule(input: ScheduleNotificationInput): Promise<string>;
  cancel(id: string): Promise<void>;
  requestPermission(): Promise<NotifyPermission>;
}
