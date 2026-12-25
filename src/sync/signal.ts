// Тонкий зв'язок між сховищами та синхронізацією. Без імпортів, щоб не було циклів.
export type EraseScope = 'studio' | 'lab-a' | 'lab-b' | 'lab-c' | 'lab-d' | 'lab-b-device' | 'lab-c-device' | 'lab-d-device';

export interface SyncHook {
  changed(): void;
  deletedPreset(id: string): void;
  erased(scopes: EraseScope[]): void;
}
let hook: SyncHook | null = null;
export const setHook = (h: SyncHook): void => { hook = h; };

/** Викликається після кожного запису у сховище. */
export const changed = (): void => hook?.changed();
/** Лише явні видалення: відсутність запису локально нічого не видаляє в базі. */
export const deletedPreset = (id: string): void => hook?.deletedPreset(id);
export const erased = (...scopes: EraseScope[]): void => hook?.erased(scopes);

const listeners = new Set<() => void>();
/** Підписка на дані, що прийшли з бази або з іншої вкладки. */
export const onRemote = (fn: () => void): void => { listeners.add(fn); };
export const emitRemote = (): void => { for (const fn of listeners) fn(); };
