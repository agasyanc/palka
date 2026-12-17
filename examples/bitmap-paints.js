import { Assets } from 'palka/assets'
import { ImagePaint, PatternPaint } from 'palka/paint'

// Local artwork keeps both examples usable without a server or a file picker.
export const landscape = new ImagePaint({asset:'sunset'})
export const mosaic = new PatternPaint({asset:'mosaic',width:80,height:80})

export function sampleAssets(assets = new Assets(), photo = landscape, pattern = mosaic) {
  const scene = new OffscreenCanvas(960,540)
  const ctx = scene.getContext('2d')
  const sky = ctx.createLinearGradient(0,0,0,410)
  sky.addColorStop(0,'#614bc5')
  sky.addColorStop(.58,'#fc7e87')
  sky.addColorStop(1,'#ffca73')
  ctx.fillStyle = sky
  ctx.fillRect(0,0,960,540)
  ctx.fillStyle = '#fff4bd'
  ctx.beginPath()
  ctx.arc(594,220,105,0,Math.PI*2)
  ctx.fill()
  for (const [fill,points] of [
    ['#ac4c86',[0,284,165,155,364,300,455,242,664,331,797,145,960,310]],
    ['#623686',[0,224,224,326,319,254,505,365,605,332,781,275,960,190]],
    ['#302267',[0,293,108,284,290,387,429,370,548,413,830,297,960,311]],
    ['#171944',[0,375,245,457,488,446,630,491,760,408,960,340]]
  ]) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(0,540)
    for (let i=0;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1])
    ctx.lineTo(960,540)
    ctx.fill()
  }
  assets.register(photo.asset,scene.transferToImageBitmap(),image=>image.close())

  const tile = new OffscreenCanvas(256,256)
  const c = tile.getContext('2d')
  c.fillStyle = '#ffedae'
  c.fillRect(0,0,256,256)
  c.translate(128,128)
  for (const color of ['#264d57','#f86440','#8865eb','#262351']) {
    c.fillStyle = color
    c.beginPath()
    c.arc(0,0,128,0,Math.PI/2)
    c.arc(128,128,128,Math.PI,1.5*Math.PI)
    c.fill()
    c.rotate(Math.PI/2)
  }
  assets.register(pattern.asset,tile)
  return assets
}
