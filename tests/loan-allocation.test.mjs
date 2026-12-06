import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const require = createRequire(import.meta.url)
const testDirectory = path.dirname(fileURLToPath(import.meta.url))

function load(relative) {
  const filename = path.resolve(testDirectory, "..", relative)
  const module = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  new Function("require", "module", "exports", code)(require, module, module.exports)
  return module.exports
}

const { allocateOldestFirst, sortLoansOldestFirst, totalOwed, customerKey } =
  load("lib/utils/loan-allocation.ts")

const loans = [
  { id: "c", dueDate: "2026-12-20", createdAt: "2026-12-01", remainingBalance: 30000 },
  { id: "a", dueDate: "2026-11-10", createdAt: "2026-11-01", remainingBalance: 10000 },
  { id: "none", dueDate: null, createdAt: "2026-10-01", remainingBalance: 5000 },
  { id: "b", dueDate: "2026-11-10", createdAt: "2026-11-05", remainingBalance: 20000 },
]

test("orders by due date, then sale date, with undated loans last", () => {
  assert.deepEqual(
    sortLoansOldestFirst(loans).map((loan) => loan.id),
    ["a", "b", "c", "none"]
  )
})

test("pays oldest due first and leaves the rest on the next loan", () => {
  const result = allocateOldestFirst(loans, 35000)
  assert.deepEqual(
    result.map(({ id, amount, remainingAfter }) => ({ id, amount, remainingAfter })),
    [
      { id: "a", amount: 10000, remainingAfter: 0 },
      { id: "b", amount: 20000, remainingAfter: 0 },
      { id: "c", amount: 5000, remainingAfter: 25000 },
    ]
  )
})

test("the full amount owed settles every loan", () => {
  const owed = totalOwed(loans)
  assert.equal(owed, 65000)
  const result = allocateOldestFirst(loans, owed)
  assert.equal(result.length, 4)
  assert.ok(result.every((entry) => entry.remainingAfter === 0))
  assert.equal(result.reduce((sum, entry) => sum + entry.amount, 0), owed)
})

test("splits cents without drifting", () => {
  const result = allocateOldestFirst(
    [
      { id: "x", dueDate: "2026-01-01", remainingBalance: 0.1 },
      { id: "y", dueDate: "2026-01-02", remainingBalance: 0.2 },
    ],
    0.3
  )
  assert.deepEqual(result.map((entry) => entry.amount), [0.1, 0.2])
  assert.ok(result.every((entry) => entry.remainingAfter === 0))
})

test("skips loans with nothing left to pay", () => {
  const result = allocateOldestFirst(
    [
      { id: "paid", dueDate: "2026-01-01", remainingBalance: 0 },
      { id: "open", dueDate: "2026-01-02", remainingBalance: 100 },
    ],
    50
  )
  assert.deepEqual(result.map((entry) => entry.id), ["open"])
})

test("groups customers by name ignoring case and spaces, plus phone", () => {
  assert.equal(customerKey(" Jean Claude ", "0788"), customerKey("jean claude", "0788"))
  assert.notEqual(customerKey("Jean Claude", "0788"), customerKey("Jean Claude", ""))
})
