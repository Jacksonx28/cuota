"use client";
import { useEffect, useRef } from "react";
import { gsap } from "gsap";

export function Reveal({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mm = gsap.matchMedia();
    let observer: IntersectionObserver | undefined;
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      observer = new IntersectionObserver(
        (entries) =>
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              gsap.fromTo(
                entry.target,
                { y: 28, opacity: 0.3 },
                {
                  y: 0,
                  opacity: 1,
                  duration: 0.75,
                  ease: "power3.out",
                  clearProps: "all",
                },
              );
              observer?.unobserve(entry.target);
            }
          }),
        { threshold: 0.08 },
      );
      const root = ref.current;
      const cards = root?.querySelectorAll<HTMLElement>(".feature-card, .step, .usecase-card, .outcome-options article");
      if (cards?.length) cards.forEach(card => observer?.observe(card));
      else if (root) observer.observe(root);
      const move = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        const card = (event.target as HTMLElement).closest<HTMLElement>(".feature-card, .step, .usecase-card");
        if (!card) return;
        const rect = card.getBoundingClientRect();
        gsap.to(card, { rotateY: ((event.clientX - rect.left) / rect.width - .5) * 4, rotateX: -((event.clientY - rect.top) / rect.height - .5) * 4, transformPerspective: 900, duration: .35, overwrite: "auto" });
      };
      const leave = (event: PointerEvent) => {
        const card = (event.target as HTMLElement).closest<HTMLElement>(".feature-card, .step, .usecase-card");
        if (card && !card.contains(event.relatedTarget as Node)) gsap.to(card, { rotateX: 0, rotateY: 0, duration: .5, overwrite: "auto" });
      };
      root?.addEventListener("pointermove", move);
      root?.addEventListener("pointerout", leave);
      return () => { observer?.disconnect(); root?.removeEventListener("pointermove", move); root?.removeEventListener("pointerout", leave); if (cards) gsap.killTweensOf(cards); };
    });
    return () => {
      observer?.disconnect();
      mm.revert();
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
