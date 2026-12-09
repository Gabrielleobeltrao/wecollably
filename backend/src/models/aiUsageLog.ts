import { Schema, model, InferSchemaType, Types } from "mongoose"

// Log de uso da LLM — uma entry por chamada bem-sucedida ao provider.
// Guarda input completo + output gerado pra auditoria + cobrança (cross-ref com
// aiCreditsUsage). Sempre admin-only no read; user nunca tem acesso a outros users.
const AiUsageLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },

    // Identifica QUAL endpoint/feature consumiu.
    //  template_generate = geração manual (Templates page / BrandPopup)
    feature: {
      type: String,
      enum: ["template_generate"],
      required: true,
      index: true,
    },

    // Provider + model usados — facilita migrar/comparar custos
    provider: { type: String, default: "openai" },
    model:    { type: String, default: "gpt-4o-mini" },
    agentId:  { type: String, default: null, maxlength: 80, index: true },

    // Input completo: prompt do user + estruturados (tone/length/goal/etc)
    input: {
      prompt: { type: String, default: "" },
      type:   { type: String, default: null },  // initial | followup
      tone:     { type: String, default: null },
      length:   { type: String, default: null },
      goal:     { type: String, default: null },
      language: { type: String, default: null },
      format:   { type: String, default: null },
      emoji:    { type: String, default: null },
    },

    // Output gerado — pra template_generate vai bater com o que foi devolvido ao user
    output: {
      name:    { type: String, default: "" },
      subject: { type: String, default: "" },
      body:    { type: String, default: "" },
    },

    // Token usage do provider
    tokens: {
      prompt:     { type: Number, default: 0 },
      completion: { type: Number, default: 0 },
      total:      { type: Number, default: 0 },
    },

    // Custo em créditos (já cobrado no aiCreditsUsage do user)
    credits: {
      cost:          { type: Number, default: 0 }, // créditos debitados
      balanceAfter:  { type: Number, default: 0 }, // créditos restantes pós-cobrança
    },

    // ===== Detailed view (admin) =====
    // Snapshot exato do que rodou — request enviado pra OpenAI + response raw.
    // Diferente de `input.prompt` (só o prompt livre do usuário) e `output.*`
    // (resultado parseado). Aqui guardamos os messages completos (system + user
    // briefing expandido) e o JSON string que o modelo retornou antes do parse.
    raw: {
      request: {
        model:       { type: String, default: "" },
        temperature: { type: Number, default: null },
        agentId:     { type: String, default: "" },
        reasoningEffort: { type: String, default: "" },
        messages: [{
          _id:     false,
          role:    { type: String, default: "" },  // "system" | "user"
          content: { type: String, default: "" },
        }],
      },
      responseContent: { type: String, default: "" },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

AiUsageLogSchema.index({ userId: 1, createdAt: -1 })
AiUsageLogSchema.index({ createdAt: -1 })

export type AiUsageLogDoc = InferSchemaType<typeof AiUsageLogSchema> & { _id: Types.ObjectId }
export const AiUsageLog = model<AiUsageLogDoc>("AiUsageLog", AiUsageLogSchema)
