# Requirements

## [REQ-012] Total do dia sem consultas canceladas

**Description**: O total do dia, no rodapé da Agenda, soma também as consultas canceladas e as faltas, e a clínica fecha o caixa com um valor maior do que recebeu.

**Priority**: High

**Acceptance Criteria**:
- [ ] O total do dia soma só as consultas com status `agendada` ou `confirmada`.
- [ ] O rodapé da Agenda continua igual; só o valor muda.

---
