// The dev-flow board in the browser: picks a project, reads /api/quadro, draws the columns and epic lanes
// as Jira does, moves and reorders cards by dragging them (POST /api/mover), and opens a REQ's detail.

const $ = seletor => document.querySelector(seletor)
const ARMAZENADO = 'dev-flow-board'
const CARTOES_POR_COLUNA = 25
const LIMIAR = 4
const BORDA = 48

// Jira's priority icons, in their colors.
const ICONES_DE_PRIORIDADE = {
  maxima: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3.5 9.5 8 5l4.5 4.5M3.5 13 8 8.5l4.5 4.5" fill="none" stroke="#e2483d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  alta: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3.5 10.5 8 6l4.5 4.5" fill="none" stroke="#e2483d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  media: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 6h10M3 10h10" stroke="#e2b203" stroke-width="2" stroke-linecap="round"/></svg>',
  baixa: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3.5 5.5 8 10l4.5-4.5" fill="none" stroke="#579dff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}
const PRIORIDADES = {
  highest: 'maxima',
  critical: 'maxima',
  blocker: 'maxima',
  high: 'alta',
  alta: 'alta',
  medium: 'media',
  média: 'media',
  media: 'media',
  low: 'baixa',
  baixa: 'baixa',
  lowest: 'baixa',
}
// Jira's story icon (a green bookmark on a square), and a check for finished REQs.
const ICONE_HISTORIA =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-label="REQ"><rect width="16" height="16" rx="3" fill="var(--historia)"/><path d="M5 3.5h6v9l-3-2-3 2z" fill="#fff"/></svg>'
const ICONE_FEITO =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-label="Concluído"><rect width="16" height="16" rx="3" fill="var(--historia)"/><path d="m4.5 8.2 2.3 2.3 4.7-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ICONE_LINK =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/></svg>'
const ICONE_BLOQUEIO =
  '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m3.8 12.2 8.4-8.4" stroke="currentColor" stroke-width="1.6"/></svg>'
const ICONE_RAMO =
  '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 3.3a1.7 1.7 0 1 1-1 .3v8.8a1.7 1.7 0 1 1 1 0V9.5c.5.5 1.4.8 2.5.8h1c1.4 0 2.3-.6 2.4-2A1.7 1.7 0 1 1 12 8.4c-.1 2-1.5 3-3.5 3h-1c-1 0-1.9-.3-2.5-.8z"/></svg>'
const SETA = '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const lido = (() => {
  try {
    return JSON.parse(localStorage.getItem(ARMAZENADO) ?? '{}')
  } catch {
    return {}
  }
})()

const estado = {
  projetos: [],
  projeto: new URLSearchParams(location.search).get('projeto') ?? lido.projeto ?? null,
  dados: null,
  busca: '',
  epico: 'todos',
  agrupar: lido.agrupar ?? 'epico',
  cancelados: lido.cancelados ?? false,
  fechadas: new Set(),
  inteiras: new Set(),
  aberto: null,
  // How often the server checks for changes for this page, and when it was last touched (see conferirRitmo).
  ritmo: 'ativo',
  tocada: Date.now(),
  // What a send to main would take (GET /api/envio), and whether one is running now.
  envio: null,
  enviando: false,
  // The detail's sections the user collapsed, kept while the board refreshes it, and what had the focus before it opened.
  recolhidos: new Set(),
  origem: null,
  eventos: null,
}

/** Filters are kept per project; the project and the grouping, for all. */
function guardar() {
  try {
    const porProjeto = { ...(lido.porProjeto ?? {}), [estado.projeto ?? '']: { epico: estado.epico, fechadas: [...estado.fechadas] } }
    Object.assign(lido, { projeto: estado.projeto, agrupar: estado.agrupar, cancelados: estado.cancelados, porProjeto })
    localStorage.setItem(ARMAZENADO, JSON.stringify(lido))
  } catch {
    // Without storage the board still works; the filters just reset on reload.
  }
}

function lerFiltrosDoProjeto() {
  const guardados = lido.porProjeto?.[estado.projeto ?? ''] ?? {}
  estado.epico = guardados.epico ?? 'todos'
  estado.fechadas = new Set(guardados.fechadas ?? [])
  estado.inteiras = new Set()
}

/** An element with attributes and children; strings become text nodes, `html` is markup the page wrote. */
function el(tag, atributos = {}, ...filhos) {
  const elemento = document.createElement(tag)
  for (const [nome, valor] of Object.entries(atributos)) {
    if (valor === false || valor === null || valor === undefined) continue
    if (nome === 'html') elemento.innerHTML = valor
    else if (nome.startsWith('on')) elemento.addEventListener(nome.slice(2), valor)
    else if (nome === 'style' && typeof valor === 'object') Object.assign(elemento.style, valor)
    else elemento.setAttribute(nome, valor === true ? '' : String(valor))
  }
  for (const filho of filhos.flat()) {
    if (filho !== null && filho !== undefined && filho !== false) elemento.append(filho)
  }
  return elemento
}

/** The epic color class of a PRD id, by its number, as Jira cycles its eight. */
function classeDoEpico(id) {
  return `epico-${Number(/\d+/.exec(id ?? '')?.[0] ?? '0') % 8}`
}

/** A stable color class for any text (a project or a branch), from its letters. */
function classeDe(texto) {
  let soma = 0
  for (const letra of texto) soma = (soma * 31 + letra.charCodeAt(0)) % 997
  return `epico-${soma % 8}`
}

/** Two letters for an avatar: of a branch, its last part (`claude/req-006-envio` gives `RE`); of a project, its name. */
function iniciais(texto) {
  const ultimo = texto.split('/').filter(Boolean).at(-1) ?? texto
  const palavras = ultimo.split(/[^A-Za-zÀ-ÿ0-9]+/).filter(Boolean)
  return ((palavras.length > 1 ? palavras[0][0] + palavras[1][0] : ultimo.slice(0, 2)) || '?').toUpperCase()
}

function semAcento(texto) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function porRank(a, b) {
  if (a.rank === null || b.rank === null) return a.rank === null ? (b.rank === null ? 0 : 1) : -1
  return a.rank - b.rank
}

function prd(id) {
  return estado.dados?.prds.find(candidato => candidato.id === id) ?? null
}

function rotuloDoPrd(id) {
  const encontrado = prd(id)
  return encontrado === null ? id : `${id} · ${encontrado.titulo}`
}

function nomeDaColuna(id) {
  return estado.dados.colunas.find(coluna => coluna.id === id)?.nome ?? id
}

/** A single REQ's status, as Jira's status button names it; the columns are named in the plural. */
const SITUACOES = { backlog: 'Backlog', afazer: 'A fazer', andamento: 'Em andamento', bloqueado: 'Bloqueado', concluido: 'Concluído', cancelado: 'Cancelado' }

function nomeDaSituacao(id) {
  return SITUACOES[id] ?? nomeDaColuna(id)
}

function api(caminho, opcoes) {
  const url = new URL(caminho, location.origin)
  if (estado.projeto !== null && (opcoes?.method ?? 'GET') === 'GET') url.searchParams.set('projeto', estado.projeto)
  return fetch(url, opcoes)
}

