/**
 * Holds the newest change until it is sent, one send at a time.
 *
 * Signing out empties the phone, so `flush` must tell the truth: it also waits
 * for a send that is on its way, and a change that could not be sent goes back
 * into the queue (unless a newer one is there) instead of being forgotten.
 */
export interface SaveQueue<Job> {
  put: (job: Job) => void;
  /** Nothing to send after all (the change was undone). */
  drop: () => void;
  waiting: () => Job | null;
  /** A send is on its way: what the account will hold is not known yet. */
  sending: () => boolean;
  /** Send what waits. True when the account has everything. */
  flush: () => Promise<boolean>;
}

export const saveQueue = <Job>(send: (job: Job) => Promise<boolean>, canSend: () => boolean): SaveQueue<Job> => {
  let next: Job | null = null;
  let running: Promise<boolean> | null = null;

  const flush = (): Promise<boolean> => {
    if (next === null) return running ?? Promise.resolve(true);
    if (!canSend()) return Promise.resolve(false);
    if (running) return running.then(() => flush());
    const job = next;
    next = null;
    const sending = send(job)
      .catch(() => false)
      .then((ok) => {
        running = null;
        if (!ok) next ??= job;
        return ok;
      });
    running = sending;
    return sending;
  };

  return { put: (job) => { next = job; }, drop: () => { next = null; }, waiting: () => next, sending: () => running !== null, flush };
};
