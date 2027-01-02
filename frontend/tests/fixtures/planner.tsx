import React from "react"
import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router-dom"
import CreatorPlanner from "../../src/pages/CreatorPlanner"

createRoot(document.getElementById("root")!).render(<MemoryRouter><CreatorPlanner /></MemoryRouter>)
