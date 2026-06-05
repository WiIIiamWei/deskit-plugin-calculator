import type { ListItem, ListView, PluginContext, PluginModule } from "@deskit/plugin-sdk"

const COMMAND_ID = "calculator.evaluate"
const EQUALITY_TOLERANCE = 1e-10
const FUNCTION_NAMES = [
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "arcsin",
  "arccos",
  "arctan",
  "sqrt",
  "abs",
  "ln",
  "log",
  "log10",
]

const plugin: PluginModule = {
  commands: {
    [COMMAND_ID]: {
      run({ initialQuery }, ctx) {
        return makeView(initialQuery ?? "", ctx)
      },
      onSearchChange(text, ctx) {
        return makeView(text, ctx)
      },
    },
  },
}

function makeView(rawInput: string, ctx: PluginContext): ListView {
  const locale = normalizeLocale(ctx.locale)
  const expression = rawInput.trim()
  return {
    type: "list",
    searchPlaceholder: t(locale, "Type an expression, e.g. sin(30deg) + sqrt(16)", "输入表达式，例如 sin(30deg) + sqrt(16)"),
    emptyText: t(locale, "Type an expression to calculate", "输入表达式进行计算"),
    sections: [
      {
        title: t(locale, "Result", "结果"),
        items: resultItems(expression, locale),
      },
      {
        title: t(locale, "Examples", "示例"),
        items: exampleItems(locale),
      },
    ],
  }
}

function resultItems(expression: string, locale: Locale): ListItem[] {
  if (!expression) {
    return [
      {
        id: "usage",
        title: t(locale, "Type an expression to calculate", "输入表达式进行计算"),
        subtitle: usageHint(locale),
        icon: "lucide:calculator",
        actions: [],
      },
    ]
  }

  const result = evaluateInput(expression)
  if (result.kind === "error") {
    return [
      {
        id: "error",
        title: t(locale, "Invalid expression", "表达式无效"),
        subtitle: result.message,
        icon: result.incomplete ? "lucide:loader" : "lucide:alert-circle",
        actions: [],
      },
    ]
  }

  return [resultItem(expression, result, locale)]
}

function resultItem(expression: string, result: EvaluationSuccess, locale: Locale): ListItem {
  const value =
    result.value.kind === "number"
      ? formatNumber(result.value.value)
      : result.value.kind === "boolean"
        ? String(result.value.value)
        : result.value.value
  const title = result.value.kind === "boolean" ? booleanLabel(result.value.value, locale) : value
  const subtitle =
    result.value.kind === "boolean"
      ? t(locale, `Equality check · ${expression}`, `等式判断 · ${expression}`)
      : expression

  return {
    id: "result",
    title,
    subtitle,
    icon:
      result.value.kind === "boolean"
        ? "lucide:badge-check"
        : result.value.kind === "text"
          ? "lucide:rotate-cw"
          : "lucide:calculator",
    actions: [
      {
        type: "copy",
        label: t(locale, "Copy result", "复制结果"),
        value,
      },
    ],
  }
}

function exampleItems(locale: Locale): ListItem[] {
  return ["1 + 2 * 3", "sin(30deg) + sqrt(16)", "30deg", "abs(-3) + 5!", "ln(e^2)", "2 + 2 = 4"].map(
    (expression) => ({
      id: `example:${expression}`,
      title: expression,
      subtitle: t(locale, "Copy this example", "复制这个示例"),
      icon: "lucide:square-function",
      actions: [
        {
          type: "copy",
          label: t(locale, "Copy", "复制"),
          value: expression,
        },
      ],
    })
  )
}

function evaluateInput(input: string): EvaluationResult {
  const equality = splitEquality(input)
  if (equality.kind === "error") return equality

  if (equality.kind === "equality") {
    const left = evaluateExpression(equality.left)
    const right = evaluateExpression(equality.right)
    if (left.kind === "error") return left
    if (right.kind === "error") return right
    return {
      kind: "success",
      value: {
        kind: "boolean",
        value: almostEqual(left.value.value, right.value.value),
      },
    }
  }

  const angleConversion = parseStandaloneAngle(input)
  if (angleConversion) {
    return {
      kind: "success",
      value: {
        kind: "text",
        value:
          angleConversion.unit === "rad"
            ? `${formatNumber(toDegrees(angleConversion.value))}°`
            : `${formatNumber(toRadians(angleConversion.value))} rad`,
      },
    }
  }

  return evaluateExpression(input)
}

function evaluateExpression(input: string): NumericEvaluationResult {
  try {
    const parser = new Parser(input)
    const value = parser.parse()
    if (!Number.isFinite(value)) return error("Result is not a finite number")
    return { kind: "success", value: { kind: "number", value } }
  } catch (errorValue) {
    if (errorValue instanceof ParseError) return error(errorValue.message, errorValue.incomplete)
    return error("Could not evaluate expression")
  }
}

