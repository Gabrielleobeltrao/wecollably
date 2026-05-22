import mongoose from "mongoose"

const connectDB = async (): Promise<void> => {
  const uri = process.env.MONGO_URI
  if (!uri) {
    console.error("Variável MONGO_URI não encontrada!")
    process.exit(1)
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000, // evita travar o boot se Atlas estiver offline
    })
    console.log(`MongoDB conectado com sucesso! (db: ${mongoose.connection.name})`)
  } catch (err) {
    console.error("Erro ao conectar no MongoDB:", err)
    process.exit(1)
  }
}

export default connectDB