import { Point } from 'palka/geometry'
import { History, Transaction } from 'palka/history'

const item = {
  position: new Point(),
  captureSnapshot() { return this.position.copy() },
  applySnapshot(point) { this.position = point.copy() }
}

const history = new History()
const drag = new Transaction()
history.watch('change', () => console.log(item.position))

drag.begin([item])
item.position = new Point(5, 10)
item.position = new Point(12, 24)
drag.commit(history)
history.undo()
history.redo()
