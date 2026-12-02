const MAX_SOURCE_BYTES = 25 * 1024 * 1024
const MAX_SOURCE_PIXELS = 50_000_000
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024
const MAX_OUTPUT_EDGE = 1800

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("The selected image could not be decoded."))
    }
    image.src = url
  })
}

async function encodeJpeg(image: HTMLImageElement, quality: number): Promise<Blob> {
  const sourceWidth = image.naturalWidth
  const sourceHeight = image.naturalHeight
  if (!sourceWidth || !sourceHeight) throw new Error("The selected image has no readable dimensions.")
  if (sourceWidth * sourceHeight > MAX_SOURCE_PIXELS) {
    throw new Error("This photo has too many pixels to process on a phone. Choose a smaller image.")
  }

  const scale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(sourceWidth, sourceHeight))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(sourceWidth * scale))
  canvas.height = Math.max(1, Math.round(sourceHeight * scale))

  const context = canvas.getContext("2d", { alpha: false })
  if (!context) throw new Error("Your browser could not prepare this photo.")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  const jpeg = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Your browser could not convert this photo.")), "image/jpeg", quality)
  })
  canvas.width = 0
  canvas.height = 0
  return jpeg
}

async function decodeAndPrepare(blob: Blob): Promise<Blob> {
  const image = await loadImage(blob)
  try {
    let jpeg = await encodeJpeg(image, 0.9)
    if (jpeg.size > MAX_OUTPUT_BYTES) jpeg = await encodeJpeg(image, 0.78)
    if (jpeg.size > MAX_OUTPUT_BYTES) throw new Error("This photo is still too large after compression. Choose a smaller image.")
    return jpeg
  } finally {
    image.src = ""
  }
}

export async function normalizeCreatorProfilePhoto(file: File): Promise<File> {
  const mayBeHeic = /\.(heic|heif)$/i.test(file.name) || /^image\/(heic|heif)(?:$|[.-])/i.test(file.type)
  if (!file.type.toLowerCase().startsWith("image/") && !mayBeHeic) {
    throw new Error("Choose an image from your photo library.")
  }
  if (!file.size || file.size > MAX_SOURCE_BYTES) {
    throw new Error("Choose an image smaller than 25 MB.")
  }

  let jpeg: Blob
  try {
    // Safari 17+ can decode HEIC itself. This also normalizes regular images
    // and strips camera metadata before upload.
    jpeg = await decodeAndPrepare(file)
  } catch (nativeError) {
    if (!mayBeHeic) {
      throw new Error(nativeError instanceof Error ? nativeError.message : "This photo format is not supported.")
    }
    try {
      // Older iOS browsers may not decode HEIC in <img>. Load the converter
      // only for this fallback so its WASM bundle does not affect normal visits.
      const { default: heic2any } = await import("heic2any")
      const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 })
      const convertedBlob = Array.isArray(converted) ? converted[0] : converted
      if (!convertedBlob) throw new Error("The photo converter returned no image.")
      jpeg = await decodeAndPrepare(convertedBlob)
    } catch {
      throw new Error("This iPhone photo could not be converted. Try choosing it again from Photos, or select a JPG image.")
    }
  }

  const baseName = file.name.replace(/\.[^.]+$/, "") || "creator-photo"
  return new File([jpeg], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() })
}
