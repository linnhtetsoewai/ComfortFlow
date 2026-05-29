const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'

async function request(path) {
  const response = await fetch(`${API_BASE}${path}`)
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`)
  }
  return response.json()
}

async function post(path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    let detail = ''
    try {
      const errorPayload = await response.json()
      detail = errorPayload?.detail ? `: ${JSON.stringify(errorPayload.detail)}` : ''
    } catch {
      detail = ''
    }
    throw new Error(`Request failed: ${response.status}${detail}`)
  }
  return response.json()
}

export async function fetchDashboard() {
  return request('/dashboard')
}

export async function fetchAnalysis(name) {
  return request(`/analysis/${name}`)
}

export async function postLiveAnalysis(name, payload) {
  return post(`/analysis/live/${name}`, payload)
}

export async function postNotebookUtciAnalysis(payload) {
  return post('/analysis/live/thermal_comfort_index_notebook', payload)
}
