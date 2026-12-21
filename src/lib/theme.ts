import { create } from 'zustand'

export type Theme = 'light' | 'dark'

const saved = (): Theme => {
  try {
    return localStorage.getItem('vm-theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}
const apply = (theme: Theme) => (document.documentElement.dataset.theme = theme)

/** Aparência do app. Vale antes do primeiro desenho, por isso é aplicada ao importar. */
export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: saved(),
  toggle: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark'
    apply(theme)
    try {
      localStorage.setItem('vm-theme', theme)
    } catch {
      /* sem armazenamento, vale só até fechar */
    }
    set({ theme })
  },
}))
apply(useTheme.getState().theme)
