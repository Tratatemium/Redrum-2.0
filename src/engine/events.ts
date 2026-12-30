type Handler<T> = (detail: T) => void;

/** A small typed event emitter. `Events` maps event names to their detail. */
export class Emitter<Events extends object> {
  private handlers = new Map<keyof Events, Set<Handler<never>>>();

  /** Returns a function that removes the handler again. */
  on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
    let handlers = this.handlers.get(event);
    if (!handlers) this.handlers.set(event, (handlers = new Set()));
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  emit<K extends keyof Events>(
    event: K,
    ...[detail]: Events[K] extends void ? [] : [Events[K]]
  ): void {
    for (const handler of this.handlers.get(event) ?? []) {
      (handler as Handler<Events[K] | undefined>)(detail);
    }
  }
}