function avisar(texto) {
  const aviso = $('#aviso')
  aviso.textContent = texto
  aviso.hidden = false
  clearTimeout(avisar.relogio)
  avisar.relogio = setTimeout(() => (aviso.hidden = true), 6000)
}

// ---- Projects. ----

async function carregarProjetos(recarregar = false) {
  const resposta = await (await fetch(`/api/projetos${recarregar ? '?recarregar' : ''}`)).json()
  estado.projetos = resposta.projetos
  if (estado.projeto === null || !estado.projetos.some(projeto => projeto.pasta === estado.projeto)) estado.projeto = resposta.inicial
  desenharProjeto()
}

function desenharProjeto() {
  const atual = estado.projetos.find(projeto => projeto.pasta === estado.projeto)
  const nome = atual?.nome ?? estado.projeto?.split('/').at(-1) ?? ''
  $('#projeto').replaceChildren(
    el('span', { class: `avatar-projeto ${classeDe(nome)}` }, iniciais(nome)),
    nome,
    el('span', { html: SETA }),
  )
  document.title = `Quadro · ${nome}`
}

function abrirMenuDeProjetos() {
  const menu = $('#menu-projetos')
  const botao = $('#projeto')
  if (!menu.hidden) {
    fecharMenus()
    return
  }
  fecharMenus()
  menu.replaceChildren(
    el('div', { class: 'titulo-menu' }, 'Projetos dev-flow'),
    ...estado.projetos.map(projeto =>
      el(
        'button',
        { class: projeto.pasta === estado.projeto ? 'atual' : null, role: 'menuitem', title: projeto.pasta, onclick: () => trocarDeProjeto(projeto.pasta) },
        el('span', { class: `avatar-projeto ${classeDe(projeto.nome)}` }, iniciais(projeto.nome)),
        projeto.nome,
      ),
    ),
    el('hr'),
    el('button', { role: 'menuitem', onclick: adicionarProjeto }, '+ Adicionar projeto…'),
    el('button', { role: 'menuitem', onclick: async () => (await carregarProjetos(true), fecharMenus(), abrirMenuDeProjetos()) }, '↻ Procurar projetos de novo'),
  )
  menu.hidden = false
  botao.setAttribute('aria-expanded', 'true')
}

