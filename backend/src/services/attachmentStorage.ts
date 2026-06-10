import mongoose from "mongoose"
import { Readable } from "stream"

/**
 * Storage de anexos via GridFS — bucket "attachments".
 * Quebra binários em chunks de 255KB (default Mongo) e guarda em
 * `attachments.files` + `attachments.chunks`. Substitui S3 sem custo extra
 * de infra na escala atual do produto.
 *
 * Limites (defendido nos controllers ANTES de chegar aqui):
 *   - 5 anexos/mensagem
 *   - 10MB total/mensagem (~25MB base64 do Postmark)
 *   - 5MB por anexo (recomendado pra não atolar o DB)
 */

const BUCKET_NAME = "attachments"

function getBucket(): mongoose.mongo.GridFSBucket {
  const conn = mongoose.connection
  if (!conn.db) throw new Error("Mongo not connected — cannot access GridFS")
  return new mongoose.mongo.GridFSBucket(conn.db, { bucketName: BUCKET_NAME })
}

/** Sobe um Buffer pro GridFS e devolve o ObjectId gerado. */
export async function uploadAttachment(opts: {
  buffer:      Buffer
  filename:    string
  contentType: string
  userId:      string
  messageId:   string
}): Promise<mongoose.Types.ObjectId> {
  const bucket = getBucket()
  return new Promise((resolve, reject) => {
    const stream = bucket.openUploadStream(opts.filename, {
      contentType: opts.contentType || "application/octet-stream",
      metadata: {
        userId:    opts.userId,
        messageId: opts.messageId,
        uploadedAt: new Date(),
      },
    })
    stream.once("error", reject)
    stream.once("finish", () => resolve(stream.id as mongoose.Types.ObjectId))
    Readable.from(opts.buffer).pipe(stream)
  })
}

/** Abre um stream de leitura pra um arquivo armazenado. Erro 404 vira reject. */
export function openDownloadStream(fileId: mongoose.Types.ObjectId): NodeJS.ReadableStream {
  return getBucket().openDownloadStream(fileId)
}

/** Apaga um arquivo do GridFS (silencioso se não existir). Usado quando uma
 *  mensagem é deletada pra liberar espaço. */
export async function deleteAttachment(fileId: mongoose.Types.ObjectId): Promise<void> {
  try {
    await getBucket().delete(fileId)
  } catch (err: any) {
    // GridFS lança "FileNotFound" — ignora pra idempotência
    if (!String(err?.message || "").includes("FileNotFound")) {
      throw err
    }
  }
}

/** Lookup metadata de um arquivo. Retorna null se não existir. */
export async function getAttachmentInfo(fileId: mongoose.Types.ObjectId): Promise<{
  length: number
  filename: string
  contentType: string
} | null> {
  const conn = mongoose.connection
  if (!conn.db) throw new Error("Mongo not connected")
  const file = await conn.db.collection(`${BUCKET_NAME}.files`).findOne({ _id: fileId })
  if (!file) return null
  return {
    length:      file.length || 0,
    filename:    file.filename || "",
    contentType: file.contentType || "application/octet-stream",
  }
}
