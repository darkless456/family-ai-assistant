import {
  BackgroundJobDescriptor,
  BackgroundJobHandler,
} from './types';

export class DuplicateJobError extends Error {
  constructor(jobId: string) {
    super(`Background job already registered: ${jobId}`);
    this.name = 'DuplicateJobError';
  }
}

interface RegisteredJob {
  descriptor: BackgroundJobDescriptor;
  handler: BackgroundJobHandler;
  timer: ReturnType<typeof setInterval> | null;
}

/**
 * Host-run background job scheduler. Plugins register job descriptions;
 * the host owns the timers and removes a plugin's jobs on disable.
 */
export class JobScheduler {
  private readonly jobs = new Map<string, RegisteredJob>();
  private running = false;

  register(
    descriptor: BackgroundJobDescriptor,
    handler: BackgroundJobHandler,
  ): void {
    if (this.jobs.has(descriptor.id)) {
      throw new DuplicateJobError(descriptor.id);
    }
    const job: RegisteredJob = { descriptor, handler, timer: null };
    this.jobs.set(descriptor.id, job);
    if (this.running) {
      this.startTimer(job);
    }
  }

  unregister(id: string): void {
    const job = this.jobs.get(id);
    if (!job) {
      return;
    }
    if (job.timer !== null) {
      clearInterval(job.timer);
    }
    this.jobs.delete(id);
  }

  unregisterByPlugin(pluginId: string): string[] {
    const removed: string[] = [];
    for (const [id, job] of this.jobs) {
      if (job.descriptor.pluginId === pluginId) {
        removed.push(id);
        this.unregister(id);
      }
    }
    return removed;
  }

  start(): void {
    this.running = true;
    for (const job of this.jobs.values()) {
      this.startTimer(job);
    }
  }

  stop(): void {
    this.running = false;
    for (const job of this.jobs.values()) {
      if (job.timer !== null) {
        clearInterval(job.timer);
        job.timer = null;
      }
    }
  }

  listJobs(): BackgroundJobDescriptor[] {
    return [...this.jobs.values()].map((job) => job.descriptor);
  }

  async runJobNow(id: string): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) {
      throw new Error(`Background job not found: ${id}`);
    }
    await job.handler();
  }

  private startTimer(job: RegisteredJob): void {
    if (job.timer !== null) {
      return;
    }
    job.timer = setInterval(() => {
      // Defer through Promise.resolve().then so a synchronously throwing
      // handler is isolated too, not just async rejections.
      void Promise.resolve()
        .then(() => job.handler())
        .catch(() => undefined);
    }, job.descriptor.intervalMs);
    const timer = job.timer as unknown as { unref?: () => void };
    timer.unref?.();
  }
}
