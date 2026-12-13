// Minimal QR Code generator (Versions 1-6, Byte mode, Error Correction Level L, Mask 0).
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]
}

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsPoly(degree: number): number[] {
  let poly = [1]
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0)
    const root = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
  }
  return poly
}

function rsRemainder(data: number[], ecCount: number): number[] {
  const gen = rsPoly(ecCount)
  const buf = [...data, ...new Array<number>(ecCount).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const coef = buf[i]
    if (coef === 0) continue
    for (let j = 0; j < gen.length; j++) buf[i + j] ^= gfMul(gen[j], coef)
  }
  return buf.slice(data.length)
}

// Level L capacities & EC blocks for QR versions 1-6.
const VERSIONS = [
  { version: 1, size: 21, totalBytes: 26, dataBytes: 19, ecPerBlock: 7, blocks: [19] },
  { version: 2, size: 25, totalBytes: 44, dataBytes: 34, ecPerBlock: 10, blocks: [34] },
  { version: 3, size: 29, totalBytes: 70, dataBytes: 55, ecPerBlock: 15, blocks: [55] },
  { version: 4, size: 33, totalBytes: 100, dataBytes: 80, ecPerBlock: 20, blocks: [80] },
  { version: 5, size: 37, totalBytes: 134, dataBytes: 108, ecPerBlock: 26, blocks: [108] },
  { version: 6, size: 41, totalBytes: 172, dataBytes: 136, ecPerBlock: 18, blocks: [68, 68] },
] as const

const ALIGN_POS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
}

// Format info for ECC Level L (01) + Mask 0 (000) -> 111011111000100
const FORMAT_L0 = 0b111011111000100

export function renderQrSvg(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const spec = VERSIONS.find(v => bytes.length + 2 <= v.dataBytes)
  if (!spec) return ''

  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
  }
  pushBits(0b0100, 4) // Byte mode
  pushBits(bytes.length, 8)
  for (const b of bytes) pushBits(b, 8)
  const maxBits = spec.dataBytes * 8
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)
  const dataCodewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
    dataCodewords.push(byte)
  }
  for (let pad = 0; dataCodewords.length < spec.dataBytes; pad++) {
    dataCodewords.push(pad % 2 === 0 ? 0xec : 0x11)
  }

  const dataBlocks: number[][] = []
  const ecBlocks: number[][] = []
  let offset = 0
  for (const blockLen of spec.blocks) {
    const block = dataCodewords.slice(offset, offset + blockLen)
    offset += blockLen
    dataBlocks.push(block)
    ecBlocks.push(rsRemainder(block, spec.ecPerBlock))
  }

  const interleaved: number[] = []
  const maxDataLen = Math.max(...dataBlocks.map(b => b.length))
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) if (i < block.length) interleaved.push(block[i])
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) interleaved.push(ec[i])
  }

  const size = spec.size
  const grid = Array.from({ length: size }, () => new Array<number>(size).fill(-1))
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))

  const placeFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r
        const cc = c0 + c
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6
        const dark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))
        grid[rr][cc] = dark ? 1 : 0
        reserved[rr][cc] = true
      }
    }
  }
  placeFinder(0, 0)
  placeFinder(0, size - 7)
  placeFinder(size - 7, 0)

  const aligns = ALIGN_POS[spec.version]
  for (const ar of aligns) {
    for (const ac of aligns) {
      if (reserved[ar][ac]) continue
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1
          grid[ar + r][ac + c] = dark ? 1 : 0
          reserved[ar + r][ac + c] = true
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0
    if (!reserved[6][i]) { grid[6][i] = bit; reserved[6][i] = true }
    if (!reserved[i][6]) { grid[i][6] = bit; reserved[i][6] = true }
  }
  grid[size - 8][8] = 1
  reserved[size - 8][8] = true

  for (let i = 0; i < 15; i++) {
    const bit = (FORMAT_L0 >> (14 - i)) & 1
    if (i < 6) grid[8][i] = bit
    else if (i < 8) grid[8][i + 1] = bit
    else grid[size - 15 + i][8] = bit
    reserved[i < 6 ? 8 : i < 8 ? 8 : size - 15 + i][i < 6 ? i : i < 8 ? i + 1 : 8] = true

    if (i < 7) grid[size - 1 - i][8] = bit
    else if (i < 9) grid[8][size - 15 + i] = bit
    else grid[8][size - 15 + i] = bit
    reserved[i < 7 ? size - 1 - i : 8][i < 7 ? 8 : size - 15 + i] = true
  }
  reserved[8][8] = true
  grid[8][8] = (FORMAT_L0 >> 7) & 1
  reserved[8][7] = true
  grid[8][7] = (FORMAT_L0 >> 8) & 1
  reserved[7][8] = true
  grid[7][8] = (FORMAT_L0 >> 6) & 1

  const allBits: number[] = []
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i--) allBits.push((byte >> i) & 1)
  }

  let bitIdx = 0
  let dir = -1
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--
    for (let step = 0; step < size; step++) {
      const row = dir === -1 ? size - 1 - step : step
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue
        const dataBit = bitIdx < allBits.length ? allBits[bitIdx++] : 0
        const maskBit = (row + c) % 2 === 0 ? 1 : 0
        grid[row][c] = dataBit ^ maskBit
      }
    }
    dir = -dir
  }

  const rects: string[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 1) rects.push(`<rect x="${c}" y="${r}" width="1" height="1"/>`)
    }
  }
  const view = size + 4
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${view} ${view}" shape-rendering="crispEdges" role="img" aria-label="房间二维码"><rect x="-2" y="-2" width="${view}" height="${view}" fill="#ffffff"/><g fill="#111111">${rects.join('')}</g></svg>`
}
