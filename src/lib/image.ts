const read = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This file is not a picture'))
    }
    img.src = url
  })

/** Makes a photo small enough to keep with the bill: a JPEG at most 1400 px on its longest side. */
export async function smallPhoto(file: File): Promise<string> {
  const img = await read(file)
  const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const photo = canvas.toDataURL('image/jpeg', 0.75)
  return photo.length < 1_400_000 ? photo : canvas.toDataURL('image/jpeg', 0.4)
}
