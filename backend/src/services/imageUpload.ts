import multer from "multer"
import sharp from "sharp"

export const IMAGE_MIME_TO_FORMAT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/webp": "webp",
  "image/gif": "gif",
}

const MAX_IMAGE_PIXELS = 40_000_000

export const imageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const mime = file.mimetype.toLowerCase().split(";")[0].trim()
    if (Object.prototype.hasOwnProperty.call(IMAGE_MIME_TO_FORMAT, mime)) callback(null, true)
    else callback(new Error("Invalid image type"))
  },
}).single("image")

export async function processImageUpload(buffer: Buffer, declaredMime: string): Promise<{ buffer: Buffer; mime: string }> {
  const mime = declaredMime.toLowerCase().split(";")[0].trim()
  const expectedFormat = IMAGE_MIME_TO_FORMAT[mime]
  if (!expectedFormat) throw new Error("Invalid image type")

  const metadata = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata()
  if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
    throw new Error("Image data does not match its declared type")
  }

  if (metadata.format === "gif" && (metadata.pages || 1) > 1) {
    return { buffer, mime: "image/gif" }
  }

  const processed = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate()
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer()
  return { buffer: processed, mime: "image/webp" }
}
