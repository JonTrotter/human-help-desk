// Applies a stored theme choice before the first paint (AC-002-29). It only reads, sets `data-theme` from a literal,
// and defines no global. Anything else, or storage that throws, leaves <html> to follow the system setting.
;(function () {
  try {
    var choice = localStorage.getItem('hhd.theme')
    if (choice === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
    else if (choice === 'light') document.documentElement.setAttribute('data-theme', 'light')
  } catch (e) {
    // Storage is unavailable (private mode, a blocked origin): follow the system setting.
  }
})()
