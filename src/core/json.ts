const validAfterComma = (ch: string | undefined, rest: string) => {
  if (!ch) return false
  if (ch === '"' || ch === '“' || ch === '{' || ch === '[' || ch === '-' || ch === '}' || ch === ']') return true
  if (ch >= '0' && ch <= '9') return true
  if (ch === 't' || ch === 'f' || ch === 'n') {
    return /^(?:true|false|null)(?=[\s,，}\]])/.test(rest)
  }
  return false
}

const isStructuralAfterQuote = (source: string, index: number): boolean => {
  let j = index + 1
  while (j < source.length && /\s/.test(source[j])) j++
  if (j >= source.length) return true
  const next = source[j]
  if (next === '}' || next === ']' || next === ':' || next === '：') return true
  if (next === ',' || next === '，') {
    let k = j + 1
    while (k < source.length && /\s/.test(source[k])) k++
    if (k >= source.length) return true
    return validAfterComma(source[k], source.slice(k, k + 12))
  }
  return false
}

function stripOuterFenceAndExtract(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').trim()
  const fullFence = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fullFence) return fullFence[1].trim()

  const embeddedFence = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (embeddedFence) {
    const inner = embeddedFence[1].trim()
    if (inner.startsWith('{') || inner.startsWith('[')) return inner
  }

  const objIndex = cleaned.indexOf('{')
  const arrIndex = cleaned.indexOf('[')
  const start = objIndex === -1 ? arrIndex : arrIndex === -1 ? objIndex : Math.min(objIndex, arrIndex)
  if (start === -1) return cleaned

  const openChar = cleaned[start]
  const closeChar = openChar === '{' ? '}' : ']'
  let depth = 0
  let inStr: false | '"' | '“' = false
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (inStr) {
      if (ch === '\\') { i++; continue }
      if ((inStr === '"' && ch === '"') || (inStr === '“' && ch === '”')) {
        if (isStructuralAfterQuote(cleaned, i)) inStr = false
      }
      continue
    }
    if (ch === '"' || ch === '“') { inStr = ch; continue }
    if (ch === '{' || ch === '[') depth++
    else if (ch === '}' || ch === ']') {
      depth--
      if (depth === 0) return cleaned.slice(start, i + 1)
    }
  }
  const end = cleaned.lastIndexOf(closeChar)
  return end > start ? cleaned.slice(start, end + 1) : cleaned.slice(start)
}

/**
 * Repair common LLM JSON formatting defects (wrapper prose/fences, Chinese quotes,
 * full-width colons/commas outside strings, unescaped inner quotes, raw newlines/tabs,
 * invalid escapes, and trailing commas).
 */
export function repairJsonText(raw: string): string {
  const source = stripOuterFenceAndExtract(raw)
  const out: string[] = []
  let inString: false | '"' | '“' = false

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (!inString) {
      if (ch === '"') {
        inString = '"'
        out.push('"')
      } else if (ch === '“' || ch === '”' || ch === '„') {
        inString = '“'
        out.push('"')
      } else if (ch === '：') {
        out.push(':')
      } else if (ch === ',' || ch === '，') {
        let j = i + 1
        while (j < source.length && /\s/.test(source[j])) j++
        if (source[j] !== '}' && source[j] !== ']') out.push(',')
      } else {
        out.push(ch)
      }
      continue
    }

    if (ch === '\\') {
      const next = source[i + 1]
      if (next !== undefined && ('"\\/bfnrt'.includes(next) || (next === 'u' && /^[0-9a-fA-F]{4}$/.test(source.slice(i + 2, i + 6))))) {
        out.push('\\', next)
        i += 1
      } else if (next === "'") {
        out.push("'")
        i += 1
      } else if (next === '\n' || next === '\r') {
        out.push('\\n')
        i += next === '\r' && source[i + 2] === '\n' ? 2 : 1
      } else {
        out.push('\\\\')
      }
      continue
    }

    const code = ch.charCodeAt(0)
    if (code < 0x20) {
      if (ch === '\n') out.push('\\n')
      else if (ch === '\r') out.push('\\r')
      else if (ch === '\t') out.push('\\t')
      else if (ch === '\b') out.push('\\b')
      else if (ch === '\f') out.push('\\f')
      else out.push(`\\u${code.toString(16).padStart(4, '0')}`)
      continue
    }

    if (inString === '“') {
      if (ch === '"') {
        out.push('\\"')
      } else if (ch === '”' && isStructuralAfterQuote(source, i)) {
        out.push('"')
        inString = false
      } else {
        out.push(ch)
      }
      continue
    }

    // inString === '"'
    if (ch === '"') {
      if (isStructuralAfterQuote(source, i)) {
        out.push('"')
        inString = false
      } else {
        out.push('\\"')
      }
    } else if (ch === '”' && isStructuralAfterQuote(source, i)) {
      out.push('"')
      inString = false
    } else {
      out.push(ch)
    }
  }

  return out.join('')
}

/**
 * Parse JSON text returned by a model or pasted by a user, repairing common formatting flaws if direct parsing fails.
 */
export function parseModelJson(raw: string, maxLength = 500_000): unknown {
  if (raw.length > maxLength) throw new Error('方案超过大小限制。')
  const trimmed = raw.replace(/^\uFEFF/, '').trim()
  const unwrapped = trimmed.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
  try {
    return JSON.parse(unwrapped)
  } catch {
    const repaired = repairJsonText(trimmed)
    try {
      return JSON.parse(repaired)
    } catch {
      throw new SyntaxError('模型返回的 JSON 无法解析，请确认内容为完整有效的 JSON。')
    }
  }
}
