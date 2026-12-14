import { Popover } from 'palka/ui'

export function mountPopover(root) {
  const board = document.createElement('section')
  board.className = 'demo grid-board'
  board.innerHTML = '<button type="button" aria-expanded="false">Grid · 24 px</button>'
  root.append(board)
  const trigger = board.querySelector('button')
  const content = document.createElement('div')
  content.className = 'grid-options'
  content.setAttribute('role', 'group')
  content.setAttribute('aria-label', 'Grid spacing')
  const popup = new Popover({
    content, boundary: board, offset: 6, focus: 'first', returnFocus: trigger,
    onOpen: () => trigger.setAttribute('aria-expanded', 'true'),
    onClose: () => trigger.setAttribute('aria-expanded', 'false')
  })
  for (const step of [12, 24, 48]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = step + ' px'
    button.onclick = () => {
      board.style.backgroundSize = step + 'px ' + step + 'px'
      trigger.textContent = 'Grid · ' + button.textContent
      popup.close()
    }
    content.append(button)
  }
  trigger.onclick = () => popup.toggle(trigger)
  board.oncontextmenu = event => {
    event.preventDefault()
    popup.open({ x: event.clientX, y: event.clientY })
  }
  return () => { popup.destroy(); board.remove() }
}
