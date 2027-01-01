"use client";
import { useState, useEffect, useRef } from "react";

export const useHeaderScroll = () => {
  const [scrolled, setScrolled] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastValueRef = useRef(false);

  useEffect(() => {
    const update = () => {
      const next = window.scrollY > 40;
      if (next !== lastValueRef.current) {
        lastValueRef.current = next;
        setScrolled(next);
      }
      rafRef.current = null;
    };

    const handleScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return scrolled;
};
