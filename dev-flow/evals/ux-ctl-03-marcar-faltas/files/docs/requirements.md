# Requirements

## [REQ-012] Marcar faltas automaticamente

**Description**: A recepção esquece de marcar as faltas, e o relatório de faltas do PRD sai errado. O selo Faltou já aparece na Agenda quando o status é `faltou`.

**Priority**: Medium

**Acceptance Criteria**:
- [ ] Toda noite, às 23h, um job marca como `faltou` as consultas `agendada` ou `confirmada` cujo início passou há mais de duas horas.
- [ ] Consultas canceladas não mudam.

---
