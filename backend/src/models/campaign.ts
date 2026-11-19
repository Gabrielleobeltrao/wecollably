import { Schema, model, InferSchemaType, Types } from "mongoose"

// Campanha = outreach automatizado configurado uma vez e executado em pacing
// controlado.

const CampaignQueueItemSchema = new Schema(
  {
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true },
    // Subset de emails escolhido pelo creator pra essa brand. Quando vazio,
    // scheduler usa todos os emails da brand como fallback.
    emails:  { type: [String], default: [] },
    // Contatos pausados individualmente sem interromper o restante da campanha.
    pausedEmails: { type: [String], default: [] },
    // Status do brand dentro da campanha
    status: {
      type: String,
      enum: ["pending", "sent", "replied", "skipped", "failed", "completed"],
      default: "pending",
    },
    sentAt: { type: Date, default: null },
    // Quando o envio inicial fora despachado, qual conversa foi criada
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", default: null },
    // Motivo de skip (cooldown, plan limit, etc.)
    skipReason: { type: String, default: null },
  },
  { _id: false },
)

const CampaignSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name:   { type: String, required: true, trim: true, maxlength: 120 },

    status: {
      type: String,
      enum: ["draft", "active", "paused", "completed", "archived"],
      default: "draft",
      index: true,
    },

    // ===== Targets =====
    // Brand IDs originais selecionados na criação. A queue é populada a partir
    // destes; o brandIds[] permanece como source-of-truth do que foi escolhido.
    brandIds: [{ type: Schema.Types.ObjectId, ref: "Brand" }],
    queue:    { type: [CampaignQueueItemSchema], default: [] },

    // ===== Content =====
    // id da template do user.templates[]. Obrigatório só no modo template —
    // com aiGeneration.enabled o corpo e o assunto vêm da geração, então não
    // há template pra exigir.
    initialTemplateId: {
      type: String,
      required: function (this: any) { return !this.aiGeneration?.enabled },
      default: "",
    },

    // Geração por IA do email inicial. Quando ligado, o dispatcher escreve um
    // email novo POR CONTATO usando o mesmo caminho do BrandPopup (contexto
    // web-cached da brand + generateTemplate), em vez de renderizar a template.
    //
    // Custo: cada envio consome créditos de IA (~12-18). Se os créditos zerarem
    // no meio da campanha, o dispatcher PAUSA a campanha (pausedReason=
    // "ai_credits_exhausted") em vez de enviar algo que o user não escolheu.
    // A template continua obrigatória — é o que volta a valer se o user
    // desligar a IA, e o que alimenta follow-ups (que não usam IA).
    aiGeneration: {
      enabled: { type: Boolean, default: false },
      // Briefing livre — equivale ao campo de prompt do BrandPopup.
      prompt:  { type: String,  default: "", maxlength: 800 },
      // Personalização, os mesmos controles do popup de contato. Guardados na
      // campanha (e não só em user.aiGeneratorDefaults) pra que a voz dela não
      // mude quando o usuário gerar um email avulso com outras opções.
      // "" = Auto (o modelo decide).
      tone:     { type: String, default: "" },
      length:   { type: String, default: "" },
      goal:     { type: String, default: "" },
      language: { type: String, default: "" },
      format:   { type: String, default: "" },
      emoji:    { type: String, default: "" },
    },

    followup: {
      enabled:     { type: Boolean,  default: false },
      delayDays:   { type: Number,   default: 7,  min: 3, max: 30 },
      templateIds: { type: [String], default: [] }, // ordered, max 3
      // Quantos follow-ups enviar. No modo template é sempre igual a
      // templateIds.length; no modo IA (sem templates) é a única fonte.
      steps:       { type: Number,   default: 0, min: 0, max: 3 },
    },

    // Conditional follow-up: dispara só pra contatos que ABRIRAM um email
    // anterior mas não responderam. Requer open tracking ativo. Single
    // template, sem sequência. delayDays = gap após o open detectado.
    openedNoreply: {
      enabled:    { type: Boolean, default: false },
      templateId: { type: String,  default: "" },
      delayDays:  { type: Number,  default: 2, min: 0, max: 14 },
    },

    // Conditional template overrides — quando o scheduler escolhe a template
    // pra enviar (pra brands ainda em pending), checa se hoje cai em algum dos
    // meses configurados. Primeira regra que bate ganha; sem match → usa o
    // initialTemplateId default.
    templateRules: [{
      _id: false,
      // 1-12 (Jan..Dec). Vazio = qualquer mês.
      months:     { type: [Number], default: [] },
      templateId: { type: String,   required: true },
      label:      { type: String,   default: "" }, // opcional, "Holiday push" etc
    }],

    // Re-engagement rules — segunda onda automática pra brands que receberam
    // initial + todos os follow-ups SEM responder. Cada regra dispara um novo
    // email (thread separada, template diferente) X dias depois do último contato.
    // Múltiplos steps suportados — campanha continua tentando reengajar com
    // ângulos diferentes em intervalos cada vez maiores (30d, 60d, 90d, etc).
    // Lista vazia = sem re-engagement (só initial + follow-ups).
    reEngagementRules: [{
      _id: false,
      waitDays:     { type: Number,  required: true, min: 7, max: 365 },
      templateId:   { type: String,  required: true },
      label:        { type: String,  default: "" },
      // Se true, só dispara pra brands que ABRIRAM pelo menos um email antes.
      onlyIfOpened: { type: Boolean, default: false },
    }],

    // ===== Schedule =====
    schedule: {
      // Apenas envios INICIAIS contam aqui. Follow-ups são despachados em cima
      // dos envios já feitos e não são adicionalmente capados por essa métrica.
      contactsPerWeek: { type: Number, default: 5,  min: 1, max: 100 },
      startDate:       { type: Date,   default: () => new Date() },
      // Dias da semana permitidos (0=domingo, 6=sábado). Default = dias úteis.
      sendDays:        { type: [Number], default: [1, 2, 3, 4, 5] },
      // Janela de envio dentro do dia (0-23). Scheduler nunca dispara fora dessa
      // janela — anti-spam (não envia às 3am) + alinha com horário comercial da brand.
      sendHourStart:   { type: Number, default: 9,  min: 0, max: 23 },
      sendHourEnd:     { type: Number, default: 18, min: 1, max: 24 },
      // "Loop sequence if no reply" — quanto tempo após um initial sem reply
      // antes do (brand, email) virar elegível pro próximo ciclo. Default 30d,
      // configurável pelo creator no setup. Dispatcher e getCampaign usam pra
      // decidir o que está em ciclo ativo vs. eligível pra re-cycle.
      loopCooldownDays: { type: Number, default: 30, min: 7, max: 365 },
    },

    // Quota da conta que essa campanha pode usar — fração do limite mensal do
    // plano (0.1 = 10%, 1.0 = 100%). Default 0.8 (mesma constante que estava
    // antes hardcoded). Lido pelo dispatcher pra capar o budget mensal.
    campaignQuotaPct: { type: Number, default: 0.8, min: 0.1, max: 1 },

    // Stop conditions (opcionais — implementadas pelo scheduler quando ativar)
    stops: {
      onReplyCount: { type: Number, default: null },   // pausa ao atingir N replies
      onSentAll:    { type: Boolean, default: true },  // completa quando enviar pra todos
    },

    // Stats agregadas — mantidas pelo scheduler em runtime, lidas pela UI
    stats: {
      totalSent:    { type: Number, default: 0 },
      totalReplied: { type: Number, default: 0 },
      totalOpened:  { type: Number, default: 0 },
      lastSentAt:   { type: Date,   default: null },
    },

    // Para histórico/auditoria
    launchedAt:  { type: Date, default: null },
    pausedAt:    { type: Date, default: null },
    completedAt: { type: Date, default: null },

    // Por que a campanha foi pausada. null = pausa manual do usuário.
    // "ai_credits_exhausted" = o dispatcher parou porque a geração por IA
    // ficou sem créditos — a UI usa isso pra explicar e oferecer as saídas
    // (esperar o reset, fazer upgrade, ou desligar a IA).
    pausedReason: {
      type: String,
      enum: ["ai_credits_exhausted", null],
      default: null,
    },

    // Log de eventos persistido — append-only. Cada transição de status,
    // envio, reply ou skip é gravada aqui pra UI mostrar histórico real
    // (não sintetizado). Não é truncado server-side; frontend mostra os
    // últimos N. Eventualmente pode virar collection separada se ficar grande.
    events: [{
      _id: false,
      kind: {
        type: String,
        enum: ["created", "launched", "paused", "resumed", "completed", "sent", "reply", "skipped", "swapped", "contact_paused", "contact_resumed", "contact_removed", "contact_added", "contacts_paused", "contacts_resumed"],
        required: true,
      },
      at:     { type: Date,   required: true, default: () => new Date() },
      text:   { type: String, required: true },
      detail: { type: String, default: null },
    }],
  },
  { timestamps: true },
)

CampaignSchema.index({ userId: 1, status: 1, createdAt: -1 })
CampaignSchema.index({ status: 1 }) // pra scheduler varrer status="active"

export type CampaignDoc = InferSchemaType<typeof CampaignSchema> & { _id: Types.ObjectId }
export const Campaign = model<CampaignDoc>("Campaign", CampaignSchema)
