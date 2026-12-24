import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { lightTheme, type ThemeTokens } from '@family-ai/design-tokens';

const ThemeContext = createContext<ThemeTokens | null>(null);

export interface ThemeProviderProps {
  theme?: ThemeTokens;
  children: ReactNode;
}

/** Host-only root provider; plugins must not create their own. */
export function ThemeProvider({ theme, children }: ThemeProviderProps) {
  const value = useMemo(() => theme ?? lightTheme, [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeTokens {
  const theme = useContext(ThemeContext);
  if (!theme) {
    throw new Error('useTheme must be used within <ThemeProvider> from @family-ai/shared-ui');
  }
  return theme;
}