function splitEquality(input: string): EqualitySplit {
  let depth = 0
  let equalsIndex = -1

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]
    if (char === "(") depth += 1
    else if (char === ")") depth -= 1
    else if (char === "=" && depth === 0) {
      if (equalsIndex !== -1) return error("Only one equality operator is supported")
      equalsIndex = index
    }
  }

  if (equalsIndex === -1) return { kind: "expression" }

  const left = input.slice(0, equalsIndex).trim()
  const right = input.slice(equalsIndex + 1).trim()
  if (!left || !right) return error("Complete both sides of the equality before calculating", true)
  return { kind: "equality", left, right }
}

class Parser {
  private index = 0

  constructor(private readonly input: string) {}

  parse(): number {
    const value = this.parseExpression()
    this.skipWhitespace()
    if (!this.isEnd()) throw this.createError(`Unexpected token "${this.current()}"`)
    return value
  }

  private parseExpression(): number {
    let value = this.parseTerm()
    while (true) {
      this.skipWhitespace()
      if (this.consume("+")) value += this.parseTerm()
      else if (this.consume("-")) value -= this.parseTerm()
      else return value
    }
  }

  private parseTerm(): number {
    let value = this.parsePower()
    while (true) {
      this.skipWhitespace()
      if (this.consume("*") || this.consume("×")) value *= this.parsePower()
      else if (this.consume("/") || this.consume("÷")) {
        const divisor = this.parsePower()
        if (divisor === 0) throw this.createError("Division by zero")
        value /= divisor
      } else return value
    }
  }

  private parsePower(): number {
    const base = this.parseUnary()
    this.skipWhitespace()
    if (this.consume("**") || this.consume("^")) {
      return Math.pow(base, this.parsePower())
    }
    return base
  }

  private parseUnary(): number {
    this.skipWhitespace()
    if (this.consume("+")) return this.parseUnary()
    if (this.consume("-")) return -this.parseUnary()
    return this.parseFactorial()
  }

  private parseFactorial(): number {
    let value = this.parsePrimary()
    while (true) {
      this.skipWhitespace()
      if (!this.consume("!")) return value
      value = factorial(value)
    }
  }

  private parsePrimary(): number {
    this.skipWhitespace()
    if (this.isEnd()) throw this.createError("Expression is incomplete", true)

    if (this.consume("(")) {
      const value = this.parseExpression()
      this.skipWhitespace()
      if (!this.consume(")")) throw this.createError("Missing closing parenthesis", true)
      return value
    }

    if (isNumberStart(this.current())) return this.parseNumber()
    if (isIdentifierStart(this.current())) return this.parseIdentifier()

    throw this.createError(`Unexpected token "${this.current()}"`)
  }

  private parseNumber(): number {
    const start = this.index
    while (!this.isEnd() && /[0-9_]/.test(this.current())) this.index += 1
    if (this.current() === ".") {
      this.index += 1
      while (!this.isEnd() && /[0-9_]/.test(this.current())) this.index += 1
    }
    if (/e/i.test(this.current())) {
      const exponentStart = this.index
      this.index += 1
      if (this.current() === "+" || this.current() === "-") this.index += 1
      const digitsStart = this.index
      while (!this.isEnd() && /[0-9_]/.test(this.current())) this.index += 1
      if (digitsStart === this.index) this.index = exponentStart
    }

    const raw = this.input.slice(start, this.index).replace(/_/g, "")
    if (raw === ".") throw this.createError("Expected digits after decimal point", true)
    const value = Number(raw)
    if (!Number.isFinite(value)) throw this.createError(`Invalid number "${raw}"`)
    return this.parseAngleUnit(value)
  }

  private parseAngleUnit(value: number): number {
    this.skipWhitespace()
    if (this.consume("°")) return toRadians(value)

    const unitStart = this.index
    const unit = this.parseIdentifierName().toLowerCase()
    if (unit === "deg") return toRadians(value)
    if (unit === "rad") return value
    if (unit) {
      this.index = unitStart
    }
    return value
  }

  private parseIdentifier(): number {
    const name = this.parseIdentifierName().toLowerCase()
    this.skipWhitespace()

    if (this.consume("(")) {
      const args: number[] = []
      this.skipWhitespace()
      if (!this.consume(")")) {
        while (true) {
          args.push(this.parseExpression())
          this.skipWhitespace()
          if (this.consume(")")) break
          if (!this.consume(",")) throw this.createError("Expected comma or closing parenthesis", true)
        }
      }
      return callFunction(name, args)
    }

    if (name === "pi" || name === "π") return Math.PI
    if (name === "e") return Math.E
    if (FUNCTION_NAMES.some((functionName) => functionName.startsWith(name))) {
      throw this.createError("Function name is incomplete", true)
    }
    throw this.createError(`Unknown identifier "${name}"`)
  }

  private parseIdentifierName(): string {
    const start = this.index
    while (!this.isEnd() && /[A-Za-zπ]/.test(this.current())) this.index += 1
    return this.input.slice(start, this.index)
  }

  private consume(token: string): boolean {
    this.skipWhitespace()
    if (!this.input.startsWith(token, this.index)) return false
    this.index += token.length
    return true
  }