async function adicionarProjeto() {
  const pasta = prompt('Pasta do repositório dev-flow (o checkout principal):')
  if (pasta === null || pasta.trim() === '') return
  const resposta = await fetch('/api/projetos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta }) })
  const corpo = await resposta.json()
  if (!resposta.ok) {
    avisar(corpo.erro)
    return
  }
  estado.projetos = corpo.projetos
  await trocarDeProjeto(corpo.registrado)
}

async function trocarDeProjeto(pasta) {
  fecharMenus()
  fechar()
  estado.projeto = pasta
  lerFiltrosDoProjeto()
  guardar()
  const url = new URL(location.href)
  url.searchParams.set('projeto', pasta)
  url.hash = ''
  history.replaceState(null, '', url)
  desenharProjeto()
  ouvir()
  await carregar()
}

function fecharMenus() {
  $('#menu-projetos').hidden = true
  $('#projeto').setAttribute('aria-expanded', 'false')
  document.querySelector('.worktrees .lista')?.remove()
}

// ---- The board. ----

async function carregar() {
  estado.dados = await (await api('/api/quadro')).json()
  estado.lidoEm = new Date()
  desenhar()
  await carregarEnvio()
  if (estado.aberto !== null) await abrir(estado.aberto, { manterRolagem: true })
}

/** The REQs the filters let through, in board order. */
function filtrados() {
  const busca = semAcento(estado.busca.trim())
  return estado.dados.reqs
    .filter(req => estado.epico === 'todos' || (estado.epico === '-' ? req.prds.length === 0 : req.prds.includes(estado.epico)))
    .filter(req => busca === '' || semAcento(`${req.id} ${req.titulo}`).includes(busca))
    .sort(porRank)
}

/** The epics in board order: the PRDs on main by number, then the ones REQs cite without a file. */
function epicos() {
  const citados = new Set(estado.dados.reqs.flatMap(req => req.prds))
  const comArquivo = estado.dados.prds.map(candidato => candidato.id)
  return [...comArquivo, ...[...citados].filter(id => !comArquivo.includes(id)).sort()]
}

function desenharFerramentas() {
  const { dados } = estado
  const hora = estado.lidoEm?.toLocaleTimeString('pt-BR') ?? ''
  $('#meta').textContent = dados.erro ?? `main ${(dados.commit ?? '').slice(0, 7)} · ${dados.reqs.length} REQs · lido às ${hora}`
  const seletor = $('#epico')
  seletor.replaceChildren(
    el('option', { value: 'todos' }, 'Épico: todos'),
    ...epicos().map(id => el('option', { value: id }, rotuloDoPrd(id))),
    el('option', { value: '-' }, 'Sem épico'),
  )
  seletor.value = estado.epico
  $('#agrupar').value = estado.agrupar
  const cancelados = dados.reqs.filter(req => req.situacao === 'cancelado').length
  const botao = $('#cancelados')
  botao.hidden = cancelados === 0
  botao.classList.toggle('ativo', estado.cancelados)
  botao.textContent = `Cancelados (${cancelados})`
  $('#limpar').hidden = estado.busca === '' && estado.epico === 'todos'
  const copias = dados.copias.filter(copia => copia.reqs.length > 0 && copia.ramo !== 'main')
  $('#worktrees').replaceChildren(
    ...(copias.length === 0
      ? []
      : [
          el(
            'button',
            {
              class: 'texto',
              onclick: evento => {
                evento.stopPropagation()
                const aberta = document.querySelector('.worktrees .lista')
                fecharMenus()
                if (aberta !== null) return
                $('#worktrees').append(
                  el(
                    'div',
                    { class: 'lista' },
                    copias.map(copia =>
                      el(
                        'div',
                        { title: copia.pasta },
                        el('span', { class: `avatar ${classeDe(copia.ramo)}` }, iniciais(copia.ramo)),
                        el('span', {}, copia.ramo),
                        el('span', { class: 'reqs' }, copia.reqs.join(', ')),
                      ),
                    ),
                  ),
                )
              },
            },
            el('span', { html: ICONE_RAMO }),
            ` ${copias.length} ${copias.length === 1 ? 'worktree' : 'worktrees'}`,
          ),
        ]),
  )
}

function desenhar() {
  desenharFerramentas()
  const quadro = $('#quadro')
  const { dados } = estado
  if (dados.erro !== null) {
    quadro.replaceChildren(el('p', { class: 'vazio' }, dados.erro))
    return
  }
  const colunas = dados.colunas.filter(coluna => coluna.id !== 'cancelado' || estado.cancelados)
  const reqs = filtrados()
  const porEpico = estado.agrupar === 'epico'
  const raias = porEpico
    ? [
        ...epicos().map(id => ({ chave: id, titulo: prd(id)?.titulo ?? id, prd: id, reqs: reqs.filter(req => req.prds[0] === id) })),
        { chave: '-', titulo: 'Sem épico', prd: null, reqs: reqs.filter(req => req.prds.length === 0) },
      ].filter(raia => raia.reqs.length > 0)
    : [{ chave: 'todos', titulo: 'Todos', prd: null, reqs }]

  const cabecalho = el('div', { class: 'grade cabecalho-colunas' })
  cabecalho.style.setProperty('--colunas', String(colunas.length))
  for (const coluna of colunas) {
    const total = reqs.filter(req => req.situacao === coluna.id).length
    cabecalho.append(el('div', { class: `cabecalho-coluna ${coluna.id}` }, coluna.nome, el('span', { class: 'conta' }, String(total))))
  }
  const grade = el('div', { class: 'grade' })
  grade.style.setProperty('--colunas', String(colunas.length))

  for (const raia of raias) {
    const fechada = estado.fechadas.has(raia.chave)
    if (porEpico) {
      grade.append(
        el(
          'button',
          {
            class: 'raia',
            'aria-expanded': String(!fechada),
            onclick: () => {
              if (fechada) estado.fechadas.delete(raia.chave)
              else estado.fechadas.add(raia.chave)
              guardar()
              desenhar()
            },
          },
          el('span', { class: 'seta', html: SETA }),
          raia.prd === null ? null : el('span', { class: `losango-epico ${classeDoEpico(raia.prd)}` }, raia.prd),
          raia.titulo,
          el('span', { class: 'total' }, `${raia.reqs.length} ${raia.reqs.length === 1 ? 'REQ' : 'REQs'}`),
        ),
      )
    }
    if (fechada) continue
    for (const coluna of colunas) {
      const daCelula = raia.reqs.filter(req => req.situacao === coluna.id)
      const chave = `${raia.chave}:${coluna.id}`
      const mostrados = estado.inteiras.has(chave) ? daCelula : daCelula.slice(0, CARTOES_POR_COLUNA)
      const celula = el('div', { class: 'celula', 'data-coluna': coluna.id, 'data-raia': raia.chave }, mostrados.map(cartao))
      if (daCelula.length > mostrados.length) {
        celula.append(
          el('button', { class: 'mais', onclick: () => (estado.inteiras.add(chave), desenhar()) }, `+ ${daCelula.length - mostrados.length} REQs`),
        )
      }
      grade.append(celula)
    }
  }
  quadro.replaceChildren(cabecalho, raias.length === 0 ? el('p', { class: 'vazio' }, 'Nenhum REQ com esses filtros.') : grade)
}

function cartao(req) {
  const prioridade = PRIORIDADES[(req.prioridade ?? '').trim().toLowerCase()] ?? null
  const encerrado = req.situacao === 'concluido' || req.situacao === 'cancelado'
  const epico = req.prds[0] ?? null
  const ramos = [...(req.ramo !== null && !req.semCommit ? [req.ramo] : []), ...req.trabalho]
  const fichas = [
    // In an epic lane the lane already names the epic; without lanes, the lozenge says it.
    ...(estado.agrupar === 'epico' ? [] : req.prds.map(id => el('span', { class: `losango-epico ${classeDoEpico(id)}`, title: rotuloDoPrd(id) }, rotuloDoPrd(id)))),
    ...ramos.map(ramo => el('span', { class: 'rotulo', title: `Em trabalho na worktree ${ramo}` }, el('span', { html: ICONE_RAMO }), ` ${ramo}`)),
    ...(req.semCommit ? [el('span', { class: 'rotulo alerta', title: 'Mudou no checkout principal e ainda não tem commit' }, 'sem commit')] : []),
    ...(req.divergencias.length > 0 ? [el('span', { class: 'rotulo alerta' }, 'status difere entre worktrees')] : []),
  ]
  const elemento = el(
    'div',
    {
      class: ['cartao', epico === null ? null : `com-cor ${classeDoEpico(epico)}`, encerrado ? 'encerrado' : null].filter(Boolean).join(' '),
      'data-id': req.id,
      tabindex: '0',
      onpointerdown: evento => pegar(evento, req.id),
      onkeydown: evento => evento.key === 'Enter' && abrir(req.id),
    },
    el('div', { class: 'nome' }, req.titulo),
    fichas.length === 0 ? null : el('div', { class: 'fichas' }, fichas),
    // Only what still blocks: REQs done or cancelled on main drop out; the REQ's detail lists every blocker.
    req.bloqueioPendente === null ? null : el('div', { class: 'bloqueio', title: `Bloqueado por ${req.bloqueadoPor}` }, el('span', { html: ICONE_BLOQUEIO }), req.bloqueioPendente),
    el(
      'div',
      { class: 'rodape' },
      el('span', { html: encerrado ? ICONE_FEITO : ICONE_HISTORIA }),
      el('span', { class: 'chave' }, req.id),
      el(
        'span',
        { class: 'direita' },
        req.criteriosTotal > 0
          ? el('span', { class: `criterios${req.criteriosFeitos === req.criteriosTotal ? ' completos' : ''}`, title: 'Critérios de aceite feitos' }, `${req.criteriosFeitos}/${req.criteriosTotal}`)
          : null,
        prioridade === null ? null : el('span', { class: 'prioridade', title: `Prioridade ${req.prioridade}`, html: ICONES_DE_PRIORIDADE[prioridade] }),
        ramos.length === 0 ? null : el('span', { class: `avatar ${classeDe(ramos[0])}`, title: `Em trabalho: ${ramos.join(', ')}` }, iniciais(ramos[0])),
      ),
    ),
  )
  return elemento
}

function limparSoltura() {
  document.querySelectorAll('.lugar').forEach(lugar => lugar.remove())
  document.querySelectorAll('.celula.recebe').forEach(celula => celula.classList.remove('recebe'))
}

/** The card the pointer at `y` goes before in `celula`, by the middle of each card; null for the end. */
function cartaoDepoisDe(celula, y) {
  const cartoes = [...celula.querySelectorAll('.cartao:not(.arrastado)')]
  return (
    cartoes.find(candidato => {
      const caixa = candidato.getBoundingClientRect()
      return y < caixa.top + caixa.height / 2
    }) ?? null
  )
}

/**
 * A press on a card: a click opens it; a drag picks it up, as in Jira. A copy of the card follows the
 * pointer, its place stays faded, the cell under the pointer lights up with a line where it will land,
 * and the page and the board scroll when the pointer nears their edges. Escape puts it back.
 */
function pegar(evento, id) {
  if (evento.button !== 0) return
  const original = evento.currentTarget
  const caixa = original.getBoundingClientRect()
  const inicio = { x: evento.clientX, y: evento.clientY }
  const deslocamento = { x: evento.clientX - caixa.left, y: evento.clientY - caixa.top }
  let fantasma = null
  let ponteiro = { ...inicio }
  let rolagem = null
  original.setPointerCapture(evento.pointerId)

  const posicionar = () => {
    fantasma.style.transform = `translate(${ponteiro.x - deslocamento.x}px, ${ponteiro.y - deslocamento.y}px) rotate(2deg)`
    const sob = document.elementFromPoint(ponteiro.x, ponteiro.y)?.closest('.celula') ?? null
    if (sob === null) {
      limparSoltura()
      return
    }
    if (!sob.classList.contains('recebe')) {
      limparSoltura()
      sob.classList.add('recebe')
    }
    const lugar = document.querySelector('.lugar') ?? el('div', { class: 'lugar' })
    const proximo = cartaoDepoisDe(sob, ponteiro.y)
    if (proximo === null) sob.insertBefore(lugar, sob.querySelector('.mais'))
    else if (lugar.nextSibling !== proximo) sob.insertBefore(lugar, proximo)
  }
  // Near an edge, the page (up and down) and the board (sideways) scroll while the card is held there.
  const rolar = () => {
    const quadro = $('#quadro')
    const dy = ponteiro.y < BORDA ? -12 : ponteiro.y > innerHeight - BORDA ? 12 : 0
    const dx = ponteiro.x < BORDA ? -12 : ponteiro.x > innerWidth - BORDA ? 12 : 0
    if (dy !== 0) scrollBy(0, dy)
    if (dx !== 0) quadro.scrollLeft += dx
    if (dx !== 0 || dy !== 0) posicionar()
    rolagem = requestAnimationFrame(rolar)
  }
  const soltar = () => {
    original.removeEventListener('pointermove', mexer)
    original.removeEventListener('pointerup', subir)
    original.removeEventListener('pointercancel', cancelar)
    document.removeEventListener('keydown', escapar)
    if (rolagem !== null) cancelAnimationFrame(rolagem)
    fantasma?.remove()
    original.classList.remove('arrastado')
    document.body.classList.remove('arrastando')
  }
  const mexer = movimento => {
    ponteiro = { x: movimento.clientX, y: movimento.clientY }
    if (fantasma === null) {
      if (Math.abs(ponteiro.x - inicio.x) + Math.abs(ponteiro.y - inicio.y) < LIMIAR) return
      fantasma = original.cloneNode(true)
      fantasma.classList.add('fantasma')
      fantasma.style.width = `${caixa.width}px`
      document.body.append(fantasma)
      original.classList.add('arrastado')
      document.body.classList.add('arrastando')
      rolagem = requestAnimationFrame(rolar)
    }
    posicionar()
  }
  const subir = async () => {
    const arrastou = fantasma !== null
    const lugar = document.querySelector('.lugar')
    const celula = lugar?.closest('.celula') ?? null
    soltar()
    if (!arrastou) {
      limparSoltura()
      abrir(id)
      return
    }
    if (celula === null) {
      limparSoltura()
      return
    }
    const irmaos = [...celula.children].filter(filho => filho === lugar || (filho.classList.contains('cartao') && filho.dataset.id !== id))
    const indice = irmaos.indexOf(lugar)
    const depois = indice > 0 ? irmaos[indice - 1].dataset.id : null
    const antes = indice >= 0 && indice < irmaos.length - 1 ? irmaos[indice + 1].dataset.id : null
    const grupo = irmaos.filter(filho => filho !== lugar).map(filho => filho.dataset.id)
    lugar.replaceWith(original)
    limparSoltura()
    await mover(id, celula.dataset.coluna, { antes, depois, grupo })
  }
  const cancelar = () => {
    soltar()
    limparSoltura()
  }
  const escapar = tecla => tecla.key === 'Escape' && cancelar()
  original.addEventListener('pointermove', mexer)
  original.addEventListener('pointerup', subir)
  original.addEventListener('pointercancel', cancelar)
  document.addEventListener('keydown', escapar)
}

async function mover(id, para, posicao = null) {
  const resposta = await api('/api/mover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projeto: estado.projeto, id, para, ...(posicao ?? {}) }),
  })
  const corpo = await resposta.json()
  avisar((corpo.mensagens ?? [corpo.erro]).join(' '))
  await carregar()
}

