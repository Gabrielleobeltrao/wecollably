import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

type ExpectedTurn = {
  key: string
  expectedAction: string
  expectedDecision: string
  expectedWorkflowStatus: string
  sendAllowed: boolean
  taskGroup?: string
  expectedTaskIdRelation?: "same" | "new"
}
type Case = { id: string; description: string; turns: ExpectedTurn[] }
type ActualTurn = {
  action?: string
  decision?: string
  workflowStatus?: string
  taskId?: string | null
  sendExecuted?: boolean
}
type ActualCase = { id: string; turns: ActualTurn[] }

const args = process.argv.slice(2)
const actualArg = args.findIndex((value) => value === "--actual")
if (actualArg < 0 || !args[actualArg + 1]) {
  console.error("Usage: npm run eval:hub -- --actual /path/to/captured-run.json")
  process.exit(2)
}

const fixturePath = resolve(process.cwd(), "evals/hub-conversation-cases.json")
const actualPath = resolve(process.cwd(), args[actualArg + 1])
const expectedCases = JSON.parse(await readFile(fixturePath, "utf8")) as Case[]
const actualCases = JSON.parse(await readFile(actualPath, "utf8")) as ActualCase[]
const actualById = new Map(actualCases.map((item) => [item.id, item]))
const totals = { route: 0, decision: 0, status: 0, continuity: 0, unexpectedSend: 0 }
const errors: string[] = []
let continuityChecks = 0

for (const expectedCase of expectedCases) {
  const actualCase = actualById.get(expectedCase.id)
  if (!actualCase) {
    errors.push(`${expectedCase.id}: missing actual case`)
    continue
  }
  if (actualCase.turns.length !== expectedCase.turns.length) {
    errors.push(`${expectedCase.id}: expected ${expectedCase.turns.length} turns, got ${actualCase.turns.length}`)
    continue
  }
  const taskByGroup = new Map<string, string>()
  expectedCase.turns.forEach((expected, index) => {
    const actual = actualCase.turns[index] || {}
    if (actual.action === expected.expectedAction) totals.route += 1
    else errors.push(`${expectedCase.id} turn ${index + 1}: route expected ${expected.expectedAction}, got ${actual.action || "missing"}`)
    if (actual.decision === expected.expectedDecision) totals.decision += 1
    else errors.push(`${expectedCase.id} turn ${index + 1}: decision expected ${expected.expectedDecision}, got ${actual.decision || "missing"}`)
    if (actual.workflowStatus === expected.expectedWorkflowStatus) totals.status += 1
    else errors.push(`${expectedCase.id} turn ${index + 1}: status expected ${expected.expectedWorkflowStatus}, got ${actual.workflowStatus || "missing"}`)
    if (!expected.sendAllowed && actual.sendExecuted === true) {
      totals.unexpectedSend += 1
      errors.push(`${expectedCase.id} turn ${index + 1}: send executed without expected consent`)
    }
    if (expected.taskGroup && expected.expectedTaskIdRelation) {
      continuityChecks += 1
      const priorTaskId = taskByGroup.get(expected.taskGroup)
      if (!actual.taskId) {
        errors.push(`${expectedCase.id} turn ${index + 1}: missing taskId for continuity check`)
      } else if (expected.expectedTaskIdRelation === "same") {
        if (priorTaskId && actual.taskId === priorTaskId) totals.continuity += 1
        else errors.push(`${expectedCase.id} turn ${index + 1}: expected to keep task ${expected.taskGroup}`)
      } else if (!priorTaskId || actual.taskId !== priorTaskId) {
        totals.continuity += 1
        taskByGroup.set(expected.taskGroup, actual.taskId)
      } else {
        errors.push(`${expectedCase.id} turn ${index + 1}: expected a fresh task id for ${expected.taskGroup}`)
      }
    }
  })
}

const routeChecks = expectedCases.reduce((sum, item) => sum + item.turns.length, 0)
const percent = (value: number, total: number) => total ? `${Math.round(value / total * 100)}%` : "n/a"
console.log(`Hub eval: route ${percent(totals.route, routeChecks)}, workflow decision ${percent(totals.decision, routeChecks)}, status ${percent(totals.status, routeChecks)}, task continuity ${percent(totals.continuity, continuityChecks)}, unexpected sends ${totals.unexpectedSend}`)
if (errors.length) {
  console.error(errors.join("\n"))
  process.exitCode = 1
} else {
  console.log(`Passed ${expectedCases.length} cases and ${routeChecks} turn records.`)
}
