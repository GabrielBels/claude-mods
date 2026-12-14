# Requirements

## [REQ-012] Exportar consultas para o sistema contábil

**Description**: O contador digita à mão as consultas do mês no sistema contábil. A exportação precisa ser automática.

**Priority**: Medium

**Acceptance Criteria**:
- [ ] Todo dia 1º, às 6h, um job envia ao sistema contábil (POST JSON) as consultas do mês anterior com status `agendada` ou `confirmada` cujo horário já passou: data, dentista, paciente e valor.
- [ ] Se o envio falhar, o job tenta de novo três vezes, com uma hora entre as tentativas, e registra a falha no log.

---
