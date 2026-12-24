/**
 * One small signal between the farm-record services and the screens: "a season,
 * cost, sale or reminder was just written". Home stays mounted while the farmer
 * works in another screen, so without it Home keeps showing the old record.
 */

export const RECORDS_EVENT = 'krishi-records-changed';

/** Tell the screens the farm record changed. Safe anywhere, also without a window (tests). */
export const announceRecordChange = (): void => {
  try {
    window.dispatchEvent(new Event(RECORDS_EVENT));
  } catch {
    // No window: nothing is listening.
  }
};

/** Listen for a change; returns the function that stops listening. */
export const onRecordChange = (listener: () => void): (() => void) => {
  window.addEventListener(RECORDS_EVENT, listener);
  return () => window.removeEventListener(RECORDS_EVENT, listener);
};

/** The phone's own storage is full or blocked, so a record kept only on the phone was not saved. */
export class DeviceStorageError extends Error {
  constructor() {
    super('The phone storage is full or blocked');
    this.name = 'DeviceStorageError';
  }
}

/** The `saved` promise of a record kept only on the phone: it fails when the write did. */
export const deviceSaved = (ok: boolean): Promise<void> => (ok ? Promise.resolve() : Promise.reject(new DeviceStorageError()));