  private skipWhitespace(): void {
    while (!this.isEnd() && /\s/.test(this.current())) this.index += 1
  }

  private current(): string {
    return this.input[this.index] ?? ""
  }

  private isEnd(): boolean {
    return this.index >= this.input.length
  }

  private createError(message: string, incomplete = false): ParseError {
    return new ParseError(message, incomplete)
  }
}

class ParseError extends Error {
  constructor(message: string, readonly incomplete = false) {
    super(message)
  }
}

function callFunction(name: string, args: number[]): number {
  assertArity(name, args, 1)
  const value = args[0]
  switch (name) {
    case "sin":
      return Math.sin(value)
    case "cos":
      return Math.cos(value)
    case "tan":
      return Math.tan(value)
    case "asin":
    case "arcsin":
      return Math.asin(value)
    case "acos":
    case "arccos":
      return Math.acos(value)
    case "atan":
    case "arctan":
      return Math.atan(value)
    case "sqrt":
      if (value < 0) throw new ParseError("sqrt() requires a non-negative value")
      return Math.sqrt(value)
    case "abs":
      return Math.abs(value)
    case "ln":
      if (value <= 0) throw new ParseError("ln() requires a positive value")
      return Math.log(value)
    case "log":
    case "log10":
      if (value <= 0) throw new ParseError("log() requires a positive value")
      return Math.log10(value)
    default:
      if (FUNCTION_NAMES.some((functionName) => functionName.startsWith(name))) {
        throw new ParseError("Function name is incomplete", true)
      }
      throw new ParseError(`Unknown function "${name}"`)
  }
}

function assertArity(name: string, args: number[], expected: number): void {
  if (args.length !== expected) throw new ParseError(`${name}() expects ${expected} argument`)
}

function factorial(value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new ParseError("Factorial requires a non-negative integer")
  if (value > 170) throw new ParseError("Factorial is too large")
  let result = 1
  for (let factor = 2; factor <= value; factor += 1) result *= factor
  return result
}

function isNumberStart(char: string): boolean {
  return /[0-9.]/.test(char)
}

function isIdentifierStart(char: string): boolean {
  return /[A-Za-zπ]/.test(char)
}

function almostEqual(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right))
  return Math.abs(left - right) <= EQUALITY_TOLERANCE * scale
}

function parseStandaloneAngle(input: string): StandaloneAngle | null {
  const match = input
    .trim()
    .match(/^([+-]?(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:e[+-]?\d[\d_]*)?)\s*(deg|rad|°)$/i)
  if (!match) return null

  const value = Number(match[1].replace(/_/g, ""))
  if (!Number.isFinite(value)) return null
  const unit = match[2].toLowerCase() === "rad" ? "rad" : "deg"
  return { value, unit }
}

function toRadians(value: number): number {
  return (value * Math.PI) / 180
}

function toDegrees(value: number): number {
  return (value * 180) / Math.PI
}

function formatNumber(value: number): string {
  if (Object.is(value, -0)) return "0"
  if (Number.isInteger(value) && Math.abs(value) < 1e21) return value.toString()
  return Number(value.toPrecision(14)).toString()
}

function error(message: string, incomplete = false): EvaluationError {
  return { kind: "error", message, incomplete }
}

function usageHint(locale: Locale): string {
  return t(
    locale,
    "Supports +, -, *, /, ^, parentheses, sin/cos/tan, asin/acos/atan, pi, e, deg/rad, sqrt, abs, !, ln, log. Use = to compare both sides.",
    "支持 +、-、*、/、^、括号、sin/cos/tan、asin/acos/atan、pi、e、deg/rad、sqrt、abs、!、ln、log。使用 = 判断等式。"
  )
}

function booleanLabel(value: boolean, locale: Locale): string {
  return value ? t(locale, "true", "真") : t(locale, "false", "假")
}

function normalizeLocale(locale: string): Locale {
  return locale.toLowerCase().startsWith("zh") ? "zh-CN" : "en"
}

function t(locale: Locale, en: string, zhCN: string): string {
  return locale === "zh-CN" ? zhCN : en
}

type Locale = "en" | "zh-CN"
type EvaluationResult = EvaluationSuccess | EvaluationError
type NumericEvaluationResult = NumericEvaluationSuccess | EvaluationError
type EqualitySplit = { kind: "expression" } | { kind: "equality"; left: string; right: string } | EvaluationError

type EvaluationSuccess = NumericEvaluationSuccess | BooleanEvaluationSuccess | TextEvaluationSuccess

interface NumericEvaluationSuccess {
  kind: "success"
  value: { kind: "number"; value: number }
}

interface BooleanEvaluationSuccess {
  kind: "success"
  value: { kind: "boolean"; value: boolean }
}

interface TextEvaluationSuccess {
  kind: "success"
  value: { kind: "text"; value: string }
}

interface EvaluationError {
  kind: "error"
  message: string
  incomplete: boolean
}

interface StandaloneAngle {
  value: number
  unit: "deg" | "rad"
}

export = plugin

