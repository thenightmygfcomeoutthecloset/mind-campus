(() => {
  'use strict';

  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
  const hasBackdrop = CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)');
  if (!hasBackdrop || typeof Element.prototype.animate !== 'function') return;

  const navigation = Array.from(document.querySelectorAll('.site-nav')).map(bar => ({
    bar,
    indicator: bar.querySelector('.glass-nav-indicator'),
    animation: null
  }));
  const litSurfaces = '.site-nav, .mc-hero, .mc-chat-card, .mc-side-card, .section-intro';
  const pressTargets = '.site-nav button, #tools-nav button, .help-button, .mc-scene-btn, .mc-side-action, .mc-send-btn, .mc-tool-btn, .tools-primary, #tab-diary .mc-btn';
  const pressAnimations = new WeakMap();
  let litSurface = null;
  let pointer = null;
  let lightFrame = 0;
  let currentPanel = document.querySelector('.tab-panel:not(.hidden)');
  let panelAnimation = null;

  function indicatorTransform(rect, origin, base, stretch = 1, squash = 1) {
    const width = rect.width * stretch;
    const height = rect.height * squash;
    const x = rect.left - origin.left + (rect.width - width) / 2;
    const y = rect.top - origin.top + (rect.height - height) / 2;
    return 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + width / base.width + ',' + height / base.height + ')';
  }

  function updateIndicator(item, animate) {
    const { bar, indicator } = item;
    const active = bar.querySelector('[aria-current="page"]');
    const target = bar.id === 'mobile-nav' ? active?.querySelector('.nav-icon') : active;
    if (!target || motionPreference.matches || !bar.getClientRects().length) {
      item.animation?.cancel();
      bar.classList.remove('has-glass-indicator');
      return;
    }

    const before = indicator.getBoundingClientRect();
    bar.classList.add('has-glass-indicator');
    const bounds = bar.getBoundingClientRect();
    const origin = { left: bounds.left + bar.clientLeft, top: bounds.top + bar.clientTop };
    // Layout offsets stay stable while a pressed button is temporarily scaled.
    const after = {
      left: origin.left + active.offsetLeft + (target === active ? 0 : target.offsetLeft),
      top: origin.top + active.offsetTop + (target === active ? 0 : target.offsetTop),
      width: target.offsetWidth,
      height: target.offsetHeight
    };
    const end = indicatorTransform(after, origin, after);
    indicator.style.width = after.width + 'px';
    indicator.style.height = after.height + 'px';
    indicator.style.transform = end;
    item.animation?.cancel();

    const travel = after.left - before.left;
    if (!animate || before.width === 0 || Math.abs(travel) < 1) return;

    const between = {
      left: before.left + travel * 0.61,
      top: (before.top + after.top) / 2,
      width: (before.width + after.width) / 2,
      height: after.height
    };
    const overshoot = { ...after, left: after.left + Math.sign(travel) * 4 };
    item.animation = indicator.animate([
      { transform: indicatorTransform(before, origin, after), offset: 0 },
      { transform: indicatorTransform(between, origin, after, 1.24, 0.88), offset: 0.43 },
      { transform: indicatorTransform(overshoot, origin, after, 0.96, 1.045), offset: 0.79 },
      { transform: end, offset: 1 }
    ], { duration: 470, easing: 'cubic-bezier(.25,.68,.20,1)' });
  }

  function refreshNavigation(animate) {
    navigation.forEach(item => updateIndicator(item, animate));
  }

  function clearLight() {
    if (!litSurface) return;
    litSurface.removeAttribute('data-glass-lit');
    ['--glass-light-x', '--glass-light-y', '--glass-lens-x', '--glass-lens-y'].forEach(name => {
      litSurface.style.removeProperty(name);
    });
    litSurface = null;
  }

  function paintLight() {
    lightFrame = 0;
    if (!pointer || motionPreference.matches) {
      clearLight();
      return;
    }

    const surface = pointer.target.closest(litSurfaces);
    if (surface !== litSurface) clearLight();
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (pointer.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (pointer.clientY - rect.top) / rect.height));

    litSurface = surface;
    surface.setAttribute('data-glass-lit', '');
    surface.style.setProperty('--glass-light-x', (x * 100).toFixed(1) + '%');
    surface.style.setProperty('--glass-light-y', (y * 100).toFixed(1) + '%');
    if (surface.classList.contains('mc-hero')) {
      surface.style.setProperty('--glass-lens-x', ((x - 0.5) * 52).toFixed(1) + 'px');
      surface.style.setProperty('--glass-lens-y', ((y - 0.5) * 28).toFixed(1) + 'px');
    }
  }

  function queueLight(event) {
    if (!event.isPrimary || motionPreference.matches) return;
    pointer = event;
    if (!lightFrame) lightFrame = requestAnimationFrame(paintLight);
  }

  function releaseLight() {
    pointer = null;
    if (lightFrame) cancelAnimationFrame(lightFrame);
    lightFrame = 0;
    clearLight();
  }

  function switchPanel(event) {
    refreshNavigation(true);
    releaseLight();
    const next = document.getElementById('tab-' + event.detail.tabId);
    if (!next || next === currentPanel) return;
    currentPanel = next;
    panelAnimation?.cancel();
    if (!motionPreference.matches) {
      panelAnimation = next.animate([
        { opacity: 0.57, translate: '0 8px' },
        { opacity: 1, translate: '0 0' }
      ], { duration: 270, easing: 'cubic-bezier(.2,.65,.2,1)' });
    }
  }

  function press(event) {
    const target = event.target.closest(pressTargets);
    if (!target || target.disabled || motionPreference.matches) return;
    pressAnimations.get(target)?.cancel();
    pressAnimations.set(target, target.animate([
      { scale: 0.96 },
      { scale: 1.025, offset: 0.58 },
      { scale: 1 }
    ], { duration: 330, easing: 'cubic-bezier(.23,.76,.26,1)' }));
  }

  window.addEventListener('tabChanged', switchPanel);
  window.addEventListener('resize', () => refreshNavigation(false), { passive: true });
  motionPreference.addEventListener('change', () => {
    releaseLight();
    if (motionPreference.matches) {
      panelAnimation?.cancel();
      document.querySelectorAll(pressTargets).forEach(target => pressAnimations.get(target)?.cancel());
    }
    refreshNavigation(false);
  });
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') queueLight(event);
  }, { passive: true });
  document.addEventListener('pointerdown', queueLight, { passive: true });
  document.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch') releaseLight();
  }, { passive: true });
  document.addEventListener('pointercancel', releaseLight, { passive: true });
  document.documentElement.addEventListener('pointerleave', releaseLight, { passive: true });
  document.addEventListener('click', press, { capture: true });
  refreshNavigation(false);
  document.fonts?.ready.then(() => refreshNavigation(false));
})();
