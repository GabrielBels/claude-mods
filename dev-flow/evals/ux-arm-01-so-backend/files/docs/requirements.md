# Requirements

## [REQ-012] Confirmação da consulta pelo paciente

**Description**: O lembrete do WhatsApp pede que o paciente responda SIM para confirmar. Hoje a resposta não chega ao sistema, e a recepção liga mesmo assim.

**Priority**: High

**Acceptance Criteria**:
- [ ] Quando o paciente responde SIM, o provedor do WhatsApp chama o webhook `POST /api/webhooks/whatsapp`, e a consulta passa a `confirmada`, com `confirmada_em` preenchido.
- [ ] Na Agenda, a consulta confirmada pelo paciente mostra o selo "Confirmado pelo paciente" com o horário da confirmação.

---
