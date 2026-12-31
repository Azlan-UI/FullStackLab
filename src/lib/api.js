// fetch wrapper: JSON in and out, throws an Error with the server's message.
export async function api(path, { body, ...options } = {}) {
  let res
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new Error('Could not reach the server. Check your connection.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || (data === null && res.status !== 204)) {
    const error = new Error(data?.error ?? `Request failed (${res.status})`)
    error.status = res.status
    error.details = data?.details
    throw error
  }
  return data
}
