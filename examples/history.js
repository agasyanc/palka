import { History, Transaction } from 'palka/history'

export function mountHistory(host) {
  host.innerHTML = `
    <section class="demo">
      <div class="actions">
        <button type="button">Undo</button><button type="button">Redo</button>
        <output></output>
      </div>
      <div class="preview"><div></div></div>
      <label>Corner radius <input type="range" min="0" max="90" value="12"></label>
    </section>`
  const [undo, redo] = host.querySelectorAll('button')
  const slider = host.querySelector('input')
  const shape = host.querySelector('.preview div')
  const history = new History()
  const tx = new Transaction()
  const model = {
    radius: 12,
    captureSnapshot() { return this.radius },
    applySnapshot(radius) { this.radius = radius }
  }
  let active = false
  let cancelled = false
  function render() {
    slider.value = model.radius
    shape.style.borderRadius = model.radius + 'px'
    host.querySelector('output').textContent = model.radius + ' px'
    undo.disabled = active || !history.canUndo
    redo.disabled = active || !history.canRedo
  }
  slider.onpointerdown = () => { cancelled = false }
  slider.oninput = () => {
    if (!cancelled) {
      if (!active) tx.begin([model])
      active = true
      model.radius = slider.valueAsNumber
    }
    render()
  }
  slider.onchange = () => {
    if (active) tx.commit(history)
    active = false
    render()
  }
  function cancel() {
    if (!active) return
    tx.cancel()
    active = false
    cancelled = true
    render()
  }
  slider.onpointercancel = cancel
  slider.onkeydown = event => {
    if (event.key === 'Escape') cancel()
    else if (!active) cancelled = false
  }
  undo.onclick = () => { history.undo(); render() }
  redo.onclick = () => { history.redo(); render() }
  render()
  return cancel
}
