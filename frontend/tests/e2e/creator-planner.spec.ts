import { expect, test, type Page } from "@playwright/test"

async function installPlannerApi(page:Page,seedCount=0) {
 const rows:Array<Record<string,unknown>>=Array.from({length:seedCount},(_,i)=>({_id:`seed-${i+1}`,type:"task",title:`Planner task ${String(i+1).padStart(3,"0")}`,status:"To do",dueDate:null}))
 await page.route("http://127.0.0.1:8181/**",async route=>{
  const url=new URL(route.request().url()),method=route.request().method()
  if(url.pathname==="/creator/planner/items"&&method==="GET"){const pageNo=Number(url.searchParams.get("page")||1),limit=Number(url.searchParams.get("limit")||100);return route.fulfill({json:{items:rows.slice((pageNo-1)*limit,pageNo*limit),total:rows.length,page:pageNo,limit}})}
  if(url.pathname==="/creator/planner/summary")return route.fulfill({json:{dueSoon:0,activeCollaborations:0,awaitingPr:0,pendingPayments:{}}})
  if(url.pathname==="/creator/planner/items"&&method==="POST"){const body=route.request().postDataJSON() as Record<string,unknown>;const item={...body,_id:`planner-${rows.length+1}`,createdAt:new Date().toISOString()};rows.push(item);return route.fulfill({status:201,json:{item}})}
  const id=url.pathname.split("/").pop()||""
  const index=rows.findIndex(x=>String(x._id)===id)
  if(method==="PATCH"&&index>=0){rows[index]={...rows[index],...(route.request().postDataJSON() as Record<string,unknown>)};return route.fulfill({json:{item:rows[index]}})}
  if(method==="DELETE"&&index>=0){rows.splice(index,1);return route.fulfill({json:{ok:true}})}
  return route.fulfill({json:{}})
 })
}

test.beforeEach(async({page})=>{await installPlannerApi(page);await page.goto("/tests/fixtures/planner.html")})

test("create, edit, persist after reload, switch calendar and list, and complete a task",async({page})=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())})
 const patches:Record<string,unknown>[]=[];page.on("request",request=>{if(request.method()==="PATCH"&&request.url().includes("/creator/planner/items/"))patches.push(request.postDataJSON() as Record<string,unknown>)})
 await page.getByRole("button",{name:"New item"}).click();await page.getByLabel("Title *").fill("Creator planning task");await page.getByRole("button",{name:"Save item"}).click()
 await page.getByRole("button",{name:"Tasks"}).click();await expect(page.getByText("Creator planning task")).toBeVisible()
 await page.getByText("Creator planning task").click();await page.getByLabel("Title *").fill("Edited planning task");await page.getByRole("button",{name:"Save item"}).click()
 expect(patches[0]).toBeDefined();expect(patches[0]).not.toHaveProperty("_id");expect(patches[0]).not.toHaveProperty("userId");expect(patches[0]).not.toHaveProperty("createdAt");expect(patches[0]).not.toHaveProperty("updatedAt")
 await expect(page.getByText("Edited planning task")).toBeVisible();await page.reload();await page.getByRole("button",{name:"Tasks"}).click();await expect(page.getByText("Edited planning task")).toBeVisible()
 await page.getByRole("button",{name:"Complete or reopen"}).click();await expect(page.getByText("No date · Done")).toBeVisible()
 expect(errors).toEqual([])
})

test("loads Planner records beyond the first 100 and converts displayed currency to minor units on save",async({page})=>{
 await installPlannerApi(page,105);await page.goto("/tests/fixtures/planner.html");await page.getByRole("button",{name:"Tasks"}).click();await expect(page.getByText("Planner task 105")).toBeVisible()
 let savedBody:Record<string,unknown>|undefined;page.on("request",request=>{if(request.method()==="POST"&&request.url().endsWith("/creator/planner/items"))savedBody=request.postDataJSON() as Record<string,unknown>})
 await page.getByRole("button",{name:"New item"}).click();await page.locator("form select").first().selectOption("payment");await page.getByLabel("Title *").fill("Payment conversion check");await page.getByLabel("Amount",{exact:true}).fill("123.45");await page.getByRole("button",{name:"Save item"}).click()
 expect(savedBody?.amountMinor).toBe(12345);expect(savedBody).not.toHaveProperty("amount")
})

test("Planner remains usable in the mobile viewport",async({page})=>{
 await page.setViewportSize({width:390,height:844});await expect(page.getByRole("heading",{name:"Planner"})).toBeVisible();await expect(page.getByRole("button",{name:"New item"})).toBeVisible();await page.getByRole("button",{name:"Calendar"}).click();await expect(page.getByRole("button",{name:"Today"})).toBeVisible();await page.getByRole("button",{name:"Week",exact:true}).click();await page.getByRole("button",{name:"Month",exact:true}).click()
})

test.describe("Creator Planner local event time",()=>{
 test.use({timezoneId:"America/Los_Angeles"})
 test("serializes local event input as UTC and records its IANA timezone",async({page})=>{
  let eventBody:Record<string,unknown>|undefined
  page.on("request",request=>{if(request.method()==="POST"&&request.url().endsWith("/creator/planner/items"))eventBody=request.postDataJSON() as Record<string,unknown>})
  await page.getByRole("button",{name:"New item"}).click();await page.locator("form select").first().selectOption("event");await page.getByLabel("Title *").fill("Local time event");await page.getByLabel("Start").fill("2027-03-04T09:30");await page.getByLabel("End").fill("2027-03-04T10:00");await page.getByRole("button",{name:"Save item"}).click()
  expect(eventBody?.startAt).toBe("2027-03-04T17:30:00.000Z");expect(eventBody?.endAt).toBe("2027-03-04T18:00:00.000Z");expect(eventBody?.timezone).toBe("America/Los_Angeles");expect(eventBody?.eventKind).toBe("professional")
 })
})
