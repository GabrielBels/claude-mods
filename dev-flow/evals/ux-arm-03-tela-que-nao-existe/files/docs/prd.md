# PRD: Sorriso Agenda

> Status: Approved
> Current stage: Approved
> Last checkpoint: 2026-10-01T10:00:00-03:00
> Next action: None

## Resumo

Agenda web da Clínica Sorriso, usada pela recepção e pelos dentistas no lugar da agenda de papel.

## Problema

A agenda de papel some, não mostra quem faltou e obriga a recepção a ligar para cada paciente.

## Público-Alvo

Recepção (duas pessoas, o dia todo) e dentistas (quatro, consultam a própria agenda). Pacientes não usam o sistema.

## Proposta de Valor

Uma agenda única e confiável, que a recepção mantém em dia sem retrabalho.

## Objetivos e Métricas de Sucesso

- Faltas: de 20% para 10% das consultas em seis meses (relatório mensal de status `faltou`).

## Fora de Escopo

- Prontuário clínico.
- Cobrança e emissão de nota.

## Capacidades

| Capacidade | Status | PRD |
|---|---|---|
| Agenda do dia | Entregue | — |
| Cadastro de pacientes | Entregue | — |

## Restrições e Premissas

- Toda consulta tem paciente, dentista, início e status; só a recepção marca, remarca e cancela.
- Um servidor só (VPS), banco SQLite em disco local.

## Riscos

- Perda do disco do servidor.

## Roadmap

- Reduzir faltas.

## Questões em Aberto

None.

## Registro de Decisões

- 2026-10-01: Agenda web substitui a de papel → aprovado (Approved)
