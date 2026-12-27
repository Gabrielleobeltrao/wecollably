/**
 * A handler-facing view of a conversation with pending actions restricted to
 * one workflow task. Saves merge that task's actions back into the underlying
 * Mongoose document, preserving actions owned by paused/other tasks.
 */
export function scopeAiTeamConversationToTask<T extends object>(
  conversation: T,
  taskId: string,
  legacyActionIds: readonly string[] = [],
  options: { allowHistoricalRecovery?: boolean } = {},
): T {
  const normalizedTaskId = String(taskId || "").trim()
  const legacyIds = new Set(legacyActionIds.map(String).filter(Boolean))
  const visible = (action: any) => {
    const owner = String(action?.workflowTaskId || "")
    return owner ? owner === normalizedTaskId : legacyIds.has(String(action?.actionId || ""))
  }
  const targetDocument = conversation as any
  let scopedActions: any[] = (Array.isArray(targetDocument.pendingActions) ? targetDocument.pendingActions : []).filter(visible)
  let managedActionIds = new Set(scopedActions.map((action) => String(action?.actionId || "")).filter(Boolean))
  let saving: Promise<any> | null = null
  let scopedActionsView: any

  const syncScopedActions = () => {
    const current = Array.isArray(targetDocument.pendingActions) ? targetDocument.pendingActions : []
    const currentScopedIds = new Set(scopedActions.map((action) => String(action?.actionId || "")).filter(Boolean))
    for (const id of currentScopedIds) managedActionIds.add(id)
    targetDocument.pendingActions = [
      ...current.filter((action: any) => !managedActionIds.has(String(action?.actionId || ""))),
      ...scopedActions,
    ]
  }

  const makeScopedActionsView = () => new Proxy(scopedActions, {
    set(target, property, value) {
      const result = Reflect.set(target, property, value)
      syncScopedActions()
      return result
    },
    deleteProperty(target, property) {
      const result = Reflect.deleteProperty(target, property)
      syncScopedActions()
      return result
    },
  })
  scopedActionsView = makeScopedActionsView()

  return new Proxy(conversation, {
    get(target, property, receiver) {
      if (property === "__aiTeamTaskScope") {
        return { taskId: normalizedTaskId, allowHistoricalRecovery: options.allowHistoricalRecovery !== false }
      }
      if (property === "pendingActions") return scopedActionsView
      if (property === "save") {
        return async (...args: unknown[]) => {
          // Do not allow parallel saves on the same proxy to race while each
          // one swaps the Mongoose array to merge task-owned changes.
          if (saving) await saving
          syncScopedActions()
          saving = Promise.resolve(Reflect.apply((target as any).save, target, args))
          try {
            return await saving
          } finally {
            saving = null
            managedActionIds = new Set(scopedActions.map((action) => String(action?.actionId || "")).filter(Boolean))
          }
        }
      }
      const value = Reflect.get(target, property, receiver)
      return typeof value === "function" ? (value as Function).bind(target) : value
    },
    set(target, property, value, receiver) {
      if (property === "pendingActions") {
        scopedActions = Array.isArray(value) ? value : []
        scopedActionsView = makeScopedActionsView()
        syncScopedActions()
        return true
      }
      return Reflect.set(target, property, value, receiver)
    },
  })
}