/** The priorities a REQ takes, as requirements.md writes them, with their names on the page. */
const NOMES_DE_PRIORIDADE = { High: 'Alta', Medium: 'Média', Low: 'Baixa' }

/** Sets REQ `id`'s `**Priority**`, written where a move would write its Status. */
async function priorizar(id, prioridade) {
  const resposta = await api('/api/prioridade', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projeto: estado.projeto, id, prioridade }),
  })
  const corpo = await resposta.json()
  avisar((corpo.mensagens ?? [corpo.erro]).join(' '))
  await carregar()
}

// ---- The detail of a REQ, as Jira's issue panel. ----

function escapar(texto) {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Markdown of a REQ section as safe HTML: escaped first, then headings, lists, checkboxes, code, links and REQ ids. */
function markdown(texto) {
  const embutido = linha =>
    escapar(linha)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span title="$2">$1</span>')
      // Outside the tags and links made above, and not inside a file name (docs/breakdowns/REQ-177-breakdown.md).
      .replace(/<a\b[^>]*>.*?<\/a>|<[^>]+>|(?<![\w/-])(REQ-\d+[A-Za-z]?)(?![\w-])/g, (todo, id) => (id === undefined ? todo : `<a class="link" data-req="${id}">${id}</a>`))
  const saida = []
  let lista = false
  let codigo = false
  for (const linha of texto.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(linha)) {
      if (lista) (saida.push('</ul>'), (lista = false))
      saida.push(codigo ? '</code></pre>' : '<pre><code>')
      codigo = !codigo
      continue
    }
    if (codigo) {
      saida.push(`${escapar(linha)}\n`)
      continue
    }
    const item = /^\s*[-*]\s+(\[([ xX])\]\s+)?(.*)$/.exec(linha)
    if (item !== null) {
      if (!lista) (saida.push('<ul>'), (lista = true))
      const caixa = item[1] === undefined ? '' : `<input type="checkbox" disabled ${item[2] === ' ' ? '' : 'checked'}> `
      saida.push(`<li>${caixa}${embutido(item[3])}</li>`)
      continue
    }
    if (lista) (saida.push('</ul>'), (lista = false))
    const titulo = /^(#{3,6})\s+(.*)$/.exec(linha)
    if (titulo !== null) saida.push(`<h4>${embutido(titulo[2])}</h4>`)
    else if (/^---\s*$/.test(linha)) continue
    else if (linha.trim() !== '') saida.push(`<p>${embutido(linha)}</p>`)
  }
  if (lista) saida.push('</ul>')
  if (codigo) saida.push('</code></pre>')
  return saida.join('')
}

/** Fields the detail header already shows, left out of the body. */
const NO_CABECALHO = new Set(['status', 'priority', 'prioridade', 'source', 'fonte', 'origem', 'blocked by', 'bloqueado por', 'rank'])
const TITULOS = { description: 'Descrição', 'acceptance criteria': 'Critérios de aceite', 'context/notes': 'Contexto e notas', 'goal brief': 'Goal brief' }

/** The fields of a REQ section, each `**Name**: text` line outside code blocks opening one, as the server reads them. */
function camposDaSecao(secao) {
  const campos = []
  let atual = { nome: '', linhas: [] }
  let codigo = false
  const fechar = () => {
    const texto = atual.linhas.join('\n').trim()
    if (texto !== '' || atual.nome !== '') campos.push({ nome: atual.nome, texto })
  }
  for (const linha of secao.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(linha)) codigo = !codigo
    if (/^##\s+\[REQ-/.test(linha) || (!codigo && /^---\s*$/.test(linha))) continue
    const campo = codigo ? null : /^\*\*([^*]+?)\*\*\s*:\s*(.*?)\s*$/.exec(linha)
    if (campo !== null) {
      fechar()
      atual = { nome: campo[1].trim(), linhas: campo[2] === '' ? [] : [campo[2]] }
      continue
    }
    atual.linhas.push(linha)
  }
  fechar()
  return campos
}

/** A field of the detail's side panel: its name and its value, or nothing when the value is empty. */
function campo(nome, ...valor) {
  const conteudo = valor.flat().filter(parte => parte !== null && parte !== undefined && parte !== false)
  return conteudo.length === 0 ? null : [el('dt', {}, nome), el('dd', {}, conteudo)]
}

/**
 * Opens REQ `id` as Jira opens an issue: a centered dialog with the breadcrumb and the close button on
 * top; on the left the title and the section (description, criteria and the other fields); on the right
 * the status, which moves the REQ, and the details panel.
 */
async function abrir(id, opcoes = {}) {
  const req = estado.dados?.reqs.find(candidato => candidato.id === id)
  if (req === undefined) return
  estado.aberto = id
  if (location.hash !== `#${id}`) history.replaceState(null, '', `${location.pathname}${location.search}#${id}`)
  const modal = $('#detalhe')
  const janela = modal.querySelector('.janela')
  const rolagem = janela.querySelector('.principal')?.scrollTop ?? 0
  if (modal.hidden) estado.origem = document.activeElement
  const { texto } = await (await api(`/api/secao?id=${encodeURIComponent(id)}`)).json()
  // Another REQ opened, or the detail closed, while this section was on its way.
  if (estado.aberto !== id) return
  const recolhivel = (chave, classe, titulo, ...conteudo) =>
    el(
      'details',
      {
        class: classe,
        open: !estado.recolhidos.has(chave),
        ontoggle: evento => (evento.currentTarget.open ? estado.recolhidos.delete(chave) : estado.recolhidos.add(chave)),
      },
      el('summary', {}, titulo),
      ...conteudo,
    )
  const prioridade = PRIORIDADES[(req.prioridade ?? '').trim().toLowerCase()] ?? null
  const prioridadeConhecida = Object.keys(NOMES_DE_PRIORIDADE).find(valor => valor.toLowerCase() === (req.prioridade ?? '').trim().toLowerCase())
  const encerrado = req.situacao === 'concluido' || req.situacao === 'cancelado'
  const corpo = camposDaSecao(texto ?? '')
    .filter(item => !NO_CABECALHO.has(item.nome.toLowerCase()) && item.texto !== '')
    .map(item => `${item.nome === '' ? '' : `<h3>${escapar(TITULOS[item.nome.toLowerCase()] ?? item.nome)}</h3>`}${markdown(item.texto)}`)
    .join('')
  const secao = el('div', { class: 'secao', html: corpo === '' ? '<p class="fraco">Sem descrição.</p>' : corpo })
  secao.addEventListener('click', evento => {
    const ligado = evento.target.closest('[data-req]')
    if (ligado !== null) abrir(ligado.dataset.req)
  })
  const ramos = [...(req.ramo !== null && !req.semCommit ? [req.ramo] : []), ...req.trabalho]
  // Jira's linked work items: the REQs this one names in **Blocked by**, and the ones that name it.
  const citados = outro => new Set(((outro.bloqueadoPor ?? '').match(/REQ-\d+[A-Za-z]?/gi) ?? []).map(chave => chave.toUpperCase()))
  const vinculos = [
    ...estado.dados.reqs.filter(outro => citados(req).has(outro.id)).map(outro => ({ relacao: 'bloqueado por', outro })),
    ...estado.dados.reqs.filter(outro => outro.id !== req.id && citados(outro).has(req.id)).map(outro => ({ relacao: 'bloqueia', outro })),
  ]
  const bloqueadoPorReq = vinculos.some(vinculo => vinculo.relacao === 'bloqueado por')
  const status = el(
    'label',
    { class: `status ${req.situacao}` },
    el(
      'select',
      { 'aria-label': 'Status', onchange: evento => evento.target.value !== req.situacao && mover(req.id, evento.target.value) },
      estado.dados.colunas.map(coluna => el('option', { value: coluna.id, selected: coluna.id === req.situacao }, nomeDaSituacao(coluna.id))),
    ),
  )

  const topo = el(
    'header',
    { class: 'topo-da-janela' },
    el(
      'nav',
      { class: 'trilha', 'aria-label': 'Épico e REQ' },
      ...req.prds.slice(0, 1).flatMap(epico => [
        el(
          'a',
          { class: `link losango-epico ${classeDoEpico(epico)}`, title: 'Ver o quadro deste épico', onclick: () => ((estado.epico = epico), guardar(), fechar(), desenhar()) },
          rotuloDoPrd(epico),
        ),
        el('span', { 'aria-hidden': 'true' }, '/'),
      ]),
      el('span', { html: encerrado ? ICONE_FEITO : ICONE_HISTORIA }),
      el('span', { class: encerrado ? 'chave encerrada' : 'chave' }, req.id),
    ),
    el(
      'div',
      { class: 'acoes-da-janela' },
      el('button', {
        class: 'icone',
        'aria-label': 'Copiar link',
        title: 'Copiar link',
        html: ICONE_LINK,
        onclick: evento => {
          const botao = evento.currentTarget
          const link = location.href
          // Embedded browsers (the Claude pane) refuse the Clipboard API; the older copy command still works there.
          const copiarPeloCampo = () => {
            const campo = el('textarea', { readonly: true, style: { position: 'fixed', top: '0', opacity: '0' } }, link)
            botao.after(campo)
            campo.select()
            const copiou = document.execCommand('copy')
            campo.remove()
            botao.focus({ preventScroll: true })
            if (!copiou) throw new Error('copy')
          }
          navigator.clipboard
            .writeText(link)
            .catch(copiarPeloCampo)
            .then(
              () => avisar(`Link do ${req.id} copiado.`),
              () => avisar(`Não deu para copiar o link: ${link}`),
            )
        },
      }),
      el('button', { class: 'icone', id: 'fechar-detalhe', 'aria-label': 'Fechar', title: 'Fechar (Esc)', onclick: fechar }, '✕'),
    ),
  )

  const principal = el(
    'div',
    { class: 'principal' },
    el('h2', { id: 'titulo-do-req' }, req.titulo),
    req.divergencias.length === 0
      ? null
      : el(
          'div',
          { class: 'divergencia' },
          el('strong', {}, 'Status diferente em outras worktrees'),
          el('p', {}, `Mostrado: ${nomeDaSituacao(req.situacao)}${req.ramo === null ? ' (main)' : ` (${req.ramo})`}`),
          req.divergencias.map(versao => el('p', {}, `${versao.ramo}: ${nomeDaSituacao(versao.situacao)}${versao.status === null ? '' : ` · ${versao.status}`}`)),
          el(
            'div',
            { class: 'acoes' },
            el('button', { class: 'texto', onclick: () => mover(req.id, req.situacao) }, `Manter ${nomeDaSituacao(req.situacao)} em todas`),
            [...new Set(req.divergencias.map(versao => versao.situacao))].map(situacao =>
              el('button', { class: 'texto', onclick: () => mover(req.id, situacao) }, `Usar ${nomeDaSituacao(situacao)} em todas`),
            ),
          ),
        ),
    recolhivel('principais', 'grupo', 'Detalhes principais', secao),
    vinculos.length === 0
      ? null
      : recolhivel(
          'vinculos',
          'grupo',
          'Itens vinculados',
          ['bloqueado por', 'bloqueia'].flatMap(relacao => {
            const itens = vinculos.filter(vinculo => vinculo.relacao === relacao)
            if (itens.length === 0) return []
            return [
              el('p', { class: 'relacao' }, relacao),
              el(
                'ul',
                { class: 'vinculos' },
                itens.map(({ outro }) =>
                  el(
                    'li',
                    {},
                    el(
                      'button',
                      { class: 'vinculo', onclick: () => abrir(outro.id) },
                      el('span', { html: outro.situacao === 'concluido' || outro.situacao === 'cancelado' ? ICONE_FEITO : ICONE_HISTORIA }),
                      el('span', { class: 'chave' }, outro.id),
                      el('span', { class: 'titulo-do-vinculo' }, outro.titulo),
                      el('span', { class: `selo ${outro.situacao}` }, nomeDaSituacao(outro.situacao)),
                    ),
                  ),
                ),
              ),
            ]
          }),
        ),
  )

  const lateral = el(
    'aside',
    { class: 'lateral' },
    status,
    req.status === null ? null : el('p', { class: 'status-escrito', title: 'O **Status** escrito no requirements.md' }, req.status),
    recolhivel(
      'detalhes',
      'detalhes',
      'Detalhes',
      el(
        'dl',
        {},
        // Editable as in Jira: a value outside High, Medium and Low stays shown until another is picked.
        campo(
          'Prioridade',
          el(
            'label',
            { class: 'editavel' },
            prioridade === null ? null : el('span', { class: 'prioridade', html: ICONES_DE_PRIORIDADE[prioridade] }),
            el(
              'select',
              { 'aria-label': 'Prioridade', onchange: evento => priorizar(req.id, evento.target.value) },
              prioridadeConhecida === undefined ? el('option', { value: '', selected: true, disabled: true }, (req.prioridade ?? '').trim() || 'Nenhuma') : null,
              Object.entries(NOMES_DE_PRIORIDADE).map(([valor, nome]) => el('option', { value: valor, selected: valor === prioridadeConhecida }, nome)),
            ),
          ),
        ),
        campo('Épico', req.prds.map(epico => el('span', { class: `losango-epico ${classeDoEpico(epico)}`, title: rotuloDoPrd(epico) }, rotuloDoPrd(epico)))),
        campo(
          'Critérios',
          el('span', { class: 'barra-progresso' }, el('span', { style: { width: `${req.criteriosTotal === 0 ? 0 : (100 * req.criteriosFeitos) / req.criteriosTotal}%` } })),
          req.criteriosTotal === 0 ? 'nenhum' : `${req.criteriosFeitos} de ${req.criteriosTotal}`,
        ),
        // With the blocking REQs listed as linked items, the text is kept only when it says more than their keys.
        campo(
          bloqueadoPorReq ? 'Bloqueio' : 'Bloqueado por',
          req.bloqueadoPor === null || (bloqueadoPorReq && req.bloqueadoPor.replace(/REQ-\d+[A-Za-z]?/gi, '').replace(/[\s,;.]+/g, '') === '')
            ? null
            : el('span', { class: 'bloqueio' }, req.bloqueadoPor),
        ),
        campo(
          'Worktree',
          req.semCommit ? el('span', { class: 'rotulo alerta' }, 'checkout principal, sem commit') : null,
          ramos.map(ramo => el('span', { class: 'pessoa', title: req.pasta ?? ramo }, el('span', { class: `avatar ${classeDe(ramo)}` }, iniciais(ramo)), ramo)),
        ),
        campo('Breakdown', req.breakdown === null ? null : el('code', { title: `docs/breakdowns/${req.breakdown}` }, req.breakdown)),
        campo('Rank', req.rank === null ? null : String(req.rank)),
      ),
    ),
  )

  const foco = janela.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null
  janela.replaceChildren(topo, el('div', { class: 'corpo-da-janela' }, principal, lateral))
  modal.hidden = false
  document.body.classList.add('com-modal')
  // While the dialog is open, the board behind it takes neither focus nor clicks, as a modal should.
  for (const fundo of [$('.topo'), $('#quadro')]) fundo.inert = true
  principal.scrollTop = opcoes.manterRolagem ? rolagem : 0
  // The dialog itself takes the focus, as Jira's does: Tab goes on to its first control.
  if (!opcoes.manterRolagem) janela.focus({ preventScroll: true })
  else if (foco !== null) janela.querySelector(`[aria-label="${foco}"]`)?.focus({ preventScroll: true })
}

function fechar() {
  const id = estado.aberto
  estado.aberto = null
  $('#detalhe').hidden = true
  document.body.classList.remove('com-modal')
  for (const fundo of [$('.topo'), $('#quadro')]) fundo.inert = false
  if (location.hash !== '') history.replaceState(null, '', `${location.pathname}${location.search}`)
  // The focus goes back to the card that opened the REQ, or to its card redrawn since.
  const origem = estado.origem?.isConnected ? estado.origem : document.querySelector(`.cartao[data-id="${id}"]`)
  origem?.focus?.({ preventScroll: true })
  estado.origem = null
}

// ---- Sending the board's changes to main: commit, push, and the conflict when main moved. ----

async function carregarEnvio() {
  try {
    estado.envio = await (await api('/api/envio')).json()
  } catch {
    estado.envio = null
  }
  desenharEnvio()
}

/** The header button: what is waiting to go to main, or the conflict a send stopped at. */
function desenharEnvio() {
  const botao = $('#enviar')
  const envio = estado.envio
  botao.classList.toggle('conflito', Boolean(envio?.conflito))
  if (envio === null || envio.erro !== undefined || envio.requisitos === null || (envio.operacao !== null && !envio.conflito)) {
    botao.hidden = true
    return
  }
  const alterados = envio.alterados.length
  botao.hidden = !envio.conflito && envio.diff === '' && envio.aFrente === 0
  botao.textContent = envio.conflito
    ? 'Conflito no envio'
    : alterados > 0
      ? `Enviar ${alterados} REQ${alterados === 1 ? '' : 's'} para a main`
      : envio.diff !== ''
        ? 'Enviar ajustes para a main'
        : `Enviar ${envio.aFrente} commit${envio.aFrente === 1 ? '' : 's'} para a main`
}

/** A conventional commit summary for the REQs changed, under 72 characters. */
function mensagemSugerida(ids) {
  if (ids.length === 0) return 'docs(requirements): update from the board'
  const lista = ids.length === 1 ? ids[0] : ids.length <= 3 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : `${ids.length} REQs`
  return `docs(requirements): update ${lista}`
}

async function postar(caminho, corpo = {}) {
  try {
    const resposta = await api(caminho, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projeto: estado.projeto, ...corpo }),
    })
    return await resposta.json()
  } catch {
    return { ok: false, mensagem: 'O servidor do quadro não respondeu.' }
  }
}

