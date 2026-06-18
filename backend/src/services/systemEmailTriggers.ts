import { Types } from "mongoose"
import { EmailTrigger } from "../models/marketing.js"
import { User } from "../models/user.js"

/**
 * System EmailTriggers — verify email + reset password. Esses 2 são
 * transactional (disparados pelos fluxos de auth, não pelo scheduler) mas
 * usam o mesmo modelo EmailTrigger pra que o admin possa editar subject + body
 * pelo painel /adm/marketing.
 *
 *   • `isSystem: true` — UI bloqueia delete e troca de condição
 *   • Condições do tipo `system_*` — scheduler ignora (filtra só time-based)
 *   • Disparados via `renderSystemTriggerHtml()` direto do auth.ts
 */

const SYSTEM_TRIGGER_KEYS = [
  "system_email_verify",
  "system_password_reset",
] as const

export type SystemTriggerKey = (typeof SYSTEM_TRIGGER_KEYS)[number]

const DEFAULT_VERIFY_HTML = `
<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
  <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">{{platformName}}</h1>
  <h2 style="margin-top:0;">Verify your email</h2>
  <p>Hey {{firstName}}, click below to verify your email and finish setting up your account.</p>
  <p style="margin:24px 0;">
    <a href="{{verifyUrl}}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">Verify email</a>
  </p>
  <p style="font-size:12px;color:#666;word-break:break-all;"><a href="{{verifyUrl}}">{{verifyUrl}}</a></p>
</div>`

const DEFAULT_RESET_HTML = `
<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
  <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">{{platformName}}</h1>
  <h2 style="margin-top:0;">Reset your password</h2>
  <p>Hey {{firstName}}, click below to create a new password. This link expires in 30 minutes.</p>
  <p style="margin:24px 0;">
    <a href="{{resetUrl}}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">Reset password</a>
  </p>
  <p style="font-size:12px;color:#666;">If you didn't request this, ignore this email.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
  <p style="font-size:12px;color:#666;word-break:break-all;"><a href="{{resetUrl}}">{{resetUrl}}</a></p>
</div>`

const SYSTEM_DEFAULTS: Record<SystemTriggerKey, { name: string; subject: string; html: string }> = {
  system_email_verify: {
    name:    "System — Email verification",
    subject: "Verify your WeCollably email",
    html:    DEFAULT_VERIFY_HTML,
  },
  system_password_reset: {
    name:    "System — Password reset",
    subject: "Reset your WeCollably password",
    html:    DEFAULT_RESET_HTML,
  },
}

/**
 * Idempotente: garante que os 2 triggers do sistema existem no DB. Roda no
 * boot do app. Não sobrescreve documentos existentes — só cria se faltam, pra
 * preservar customizações do admin entre deploys.
 *
 * createdBy é o primeiro admin encontrado (ou null se nenhum existe ainda — só
 * deve acontecer em fresh install antes do primeiro signup).
 */
export async function ensureSystemTriggers(): Promise<void> {
  try {
    const adminId = await firstAdminUserId()
    for (const key of SYSTEM_TRIGGER_KEYS) {
      const exists = await EmailTrigger.exists({ "condition.type": key, isSystem: true })
      if (exists) continue
      const defaults = SYSTEM_DEFAULTS[key]
      await EmailTrigger.create({
        name:    defaults.name,
        subject: defaults.subject,
        html:    defaults.html,
        condition: { type: key, daysAfter: 0, requireNoSend: false },
        filter:   {},
        isActive: true,
        isSystem: true,
        sendAtHour: null,
        sendAtMode: "scheduler",
        createdBy: adminId || new Types.ObjectId(),
      })
      console.log(`[systemTriggers] ✓ created ${key}`)
    }
  } catch (e) {
    console.error("[systemTriggers] ensure failed:", e)
  }
}

async function firstAdminUserId(): Promise<Types.ObjectId | null> {
  const u: any = await User.findOne({ role: "Adm" }).select("_id").lean()
  return u ? (u._id as Types.ObjectId) : null
}

/**
 * Carrega o trigger do sistema pelo key e renderiza com placeholders preenchidos.
 * Fallback pro default in-code se o trigger não existir no DB (safety pra evitar
 * que signup/reset quebrem caso alguém apague o doc manualmente).
 *
 *   Returns: { subject, html } prontos pra mailer.send()
 */
export async function renderSystemTriggerHtml(
  key: SystemTriggerKey,
  vars: Record<string, string>,
): Promise<{ subject: string; html: string }> {
  const trigger: any = await EmailTrigger.findOne({ "condition.type": key, isSystem: true })
    .select("subject html")
    .lean()
  const tmpl = trigger || SYSTEM_DEFAULTS[key]
  const filled = (s: string): string => fillPlaceholders(s, { platformName: "WeCollably", ...vars })
  return {
    subject: filled(tmpl.subject),
    html:    filled(tmpl.html),
  }
}

/** Substitui {{varName}} pelo valor correspondente. Mesmo regex que o
 *  marketingMailer pra consistência — strip leading whitespace quando valor
 *  é vazio pra não deixar "Hi , welcome". */
function fillPlaceholders(s: string, vars: Record<string, string>): string {
  return (s || "").replace(
    /([ \t])?\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
    (_m, leadingWs, rawKey) => {
      const key = String(rawKey)
      const val = vars[key] ?? vars[key.toLowerCase()] ?? vars[key[0].toLowerCase() + key.slice(1)]
      if (val && String(val).trim()) return (leadingWs || "") + String(val).trim()
      return ""
    },
  )
}
