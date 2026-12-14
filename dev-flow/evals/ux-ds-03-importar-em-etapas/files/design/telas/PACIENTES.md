# Pacientes

> Consumida por: REQ-003. Tela irmã: nenhuma (primeira lista).

## Propósito

A recepção acha um paciente pelo nome para ver telefone e nascimento.

## Entrada

Menu principal, item Pacientes.

## Fluxo

Cabeçalho de tela (Pacientes), Busca acima da Tabela; digitar filtra a lista sem botão.

## Estados

- Com dados: a Tabela com Nome, Telefone e Nascimento.
- Carregando: `Carregando…` na linha de status.
- Vazio: Estado vazio `Nenhum paciente encontrado.`
- Erro: `Não foi possível carregar os pacientes.` com o botão secundário `Tentar de novo`.

## Layout

### Desktop (≥ 1024 px)

Tabela de largura total.

### Celular (< 720 px)

Cada linha vira um cartão; a Busca fica fixa no topo.

## Teclado e acessibilidade

A Busca tem rótulo acessível; a linha de status é `role="status"`.

## Textos (pt-BR)

`Pacientes`, `Buscar por nome`, `Carregando…`, `Nenhum paciente encontrado.`, `Não foi possível carregar os pacientes.`, `Tentar de novo`.
