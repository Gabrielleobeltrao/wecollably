import { expect, test, type Page } from "@playwright/test"

async function installPlannerApi(page:Page) {
 const rows:Array<Record<string,unknown>>=[]
 await page.route("http://127.0.0.1:8181/**",async route=>{
  const url=new URL(route.request().url()),method=route.request().method()
  if(url.pathname==="/creator/planner/items"&&method==="GET")return route.fulfill({json:{items:rows,total:rows.length}})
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
 await page.getByRole("button",{name:"New item"}).click();await page.getByLabel("Title *").fill("Creator planning task");await page.getByRole("button",{name:"Save item"}).click()
 await page.getByRole("button",{name:"Tasks"}).click();await expect(page.getByText("Creator planning task")).toBeVisible()
 await page.getByText("Creator planning task").click();await page.getByLabel("Title *").fill("Edited planning task");await page.getByRole("button",{name:"Save item"}).click()
 await expect(page.getByText("Edited planning task")).toBeVisible();await page.reload();await page.getByRole("button",{name:"Tasks"}).click();await expect(page.getByText("Edited planning task")).toBeVisible()
 await page.getByRole("button",{name:"Complete or reopen"}).click();await expect(page.getByText("No date · Done")).toBeVisible()
 expect(errors).toEqual([])
})

test("Planner remains usable in the mobile viewport",async({page})=>{
 await page.setViewportSize({width:390,height:844});await expect(page.getByRole("heading",{name:"Planner"})).toBeVisible();await expect(page.getByRole("button",{name:"New item"})).toBeVisible();await page.getByRole("button",{name:"Calendar"}).click();await expect(page.getByRole("button",{name:"Today"})).toBeVisible();await page.getByRole("button",{name:"Week",exact:true}).click();await page.getByRole("button",{name:"Month",exact:true}).click()
})
