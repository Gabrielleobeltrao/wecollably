import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'

type GlobalContextType = {
  userName: string
  setUserName: (name: string) => void
}

const GlobalContext = createContext<GlobalContextType | undefined>(undefined)

export function GlobalProvider({ children }: { children: ReactNode }) {
  const [userName, setUserName] = useState("")

  return (
    <GlobalContext.Provider 
        value={{ 
            userName, 
            setUserName
        }}
    >
      {children}
    </GlobalContext.Provider>
  )
}

export function useGlobalContext() {
  const context = useContext(GlobalContext)
  if (!context) throw new Error("useGlobalContext precisa estar dentro do GlobalProvider")
  return context
}