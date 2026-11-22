/**
 * Design system semantic theme tokens & utility classes for Playwright Pulse
 * WCAG AA compliant palette:
 *  - Page background: #0B1220
 *  - Main panels:     #172338
 *  - Nested cards:    #202F46
 *  - Primary text:    #F1F5F9
 *  - Secondary text:  #B4C3D6
 *  - Borders:         #35445B
 *  - Primary accent:  #2DD4BF
 *  - Success:         #34D399
 *  - Warning:         #FBBF24
 *  - Error:           #FB7185
 */

export const THEME_TOKENS = {
  colors: {
    bgApp: 'bg-[#0B1220]',
    bgSurface: 'bg-[#172338]',
    bgElevated: 'bg-[#202F46]',
    border: 'border-[#35445B]',
    borderSubtle: 'border-[#26354B]',
    textPrimary: 'text-[#F1F5F9]',
    textSecondary: 'text-[#B4C3D6]',
    textMuted: 'text-[#8E9FBA]',
    accent: '#2DD4BF',
    success: '#34D399',
    warning: '#FBBF24',
    error: '#FB7185',
  },
  status: {
    pass: {
      badge: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25',
      icon: 'text-emerald-400',
      dot: 'bg-emerald-400',
    },
    warn: {
      badge: 'bg-amber-500/10 text-amber-300 border border-amber-500/25',
      icon: 'text-amber-400',
      dot: 'bg-amber-400',
    },
    error: {
      badge: 'bg-rose-500/10 text-rose-400 border border-rose-500/25',
      icon: 'text-rose-400',
      dot: 'bg-rose-400',
    },
    neutral: {
      badge: 'bg-slate-500/10 text-slate-300 border border-slate-500/25',
      icon: 'text-slate-400',
      dot: 'bg-slate-400',
    },
  },
  buttons: {
    primary:
      'inline-flex items-center justify-center font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] disabled:pointer-events-none disabled:opacity-50 bg-[#2DD4BF] hover:bg-[#20BEAA] active:bg-[#149E8C] text-[#0B1220] shadow-xs rounded-lg px-3.5 py-2 text-sm',
    secondary:
      'inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] disabled:pointer-events-none disabled:opacity-50 bg-[#202F46] hover:bg-[#283B56] active:bg-[#1C293D] text-[#F1F5F9] border border-[#35445B] shadow-xs rounded-lg px-3.5 py-2 text-sm',
    ghost:
      'inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] disabled:pointer-events-none disabled:opacity-50 text-[#B4C3D6] hover:text-[#F1F5F9] hover:bg-[#202F46] rounded-lg px-3 py-2 text-sm',
    danger:
      'inline-flex items-center justify-center font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] disabled:pointer-events-none disabled:opacity-50 bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-white shadow-xs rounded-lg px-3.5 py-2 text-sm',
  },
};
