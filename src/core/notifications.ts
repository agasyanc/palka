import { Watcher } from 'palka/events'

export type NotificationType = 'info' | 'success' | 'warning' | 'error'

export type NotificationAction = Readonly<{ label: string } & (
  { onClick: () => void, href?: never } | { href: string, onClick?: never }
)>

export interface Notification {
  readonly id: string
  readonly message: string
  readonly type: NotificationType
  /** Display time in milliseconds. Zero means persistent. The presenter owns the clock. */
  readonly duration: number
  readonly actions: readonly NotificationAction[]
}

export type NotificationOptions = Partial<Omit<Notification, 'message' | 'type'>>
export type NotificationUpdate = Partial<Omit<Notification, 'id'>>

const empty: readonly NotificationAction[] = Object.freeze([])

function copyActions(actions: readonly NotificationAction[]) {
  if (!actions.length) return empty
  return Object.freeze(actions.map(action => {
    const callback = typeof action.onClick === 'function' && action.href === undefined
    const link = typeof action.href === 'string' && action.href.trim() && action.onClick === undefined
    if (!action.label.trim() || (!callback && !link)) {
      throw new TypeError('Expected a label and either a callback or a link')
    }
    return Object.freeze({ ...action })
  }))
}

function sameActions(a: readonly NotificationAction[], b: readonly NotificationAction[]) {
  return a === b || (a.length === b.length && a.every((action, i) =>
    action.label === b[i].label && action.onClick === b[i].onClick && action.href === b[i].href))
}

/** An ordered store per workspace. Read items initially and after each change event. */
export class Notifications extends Watcher {
  private readonly entries = new Map<string, Notification>()
  private snapshot?: readonly Notification[]
  private serial = 0

  get items(): readonly Notification[] {
    return this.snapshot ??= Object.freeze(Array.from(this.entries.values()))
  }

  get(id: string) { return this.entries.get(id) }

  /** Reusing an id replaces the whole message in place, including its actions. */
  show(message: string, options: NotificationOptions & { type?: NotificationType } = {}): string {
    let { id } = options
    if (id === undefined) {
      do { id = 'notification-' + ++this.serial } while (this.entries.has(id))
    }
    this.store(id, message, options.type ?? 'info', options.duration ?? 6000, options.actions ?? empty)
    return id
  }

  info(message: string, options?: NotificationOptions) { return this.show(message, { ...options, type: 'info' }) }
  success(message: string, options?: NotificationOptions) { return this.show(message, { ...options, type: 'success' }) }
  warning(message: string, options?: NotificationOptions) { return this.show(message, { ...options, type: 'warning' }) }
  error(message: string, options?: NotificationOptions) { return this.show(message, { ...options, type: 'error' }) }

  /** Patch an existing message. A late update cannot recreate a dismissed message. */
  update(id: string, patch: NotificationUpdate): boolean {
    const current = this.get(id)
    if (!current) return false
    return this.store(id, patch.message ?? current.message, patch.type ?? current.type,
      patch.duration ?? current.duration, patch.actions ?? current.actions)
  }

  /** Pass the displayed item to prevent a stale timeout from dismissing its replacement. */
  dismiss(target: string | Notification): boolean {
    const id = typeof target === 'string' ? target : target.id
    if (typeof target !== 'string' && this.get(id) !== target) return false
    if (!this.entries.delete(id)) return false
    this.changed()
    return true
  }

  clear() {
    if (!this.entries.size) return
    this.entries.clear()
    this.changed()
  }

  private store(id: string, message: string, type: NotificationType, duration: number,
                actions: readonly NotificationAction[]) {
    if (!id.trim() || !message.trim()) throw new TypeError('Expected a non-empty notification id and message')
    if (type !== 'info' && type !== 'success' && type !== 'warning' && type !== 'error') {
      throw new TypeError('Unknown notification type')
    }
    if (!Number.isFinite(duration) || duration < 0) throw new RangeError('Expected a finite non-negative duration')
    const current = this.get(id)
    const next = current && sameActions(actions, current.actions) ? current.actions : copyActions(actions)
    if (current && current.message === message && current.type === type &&
        current.duration === duration && current.actions === next) return false
    this.entries.set(id, Object.freeze({ id, message, type, duration, actions: next }))
    this.changed()
    return true
  }

  private changed() {
    this.snapshot = undefined
    this.fire('change')
  }
}
