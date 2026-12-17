var stored = null;
try {
  stored = localStorage.getItem('clinicbook:theme');
} catch {}
var systemDark = !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
var dark = stored === 'dark' || (stored !== 'light' && systemDark);
document.documentElement.classList.add(dark ? 'dark' : 'light');
