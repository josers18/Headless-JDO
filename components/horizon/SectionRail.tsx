"use client";

import { useEffect, useState } from "react";
import { Sunrise, ChartColumn, Activity, Leaf, ListChecks, CalendarDays, PencilLine, History } from "lucide-react";

type Section = {
  icon: typeof Sunrise;
  id: string;
  label: string;
};

const SECTIONS: Section[] = [
  { icon: Sunrise, id: "brief", label: "Morning brief" },
  { icon: ChartColumn, id: "pulse", label: "Portfolio pulse" },
  { icon: Activity, id: "signals", label: "Live signals" },
  { icon: Leaf, id: "life", label: "Recent life events" },
  { icon: ListChecks, id: "priority", label: "Priority queue" },
  { icon: CalendarDays, id: "arc", label: "Today's arc" },
  { icon: PencilLine, id: "drafts", label: "Draft actions" },
  { icon: History, id: "activity", label: "Activity" },
];

export function SectionRail() {
  const [active, setActive] = useState<string>(SECTIONS[0]!.id);
  const [overlayOpen, setOverlayOpen] = useState(false);

  // Hide the rail while any modal sheet is open. The sheets cover the
  // full viewport with a dimmed backdrop and would otherwise truncate
  // the rail's labels at the sheet's left edge. We watch the DOM for
  // [data-horizon-overlay] elements rather than thread close handlers
  // through every sheet mount-point.
  useEffect(() => {
    const update = () => {
      const present = document.querySelector("[data-horizon-overlay]");
      setOverlayOpen(Boolean(present));
    };
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const sections = SECTIONS.map((s) =>
      document.querySelector<HTMLElement>(
        `[data-horizon-section="${s.id}"]`
      )
    ).filter((el): el is HTMLElement => Boolean(el));
    if (sections.length === 0) return;

    // Observe each section. The "active" section is the one whose top
    // edge is closest to (and at or above) the viewport's vertical
    // mid-line. We track every intersection event and recompute on
    // each, since IO doesn't directly answer "which one is most
    // visible right now."
    const visibility = new Map<string, number>();

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = e.target.getAttribute("data-horizon-section");
          if (!id) continue;
          visibility.set(id, e.intersectionRatio);
        }
        // Pick the most-visible section currently intersecting. Ties
        // break to whichever appears first in SECTIONS (the page
        // order), which keeps short sections from "stealing" focus
        // when scrolling fast.
        let best: { id: string; ratio: number } | null = null;
        for (const s of SECTIONS) {
          const r = visibility.get(s.id) ?? 0;
          if (r <= 0) continue;
          if (!best || r > best.ratio) best = { id: s.id, ratio: r };
        }
        if (best) setActive(best.id);
      },
      {
        // Bias the "active" zone toward the upper-middle of the
        // viewport so the dot updates as soon as a new section enters
        // from below — feels more responsive than waiting until it's
        // centered.
        rootMargin: "-20% 0px -55% 0px",
        threshold: [0, 0.1, 0.25, 0.5, 0.75, 1],
      }
    );

    for (const el of sections) io.observe(el);
    return () => io.disconnect();
  }, []);

  function jumpTo(id: string) {
    const el = document.querySelector<HTMLElement>(
      `[data-horizon-section="${id}"]`
    );
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return <nav className="section-rail" aria-label="Section navigation" hidden={overlayOpen}>
    {SECTIONS.map(({id, label, icon: Icon}) =>
      <button key={id} onClick={() => jumpTo(id)} aria-current={id === active ? "location" : undefined}>
        <Icon className="glyph" size={16}/>{label}
      </button>
    )}
  </nav>;
}