/** A unified diff without its file headers, the added lines green and the removed red. */
function desenharDiff(diff) {
  const linhas = diff.split(/\r?\n/).filter(linha => linha !== '' && !/^(diff --git|index |--- |\+\+\+ |\\ No newline)/.test(linha))
  return el(
    'pre',
    { class: 'diff' },
    linhas.map(linha => el('span', { class: linha.startsWith('@@') ? 'trecho' : linha.startsWith('+') ? 'mais' : linha.startsWith('-') ? 'menos' : '' }, linha)),
  )
}

function mostrarEnvio() {
  $('#envio').hidden = false
  document.body.classList.add('com-modal')
  for (const fundo of [$('.topo'), $('#quadro')]) fundo.inert = true
  $('#envio .janela').focus({ preventScroll: true })
}

function fecharEnvio() {
  if (estado.enviando) return
  $('#envio').hidden = true
  document.body.classList.remove('com-modal')
  for (const fundo of [$('.topo'), $('#quadro')]) fundo.inert = false
  $('#enviar').focus({ preventScroll: true })
}

function topoDoEnvio(titulo) {
  return el(
    'header',
    { class: 'topo-da-janela' },
    el('h2', { id: 'titulo-do-envio' }, titulo),
    el('button', { class: 'icone', 'aria-label': 'Fechar', title: 'Fechar (Esc)', onclick: fecharEnvio }, '✕'),
  )
}

