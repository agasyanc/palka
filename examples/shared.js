import { openBoard } from './board.js'

// Only the two message queues connect these replicas.
export function mountBoard(host) {
  host.innerHTML = `
    <div class="demo">
      <div class="clients"></div>
      <div class="actions"><button type="button">Sync moves</button><output></output></div>
    </div>`
  const initial = JSON.stringify({
    version: 1, applied: [],
    strokes: [{ id: 'ink', origin: [0, 0], points: [[-37, 5], [-25, -10], [-12, 12], [8, -20], [20, 7], [37, -2]] }]
  })
  const sync = host.querySelector('button')
  const status = host.querySelector('output')
  const clients = ['Alice', 'Bob'].map((name, index) => {
    const board = openBoard(initial)
    const panel = document.createElement('section')
    panel.innerHTML = `
      <h2>${name}</h2>
      <div class="client-view">
        <svg viewBox="-120 -55 240 110" aria-label="Stroke on ${name}’s board" role="img">
          <path stroke="#bdbac8" stroke-dasharray="3 4" d="M0 -55 V55" />
          <polyline fill="none" stroke="${index ? '#d2593e' : '#6751da'}" stroke-linecap="round" stroke-linejoin="round" stroke-width="8" />
        </svg>
      </div>
      <div class="actions">
        <button type="button">−10</button><button type="button">+10</button>
        <button type="button">Undo</button><output></output>
      </div>`
    host.querySelector('.clients').append(panel)
    const stroke = board.scene.root.children[0]
    const line = panel.querySelector('polyline')
    line.setAttribute('points', stroke.points.map(p => [p.x, p.y].join(',')).join(' '))
    const [left, right, undo] = panel.querySelectorAll('button')
    left.onclick = () => { board.move('ink', -10, 0); render() }
    right.onclick = () => { board.move('ink', 10, 0); render() }
    undo.onclick = () => { board.history.undo(); render() }
    function draw(scale) {
      const x = stroke.position.x
      line.setAttribute('transform', `scale(${scale}) translate(${x} 0)`)
      panel.querySelector('output').textContent = 'x = ' + x
      undo.disabled = !board.history.canUndo
    }
    return { board, stroke, draw }
  })
  function render() {
    const extent = Math.max(...clients.map(c => Math.abs(c.stroke.position.x)))
    const scale = Math.min(1, 110 / (extent + 42))
    for (const client of clients) client.draw(scale)
    const count = clients.reduce((sum, c) => sum + c.board.outbox.length, 0)
    sync.disabled = count === 0
    status.textContent = count ? count + ' pending' : 'In sync'
  }
  sync.onclick = () => {
    clients.forEach(({ board }, i) => {
      for (const message of board.outbox.splice(0)) clients[1 - i].board.receive(message)
    })
    render()
  }
  render()
  return () => clients.forEach(c => c.board.scene.dispose())
}
