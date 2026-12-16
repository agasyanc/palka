export type ClassKey<T extends object> = abstract new (...args: never[]) => T

interface Registration<Service> {
  service: Service
  fallback: Service | undefined
  explicit: boolean
}

/** Each registry owns its mappings. The caller owns the registered instances. */
export class Registry<Service extends object, Target extends object = object> {
  private registrations = new Map<object, Registration<Service>>()

  /** Used when this prototype has no explicit registration. */
  registerDefault(type: ClassKey<Target>, service: Service): void {
    const key = type.prototype
    const current = this.registrations.get(key)
    if (current?.explicit) current.fallback = service
    else this.registrations.set(key, { service, fallback: service, explicit: false })
  }

  /** Replaces any previous mapping. A stale release cannot remove its replacement. */
  register(type: ClassKey<Target>, service: Service): () => void {
    const key = type.prototype
    const fallback = this.registrations.get(key)?.fallback
    const entry = { service, fallback, explicit: true }
    this.registrations.set(key, entry)
    return () => {
      if (this.registrations.get(key) === entry) this.removeOverride(key, entry)
    }
  }

  resolve(target: Target): Service | undefined {
    let prototype = Object.getPrototypeOf(target)
    while (prototype) {
      const entry = this.registrations.get(prototype)
      if (entry) return entry.service
      prototype = Object.getPrototypeOf(prototype)
    }
    return undefined
  }

  unregister(type: ClassKey<Target>): boolean {
    const key = type.prototype
    const entry = this.registrations.get(key)
    if (!entry?.explicit) return false
    this.removeOverride(key, entry)
    return true
  }

  private removeOverride(key: object, entry: Registration<Service>): void {
    if (entry.fallback) {
      entry.service = entry.fallback
      entry.explicit = false
    } else {
      this.registrations.delete(key)
    }
  }

  clear(): void {
    this.registrations.clear()
  }
}
