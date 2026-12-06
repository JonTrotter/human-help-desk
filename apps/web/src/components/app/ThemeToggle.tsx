import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { setTheme, useTheme } from '@/lib/theme'

/**
 * The "Dark theme" toggle (AC-002-30): pressed while dark is in effect, by choice or by the system. The icon shows the
 * state too, so it isn't shown by color alone. `icon` is the top bar's ghost icon button from 1280px; `drawer` is the
 * nav drawer's full-width row with visible text and a 44 px target (AC-002-31). It sends no request.
 */
export function ThemeToggle({ variant, className }: { variant: 'icon' | 'drawer'; className?: string }) {
  const theme = useTheme()
  const dark = theme === 'dark'
  const Icon = dark ? Moon : Sun
  const toggle = () => setTheme(dark ? 'light' : 'dark')

  if (variant === 'icon') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn('text-foreground', className)}
        aria-label="Dark theme"
        aria-pressed={dark}
        onClick={toggle}
      >
        <Icon aria-hidden />
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn('min-h-11 w-full justify-start gap-3 px-3 text-body text-foreground', className)}
      aria-pressed={dark}
      onClick={toggle}
    >
      <Icon aria-hidden className="size-5" />
      Dark theme
    </Button>
  )
}