/** Runs a send step with its button showing it is busy; the dialog cannot close meanwhile. */
async function emAndamento(botao, tarefa) {
  const rotulo = botao.textContent
  botao.disabled = true
  botao.textContent = 'Enviando…'
  estado.enviando = true
  try {
    return await tarefa()
  } finally {
    estado.enviando = false
    botao.disabled = false
    botao.textContent = rotulo
  }
}

/** What a send would commit and push: the REQs changed, the diff, the message, and where it goes. */
async function abrirEnvio() {
  await carregarEnvio()
  const envio = estado.envio
  if (envio === null || envio.erro !== undefined) return avisar(envio?.erro ?? 'Não deu para ler o checkout principal.')
  if (envio.conflito) return abrirConflito(envio.conflito)
  const commitar = envio.diff !== ''
  const naMain = envio.ramo === 'main'
  const erro = el('div', { class: 'divergencia erro', role: 'alert', hidden: true })
  const mensagem = el('input', { type: 'text', value: mensagemSugerida(envio.alterados), maxlength: '200', 'aria-label': 'Mensagem do commit' })
  const rotulo = !commitar ? `Enviar ${envio.aFrente} commit${envio.aFrente === 1 ? '' : 's'}` : envio.upstream === null ? 'Commitar' : 'Commitar e enviar'
  const confirmar = el('button', { class: 'primario', disabled: !naMain }, rotulo)
  confirmar.addEventListener('click', async () => {
    const resultado = await emAndamento(confirmar, () => postar('/api/envio', { mensagem: mensagem.value }))
    if (resultado.conflito) {
      await carregar()
      return abrirConflito(resultado.conflito)
    }
    if (resultado.ok) {
      avisar(resultado.mensagem)
      fecharEnvio()
    } else {
      erro.textContent = resultado.mensagem
      erro.hidden = false
    }
    await carregar()
  })
  const titulo = id => estado.dados?.reqs.find(req => req.id === id)?.titulo ?? ''
  $('#envio .janela').replaceChildren(
    topoDoEnvio('Enviar para a main'),
    el(
      'div',
      { class: 'corpo-do-envio' },
      erro,
      naMain ? null : el('div', { class: 'divergencia' }, `O checkout principal está em ${envio.ramo ?? 'um HEAD solto'}; o envio só sai da main.`),
      envio.alterados.length === 0
        ? null
        : [
            el('p', { class: 'relacao' }, 'REQs alterados'),
            el(
              'ul',
              { class: 'vinculos' },
              envio.alterados.map(id =>
                el(
                  'li',
                  {},
                  el(
                    'button',
                    { class: 'vinculo', onclick: () => (fecharEnvio(), abrir(id)) },
                    el('span', { html: ICONE_HISTORIA }),
                    el('span', { class: 'chave' }, id),
                    el('span', { class: 'titulo-do-vinculo' }, titulo(id)),
                  ),
                ),
              ),
            ),
          ],
      commitar
        ? [el('p', { class: 'relacao' }, `O que entra no commit: ${envio.requisitos}`), desenharDiff(envio.diff)]
        : el('p', {}, `${envio.aFrente} commit${envio.aFrente === 1 ? '' : 's'} na main local ainda não ${envio.aFrente === 1 ? 'foi enviado' : 'foram enviados'}.`),
      envio.outros.length === 0
        ? null
        : el(
            'p',
            { class: 'fraco', title: envio.outros.join('\n') },
            `${envio.outros.length === 1 ? '1 outro arquivo com mudanças fica' : `${envio.outros.length} outros arquivos com mudanças ficam`} fora do commit: ${envio.outros.slice(0, 3).join(', ')}${envio.outros.length > 3 ? '…' : ''}`,
          ),
      el(
        'p',
        { class: 'fraco' },
        envio.upstream === null
          ? 'A main não tem remoto: o commit fica só na main local.'
          : `O push vai para ${envio.upstream}. Se ela tiver mudado, seus commits vão para cima dela; se mexerem nas mesmas linhas, o conflito aparece aqui para você resolver.`,
      ),
      commitar ? el('label', { class: 'campo-do-envio' }, el('span', {}, 'Mensagem do commit'), mensagem) : null,
    ),
    el('footer', { class: 'rodape-da-janela' }, el('button', { class: 'texto', onclick: fecharEnvio }, 'Cancelar'), confirmar),
  )
  mostrarEnvio()
  if (commitar && naMain) mensagem.focus()
}

