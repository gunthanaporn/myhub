'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

interface ScrollStripProps {
  children: React.ReactNode;
  as?: 'div' | 'nav';
  ariaLabel?: string;
  role?: string;
  className?: string;
  innerClassName?: string;
  fadeSizePx?: number;
}

/**
 * Horizontal scroll container that hides native scrollbars while applying dynamic
 * CSS mask-image edge fades whenever content overflows left or right.
 * Works seamlessly over any surface color in both light and dark themes.
 */
export function ScrollStrip({
  children,
  as = 'div',
  ariaLabel,
  role,
  className = '',
  innerClassName = 'flex items-center gap-1.5',
  fadeSizePx = 28,
}: ScrollStripProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const updateEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setEdges((prev) =>
        prev.left || prev.right ? { left: false, right: false } : prev
      );
      return;
    }
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft < maxScroll - 4;
    setEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const frameId = window.requestAnimationFrame(updateEdges);
    el.addEventListener('scroll', updateEdges, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateEdges);
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }
    window.addEventListener('resize', updateEdges);

    return () => {
      window.cancelAnimationFrame(frameId);
      el.removeEventListener('scroll', updateEdges);
      window.removeEventListener('resize', updateEdges);
      ro?.disconnect();
    };
  }, [updateEdges]);

  const maskValue =
    edges.left && edges.right
      ? `linear-gradient(to right, transparent 0%, black ${fadeSizePx}px, black calc(100% - ${fadeSizePx}px), transparent 100%)`
      : edges.left
        ? `linear-gradient(to right, transparent 0%, black ${fadeSizePx}px, black 100%)`
        : edges.right
          ? `linear-gradient(to right, black 0%, black calc(100% - ${fadeSizePx}px), transparent 100%)`
          : undefined;

  const maskStyle: React.CSSProperties | undefined = maskValue
    ? {
        maskImage: maskValue,
        WebkitMaskImage: maskValue,
      }
    : undefined;

  const Wrapper = as;

  return (
    <Wrapper
      role={role}
      aria-label={ariaLabel}
      className={`relative min-w-0 ${className}`}
    >
      <div
        ref={scrollRef}
        style={maskStyle}
        className={`no-scrollbar overflow-x-auto ${innerClassName}`}
      >
        {children}
      </div>
    </Wrapper>
  );
}
