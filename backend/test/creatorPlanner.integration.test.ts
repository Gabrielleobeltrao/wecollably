import test from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import { MongoMemoryServer } from "mongodb-memory-server"
import { CreatorPlannerItem } from "../src/models/creatorPlannerItem.js"
import { isActiveCreatorPlannerPlan } from "../src/services/creatorPlanEntitlement.js"

let server: MongoMemoryServer
test.before(async () => { server = await MongoMemoryServer.create(); await mongoose.connect(server.getUri(), { dbName: "wecollably_planner_test" }) })
test.after(async () => { await mongoose.disconnect(); await server?.stop() })

test("Creator Planner persists each item kind, scopes reads and deletes by owner, and keeps all-day dates intact", async () => {
  const a = new mongoose.Types.ObjectId(), b = new mongoose.Types.ObjectId()
  const kinds: Array<[string,string,any]> = [["task","To do",{priority:"high",checklist:[{id:"a",title:"Draft",completed:false}]}],["collaboration","In progress",{modality:"paid",checklist:[{id:"d",title:"Video",dueDate:"2027-02-03",completed:false}]}],["pr","In transit",{product:"Sample"}],["content","Idea",{platform:"Instagram",publishedAt:"2027-02-04"}],["payment","Pending",{amountMinor:12500,currency:"USD"}],["event","Planned",{startAt:new Date("2027-02-05T15:00:00Z")}]]
  const created = await CreatorPlannerItem.insertMany(kinds.map(([type,status,fields])=>({userId:a,type,title:`Planner ${type}`,status,dueDate:"2027-02-02",...fields})))
  assert.equal(created.length, 6)
  assert.equal((await CreatorPlannerItem.find({userId:a})).length, 6)
  assert.equal((await CreatorPlannerItem.find({userId:b})).length, 0)
  const allDay = await CreatorPlannerItem.findOne({userId:a,type:"task"}).lean() as any
  assert.equal(allDay.dueDate,"2027-02-02")
  const payment = await CreatorPlannerItem.findOne({userId:a,type:"payment"})
  payment!.status="Paid"; payment!.paidAt="2027-02-06"; await payment!.save()
  assert.equal((await CreatorPlannerItem.findOne({userId:a,type:"payment"}))!.status,"Paid")
  await CreatorPlannerItem.deleteOne({_id:created[0]._id,userId:b})
  assert.equal(await CreatorPlannerItem.countDocuments({_id:created[0]._id}),1)
})

test("Planner entitlement accepts active Pro, Plus, Max and valid grants, rejects Free, expired and non-Creator accounts", () => {
  for (const plan of ["pro","plus","max"]) assert.equal(isActiveCreatorPlannerPlan({role:"Creator",plan,stripe:{status:"active"}}),true)
  assert.equal(isActiveCreatorPlannerPlan({role:"Creator",plan:"free"}),false)
  assert.equal(isActiveCreatorPlannerPlan({role:"Creator",plan:"pro",planExpiresAt:new Date(Date.now()-1000)}),false)
  assert.equal(isActiveCreatorPlannerPlan({role:"Business",plan:"max"}),false)
  assert.equal(isActiveCreatorPlannerPlan({role:"Creator",plan:"pro",stripe:{status:"canceled"}}),false)
  assert.equal(isActiveCreatorPlannerPlan({role:"Creator",plan:"pro",planGrantedAt:new Date(),stripe:{status:"canceled"}}),true)
})
