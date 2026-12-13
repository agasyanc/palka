export type ClassKey<T extends object> = abstract new (...args: never[]) => T

/** Each registry owns its mappings. The caller owns the registered instances. */
export class Registry<Service extends object, Target extends object = object> {
  private entries = new Map<object, { service: Service }>()

  private defaults = new Map<object, Service>()

  /** Used when this prototype has no explicit registration. */
  registerDefault(type: ClassKey<Target>, service: Service): void {
    this.defaults.set(type.prototype, service)
  }

  /** Replaces any previous mapping. A stale release cannot remove its replacement. */
  register(type: ClassKey<Target>, service: Service): () => void {
    const key = type.prototype
    const entry = { service }
    this.entries.set(key, entry)
    return () => {
      if (this.entries.get(key) === entry) this.entries.delete(key)
    }
  }

  resolve(target: Target): Service | undefined {
    let prototype = Object.getPrototypeOf(target)
    while (prototype) {
      const service = this.entries.get(prototype)?.service ?? this.defaults.get(prototype)
      if (service) return service
      prototype = Object.getPrototypeOf(prototype)
    }
    return undefined
  }

  unregister(type: ClassKey<Target>): boolean {
    return this.entries.delete(type.prototype)
  }

  clear(): void {
    this.entries.clear()
    this.defaults.clear()
  }
}
