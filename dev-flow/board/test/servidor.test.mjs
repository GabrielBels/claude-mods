import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { request } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { criarServidor } from '../lib/servidor.mjs'

const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url))
let pasta = ''
let raiz = ''
let outro = ''
let registro = ''
/** @type {ReturnType<typeof criarServidor>} */
let servidor
let base = ''

before(async () => {
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'dev-flow-board-srv-')))
  raiz = join(pasta, 'repo').replace(/\\/g, '/')
  mkdirSync(join(raiz, 'docs'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', raiz])
  for (const [chave, valor] of [['user.email', 't@e.com'], ['user.name', 'T'], ['core.autocrlf', 'false']]) {
    execFileSync('git', ['config', chave, valor], { cwd: raiz })
  }
  writeFileSync(join(raiz, 'docs', 'requirements.md'), '# Requirements\n## [REQ-001] Um\n**Priority**: High\n---\n## [REQ-002] Dois\n---\n')
  execFileSync('git', ['add', '.'], { cwd: raiz })
  execFileSync('git', ['commit', '-q', '-m', 'inicio'], { cwd: raiz })
  // A sibling dev-flow project, and a sibling folder that is not one.
  outro = join(pasta, 'outro').replace(/\\/g, '/')
  execFileSync('git', ['init', '-q', '-b', 'main', outro])
  for (const [chave, valor] of [['user.email', 't@e.com'], ['user.name', 'T']]) {
    execFileSync('git', ['config', chave, valor], { cwd: outro })
  }
  writeFileSync(join(outro, 'requirements.md'), '# Requirements\n## [REQ-010] Do outro\n---\n')
  execFileSync('git', ['add', '.'], { cwd: outro })
  execFileSync('git', ['commit', '-q', '-m', 'inicio'], { cwd: outro })
  mkdirSync(join(pasta, 'sem-git'))
  registro = join(pasta, 'registro', 'board.json')
  servidor = criarServidor(raiz, { intervalo: 50, registro })
  await new Promise(pronto => servidor.listen(0, '127.0.0.1', () => pronto(undefined)))
  const endereco = servidor.address()
  base = `http://127.0.0.1:${typeof endereco === 'object' && endereco !== null ? endereco.port : 0}`
})

after(async () => {
  await new Promise(fechado => servidor.close(() => fechado(undefined)))
  // The change check that was running when the server closed still holds the folder until its git ends.
  await servidor.vigiando()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

test('serves the page and the board as JSON, and refuses another host', async () => {
  const pagina = await fetch(`${base}/`)
  assert.equal(pagina.status, 200)
  assert.match(await pagina.text(), /<title>/)
  const quadro = await (await fetch(`${base}/api/quadro`)).json()
  assert.deepEqual(quadro.reqs.map((/** @type {{ id: string }} */ req) => req.id), ['REQ-002', 'REQ-001'])
  assert.deepEqual(quadro.colunas.slice(0, 2).map((/** @type {{ nome: string }} */ coluna) => coluna.nome), ['Backlog', 'A fazer'])
  const secao = await (await fetch(`${base}/api/secao?id=REQ-001`)).json()
  assert.match(secao.texto, /\*\*Priority\*\*: High/)
  // fetch cannot change the Host header; a raw request plays a page that resolved another name to 127.0.0.1.
  const deOutroHost = await new Promise((pronto, falhou) => {
    const pedido = request(`${base}/api/quadro`, { headers: { host: 'evil.example' } }, resposta => (resposta.resume(), pronto(resposta.statusCode)))
    pedido.on('error', falhou)
    pedido.end()
  })
  assert.equal(deOutroHost, 403)
  assert.equal((await fetch(`${base}/../lib/servidor.mjs`)).status, 404)
})

test('lists the project it was opened on and its dev-flow siblings, and serves each one, but no unknown folder', async () => {
  const { projetos, inicial } = await (await fetch(`${base}/api/projetos`)).json()
  assert.equal(inicial, raiz)
  assert.deepEqual(projetos.map((/** @type {{ nome: string }} */ projeto) => projeto.nome), ['outro', 'repo'])
  const doOutro = await (await fetch(`${base}/api/quadro?projeto=${encodeURIComponent(outro)}`)).json()
  assert.deepEqual(doOutro.reqs.map((/** @type {{ id: string }} */ req) => req.id), ['REQ-010'])
  assert.equal((await fetch(`${base}/api/quadro?projeto=${encodeURIComponent(join(pasta, 'sem-git'))}`)).status, 404)
  const recusado = await fetch(`${base}/api/projetos`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta: join(pasta, 'sem-git') }) })
  assert.equal(recusado.status, 400)
  const aceito = await fetch(`${base}/api/projetos`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta: outro }) })
  assert.equal(aceito.status, 200)
  assert.deepEqual(JSON.parse(readFileSync(registro, 'utf8')).projetos, [outro])
})

