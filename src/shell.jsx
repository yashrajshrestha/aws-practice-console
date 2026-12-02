// Shared app-shell helpers with no imports from pages or services, so modules can use them
// without import cycles: navigation, flash messages, and the "Exam notes" help panel.
import { createContext, useContext, useEffect } from 'react'

export const go = (path) => {
  window.location.hash = path
}

export const NotifyContext = createContext(() => {})
export const useNotify = () => useContext(NotifyContext)

export const HelpContext = createContext(() => {})
export const useHelp = (title, body) => {
  const setHelp = useContext(HelpContext)
  useEffect(() => {
    if (!title) return undefined
    setHelp({ title, body })
    return () => setHelp(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title])
}

// "Recently visited" on Console Home (kept in this browser only).
const RECENT_KEY = 'practice-console-recent'
export function recentPages() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) || []
  } catch {
    return []
  }
}
export function rememberPage(path, title) {
  if (!title) return
  try {
    const list = [{ path, title }, ...recentPages().filter((r) => r.path !== path)].slice(0, 6)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {}
}
