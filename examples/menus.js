import { MenuButton, ContextMenu } from 'palka/ui'

export function mountMenus(root) {
  const panel = document.createElement('section')
  panel.className = 'demo'
  panel.innerHTML = `
    <div class="actions"><button type="button">Shape ▾</button><output></output></div>
    <div class="preview" tabindex="0" role="group" aria-label="Shape preview" aria-haspopup="menu">
      <div style="width:112px;height:112px"></div>
    </div>`
  root.append(panel)
  const target = panel.querySelector('.preview')
  const shape = target.firstElementChild
  const colors = { Violet: '#6046c5', Rust: '#b44623', Teal: '#107769' }
  let color = 'Violet', round = false
  function draw() {
    shape.style.background = colors[color]
    shape.style.borderRadius = round ? '50%' : '12px'
    panel.querySelector('output').value = color + (round ? ' circle' : ' square')
  }
  draw()
  const options = {
    label: 'Shape actions',
    items: () => [
      { label: round ? 'Make square' : 'Make circle', action: () => { round = !round; draw() } },
      { label: 'Fill', children: Object.keys(colors).map(name => ({
        label: name, disabled: color === name, action: () => { color = name; draw() }
      })) },
      { divider: true },
      { label: 'Reset', disabled: !round && color === 'Violet',
        action: () => { color = 'Violet'; round = false; draw() } }
    ]
  }
  const button = new MenuButton(panel.querySelector('button'), options)
  const context = new ContextMenu({ ...options, target })
  return () => { button.destroy(); context.destroy(); panel.remove() }
}
