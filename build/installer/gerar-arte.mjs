// Execute node build/installer/gerar-arte.mjs após npm ci. Usa Chrome ou VM_BROWSER.
// Os retângulos de interação e a barra de progresso devem coincidir com installer.nsh.
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../../', import.meta.url)))
const data = (path) => readFileSync(path).toString('base64')
const browser = await chromium.launch(process.env.VM_BROWSER ? { executablePath: process.env.VM_BROWSER } : { channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.evaluate(
    async ({ svg, font }) => {
      const face = new FontFace('Inter', 'url(data:font/woff2;base64,' + font + ')', { weight: '100 900' })
      document.fonts.add(await face.load())
      const mark = new Image()
      mark.src = 'data:image/svg+xml;base64,' + svg
      await mark.decode()
      const canvas = document.createElement('canvas')
      const g = canvas.getContext('2d')
      const accent = '#ffa457',
        white = '#f5f6f8',
        muted = '#b0b6c2',
        bg = '#101115'
      const box = (x, y, w, h, color, r = 0) => {
        g.fillStyle = color
        g.beginPath()
        g.roundRect(x, y, w, h, r)
        g.fill()
      }
      const label = (text, y, size, weight, color = white) => {
        g.font = weight + ' ' + size + 'px Inter'
        g.textAlign = 'center'
        g.fillStyle = color
        g.fillText(text, 300, y)
      }
      window.render = (kind, k, rect, format) => {
        const icon = kind === 'icon',
          side = kind === 'sidebar'
        const w = icon ? 256 : side ? 164 : 600,
          h = icon ? 256 : side ? 314 : 380
        canvas.width = Math.round(w * k)
        canvas.height = Math.round(h * k)
        g.scale(k, k)
        if (icon) {
          box(4, 4, 248, 248, '#383b42', 52)
          box(7, 7, 242, 242, '#17191e', 49)
          g.drawImage(mark, 25, 38, 208, 185)
        } else {
          box(0, 0, w, h, bg)
          const glow = g.createRadialGradient(w / 2, 60, 0, w / 2, 100, 245)
          glow.addColorStop(0, '#ffa45713')
          glow.addColorStop(1, '#ffa45700')
          box(0, 0, w, 240, glow)
          for (let x = w / 2 - 320; x < w; x += 32) box(x, 0, 1, 234, '#ffffff05')
          for (let y = 9; y < 225; y += 32) box(0, y, w, 1, '#ffffff05')
          box(0, 0, w, 2, accent)
          if (side) {
            g.drawImage(mark, 34, 107, 96, 85)
          } else {
            for (const x of [237, 363])
              for (const y of [42, 148]) {
                box(x === 237 ? x : x - 13, y, 14, 1, '#67605a')
                box(x, y === 42 ? y : y - 13, 1, 14, '#67605a')
              }
            g.drawImage(mark, 251, 51, 99, 88)
            g.letterSpacing = '-1.3px'
            label('VideoMaking', 193, 34, 760)
            g.letterSpacing = '0px'
            label('Estúdio de vídeo com IA', 219, 15, 450, muted)
            if (kind === 'welcome') {
              box(190, 252, 220, 48, accent, 9)
              label('Instalar', 282, 16, 700, bg)
              label('Instalação para seu usuário, sem precisar de administrador.', 324, 12, 450, muted)
              label('Cria atalhos na Área de Trabalho e no menu Iniciar.', 342, 12, 450, muted)
              g.beginPath()
              g.moveTo(567, 23)
              g.lineTo(577, 33)
              g.moveTo(577, 23)
              g.lineTo(567, 33)
              g.lineWidth = 1.6
              g.strokeStyle = muted
              g.stroke()
            } else if (kind !== 'bg') {
              const [title, hint] = {
                inst: ['Instalando o VideoMaking…', 'O app abre assim que a instalação terminar.'],
                upd: ['Atualizando o VideoMaking…', 'Seus vídeos, sua chave e seus projetos serão mantidos.'],
                done: ['Tudo pronto', 'Abrindo o VideoMaking…'],
              }[kind]
              label(title, 276, 16, 600)
              box(150, 290, 300, 4, kind === 'done' ? accent : '#2f343c')
              label(hint, 321, 13, 450, muted)
            }
          }
        }
        if (format === 'png') return canvas.toDataURL().split(',')[1]
        const [x, y, width, height] = (rect ?? [0, 0, w, h]).map((n) => Math.round(n * k))
        const rgba = g.getImageData(x, y, width, height).data
        const stride = (width * 3 + 3) & ~3
        const bytes = new Uint8Array(54 + stride * height)
        const header = new DataView(bytes.buffer)
        for (const [at, n] of [
          [0, 0x4d42],
          [2, bytes.length],
          [10, 54],
          [14, 40],
          [18, width],
          [22, height],
          [26, 0x180001],
          [34, stride * height],
        ])
          header.setUint32(at, n, true)
        for (let j = 0; j < height; j++) {
          let p = 54 + (height - 1 - j) * stride
          for (let i = 0; i < width; i++) {
            const offset = 4 * (j * width + i)
            for (let c = 2; c >= 0; c--) bytes[p++] = rgba[offset + c]
          }
        }
        let result = ''
        for (let i = 0; i < bytes.length; i += 32768) result += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return btoa(result)
      }
    },
    { svg: data('public/mark.svg'), font: data('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2') },
  )
  const render = async (...args) => Buffer.from(await page.evaluate((a) => window.render(...a), args), 'base64')
  const icon = (size) => render('icon', size / 256, null, 'png')
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  const parts = [header]
  let start = header.length
  for (const [i, n] of sizes.entries()) {
    const png = await icon(n)
    const p = 6 + 16 * i
    header[p] = header[p + 1] = n % 256
    header.writeUInt16LE(1, p + 4)
    header.writeUInt16LE(32, p + 6)
    header.writeUInt32LE(png.length, p + 8)
    header.writeUInt32LE(start, p + 12)
    parts.push(png)
    start += png.length
  }
  for (const path of ['build/icon', 'electron/assets/icon', 'public/favicon']) {
    writeFileSync(path + '.ico', Buffer.concat(parts))
    writeFileSync(path + '.png', await icon(path.startsWith('public') ? 64 : 512))
  }
  writeFileSync('public/icon-256.png', await icon(256))
  for (const scale of [100, 125, 150, 175, 200]) {
    const out = 'build/installer/art/' + scale + '/'
    const bmp = async (file, kind, rect) => writeFileSync(out + file + '.bmp', await render(kind, scale / 100, rect))
    await bmp('bg', 'bg')
    await bmp('button', 'welcome', [190, 252, 220, 48])
    await bmp('close', 'welcome', [556, 12, 32, 32])
    for (const kind of ['welcome', 'inst', 'upd', 'done']) await bmp('panel-' + kind, kind, [40, 246, 520, 100])
  }
  writeFileSync('build/installer/sidebar.bmp', await render('sidebar', 2))
  writeFileSync('docs/instalador/boas-vindas.png', await render('welcome', 1, null, 'png'))
  writeFileSync('docs/instalador/instalando.png', await render('inst', 1, null, 'png'))
} finally {
  await browser.close()
}
