import type { FormView, ListView, PluginContext, PluginModule, View } from "@deskit/plugin-sdk"

const COMMAND_ID = "calculator.evaluate"
const EXPRESSION_FIELD_ID = "expression"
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
      onAction(actionId, payload, ctx) {
        if (actionId !== "submit") return undefined
        return makeView(submittedExpression(payload), ctx)
      },
    },
  },
}

function makeView(rawInput: string, ctx: PluginContext): View {
  const locale = normalizeLocale(ctx.locale)
  const expression = rawInput.trim()
  const result = expression ? evaluateInput(expression) : null

  if (!result) return calculatorForm(expression, locale, usageHint(locale))
  if (result.kind === "error") {
    return calculatorForm(expression, locale, result.incomplete ? usageHint(locale) : result.message)
  }

  return resultView(expression, result, locale)
}

function calculatorForm(expression: string, locale: Locale, hint: string): FormView {
  return {
    type: "form",
    fields: [
      {
        id: EXPRESSION_FIELD_ID,
        type: "text",
        label: t(locale, "Expression", "表达式"),
        placeholder: "sin(pi / 2) + sqrt(16)",
        description: hint,
        default: expression,
      },
    ],
    submitLabel: t(locale, "Calculate", "计算"),
    actions: [{ type: "submit", label: t(locale, "Calculate", "计算") }],
  }
}

function resultView(expression: string, result: EvaluationSuccess, locale: Locale): ListView {
  const value = result.value.kind === "boolean" ? String(result.value.value) : formatNumber(result.value.value)
  const title = result.value.kind === "boolean" ? booleanLabel(result.value.value, locale) : value
  const subtitle =
    result.value.kind === "boolean"
      ? t(locale, `Equality check · ${expression}`, `等式判断 · ${expression}`)
      : expression

  return {
    type: "list",
    searchPlaceholder: t(locale, "Type an expression…", "输入表达式…"),
    sections: [
      {
        title: t(locale, "Result", "结果"),
        items: [
          {
            id: "result",
            title,
            subtitle,
            icon: result.value.kind === "boolean" ? "lucide:badge-check" : "lucide:calculator",
            actions: [
              {
                type: "copy",
                label: t(locale, "Copy result", "复制结果"),
                value,
              },
            ],
          },
        ],
      },
      {
        title: t(locale, "Input", "输入"),
        items: [
          {
            id: "expression",
            title: expression,
            subtitle: t(locale, "Copy the expression", "复制表达式"),
            icon: "lucide:pencil",
            actions: [
              {
                type: "copy",
                label: t(locale, "Copy expression", "复制表达式"),
                value: expression,
              },
            ],
          },
        ],
      },
    ],
  }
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

function submittedExpression(payload: unknown): string {
  if (!payload || typeof payload !== "object") return ""
  const value = (payload as Record<string, unknown>)[EXPRESSION_FIELD_ID]
  return typeof value === "string" ? value : ""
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
    "Supports +, -, *, /, ^, parentheses, sin/cos/tan, asin/acos/atan, pi, e, sqrt, abs, !, ln, log. Use = to compare both sides.",
    "支持 +、-、*、/、^、括号、sin/cos/tan、asin/acos/atan、pi、e、sqrt、abs、!、ln、log。使用 = 判断等式。"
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

type EvaluationSuccess = NumericEvaluationSuccess | BooleanEvaluationSuccess

interface NumericEvaluationSuccess {
  kind: "success"
  value: { kind: "number"; value: number }
}

interface BooleanEvaluationSuccess {
  kind: "success"
  value: { kind: "boolean"; value: boolean }
}

interface EvaluationError {
  kind: "error"
  message: string
  incomplete: boolean
}

export = plugin