/**
 * The conflict a send stopped at: each place where the remote main and the owner changed the same lines,
 * under its REQ, with both sides to pick from (or both, or an edited text). Resolving finishes the rebase
 * and pushes; giving up undoes the rebase and keeps the commit local.
 */
function abrirConflito(conflito) {
  const blocos = conflito.partes?.filter(parte => parte.tipo === 'conflito') ?? []
  const escolhas = blocos.map(() => null)
  const erro = el('div', { class: 'divergencia erro', role: 'alert', hidden: true })
  const resolverBotao = el('button', { class: 'primario', disabled: true }, 'Resolver e enviar')
  const conferir = () => (resolverBotao.disabled = conflito.partes === null || escolhas.some(escolha => escolha === null))
  const desistirBotao = el('button', { class: 'texto perigo' }, 'Desistir do envio')

  const secoes =
    conflito.partes === null
      ? [el('p', {}, `O conflito também envolve ${conflito.outros.join(', ')}, que o quadro não resolve: resolva-o no git ou desista do envio.`)]
      : blocos.map((bloco, indice) => {
          const editor = el('textarea', { class: 'edicao', rows: String(Math.max(3, bloco.remoto.length + bloco.meu.length)), 'aria-label': 'Texto que fica', hidden: true })
          editor.value = [...bloco.remoto, ...bloco.meu].join('\n')
          editor.addEventListener('input', () => ((escolhas[indice] = { texto: editor.value }), conferir()))
          const lados = {
            remoto: el('div', { class: 'lado' }, el('p', { class: 'relacao' }, 'Na main remota'), el('pre', {}, bloco.remoto.join('\n') || '(nada)')),
            meu: el('div', { class: 'lado' }, el('p', { class: 'relacao' }, 'Seu ajuste'), el('pre', {}, bloco.meu.join('\n') || '(nada)')),
          }
          const opcoes = [
            ['remoto', 'Manter o da main remota'],
            ['meu', 'Manter o meu'],
            ['ambos', 'Manter os dois'],
            ['editar', 'Editar'],
          ].map(([valor, nome]) => {
            const radio = el('input', { type: 'radio', name: `conflito-${indice}`, value: valor })
            radio.addEventListener('change', () => {
              escolhas[indice] = valor === 'editar' ? { texto: editor.value } : { usar: valor }
              editor.hidden = valor !== 'editar'
              lados.remoto.classList.toggle('escolhido', valor === 'remoto' || valor === 'ambos')
              lados.meu.classList.toggle('escolhido', valor === 'meu' || valor === 'ambos')
              conferir()
            })
            return { valor, radio, rotulo: el('label', { class: 'opcao' }, radio, nome) }
          })
          // Clicking a side picks it, as the radio below does.
          for (const lado of ['remoto', 'meu']) lados[lado].addEventListener('click', () => opcoes.find(opcao => opcao.valor === lado).radio.click())
          return el(
            'section',
            { class: 'conflito' },
            el('h3', {}, bloco.req === null ? 'Fora de um REQ' : `${bloco.req.id} · ${bloco.req.titulo}`),
            el('div', { class: 'lados' }, lados.remoto, lados.meu),
            el('div', { class: 'opcoes' }, opcoes.map(opcao => opcao.rotulo)),
            editor,
          )
        })

  resolverBotao.addEventListener('click', async () => {
    const resultado = await emAndamento(resolverBotao, () => postar('/api/envio/resolver', { assinatura: conflito.assinatura, escolhas }))
    if (resultado.ok) {
      avisar(resultado.mensagem)
      fecharEnvio()
      return carregar()
    }
    if (resultado.conflito && resultado.conflito.assinatura !== conflito.assinatura) {
      await carregar()
      return abrirConflito(resultado.conflito)
    }
    erro.textContent = resultado.mensagem
    erro.hidden = false
    conferir()
    await carregar()
  })
  desistirBotao.addEventListener('click', async () => {
    const resultado = await emAndamento(desistirBotao, () => postar('/api/envio/desistir'))
    avisar(resultado.mensagem)
    if (resultado.ok) fecharEnvio()
    await carregar()
  })

  $('#envio .janela').replaceChildren(
    topoDoEnvio('Conflito no envio'),
    el(
      'div',
      { class: 'corpo-do-envio' },
      erro,
      el(
        'p',
        {},
        `A main remota mudou as mesmas linhas que você em ${conflito.arquivo}. Escolha o que fica em cada trecho: o quadro termina o rebase e faz o push. Desistir desfaz o rebase e deixa seu commit só na main local.`,
      ),
      secoes,
    ),
    el('footer', { class: 'rodape-da-janela' }, desistirBotao, el('span', { class: 'espaco' }), resolverBotao),
  )
  mostrarEnvio()
}

