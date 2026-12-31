import assert from "node:assert/strict"
import { test } from "node:test"
import {
  aiTeamChatScopeAllowsAccountFields,
  aiTeamChatScopeAllowsAccountOperation,
  aiTeamChatScopeAllowsAction,
  aiTeamChatScopeAllowsInboxSend,
  aiTeamChatScopeAllowsPendingAction,
  aiTeamChatScopeAllowsTemplateOperation,
} from "../src/services/aiTeamChatScopes.js"

test("Draft can use only initial-template capabilities and initial create/update confirmations", () => {
  const scope = "specialist:pitch-writer"
  assert.equal(aiTeamChatScopeAllowsAction(scope, "template_request"), true)
  for (const operation of ["list", "quota", "read", "create", "update"]) {
    assert.equal(aiTeamChatScopeAllowsTemplateOperation(scope, operation, "initial"), true, operation)
  }
  for (const operation of ["delete", "signature", "send", "inbox"]) {
    assert.equal(aiTeamChatScopeAllowsTemplateOperation(scope, operation, "initial"), false, operation)
  }
  assert.equal(aiTeamChatScopeAllowsTemplateOperation(scope, "create", "followup"), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction(scope, { type: "template_change", templateOperation: "create", templateType: "initial" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction(scope, { type: "template_change", templateOperation: "update", templateType: "initial" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction(scope, { type: "template_change", templateOperation: "delete", templateType: "initial" }), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction(scope, { type: "template_change", templateOperation: "update", templateType: "signature" }), false)
})

test("Quill retains the shared general-template capability scope", () => {
  const scope = "specialist:template-content-writer"
  assert.equal(aiTeamChatScopeAllowsAction(scope, "template_request"), true)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation(scope, "delete", "initial"), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction(scope, { type: "template_change", templateOperation: "delete", templateType: "initial" }), true)
})

test("direct Collab scopes preserve narrow account and confirmation boundaries", () => {
  assert.equal(aiTeamChatScopeAllowsInboxSend("specialist:follow-up-writer"), false)
  assert.equal(aiTeamChatScopeAllowsInboxSend("specialist:reply-draft-assistant"), false)
  assert.equal(aiTeamChatScopeAllowsInboxSend("follow-up-operations-manager"), true)
  assert.equal(aiTeamChatScopeAllowsAccountOperation("specialist:profile-bio-writer", "read_profile"), true)
  assert.equal(aiTeamChatScopeAllowsAccountOperation("specialist:profile-bio-writer", "update_profile"), true)
  assert.equal(aiTeamChatScopeAllowsAccountFields("specialist:profile-bio-writer", "read_profile", ["bio", "niche"]), true)
  assert.equal(aiTeamChatScopeAllowsAccountFields("specialist:profile-bio-writer", "update_profile", ["bio"]), true)
  assert.equal(aiTeamChatScopeAllowsAccountFields("specialist:profile-bio-writer", "update_profile", ["niche"]), false)
  assert.equal(aiTeamChatScopeAllowsAccountOperation("specialist:affiliate-specialist", "read_profile"), true)
  assert.equal(aiTeamChatScopeAllowsAccountFields("specialist:affiliate-specialist", "read_profile", ["niche"]), true)
  assert.equal(aiTeamChatScopeAllowsAccountFields("specialist:affiliate-specialist", "read_profile", ["birthday"]), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:affiliate-specialist", { type: "affiliate_support_change" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:affiliate-specialist", { type: "username_change" }), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:radar-specialist", { type: "affiliate_support_change" }), false)
})

test("template scopes preserve initial, follow-up, general, and signature domains through confirmation", () => {
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("creator-writing-manager", "create", "initial"), true)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("creator-writing-manager", "create", "followup"), false)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("specialist:follow-up-writer", "update", "opened_noreply"), true)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("specialist:follow-up-writer", "delete", "followup"), false)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("specialist:template-content-writer", "delete", "opened_noreply"), true)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("specialist:template-content-writer", "update", "signature"), false)
  assert.equal(aiTeamChatScopeAllowsTemplateOperation("specialist:email-signature-designer", "delete", "signature"), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:email-signature-designer", { type: "template_change", templateOperation: "delete", templateType: "signature" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:email-signature-designer", { type: "template_change", templateOperation: "update", templateType: "initial" }), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("specialist:follow-up-writer", { type: "template_change", templateOperation: "update", templateType: "followup" }), true)
})
