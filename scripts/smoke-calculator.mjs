import { readFileSync } from "node:fs"
import vm from "node:vm"

const code = readFileSync(new URL("../dist/index.js", import.meta.url), "utf8")
const moduleObject = { exports: {} }
vm.runInNewContext(`(function (module, exports) {\n${code}\n})(module, module.exports)`, {
  module: moduleObject,
})

const plugin = moduleObject.exports
const command = plugin.commands?.["calculator.evaluate"]
if (!command) throw new Error("calculator.evaluate command is not exported")

const ctx = { locale: "en" }
const cases = [
  ["1 + 2 * 3", "7"],
  ["(1 + 2)^3", "27"],
  ["sin(pi / 2) + sqrt(16)", "5"],
  ["abs(-3) + 5!", "123"],
  ["ln(e^2)", "2"],
  ["2 + 2 = 4", "true"],
  ["2 + 2 = 5", "false"],
]

for (const [input, expected] of cases) {
  const view = command.run({ commandId: "calculator.evaluate", initialQuery: input }, ctx)
  const actual = view.sections?.[0]?.items?.[0]?.title
  if (actual !== expected) throw new Error(`${input} expected ${expected}, got ${actual}`)
}

const incomplete = command.run({ commandId: "calculator.evaluate", initialQuery: "sin(" }, ctx)
if (incomplete.type !== "form") throw new Error("Incomplete expressions should keep the form visible")

const submitted = command.onAction("submit", { expression: "sqrt(9)" }, ctx)
const submittedTitle = submitted.sections?.[0]?.items?.[0]?.title
if (submittedTitle !== "3") throw new Error(`submit expected 3, got ${submittedTitle}`)

console.log("✓ calculator smoke tests passed")
