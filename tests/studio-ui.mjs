// Smoke test do app compilado. Nenhuma chamada sai do computador.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { freshDataDir } from './helpers.mjs'

freshDataDir()
process.env.GEMINI_API_KEY = ''
process.env.OPENROUTER_API_KEY = 'teste'
process.env.VM_MOCK_QUIET = '1'
process.env.VM_POLL_MS = '120'
delete process.env.MOCK_FAIL_JOB
delete process.env.MOCK_STUCK_JOB
const { mock } = await import('../tools/studio/mock-openrouter.mjs')
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const provider = 'http://127.0.0.1:' + mock.address().port
process.env.VM_OPENROUTER_ORIGIN = provider
process.env.OPENROUTER_BASE_URL = provider + '/api/v1'
const nativeFetch = globalThis.fetch
let origin, server, browser
const exceptions = []
globalThis.fetch = (url, options) => {
  if (String(url).startsWith('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/')) return Response.json([{ data: '10/10/2026', valor: '5.25' }])
  const target = new URL(url)
  if (target.origin !== provider && target.origin !== origin) {
    exceptions.push('Tentativa de chamada externa durante o teste')
    throw new Error('Somente o provedor local de testes está disponível.')
  }
  return nativeFetch(url, options)
}

try {
  const { startServer } = await import('../server/server.mjs')
  const { loadProject } = await import('../tools/studio/project.mjs')
  const token = randomUUID()
  server = await startServer({ distDir: resolve('dist'), port: 0, token })
  origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({
    headless: true,
    ...(process.env.VM_BROWSER ? { executablePath: process.env.VM_BROWSER } : { channel: 'chrome' }),
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-vm-session': token }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  await page.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()))
  page.on('pageerror', (error) => exceptions.push(error.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name, root) => button(name, root).click()
  const visible = (selector, timeout = 12000) => page.locator(selector).first().waitFor({ state: 'visible', timeout })
  const until = async (predicate, timeout = 15000) => {
    const start = Date.now()
    while (!(await predicate())) {
      if (Date.now() - start > timeout) throw Error('Tempo excedido ao aguardar ' + String(predicate))
      await page.waitForTimeout(100)
    }
  }
  const dialog = page.locator('.modal[role=dialog]')
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
  }
  const checkWidth = () =>
    page.evaluate(() => {
      for (const selector of ['.bench-scroll', '.library', '.control-rail', '.modal', '.topbar']) {
        for (const el of document.querySelectorAll(selector)) {
          if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) throw Error('Rolagem horizontal em ' + selector)
        }
      }
    })
  await page.goto(origin)
  await click(/A última transmissão/)
  await page.getByPlaceholder('Novo curta').fill('Meu título')
  await click(/Lume/)
  await visible('[role=alertdialog]')
  assert.equal(await page.evaluate(() => document.activeElement.innerText), 'Cancelar')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByPlaceholder('Novo curta').inputValue(), 'Meu título')
  await click('Criar projeto')
  await visible('.brief')
  const id = await page.evaluate(() => localStorage.getItem('vm-project'))
  const project = () => loadProject(id)
  const get = async (path) => {
    const r = await fetch(origin + '/local-api/studio/projects/' + id + path, { headers: { 'x-vm-session': token } })
    assert.ok(r.ok)
    return r.json()
  }
  assert.equal(project().title, 'Meu título')
  assert.equal(project().spendLog.length, 0)
  // Retarde a primeira resposta de Ctrl+S e digite novamente antes da confirmação.
  const title = page.getByRole('textbox', { name: 'Nome do projeto' })
  const fields = origin + '/local-api/studio/projects/' + id + '/fields'
  let releaseSave
  const delaySave = new Promise((resolve) => {
    releaseSave = resolve
  })
  await page.route(
    fields,
    async (route) => {
      const response = await route.fetch()
      await delaySave
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await title.fill('Primeira versão')
  await title.press('Control+s')
  await until(() => project().title === 'Primeira versão')
  await title.fill('Meu título')
  releaseSave()
  await visible('.bench-status:has-text("Salvo no PC")')
  assert.equal(await title.inputValue(), 'Meu título')
  await title.blur()
  await until(() => project().title === 'Meu título')
  // Uma falha já encerrada também deve bloquear o pedido pago.
  await page.route(fields, (route) => route.fulfill({ status: 503, json: { error: 'Falha simulada' } }), { times: 1 })
  await title.fill('Antes de gerar')
  await title.blur()
  await visible('button:has-text("Tentar salvar")')
  await click('Desenvolver ideia')
  await visible('.bench-status:has-text("Falha ao salvar")')
  assert.equal(project().spendLog.length, 0)
  assert.equal(project().title, 'Meu título')
  await click('Tentar salvar')
  await until(() => project().title === 'Antes de gerar')
  await title.fill('Meu título')
  await title.press('Control+s')
  await title.fill('Título final')
  await click('Meus projetos')
  await page.locator('button.project-open').filter({ hasText: 'Título final' }).click()
  await visible('.brief')
  assert.equal(project().title, 'Título final')
  console.log('OK · Salvamento em série, navegação, recuperação de falha e bloqueio de geração')
  await page.setViewportSize({ width: 980, height: 640 })
  await click('Ajustes do Estúdio')
  await checkWidth()
  assert.ok(await button('Salvar ajustes').evaluate((x) => x.getBoundingClientRect().bottom <= innerHeight))
  await close()
  const picker = page.locator('.model-choice').nth(2)
  await picker.click()
  await visible('.catalog')
  assert.ok(await page.locator('.workspace').evaluate((x) => x.inert))
  const input = dialog.getByLabel('Buscar modelo')
  await input.fill('muse')
  await visible('.catalog-row:has-text("Muse mock")')
  assert.ok(await button('Sem suporte a referências', dialog).isDisabled())
  await input.fill('seedream')
  await visible('.catalog-row:has-text("Seedream mock")')
  await checkWidth()
  await click('Usar para quadros iniciais', dialog)
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await picker.evaluate((x) => x === document.activeElement))
  assert.match(await picker.innerText(), /seedream/i)
  assert.doesNotMatch(await page.locator('.model-choice').nth(1).innerText(), /seedream/i)
  await click('Modo foco')
  await page.keyboard.press('Escape')
  await visible('.strips')
  await page.keyboard.press('Alt+2')
  await visible('h1:text("Roteiro")')
  await page.keyboard.press('Alt+1')
  await checkWidth()
  await click('Desenvolver ideia')
  await visible('.st-quote')
  await click('Aprovar e ir para Roteiro')
  await click('Gerar roteiro com o Diretor')
  await click('Aprovar e ir para Bíblia')
  await click('Criar Bíblia com o Diretor')
  await visible('.ref-sheet')
  await click('Aprovar e ir para Planos')
  await click(/Gerar planos com o Diretor/)
  await visible('.plan-line')
  assert.equal(new Set(project().shots.map((s) => s.summary)).size, 3)
  await click(/Selecionar plano 1/)
  await click('Conversar sobre todos os planos')
  await page.getByLabel('Mensagem sobre a sequência').fill('Mude a luz no segundo plano.')
  await click('Enviar sobre a sequência')
  await click('Aplicar à sequência sem gerar mídia')
  await until(() => project().shots[1].summary === 'A luz muda.')
  await click('Desfazer alterações')
  await until(() => project().shots[1].summary !== 'A luz muda.')
  await click('Conversar sobre todos os planos')
  await click('Diretor')
  await page.locator('.shot-chat textarea').fill('Confira a luz.')
  await click('Enviar ao Diretor')
  await visible('.thread-log p')
  assert.equal(project().shots[0].thread.length, 1)
  assert.ok(project().shots.every((s) => !s.clip))
  await checkWidth()
  await click('Aprovar e ir para Imagens')
  await click('Revisar orçamento')
  const before = project()
  const preview = await get('/budget?resolution=720p')
  await page.locator('.st-budget select').first().selectOption('720p')
  await page.locator('.st-budget input[type=number]').fill('8')
  await click('Aprovar orçamento')
  await visible('[role=alertdialog]')
  assert.deepEqual(project(), before)
  await page.keyboard.press('Escape')
  assert.ok(await dialog.isVisible())
  await click('Aprovar orçamento')
  await click(/Aprovar US/)
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual((await get('')).estimate, preview)
  await page.setViewportSize({ width: 1440, height: 900 })
  await click(/Gerar pendentes/, page.locator('.asset-toolbar'))
  await until(() => project().refs.every((x) => x.image) && project().shots[0].startFrame, 35000)
  await click('Ir para Vídeos')
  await click('Prompt', page.locator('.board-inspector'))
  const prompt = project().shots[0].prompt + ' Keep the camera steady.'
  await page.getByLabel('Prompt de vídeo').fill(prompt)
  await click(/Gerar curta/)
  await until(() => project().shots[0].prompt === prompt)
  await visible('button:has-text("Aprovar e continuar")', 45000)
  assert.equal(project().shots.filter((s) => s.clip).length, 1)
  await click(/Aprovar e continuar/)
  await until(() => project().shots.every((s) => s.clip), 60000)
  await visible('.clip-count')
  await checkWidth()
  console.log('OK · Ideia, Bíblia, planos, modelos, custos, imagens e três vídeos com pausa para revisão')

  const second = project().shots[1]
  await click('Ir para Som')
  await click(/Compor trilha/)
  await until(() => project().outputs.music)
  await visible('audio[aria-label="Trilha do filme"]')
  await checkWidth()
  await click('Ir para a edição')
  await click(/Selecionar plano 2/)
  await click('Mover para a direita')
  await until(() => project().editPlan?.clips.at(-1).shotId === second.id)
  await click('Mover para a esquerda')
  await until(() => project().editPlan.clips[1].shotId === second.id)
  await page.getByLabel('Entrada (s)', { exact: true }).fill('0.8')
  await page.getByLabel('Saída (s)', { exact: true }).fill('5.5')
  await click(/Selecionar plano 1/)
  await until(() => project().editPlan.clips[1].to === 5.5)
  assert.equal(project().editPlan.clips[1].from, 0.8)
  await page.getByLabel('Cartela de abertura').click()
  await page.getByLabel('Texto', { exact: true }).fill('Uma Última Luz')
  await click('Cinema')
  await page.getByLabel('Tarjas de cinema (2.39:1)').click()
  await until(() => project().editPlan.look?.preset === 'cinema' && project().editPlan.look.letterbox)
  await page.getByLabel('Resolução da montagem').selectOption('480p')
  await click('Montar filme')
  await visible('.edit-result video', 90000)
  assert.equal(project().editPlan.titleCard.text, 'Uma Última Luz')
  await visible('.film-report:has-text("BCB")')
  assert.match(await page.locator('.film-report').innerText(), /HappyWan/i)
  await click('Ir para publicação')
  await click('Gerar pacote com o Diretor')
  await until(() => project().publish.youtubeTitle)
  await click('Salvar TXT')
  await until(() => project().outputs.youtube)
  await click('Capa')
  await page.locator('.st-frame').first().click()
  await visible('.st-thumb')
  await page.getByLabel(/Título da capa/).fill('A luz')
  await click('Aplicar título')
  await until(() => project().outputs.thumb.text === 'A luz')
  await click('Trailer')
  await click('Montar trailer')
  await visible('.st-final-v', 60000)
  const out = project().outputs
  for (const k of ['film', 'subtitles', 'thumb', 'trailer', 'youtube']) {
    const file = out[k].file
    const res = await fetch(origin + '/local-api/studio/projects/' + id + '/file?p=' + encodeURIComponent(file) + '&download=1', {
      headers: { 'x-vm-session': token },
    })
    assert.ok(res.ok && Number(res.headers.get('content-length')) > 0, k)
    await res.body.cancel()
  }
  await click(/Galeria/)
  await visible('.gallery.open .vcard')
  if (!(await page.locator('.gallery .src-pill--studio').count())) await click(/Estúdio/, page.locator('.gallery__bar'))
  await until(async () => (await page.locator('.gallery .src-pill--studio').count()) === 2)
  await page.locator('.gallery .vcard__thumb').first().click()
  await visible('.lightbox')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('.gallery.open').isVisible())
  await page.locator('.gallery .vcard').first().getByText('Abrir projeto').click()
  await page.locator('.gallery.open').waitFor({ state: 'hidden' })
  await visible('.exports')
  console.log('OK · FFmpeg, cortes, filme, SRT, textos, capa, trailer, downloads e galeria')

  await click('Canvas')
  await click(/Texto para vídeo/)
  await visible('.gen-node')
  const count = await page.locator('.react-flow__node').count()
  assert.equal(count, 2)
  await click('Estúdio')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+Enter')
  assert.equal(await page.locator('.react-flow__node').count(), count)
  assert.equal(await page.locator('.confirm').count(), 0)
  await click('Canvas')
  await page.keyboard.press('Control+z')
  await visible('.canvas-intro')
  await click('Estúdio')
  await click('Meus projetos')
  const remove = page.locator('button[aria-label^="Excluir "]').first()
  await remove.click()
  await click('Cancelar', page.getByRole('alertdialog'))
  assert.ok(project().outputs.film)
  await remove.click()
  const deletion = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith('/projects/' + id))
  await click('Excluir projeto', page.getByRole('alertdialog'))
  const result = await (await deletion).json()
  assert.deepEqual(result, { ok: true, cleanupPending: false })
  await remove.waitFor({ state: 'detached' })
  assert.throws(project, /não encontrado/)
  console.log('OK · Cancelamento e exclusão do projeto temporário com vídeos')

  // Produção completa: da ideia ao filme com uma aprovação de valor e uma pausa nos planos.
  await visible('.composer')
  await page.getByLabel(/Sua ideia/).fill('Um robô tenta manter acesa a última lâmpada da cidade.')
  await click('Produzir curta completo')
  await visible('.produce-card')
  const film = await page.evaluate(() => localStorage.getItem('vm-project'))
  assert.equal(loadProject(film).budget.approvedAt, null, 'abrir o preço não aprova nada')
  await page.getByLabel('Quando parar para você ver').selectOption('plans')
  await click(/Aprovar até/)
  await visible('.production.warn', 40000)
  assert.ok(loadProject(film).shots.length && loadProject(film).shots.every((s) => !s.clip && !s.startFrame))
  await click('Ver planos')
  await visible('.plan-line')
  await checkWidth()
  await click('Continuar')
  await visible('.production.ok', 90000)
  const made = loadProject(film)
  assert.ok(made.outputs.film && made.outputs.trailer && made.outputs.thumb && made.outputs.music)
  assert.ok(made.spendLog.reduce((a, x) => a + x.usd, 0) <= made.budget.limit)
  await click('Assistir ao filme')
  await visible('.edit-result video')
  console.log('OK · Produção completa: ideia, planos, vídeos, trilha, filme, capa e trailer')
  assert.deepEqual(exceptions, [])
  console.log('OK · Canvas e atalhos isolados, sem chamadas externas')
} finally {
  await browser?.close()
  server?.close()
  mock.close()
  globalThis.fetch = nativeFetch
}
