import assert from "node:assert/strict"
import test from "node:test"
import { safePrimaryShippingAddress } from "../src/services/creatorShippingAddress.js"

test("shipping address uses only a primary or sole complete saved address", () => {
  assert.equal(safePrimaryShippingAddress({ addresses: [
    { street: "Other", city: "Other City", zipCode: "00000", country: "US" },
    { street: "Main", number: "12", city: "Boston", state: "MA", zipCode: "02108", country: "US", isPrimary: true },
  ] }), "Main, 12\nBoston, MA, 02108\nUS")
  assert.equal(safePrimaryShippingAddress({ addresses: [{ street: "Main", city: "Boston", zipCode: "02108", country: "US" }] }), "Main\nBoston, 02108\nUS")
  assert.equal(safePrimaryShippingAddress({ addresses: [{ street: "Main", city: "Boston", zipCode: "02108", country: "US" }, { street: "Other", city: "Other", zipCode: "1", country: "US" }] }), null)
})

test("shipping address rejects incomplete legacy and current addresses", () => {
  assert.equal(safePrimaryShippingAddress({ addresses: [{ street: "Main", city: "Boston", country: "US" }] }), null)
  assert.equal(safePrimaryShippingAddress({ address: { street: "Main", zipCode: "02108" }, city: "Boston", country: "US" }), "Main\nBoston, 02108\nUS")
  assert.equal(safePrimaryShippingAddress({ address: { street: "Main", zipCode: "02108" } }), null)
})
