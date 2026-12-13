type Entry = { name: string; content: string | Uint8Array }
const bytes = new TextEncoder()
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let step = 0; step < 8; step++) value = (value & 1 ? 0xedb88320 : 0) ^ (value >>> 1)
  return value
})

function crc32(data: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function block(size: number, fields: [number, number, 2 | 4][]) {
  const buffer = new ArrayBuffer(size)
  const view = new DataView(buffer)
  for (const [offset, value, width] of fields) {
    if (width === 2) view.setUint16(offset, value, true)
    else view.setUint32(offset, value, true)
  }
  return buffer
}

// A store-only archive preserves binary images and UTF-8 filenames without a runtime dependency.
export function zipArchive(entries: Entry[]) {
  if (entries.length > 65535) throw new Error('商品包文件数量超出 ZIP 限制。')
  const body: BlobPart[] = []
  const directory: BlobPart[] = []
  const seen = new Set()
  let offset = 0
  let directorySize = 0
  for (const entry of entries) {
    const name = bytes.encode(entry.name)
    if (!name.length || name.length > 65535 || seen.has(entry.name) || /(^\/|\\|(?:^|\/)\.\.(?:\/|$))/.test(entry.name)) {
      throw new Error('商品包包含无效或重复的文件名。')
    }
    seen.add(entry.name)
    const data = typeof entry.content === 'string' ? bytes.encode(entry.content) : entry.content
    if (offset + data.length >= 0xffffffff) throw new Error('商品包超过 4 GB，请减少批量文件数量。')
    const checksum = crc32(data)
    body.push(block(30, [[0,0x04034b50,4],[4,20,2],[6,0x800,2],[12,33,2],[14,checksum,4],
      [18,data.length,4],[22,data.length,4],[26,name.length,2]]), name, Uint8Array.from(data))
    directory.push(block(46, [[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x800,2],[14,33,2],[16,checksum,4],
      [20,data.length,4],[24,data.length,4],[28,name.length,2],[42,offset,4]]), name)
    offset += 30 + name.length + data.length
    directorySize += 46 + name.length
  }
  const end = block(22, [[0,0x06054b50,4],[8,entries.length,2],[10,entries.length,2],[12,directorySize,4],[16,offset,4]])
  return new Blob([...body, ...directory, end], { type: 'application/zip' })
}

export function encodedImage(data: string) {
  const match = /^data:image\/(png|jpeg|webp|gif|avif);base64,([a-z0-9+/]+={0,2})$/i.exec(data)
  if (!match) return undefined
  const extension = match[1].toLowerCase()
  try {
    return { extension: extension === 'jpeg' ? 'jpg' : extension,
      bytes: Uint8Array.from(atob(match[2]), character => character.charCodeAt(0)) }
  } catch { return undefined }
}
