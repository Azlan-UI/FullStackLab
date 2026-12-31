import './env.js'
import express from 'express'
import healthRoutes from './routes/health.js'
import { errorHandler, notFound } from './middleware/errors.js'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '100kb' }))

app.use('/api/health', healthRoutes)

app.use(notFound)
app.use(errorHandler)

export default app
