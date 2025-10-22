import mongoose from "mongoose"

const connectDB = async (): Promise<void> => {
    try{
        await mongoose.connect(process.env.MONGO_URL!)
        console.log("MongoDB conectado")
    }   catch(err) {
        console.error("Erro ao conectar no Mongo:", err)
        process.exit(1)
    }
}

export default connectDB