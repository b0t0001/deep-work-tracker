// Prototype navigation: Back/Next, the arrow keys and a click on the slide step through the six; Close returns to the list.
(() => {
  const order = ['01-hours', '07-bigday', '08-streak', '10-output', '12-timer', '13-equivalent']
  const here = order.indexOf(location.pathname.split('/').pop().replace('.html', ''))
  const go = (d) => { const n = here + d; location.href = n < 0 || n >= order.length ? 'index.html' : order[n] + '.html?v=' + Date.now() }
  const steps = document.querySelectorAll('.wrapped__step')
  steps[0]?.removeAttribute('disabled')
  steps[0]?.addEventListener('click', () => go(-1))
  steps[1]?.addEventListener('click', () => go(1))
  document.querySelector('.wrapped__advance')?.addEventListener('click', () => go(1))
  document.querySelector('.wrapped__close')?.addEventListener('click', () => { location.href = 'index.html' })
  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') go(1)
    else if (e.key === 'ArrowLeft') go(-1)
    else if (e.key === 'Escape') location.href = 'index.html'
  })
})()
