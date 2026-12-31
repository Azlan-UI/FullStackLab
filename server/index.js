import app from './app.js'

const port = process.env.PORT || 3001
app.listen(port, (err) => {
  if (err) throw err
  console.log(`API listening on http://localhost:${port}`)
})
