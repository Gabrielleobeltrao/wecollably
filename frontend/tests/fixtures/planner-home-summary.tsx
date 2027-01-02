import React from "react"
import "../../src/index.css"
import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router-dom"
import CreatorPlannerHomeSummary from "../../src/components/CreatorPlannerHomeSummary"

createRoot(document.getElementById("root")!).render(<MemoryRouter><CreatorPlannerHomeSummary summary={{ dueSoon: 3, activeCollaborations: 2, awaitingPr: 1, pendingPayments: { USD: 12500, EUR: 3000 } }}/></MemoryRouter>)
