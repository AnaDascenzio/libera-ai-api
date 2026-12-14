# Fluxo da solicitação de crédito

```mermaid
stateDiagram-v2
    [*] --> SOLICITADA : Cliente solicita

    SOLICITADA --> EM_ANALISE : Analista inicia a análise
    EM_ANALISE --> PENDENTE_DOCUMENTACAO : Analista pede documentos
    PENDENTE_DOCUMENTACAO --> EM_ANALISE : Cliente responde
    EM_ANALISE --> APROVADA : Analista registra a proposta
    EM_ANALISE --> REPROVADA : Analista informa o motivo
    APROVADA --> CONTRATADA : Cliente aceita

    SOLICITADA --> CANCELADA : Cliente cancela
    EM_ANALISE --> CANCELADA : Cliente cancela
    PENDENTE_DOCUMENTACAO --> CANCELADA : Cliente cancela
    APROVADA --> CANCELADA : Recusa, cancelamento ou 7 dias sem aceite

    REPROVADA --> [*]
    CONTRATADA --> [*]
    CANCELADA --> [*]
```

## Regras das transições

| Ação | Exigências |
|---|---|
| Iniciar a análise | Se não houver responsável, o analista que iniciou assume |
| Pedir documentos | Ser o analista responsável e descrever a pendência |
| Responder à pendência | Ter enviado um documento ou comentário público depois do pedido |
| Aprovar | Ser o responsável, risco classificado, documento de identidade e comprovante de renda |
| Aprovar acima de 30% da renda | Justificativa obrigatória |
| Reprovar | Ser o responsável, risco classificado e motivo |
| Cancelar ou recusar | Observação obrigatória |
| Expiração da proposta | Cancelamento automático, registrado pelo usuário do sistema |

Toda mudança de status gera um registro no histórico.
