// Runs before first paint (a classic, render-blocking script) so the stored
// theme is applied without a flash. Kept in sync with src/shared/lib/theme.ts.
var stored = null;
try {
  stored = localStorage.getItem('clinicbook:theme');
} catch {}
var systemDark = !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
var dark = stored === 'dark' || (stored !== 'light' && systemDark);
document.documentElement.classList.add(dark ? 'dark' : 'light');
