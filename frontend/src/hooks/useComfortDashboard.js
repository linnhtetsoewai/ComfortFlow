import { useEffect, useState } from 'react'
import { fetchDashboard } from '../api/comfortApi'
import { fallbackDashboard } from '../data/comfortMock'

export function useComfortDashboard() {
  const [state, setState] = useState({
    data: null,
    loading: true,
    error: null,
  })

  useEffect(() => {
    let mounted = true

    fetchDashboard()
      .then((data) => {
        if (!mounted) return
        setState({ data, loading: false, error: null })
      })
      .catch((error) => {
        if (!mounted) return
        setState({ data: fallbackDashboard, loading: false, error })
      })

    return () => {
      mounted = false
    }
  }, [])

  return state
}

