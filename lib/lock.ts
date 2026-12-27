// Runs the functions that share a name one at a time, in the order they asked.
// Chats are answered side by side (see transact() in lib/store.ts), so anything two of them must not do at the
// same moment takes a lock: booking a time, sending due booking emails, delivering one chat's messages.
//
// Lives on globalThis because Next.js may bundle this module more than once per server process.

const g = globalThis as unknown as { __dmaichatLocks?: Map<string, Promise<unknown>> };
const tails: Map<string, Promise<unknown>> = (g.__dmaichatLocks ??= new Map());

/** Don't take the same lock again inside `fn`: it would wait for itself forever. */
export function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const run = (tails.get(name) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  tails.set(name, tail);
  void tail.then(() => {
    if (tails.get(name) === tail) tails.delete(name);
  });
  return run;
}
