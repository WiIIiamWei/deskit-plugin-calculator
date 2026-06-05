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
  ["sin(30deg)", "0.5"],
  ["sin(30°)", "0.5"],
  ["cos(3.141592653589793rad)", "-1"],
  ["30deg", "0.5235987755983 rad"],
  ["3.141592653589793rad", "180°"],
  ["abs(-3) + 5!", "123"],
  ["ln(e^2)", "2"],
  ["2 + 2 = 4", "true"],
  ["2 + 2 = 5", "false"],
]

for (const [input, expected] of cases) {
  const view = command.run({ commandId: "calculator.evaluate", initialQuery: input }, ctx)
  const actual = view.sections?.[0]?.items?.[0]?.title
  if (actual !== expected) throw new Error(`${input} expected ${expected}, got ${actual}`)
  const copyValue = view.sections?.[0]?.items?.[0]?.actions?.[0]?.value
  if (copyValue !== expected) throw new Error(`${input} copy expected ${expected}, got ${copyValue}`)
}

const incomplete = command.run({ commandId: "calculator.evaluate", initialQuery: "sin(" }, ctx)
const incompleteItem = incomplete.sections?.[0]?.items?.[0]
if (incomplete.type !== "list") throw new Error("Calculator should always render a live list")
if (incompleteItem?.id !== "error") throw new Error("Incomplete expressions should render an error row")
if (incompleteItem.actions.length !== 0) throw new Error("Error rows should not be copyable")

const changed = command.onSearchChange("sqrt(9)", ctx)
const changedTitle = changed.sections?.[0]?.items?.[0]?.title
if (changedTitle !== "3") throw new Error(`onSearchChange expected 3, got ${changedTitle}`)

console.log("✓ calculator smoke tests passed")
