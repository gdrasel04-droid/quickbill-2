import { useEffect } from 'react';

let activeLockCount = 0;
let savedScrollY = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';
let prevBodyPosition = '';
let prevBodyTop = '';
let prevBodyLeft = '';
let prevBodyRight = '';
let prevBodyWidth = '';
let prevBodyOverscroll = '';

export const lockBackgroundScroll = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const html = document.documentElement;
    const body = document.body;

    prevHtmlOverflow = html.style.overflow;
    prevBodyOverflow = body.style.overflow;
    prevBodyPosition = body.style.position;
    prevBodyTop = body.style.top;
    prevBodyLeft = body.style.left;
    prevBodyRight = body.style.right;
    prevBodyWidth = body.style.width;
    prevBodyOverscroll = body.style.overscrollBehaviorY;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overscrollBehaviorY = 'none';
  }
  activeLockCount += 1;
};

export const unlockBackgroundScroll = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount <= 0) {
    activeLockCount = 0;
    return;
  }
  activeLockCount -= 1;
  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;

    html.style.overflow = prevHtmlOverflow;
    body.style.overflow = prevBodyOverflow;
    body.style.position = prevBodyPosition;
    body.style.top = prevBodyTop;
    body.style.left = prevBodyLeft;
    body.style.right = prevBodyRight;
    body.style.width = prevBodyWidth;
    body.style.overscrollBehaviorY = prevBodyOverscroll;

    window.scrollTo(0, savedScrollY);
  }
};

export const useBodyScrollLock = (locked: boolean) => {
  useEffect(() => {
    if (!locked) return;
    lockBackgroundScroll();
    return () => {
      unlockBackgroundScroll();
    };
  }, [locked]);
};
