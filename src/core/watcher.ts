export type WatchHandler = (...args: any[]) => void;

// The browser's reportError logs the error and fires window "error"; elsewhere fall back to the console
export function report(error: unknown) {
  if (typeof reportError === 'function') reportError(error);
  else console.error(error);
}

interface SuspendedEvent {
  event: string;
  args: any[];
}

export default class Watcher{
  // Per event, the handlers in subscription order; a Set keeps subscribe and unsubscribe O(1)
  private _handlers: Map<string, Set<WatchHandler>> = new Map();
  private _suspend_depth: number = 0;
  private _suspended_events: SuspendedEvent[] = [];
  private _coalescible = new Map<string, SuspendedEvent>();
  private _preserved_events = new Map<string, number>();

  /**
   * Subscribes `handler` to one or more events and returns a function that unsubscribes it.
   * Subscribing the same handler to the same event again does nothing.
   */
  watch(event: string|string[], handler: WatchHandler): () => void {
    const events = typeof event == 'string' ? [event] : event;
    for (const e of events) {
      let handlers = this._handlers.get(e);
      if (!handlers) this._handlers.set(e, handlers = new Set());
      handlers.add(handler);
    }
    return () => events.forEach(e => this.unwatch(e, handler));
  }

  unwatch(event: string, handler: WatchHandler){
    this._handlers.get(event)?.delete(handler);
  }

  /**
   * Calls the handlers subscribed when the event fires, as DOM events do: one added meanwhile
   * waits for the next fire, one removed meanwhile is skipped. A handler that throws is reported
   * and the others still run.
   */
  fire(event: string, ...args: any[]){
    if (this._suspend_depth > 0) {
      // A preserved occurrence ends the run of mergeable occurrences of this name.
      const preserve = this._preserved_events.has(event);
      if (preserve) this._coalescible.delete(event);
      const queued = this._coalescible.get(event);
      if (queued) {
        queued.args = args;
      } else {
        const entry = { event, args };
        this._suspended_events.push(entry);
        if (!preserve) this._coalescible.set(event, entry);
      }
      return;
    }

    const handlers = this._handlers.get(event);
    if (!handlers || handlers.size === 0) return;
    for (const handler of Array.from(handlers)) {
      if (!handlers.has(handler)) continue;
      try {
        handler(...args);
      } catch (error) {
        report(error);
      }
    }
  }

  get suspended(): boolean {
    return this._suspend_depth > 0;
  }

  /** Holds events until the matching resume(); calls nest. Prefer batch(). */
  suspend(){
    this._suspend_depth++;
  }

  resume(){
    if (this._suspend_depth === 0) return;
    this._suspend_depth--;
    if (this._suspend_depth > 0) return;
    const events = this._suspended_events;
    this._suspended_events = [];
    this._coalescible.clear();
    for (const { event, args } of events) {
      this.fire(event, ...args);
    }
  }

  /** Runs `fn` with this watcher suspended; held events go out once at the end, even if it throws. */
  batch<T>(fn: () => T): T {
    return Watcher.batch([this], fn);
  }

  /** Runs `fn` with all watchers suspended. Membership events may retain each payload. */
  static batch<T>(watchers: Iterable<Watcher>, fn: () => T, preserveEvents: readonly string[] = []): T {
    const list = Array.from(watchers);
    list.forEach(w => {
      w.suspend();
      for (const event of preserveEvents) w._preserved_events.set(event, (w._preserved_events.get(event) ?? 0) + 1);
    });
    try {
      return fn();
    } finally {
      list.forEach(w => {
        for (const event of preserveEvents) {
          const count = w._preserved_events.get(event)! - 1;
          if (count) w._preserved_events.set(event, count);
          else w._preserved_events.delete(event);
        }
        w.resume();
      });
    }
  }
}

