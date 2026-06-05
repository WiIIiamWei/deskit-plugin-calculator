# DesKit Calculator Plugin

Calculator is a DesKit plugin for evaluating common mathematical expressions live from the launcher input.

## Features

- Live results while typing; no submit button is required.
- Copyable calculation results.
- Standard arithmetic: `+`, `-`, `*`, `/`, `×`, `÷`.
- Parentheses and exponentiation: `(1 + 2)^3`, `2**10`.
- Constants: `pi`, `π`, `e`.
- Trigonometry in radians by default, with angle suffixes: `sin(pi / 2)`, `sin(30deg)`, `sin(30°)`, `sin(0.5rad)`.
- Standalone angle conversion: `30deg` returns radians, `0.5rad` returns degrees.
- Inverse trigonometry: `asin`, `acos`, `atan`, `arcsin`, `arccos`, `arctan`.
- Roots and powers: `sqrt(16)`, `2^8`.
- Factorial and absolute value: `5!`, `abs(-3)`.
- Logarithms: `ln(e)`, `log(100)`, `log10(100)`.
- Equality checks: `2 + 2 = 4` returns `true`.

The parser is implemented directly and does not use `eval` or `Function`.
Invalid or incomplete expressions render an error row instead of requiring a separate calculate action.

## Examples

```text
1 + 2 * 3
(1 + 2)^3
sin(pi / 2) + sqrt(16)
sin(30deg)
30deg
abs(-3) + 5!
ln(e^2)
2 + 2 = 4
```

## Development

```bash
npm install
npm run check
npm run pack
```

The packaged plugin is written to `release/` as a `.deskit` archive.
