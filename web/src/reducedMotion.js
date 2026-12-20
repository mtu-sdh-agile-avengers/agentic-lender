// Reduced motion, in one place: true when the system asks for less motion (prefers-reduced-motion)
// or when the user turned on "Reduce motion" in Settings, which main.jsx mirrors on
// <html data-reduce-motion="true">. CSS animations and transitions are already switched off for
// that setting (aero.css); this is for motion driven from JavaScript (the 3D scene, the AI audit
// vines, timed reveals).
import {useEffect, useState} from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** Whether motion should be reduced right now. */
export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.(QUERY).matches) || document.documentElement.dataset.reduceMotion === 'true';
}

/** The same as a hook: re-renders when either setting changes. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const update = () => setReduced(prefersReducedMotion());
    update(); // in case it changed between the render and this effect
    const media = window.matchMedia?.(QUERY);
    media?.addEventListener('change', update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-reduce-motion']});
    return () => { media?.removeEventListener('change', update); observer.disconnect(); };
  }, []);
  return reduced;
}
