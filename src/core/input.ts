export type InputType =
  | 'pointerdown' | 'pointermove' | 'pointerup' | 'pointerdrag' | 'pointerstartdrag'
  | 'dblclick' | 'wheel' | 'keydown' | 'keyup' | 'contextmenu'

export interface Modifiers {
  primary: boolean
  shift: boolean
  alt: boolean
  ctrl: boolean
  meta: boolean
}

/** Structural input for adapters. No browser globals or platform detection. */
export interface ModifierKeys {
  type?: string
  key?: string
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

export function getModifiers(keys: ModifierKeys, primary: 'ctrl' | 'meta' | 'either' = 'ctrl'): Modifiers {
  let { shiftKey: shift = false, altKey: alt = false, ctrlKey: ctrl = false, metaKey: meta = false } = keys
  if (keys.type === 'keydown' || keys.type === 'keyup') {
    const down = keys.type === 'keydown'
    switch (keys.key) {
      case 'Shift': shift = down; break
      case 'Alt': alt = down; break
      case 'Control': ctrl = down; break
      case 'Meta': meta = down; break
    }
  }
  return { shift, alt, ctrl, meta, primary: primary === 'either' ? ctrl || meta : primary === 'meta' ? meta : ctrl }
}

/** Plain data. Screen coordinates are local to the view in logical units. */
export interface InputEvent<Target = unknown> {
  type: InputType
  target?: Target
  screenX: number
  screenY: number
  worldX: number
  worldY: number
  modifiers: Modifiers
  pointerId?: number
  pointerType?: string
  pressure?: number
  button?: number
  buttons?: number
  movementX?: number
  movementY?: number
  deltaX?: number
  deltaY?: number
  key?: string
  code?: string
  repeat?: boolean
}

export { PointerTracker, type PointerSample, type PointerMove } from './pointer_tracker.js'
export { Cursor, CursorTheme, type CursorImage } from './cursor.js'
