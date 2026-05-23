import { Request, Response } from "express"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import { User } from "../models/user.js"
import { PasswordResetToken } from "../models/passwordResetToken.js"
import { sendPasswordResetEmail } from "../services/mailer/system.js"

function signAccessToken(userId: string) {
  return jwt.sign({ sub: userId }, process.env.JWT_SECRET as string, { expiresIn: "5h" })
}

const RESET_TTL_MIN = 30 // validade do link de reset em minutos

function isEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

/**
 * POST /auth/signup
 * Body: { email, firstName, lastName, password, phone?, country?, city? }
 *
 * Cria User direto como ativo (sem verificação de email por enquanto).
 * Role default = "Creator". Retorna accessToken + user JSON.
 */
export async function signup(req: Request, res: Response) {
  try {
    const { email, firstName, lastName, password, phone, country, city } = req.body as {
      email?: string
      firstName?: string
      lastName?: string
      password?: string
      phone?: string
      country?: string
      city?: string
    }

    const e  = (email || "").trim().toLowerCase()
    const fn = (firstName || "").trim()
    const ln = (lastName || "").trim()
    const pw = password || ""

    if (!isEmail(e))     return res.status(400).json({ error: "invalid_email" })
    if (fn.length < 2)   return res.status(400).json({ error: "firstName_too_short" })
    if (ln.length < 2)   return res.status(400).json({ error: "lastName_too_short" })
    if (pw.length < 8)   return res.status(400).json({ error: "password_too_short" })

    const existing = await User.findOne({ email: e }).select({ _id: 1 }).lean()
    if (existing) return res.status(409).json({ error: "email_already_registered" })

    const user = await User.create({
      email:        e,
      firstName:    fn,
      lastName:     ln,
      passwordHash: await bcrypt.hash(pw, 12),
      phone:        phone || undefined,
      country:      country || undefined,
      city:         city || undefined,
      role:         "Creator",
      status:       "active",
    })

    const accessToken = signAccessToken(user.id)
    return res.json({ ok: true, accessToken, user: user.toJSON() })
  } catch (e: any) {
    if (e?.code === 11000) return res.status(409).json({ error: "email_already_registered" })
    console.error("signup error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}

export async function completeRegistration(req: Request, res: Response) {
  try {
    const { rt, firstName, lastName, password, phone, country, city } = req.body as any
    if (!rt) return res.status(400).json({ error: "missing_rt" })

    let payload: any
    try {
      payload = jwt.verify(rt, process.env.JWT_SECRET as string)
    } catch {
      return res.status(400).json({ error: "invalid_or_expired_rt" })
    }
    if (payload?.purpose !== "complete_registration" || !payload?.uid) {
      return res.status(400).json({ error: "invalid_rt_purpose" })
    }

    const user = await User.findById(payload.uid)
    if (!user) return res.status(404).json({ error: "user_not_found" })

    if (user.status === "active") {
      const accessToken = signAccessToken(user.id)
      return res.json({ ok: true, accessToken, user: user.toJSON() })
    }

    const fn = (firstName || "").trim()
    const ln = (lastName || "").trim()
    const pw = (password || "")

    if (fn.length < 2) return res.status(400).json({ error: "firstName_too_short" })
    if (ln.length < 2) return res.status(400).json({ error: "lastName_too_short" })
    if (pw.length < 8) return res.status(400).json({ error: "password_too_short" })

    user.firstName = fn
    user.lastName  = ln
    user.passwordHash = await bcrypt.hash(pw, 12)
    if (phone)   user.phone = phone
    if (country) user.country = country
    if (city)    user.city = city
    user.status  = "active"
    await user.save()

    const accessToken = signAccessToken(user.id)
    return res.json({ ok: true, accessToken, user: user.toJSON() })
  } catch (e) {
    console.error("complete-registration error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body as { email?: string, password?: string }
    if (!email || !password) return res.status(400).json({ error: "invalid_credentials" })

    const user = await User.findOne({ email })
    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: "invalid_credentials" })
    }

    const ok = await bcrypt.compare(password, user.passwordHash as string)
    if (!ok) return res.status(401).json({ error: "invalid_credentials" })

    const accessToken = signAccessToken(user.id)
    return res.json({ accessToken, user: user.toJSON() })
  } catch (e) {
    console.error("login error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}

export async function forgotPassword(req: Request, res: Response) {
  try {
    const { email } = req.body as { email?: string }
    const generic = { ok: true, message: "If the email exists, we'll send instructions." }
    if (!email) return res.status(200).json(generic)

    const user = await User.findOne({ email })
    if (!user) return res.status(200).json(generic)

    await PasswordResetToken.deleteMany({ userId: user._id })

    const token = crypto.randomBytes(32).toString("hex")
    const tokenHash = await bcrypt.hash(token, 12)
    const expiresAt = new Date(Date.now() + RESET_TTL_MIN * 60 * 1000)

    await PasswordResetToken.create({ userId: user._id, tokenHash, expiresAt })

    const base = process.env.FRONT_BASE_URL || "http://localhost:5173"
    const resetUrl = `${base}/reset-password?uid=${user._id}&token=${encodeURIComponent(token)}`

    await sendPasswordResetEmail(user.email, resetUrl)

    return res.status(200).json(generic)
  } catch (e) {
    console.error("forgotPassword error:", e)
    return res.status(200).json({ ok: true, message: "If the email exists, we'll send instructions." })
  }
}

export async function resetPassword(req: Request, res: Response) {
  try {
    const { uid, token, newPassword } = req.body as { uid?: string; token?: string; newPassword?: string }
    if (!uid || !token || !newPassword) return res.status(400).json({ error: "missing_fields" })
    if (newPassword.length < 8) return res.status(400).json({ error: "password_too_short" })

    const user = await User.findById(uid)
    if (!user) return res.status(400).json({ error: "invalid_or_expired_token" })

    const prt = await PasswordResetToken.findOne({ userId: user._id }).sort({ createdAt: -1 })
    if (!prt || prt.usedAt || new Date() > prt.expiresAt) {
      return res.status(400).json({ error: "invalid_or_expired_token" })
    }

    const ok = await bcrypt.compare(token, prt.tokenHash)
    if (!ok) return res.status(400).json({ error: "invalid_or_expired_token" })

    user.passwordHash = await bcrypt.hash(newPassword, 12)
    await user.save()

    prt.usedAt = new Date()
    await prt.save()
    await PasswordResetToken.deleteMany({ userId: user._id, _id: { $ne: prt._id } })

    return res.json({ ok: true })
  } catch (e) {
    console.error("resetPassword error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}