/**
 * The projects the board knows: the ones it was opened on or that someone added, kept in a small file in
 * the user's home, and the dev-flow repositories next to them (siblings in the same parent folder whose
 * `main` has a requirements.md), so the other projects show up without configuring each one.
 */

import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { REQUISITOS, git, mesmaPasta, raizDoRepositorio } from './repositorio.mjs'

/** Where the registered projects are kept, unless the server is given another file. */
export const REGISTRO = join(homedir(), '.dev-flow', 'board.json')

/** @param {string} pasta */
function normal(pasta) {
  return pasta.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** @param {string} arquivo @returns {Promise<string[]>} */
async function lerRegistro(arquivo) {
  try {
    const lido = JSON.parse(await readFile(arquivo, 'utf8'))
    return Array.isArray(lido.projetos) ? lido.projetos.filter((/** @type {unknown} */ pasta) => typeof pasta === 'string') : []
  } catch {
    return []
  }
}

/** Whether `pasta` is the main checkout of a git repository whose `main` has a dev-flow requirements.md. @param {string} pasta */
export async function ehProjeto(pasta) {
  try {
    if (!(await stat(join(pasta, '.git')).catch(() => null))) {
      return false
    }
    const existentes = await git(pasta, ['ls-tree', '--name-only', 'main', '--', ...REQUISITOS])
    return existentes.trim() !== ''
  } catch {
    return false
  }
}

/**
 * The registry of projects in `arquivo`: `listar()` gives the registered ones and the dev-flow siblings of
 * each, by name; `registrar(pasta)` adds the repository `pasta` is in, after checking it is a dev-flow
 * project, and keeps it in the file.
 *
 * @param {{ arquivo?: string, iniciais?: string[] }} [opcoes]
 */
export function criarProjetos(opcoes = {}) {
  const arquivo = opcoes.arquivo ?? REGISTRO
  const iniciais = (opcoes.iniciais ?? []).map(normal)
  /** @type {{ quando: number, lista: { pasta: string, nome: string }[] } | null} */
  let cache = null

  const listar = async (/** @type {{ recarregar?: boolean }} */ { recarregar = false } = {}) => {
    if (cache !== null && !recarregar && Date.now() - cache.quando < 60_000) {
      return cache.lista
    }
    const registrados = [...iniciais, ...(await lerRegistro(arquivo)).map(normal)]
    const pais = [...new Set(registrados.map(pasta => normal(dirname(pasta))))]
    const vizinhos = (
      await Promise.all(
        pais.map(async pai => {
          const filhos = await readdir(pai, { withFileTypes: true }).catch(() => [])
          return filhos.filter(filho => filho.isDirectory()).map(filho => normal(join(pai, filho.name)))
        }),
      )
    ).flat()
    /** @type {string[]} */
    const unicos = []
    for (const pasta of [...registrados, ...vizinhos]) {
      if (!unicos.some(outra => mesmaPasta(outra, pasta))) {
        unicos.push(pasta)
      }
    }
    const validos = await Promise.all(unicos.map(async pasta => ((await ehProjeto(pasta)) ? pasta : null)))
    const lista = validos
      .filter(pasta => pasta !== null)
      .map(pasta => ({ pasta: /** @type {string} */ (pasta), nome: basename(/** @type {string} */ (pasta)) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    cache = { quando: Date.now(), lista }
    return lista
  }

  const registrar = async (/** @type {string} */ pasta) => {
    const raiz = normal(await raizDoRepositorio(pasta))
    if (!(await ehProjeto(raiz))) {
      throw new Error(`${raiz} is not a dev-flow project: its main has no requirements.md in docs/, at the root or in .claude/.`)
    }
    const registrados = (await lerRegistro(arquivo)).map(normal)
    if (!registrados.some(outra => mesmaPasta(outra, raiz))) {
      await mkdir(dirname(arquivo), { recursive: true })
      await writeFile(arquivo, `${JSON.stringify({ projetos: [...registrados, raiz] }, null, 2)}\n`)
    }
    cache = null
    return raiz
  }

  /** The known project at `pasta`, or null: the server only reads and writes projects it lists. */
  const achar = async (/** @type {string} */ pasta) => (await listar()).find(projeto => mesmaPasta(projeto.pasta, pasta)) ?? null

  return { listar, registrar, achar }
}
