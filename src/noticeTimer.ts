// The same clock controls the visible countdown and the availability of the action.
export function trackNotice(el: HTMLElement, timer: Animation, expire: () => void) {
  timer.onfinish = expire;
  function sync() {
    const paused =
      document.hidden ||
      !document.hasFocus() ||
      el.matches(':hover, :focus-within') ||
      document.querySelector('dialog[open], #root[inert]');
    if (paused) timer.pause();
    else if (timer.playState === 'paused') timer.play();
  }
  const watch = new MutationObserver((changes) => {
    if (
      changes.some(
        (change) =>
          change.type === 'attributes' ||
          [...change.addedNodes, ...change.removedNodes].some(
            (node) => node instanceof Element && (node.matches('dialog') || node.querySelector('dialog'))
          )
      )
    )
      sync();
  });
  watch.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'inert'],
    childList: true,
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('blur', sync);
  window.addEventListener('focus', sync);
  const events = ['pointerenter', 'pointerleave', 'focusin', 'focusout'];
  events.forEach((name) => el.addEventListener(name, sync));
  sync();
  return () => {
    timer.onfinish = null;
    timer.cancel();
    watch.disconnect();
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('blur', sync);
    window.removeEventListener('focus', sync);
    events.forEach((name) => el.removeEventListener(name, sync));
  };
}