test('moves a REQ by JSON only, puts it in place, and tells the open pages that something changed', async () => {
  const eventos = await fetch(`${base}/api/eventos`)
  const leitor = eventos.body?.getReader()
  assert.equal((await fetch(`${base}/api/mover`, { method: 'POST', body: '{"id":"REQ-001","para":"andamento"}' })).status, 415)

  const resposta = await fetch(`${base}/api/mover`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'REQ-002', para: 'andamento', depois: null, antes: null }),
  })
  assert.equal(resposta.status, 200)
  assert.match((await resposta.json()).mensagens[0], /REQ-002 moved from A fazer to Em andamento/)
  assert.match(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), /## \[REQ-002\] Dois\n\n?\*\*Status\*\*: In progress since/)

  const decodificador = new TextDecoder()
  let recebido = ''
  while (!recebido.includes('mudou')) {
    const { value, done } = (await leitor?.read()) ?? { done: true }
    if (done) break
    recebido += decodificador.decode(value)
  }
  assert.match(recebido, /data: mudou/)
  await leitor?.cancel()
})

test('sets a REQ priority by JSON, refusing values outside High, Medium and Low', async () => {
  const pedir = (/** @type {object} */ corpo) =>
    fetch(`${base}/api/prioridade`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  assert.equal((await pedir({ id: 'REQ-002', prioridade: 'Urgent' })).status, 400)
  const resposta = await pedir({ id: 'REQ-002', prioridade: 'low' })
  assert.equal(resposta.status, 200)
  assert.match((await resposta.json()).mensagens[0], /REQ-002's priority went from .* to Low/)
  assert.match(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), /## \[REQ-002\] Dois[\s\S]*?\*\*Priority\*\*: Low/)
  assert.match((await (await pedir({ id: 'REQ-002', prioridade: 'Low' })).json()).mensagens[0], /already Low/)
})

/** An event stream read without losing what arrives between two waits. @param {Response} resposta */
function escutar(resposta) {
  const leitor = /** @type {ReadableStreamDefaultReader<Uint8Array>} */ (resposta.body?.getReader())
  const decodificador = new TextDecoder()
  /** @type {Promise<ReadableStreamReadResult<Uint8Array>> | null} */
  let pendente = null
  let texto = ''
  return {
    /** Everything received, once it says `mudou` or `ms` pass. @param {number} ms */
    async ate(ms) {
      const fim = Date.now() + ms
      while (!texto.includes('mudou') && Date.now() < fim) {
        pendente ??= leitor.read()
        const parte = await Promise.race([pendente, new Promise(pronto => setTimeout(() => pronto(null), fim - Date.now()))])
        if (parte === null) break
        pendente = null
        if (parte.done) break
        texto += decodificador.decode(parte.value)
      }
      return texto
    },
    fechar: () => leitor.cancel(),
  }
}

test('checks a project as often as its most active page asks: an idle page alone waits, an active one brings the check forward', async () => {
  const url = `${base}/api/eventos?projeto=${encodeURIComponent(outro)}`
  const ociosa = escutar(await fetch(`${url}&ritmo=inativo`))
  // The first check takes the project's signature; the next one, for an idle page, is a minute away.
  await new Promise(pronto => setTimeout(pronto, 600))
  writeFileSync(join(outro, 'requirements.md'), '# Requirements\n## [REQ-010] Do outro, mudado\n---\n')
  assert.doesNotMatch(await ociosa.ate(500), /mudou/)

  const ativa = escutar(await fetch(url))
  assert.match(await ativa.ate(3000), /mudou/)
  assert.match(await ociosa.ate(500), /mudou/)
  await ativa.fechar()
  await ociosa.fechar()
})

test('the CLI lists the columns and moves a REQ with a reason, writing in the worktree it runs in', () => {
  const lista = execFileSync('node', [CLI, 'list'], { cwd: raiz, encoding: 'utf8' })
  assert.match(lista, /A fazer \(1\)\n {2}REQ-001 {2}Um/)
  const saida = execFileSync('node', [CLI, 'move', 'req-001', 'blocked', '--reason', 'waiting on the API'], { cwd: raiz, encoding: 'utf8' })
  assert.match(saida, /REQ-001 moved from A fazer to Bloqueados/)
  assert.match(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), /\*\*Status\*\*: Blocked since \d{4}-\d{2}-\d{2}: waiting on the API\./)
  assert.throws(() => execFileSync('node', [CLI, 'move', 'REQ-001', 'somewhere'], { cwd: raiz, stdio: 'pipe' }))
  const paraBacklog = execFileSync('node', [CLI, 'move', 'REQ-001', 'backlog', '--reason', 'future idea'], { cwd: raiz, encoding: 'utf8' })
  assert.match(paraBacklog, /REQ-001 moved from Bloqueados to Backlog/)
  assert.match(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), /\*\*Status\*\*: Backlog since \d{4}-\d{2}-\d{2}: future idea\.\n- Before: Blocked since/)
  const depois = execFileSync('node', [CLI, 'list'], { cwd: raiz, encoding: 'utf8' })
  assert.match(depois, /Backlog \(1\)\n {2}REQ-001 {2}Um {2}\[main\]\n\nA fazer \(0\)/)
})