// ---- Wiring. ----

/**
 * Listens for changes in the open project: the server says `mudou` when its main or a worktree changes,
 * checking every 5 seconds while the page is in use and every minute while it is idle (see `ritmo`). The
 * new stream opens before the old one closes, so no change falls between them.
 */
function ouvir() {
  const anterior = estado.eventos
  let pendente = null
  const url = new URL('/api/eventos', location.origin)
  if (estado.projeto !== null) url.searchParams.set('projeto', estado.projeto)
  url.searchParams.set('ritmo', estado.ritmo)
  estado.eventos = new EventSource(url)
  estado.eventos.onmessage = () => {
    clearTimeout(pendente)
    pendente = setTimeout(() => carregar(), 150)
  }
  anterior?.close()
}

// The page is idle when hidden (another tab, minimized, screen locked) or untouched for a minute.
const OCIOSA_APOS = 60_000

function conferirRitmo() {
  const ritmo = document.hidden || Date.now() - estado.tocada > OCIOSA_APOS ? 'inativo' : 'ativo'
  if (ritmo === estado.ritmo) return
  estado.ritmo = ritmo
  ouvir()
  // Back in use: reread once, for what changed while the checks were a minute apart.
  if (ritmo === 'ativo') carregar()
}

for (const tipo of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus']) {
  addEventListener(tipo, () => ((estado.tocada = Date.now()), estado.ritmo === 'inativo' && conferirRitmo()), { passive: true, capture: true })
}
document.addEventListener('visibilitychange', conferirRitmo)
setInterval(conferirRitmo, 10_000)

$('#projeto').addEventListener('click', evento => (evento.stopPropagation(), abrirMenuDeProjetos()))
// A click on the dimmed backdrop, outside the dialog, closes it, as in Jira.
$('#detalhe').addEventListener('mousedown', evento => evento.target === evento.currentTarget && fechar())
// A REQ link (…#REQ-NNN) followed within the page opens that REQ.
addEventListener('hashchange', () => (/^#REQ-/i.test(location.hash) ? abrir(location.hash.slice(1).toUpperCase()) : fechar()))
$('#menu-projetos').addEventListener('click', evento => evento.stopPropagation())
document.addEventListener('click', fecharMenus)
$('#busca').addEventListener('input', evento => ((estado.busca = evento.target.value), desenhar()))
$('#epico').addEventListener('change', evento => ((estado.epico = evento.target.value), guardar(), desenhar()))
$('#agrupar').addEventListener('change', evento => ((estado.agrupar = evento.target.value), guardar(), desenhar()))
$('#cancelados').addEventListener('click', () => ((estado.cancelados = !estado.cancelados), guardar(), desenhar()))
$('#limpar').addEventListener('click', () => {
  estado.busca = ''
  estado.epico = 'todos'
  $('#busca').value = ''
  guardar()
  desenhar()
})
$('#atualizar').addEventListener('click', async () => {
  const botao = $('#atualizar')
  if (botao.classList.contains('girando')) return
  botao.classList.add('girando')
  try {
    await carregar()
  } finally {
    botao.classList.remove('girando')
  }
})
$('#enviar').addEventListener('click', () => abrirEnvio())
$('#envio').addEventListener('mousedown', evento => evento.target === evento.currentTarget && fecharEnvio())
document.addEventListener('keydown', evento => {
  if (evento.key !== 'Escape') return
  fecharMenus()
  if (!$('#envio').hidden) fecharEnvio()
  else if (!$('#detalhe').hidden) fechar()
})

await carregarProjetos()
lerFiltrosDoProjeto()
ouvir()
await carregar()
if (/^#REQ-/.test(location.hash)) await abrir(location.hash.slice(1))
