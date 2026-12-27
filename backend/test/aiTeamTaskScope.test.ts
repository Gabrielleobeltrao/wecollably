import assert from "node:assert/strict"
import test from "node:test"
import { scopeAiTeamConversationToTask } from "../src/services/aiTeamTaskScope.js"

test("a new handler task cannot read old pending actions and saves without deleting them", async () => {
  const oldAction = { actionId: "old-task-action", workflowTaskId: "task-old", status: "pending" }
  const conversation: any = {
    pendingActions: [oldAction],
    saves: 0,
    async save() { this.saves += 1 },
  }
  const scoped: any = scopeAiTeamConversationToTask(conversation, "task-new")

  assert.deepEqual(scoped.pendingActions, [])
  scoped.pendingActions.push({ actionId: "new-task-action", workflowTaskId: "task-new", status: "pending" })
  await scoped.save()

  assert.equal(conversation.saves, 1)
  assert.deepEqual(conversation.pendingActions.map((action: any) => action.actionId), ["old-task-action", "new-task-action"])
})

test("a scoped handler can update its own action while preserving paused task actions", async () => {
  const pausedAction = { actionId: "paused-action", workflowTaskId: "task-paused", status: "pending" }
  const activeAction = { actionId: "active-action", workflowTaskId: "task-active", status: "pending" }
  const conversation: any = {
    pendingActions: [pausedAction, activeAction],
    async save() {},
  }
  const scoped: any = scopeAiTeamConversationToTask(conversation, "task-active")
  assert.deepEqual(scoped.pendingActions.map((action: any) => action.actionId), ["active-action"])

  scoped.pendingActions[0].status = "confirmed"
  await scoped.save()

  assert.equal(conversation.pendingActions.find((action: any) => action.actionId === "active-action").status, "confirmed")
  assert.equal(conversation.pendingActions.find((action: any) => action.actionId === "paused-action").status, "pending")
})
