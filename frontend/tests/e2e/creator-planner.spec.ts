import { expect, test, type Page } from "@playwright/test"

async function installPlannerApi(page:Page,seedCount=0,referenceDelayMs=0,seedRows:Array<Record<string,unknown>>=[]) {
 const rows:Array<Record<string,unknown>>=[...seedRows,...Array.from({length:seedCount},(_,i)=>({_id:`seed-${i+1}`,type:"task",title:`Planner task ${String(i+1).padStart(3,"0")}`,status:"To do",dueDate:null}))]
 await page.route("http://127.0.0.1:8181/**",async route=>{
  const url=new URL(route.request().url()),method=route.request().method()
  if(url.pathname==="/creator/planner/items"&&method==="GET"){const pageNo=Number(url.searchParams.get("page")||1),limit=Number(url.searchParams.get("limit")||100);return route.fulfill({json:{items:rows.slice((pageNo-1)*limit,pageNo*limit),total:rows.length,page:pageNo,limit}})}
  if(url.pathname==="/creator/planner/summary")return route.fulfill({json:{dueSoon:0,activeCollaborations:0,awaitingPr:0,pendingPayments:{}}})
  if(url.pathname==="/brands"){if(referenceDelayMs)await new Promise(resolve=>setTimeout(resolve,referenceDelayMs));return route.fulfill({json:{data:[]}})}
  if(url.pathname==="/inbox/conversations"){if(referenceDelayMs)await new Promise(resolve=>setTimeout(resolve,referenceDelayMs));return route.fulfill({json:{items:[]}})}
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
 await page.getByRole("button",{name:"New item"}).click();await page.getByRole("dialog",{name:"What would you like to add?"}).getByRole("button",{name:/Task/}).click();await page.getByLabel("Title *").fill("Creator planning task");await page.getByRole("button",{name:"Save item"}).click()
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
 await page.getByRole("button",{name:"Payments"}).click();await page.getByRole("button",{name:"New item"}).click();await page.getByLabel("Title *").fill("Payment conversion check");await page.getByLabel("Amount",{exact:true}).fill("123.45");await page.getByRole("button",{name:"Save item"}).click()
 expect(savedBody?.amountMinor).toBe(12345);expect(savedBody).not.toHaveProperty("amount")
})

test("Planner remains usable in the mobile viewport",async({page})=>{
 await page.setViewportSize({width:390,height:844});await expect(page.getByRole("heading",{name:"Planner"})).toBeVisible();await expect(page.getByRole("button",{name:"New item"})).toBeVisible();await page.getByRole("button",{name:"Calendar"}).click();await expect(page.getByRole("button",{name:"Today"})).toBeVisible();await page.getByRole("button",{name:"Week",exact:true}).click();await page.getByRole("button",{name:"Month",exact:true}).click()
})

test("New item opens a visual type chooser and reference loading does not resize the form",async({page})=>{
 await installPlannerApi(page,0,350);await page.goto("/tests/fixtures/planner.html")
 const brandResponse=page.waitForResponse(response=>new URL(response.url()).pathname==="/brands")
 const conversationsResponse=page.waitForResponse(response=>new URL(response.url()).pathname==="/inbox/conversations")
 await page.getByRole("button",{name:"New item"}).click();const chooser=page.getByRole("dialog",{name:"What would you like to add?"});await expect(chooser).toBeVisible()
 for(const label of ["Task","Collaboration","PR & Shipment","Content","Payment","Event"])await expect(chooser.getByRole("button",{name:new RegExp(label)})).toBeVisible()
 await chooser.getByRole("button",{name:/Content/}).click();await expect(page.getByLabel("Platform")).toBeVisible();await expect(page.getByLabel("Published link")).toBeVisible()
 const form=page.locator("form"),before=await form.boundingBox();expect(before).not.toBeNull();await Promise.all([brandResponse,conversationsResponse]);const after=await form.boundingBox();expect(after).not.toBeNull();expect(Math.abs(after!.height-before!.height)).toBeLessThanOrEqual(2)
})

test("New item opens the selected Planner tab's form directly",async({page})=>{
 await page.getByRole("button",{name:"Tasks"}).click();await page.getByRole("button",{name:"New item"}).click()
 await expect(page.getByLabel("Priority")).toBeVisible();await expect(page.getByRole("button",{name:"Checklist"})).toBeVisible();await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("Creator Home indicators link to Planner filters and reflow on mobile",async({page})=>{
 await page.goto("/tests/fixtures/planner-home-summary.html")
 const summary=page.getByTestId("planner-home-summary")
 const links=[
  ["Due soon","/planner?focus=due-soon"],["Active collabs","/planner?focus=active-collabs"],["Awaiting PR","/planner?focus=awaiting-pr"],["Pending payments","/planner?focus=pending-payments"],
 ] as const
 for(const [label,href] of links)await expect(summary.getByRole("link",{name:new RegExp(label)})).toHaveAttribute("href",href)
 await expect(summary.getByText("USD 125.00 · EUR 30.00")).toBeVisible()
 await page.setViewportSize({width:1280,height:900});const desktopBoxes=await Promise.all([0,1,2,3].map(index=>summary.getByRole("link").nth(index).boundingBox()))
 expect(new Set(desktopBoxes.map(box=>Math.round(box!.x))).size).toBe(4)
 await page.setViewportSize({width:390,height:844});const mobileBoxes=await Promise.all([0,1,2,3].map(index=>summary.getByRole("link").nth(index).boundingBox()))
 expect(Math.round(mobileBoxes[0]!.x)).toBe(Math.round(mobileBoxes[2]!.x));expect(mobileBoxes[2]!.y).toBeGreaterThan(mobileBoxes[0]!.y)
})

test("Home Planner links apply the matching calendar or item filter",async({page})=>{
 const today=new Date(),day=(offset:number)=>{const value=new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset,12);return [value.getFullYear(),String(value.getMonth()+1).padStart(2,"0"),String(value.getDate()).padStart(2,"0")].join("-")}
 const seedRows=[
  {_id:"due-task",type:"task",title:"Focused due item",status:"To do",dueDate:day(1)},
  {_id:"later-task",type:"task",title:"Outside due window",status:"To do",dueDate:day(12)},
  {_id:"active-collab",type:"collaboration",title:"Focused active collaboration",status:"In progress",dueDate:day(3)},
  {_id:"done-collab",type:"collaboration",title:"Completed collaboration",status:"Completed",dueDate:day(3)},
  {_id:"awaiting-pr",type:"pr",title:"Focused shipment",status:"In transit",dueDate:day(2)},
  {_id:"received-pr",type:"pr",title:"Received shipment",status:"Received",dueDate:day(2)},
  {_id:"pending-payment",type:"payment",title:"Focused payment",status:"Pending",dueDate:day(4),amountMinor:1000,currency:"USD"},
  {_id:"paid-payment",type:"payment",title:"Paid payment",status:"Paid",dueDate:day(4),amountMinor:1000,currency:"USD"},
 ]
 for(const focus of ["due-soon","active-collabs","awaiting-pr","pending-payments"]){
  await installPlannerApi(page,0,0,seedRows);await page.goto("/tests/fixtures/planner.html?focus="+focus)
  const expected=focus==="due-soon"?"Focused due item":focus==="active-collabs"?"Focused active collaboration":focus==="awaiting-pr"?"Focused shipment":"Focused payment"
  await expect(page.getByText(expected)).toBeVisible()
  const excluded=focus==="due-soon"?"Outside due window":focus==="active-collabs"?"Completed collaboration":focus==="awaiting-pr"?"Received shipment":"Paid payment"
  await expect(page.getByText(excluded)).toHaveCount(0)
 }
})

test.describe("Creator Planner local event time",()=>{
 test.use({timezoneId:"America/Los_Angeles"})
 test("serializes local event input as UTC and records its IANA timezone",async({page})=>{
  let eventBody:Record<string,unknown>|undefined
  page.on("request",request=>{if(request.method()==="POST"&&request.url().endsWith("/creator/planner/items"))eventBody=request.postDataJSON() as Record<string,unknown>})
  await page.getByRole("button",{name:"New item"}).click();await page.getByRole("dialog",{name:"What would you like to add?"}).getByRole("button",{name:/Event/}).click();await page.getByLabel("Title *").fill("Local time event");await page.getByLabel("Start").fill("2027-03-04T09:30");await page.getByLabel("End").fill("2027-03-04T10:00");await page.getByRole("button",{name:"Save item"}).click()
  expect(eventBody?.startAt).toBe("2027-03-04T17:30:00.000Z");expect(eventBody?.endAt).toBe("2027-03-04T18:00:00.000Z");expect(eventBody?.timezone).toBe("America/Los_Angeles");expect(eventBody?.eventKind).toBe("professional")
 })
})
