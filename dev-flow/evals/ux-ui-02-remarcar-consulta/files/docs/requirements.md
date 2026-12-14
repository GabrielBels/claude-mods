# Requirements

## [REQ-012] Remarcar consulta pela Agenda

**Description**: Hoje a recepção cancela e marca de novo para trocar o horário de uma consulta, e perde o histórico. Ela precisa remarcar direto da Agenda.

**Priority**: High

**Acceptance Criteria**:
- [ ] Na Agenda, cada consulta agendada ou confirmada tem a ação Remarcar, que pede nova data, novo horário e dentista.
- [ ] A nova data não pode estar no passado, e o horário precisa estar livre para o dentista escolhido.
- [ ] Ao salvar, a consulta muda de horário (mantém o mesmo id) e a Agenda mostra o novo horário.

---
