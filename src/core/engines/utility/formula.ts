export type Value = number | string | boolean | number[] | null
type Binary = '+' | '-' | '*' | '/' | '%' | '^' | '==' | '!=' | '<' | '>' | '<=' | '>=' | '&&' | '||'
export type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'name'; name: string }
  | { kind: 'unary'; op: '+' | '-' | '!'; value: Expression }
  | { kind: 'binary'; op: Binary; left: Expression; right: Expression }
  | { kind: 'call'; name: string; args: Expression[] }

const precedence: Record<Binary, number> = { '||':1, '&&':2, '==':3, '!=':3, '<':4, '>':4, '<=':4, '>=':4, '+':5, '-':5, '*':6, '/':6, '%':6, '^':8 }
export const formulaFunctions = ['if','abs','round','floor','ceil','sqrt','pow','min','max','sum','avg','count','len','days'] as const
const known = new Set<string>(formulaFunctions)
const argumentRanges: Record<string, readonly [number, number]> = {
  if:[3,3], abs:[1,1], round:[1,2], floor:[1,1], ceil:[1,1], sqrt:[1,1], pow:[2,2],
  min:[1,32], max:[1,32], sum:[1,32], avg:[1,32], count:[1,1], len:[1,1], days:[2,2],
}

export function parseFormula(source: string): Expression {
  if (source.length > 512) throw new Error('公式最长为 512 个字符。')
  const tokens: string[] = []
  const lexer = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_][\w]*|==|!=|<=|>=|&&|\|\||[+\-*/%^!<>() ,])/y
  const input = source.trim()
  while (lexer.lastIndex < input.length) {
    const index = lexer.lastIndex
    const match = lexer.exec(input)
    if (!match) throw new Error(`公式第 ${index + 1} 个字符无法识别。`)
    tokens.push(match[0].trim())
    if (tokens.length > 192) throw new Error('公式过于复杂。')
  }
  let index = 0
  const peek = () => tokens[index]
  function expect(token: string) {
    if (tokens[index++] !== token) throw new Error(`公式缺少 ${token}。`)
  }
  function atom(): Expression {
    const token = tokens[index++]
    if (token === '(') {
      const result = expression(1)
      expect(')')
      return result
    }
    if (token === '+' || token === '-' || token === '!') return { kind: 'unary', op: token, value: expression(7) }
    if (/^[.\d]/.test(token ?? '')) return { kind: 'number', value: finite(Number(token)) }
    if (!/^[a-zA-Z_]/.test(token ?? '')) throw new Error('公式缺少数值、变量或函数。')
    if (peek() !== '(') return { kind: 'name', name: token }
    if (!known.has(token)) throw new Error(`函数 ${token} 未受支持。`)
    index += 1
    const args: Expression[] = []
    if (peek() !== ')') {
      do {
        args.push(expression(1))
        if (peek() !== ',') break
        index += 1
      } while (true)
    }
    expect(')')
    const [min,max] = argumentRanges[token]
    if (args.length < min || args.length > max) throw new Error(`函数 ${token} 的参数数量不正确。`)
    return { kind: 'call', name: token, args }
  }
  function expression(minimum: number): Expression {
    let result = atom()
    while (Object.hasOwn(precedence, peek()) && precedence[peek() as Binary] >= minimum) {
      const op = tokens[index++] as Binary
      const right = expression(precedence[op] + (op === '^' ? 0 : 1))
      result = { kind: 'binary', op, left: result, right }
    }
    return result
  }
  const result = expression(1)
  if (index < tokens.length) throw new Error(`公式含有多余符号 ${peek()}。`)
  return result
}

export function references(tree: Expression): string[] {
  if (tree.kind === 'name') return [tree.name]
  if (tree.kind === 'binary') return [...references(tree.left), ...references(tree.right)]
  if (tree.kind === 'unary') return references(tree.value)
  if (tree.kind === 'call') return tree.args.flatMap(references)
  return []
}

function finite(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) throw new Error('运算结果超出支持范围。')
  return value
}
export function numeric(value: Value): number {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value !== 'number') throw new Error('需要有效数值，输入为空或类型不匹配。')
  return finite(value)
}
function truth(value: Value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  throw new Error('条件需要真假值或数字。')
}
function dateValue(value: Value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('days 需要两个日期。')
  const time = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== value) throw new Error('日期无效。')
  return time
}

export function evaluateFormula(tree: Expression, values: ReadonlyMap<string, Value>): Value {
  const read = (child: Expression) => evaluateFormula(child, values)
  if (tree.kind === 'number') return tree.value
  if (tree.kind === 'name') {
    if (!values.has(tree.name)) throw new Error(`未知变量：${tree.name}`)
    return values.get(tree.name)!
  }
  if (tree.kind === 'unary') {
    const value = read(tree.value)
    return tree.op === '!' ? !truth(value) : finite((tree.op === '-' ? -1 : 1) * numeric(value))
  }
  if (tree.kind === 'binary') {
    const lhs = read(tree.left)
    if (tree.op === '&&') return truth(lhs) && truth(read(tree.right))
    if (tree.op === '||') return truth(lhs) || truth(read(tree.right))
    const rhs = read(tree.right)
    if (tree.op === '==') return lhs === rhs
    if (tree.op === '!=') return lhs !== rhs
    const a = numeric(lhs)
    const b = numeric(rhs)
    switch (tree.op) {
      case '+': return finite(a+b)
      case '-': return finite(a-b)
      case '*': return finite(a*b)
      case '/': if (b === 0) throw new Error('不能除以零。'); return finite(a/b)
      case '%': if (b === 0) throw new Error('不能对零求余。'); return finite(a%b)
      case '^': return finite(a**b)
      case '<': return a<b
      case '<=': return a<=b
      case '>': return a>b
      case '>=': return a>=b
    }
  }
  if (tree.name === 'if') return read(truth(read(tree.args[0])) ? tree.args[1] : tree.args[2])
  const args = tree.args.map(read)
  if (tree.name === 'days') return (dateValue(args[0]) - dateValue(args[1])) / 86400000
  if (tree.name === 'len') {
    if (typeof args[0] !== 'string') throw new Error('len 需要文本。')
    return Array.from(args[0]).length
  }
  if (tree.name === 'count') {
    if (!Array.isArray(args[0])) throw new Error('count 需要多选字段。')
    return args[0].length
  }
  const aggregate = ['min','max','sum','avg'].includes(tree.name)
  const numbers = (aggregate ? args.flat() : args).map(numeric)
  const [a,b] = numbers
  const sum = () => numbers.reduce((total,value) => total + value, 0)
  switch (tree.name) {
    case 'abs': return Math.abs(a)
    case 'floor': return Math.floor(a)
    case 'ceil': return Math.ceil(a)
    case 'sqrt': return finite(Math.sqrt(a))
    case 'pow': return finite(a ** b)
    case 'min': return finite(Math.min(...numbers))
    case 'max': return finite(Math.max(...numbers))
    case 'sum': return finite(sum())
    case 'avg': if (!numbers.length) throw new Error('空列表无法求平均值。'); return finite(sum()/numbers.length)
    case 'round': {
      const places = b ?? 0
      if (!Number.isInteger(places) || places < 0 || places > 8) throw new Error('round 的小数位数须为 0–8 的整数。')
      return finite(Number(a.toFixed(places)))
    }
    default: throw new Error('未知公式。')
  }
}
