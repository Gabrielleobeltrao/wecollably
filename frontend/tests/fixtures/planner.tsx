import React from "react"
import "../../src/index.css"
import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router-dom"
import CreatorPlanner from "../../src/pages/CreatorPlanner"

createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><CreatorPlanner /></MemoryRouter>)
