// Gera um gradiente colorido determinístico pra um nome de brand/sender — usado
// nos círculos de avatar quando NÃO há imagem cadastrada. Mesma string sempre
// devolve o mesmo gradiente, então a brand "Sol de Janeiro" será sempre
// amarela/laranja, "Rhode" sempre rosa, etc.

const GRADIENTS = [
  "from-pink-400 to-rose-500",
  "from-amber-400 to-orange-500",
  "from-violet-400 to-fuchsia-500",
  "from-teal-400 to-emerald-500",
  "from-sky-400 to-blue-500",
  "from-yellow-400 to-amber-500",
  "from-lime-400 to-green-500",
  "from-indigo-400 to-violet-500",
  "from-rose-400 to-pink-500",
  "from-cyan-400 to-sky-500",
] as const

export function gradientFromString(s: string): string {
  let h = 0
  const str = (s || "?").trim()
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0
  }
  return GRADIENTS[Math.abs(h) % GRADIENTS.length]
}

export function initialOf(s: string): string {
  return (s || "?").trim().charAt(0).toUpperCase() || "?"
}
