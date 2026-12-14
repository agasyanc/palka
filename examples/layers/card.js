import { Point, Rectangle } from 'palka/geometry'
import { SceneNode, HitTester } from 'palka/scene'

export class Card extends SceneNode {
  constructor(id, x, y, color) {
    super(id)
    this.position = new Point(x, y)
    this.color = color
  }

  get bbox() { return new Rectangle(0, 0, 112, 80) }

  // This editor changes positions only. Keep the saved points independent.
  captureSnapshot() { return this.position.copy() }
  applySnapshot(position) {
    this.position = position.copy()
    this.transformChanged()
  }
}

export class CardHitTester extends HitTester {
  test(point, card) {
    return card.bbox.contains(card.world_to_local(point)) ? card : null
  }
}
