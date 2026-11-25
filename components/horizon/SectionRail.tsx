"use client";

import { useEffect, useRef, useState } from "react";
import { StudyGlyph, type StudyMark } from "./StudyGlyph";

type Section = {
  icon: StudyMark;
  id: string;
  label: string;
};

const SECTIONS: Section[] = [
  { icon: "brief", id: "brief", label: "Morning brief" },
  { icon: "pipeline", id: "pulse", label: "Portfolio pulse" },
  { icon: "signals", id: "signals", label: "Live signals" },
  { icon: "life", id: "life", label: "Life events" },
  { icon: "queue", id: "priority", label: "Priority queue" },
  { icon: "calendar", id: "arc", label: "Today's arc" },
  { icon: "write", id: "drafts", label: "Draft actions" },
  { icon: "activity", id: "activity", label: "Activity" },
];

export function SectionRail() {
  const [active, setActive] = useState<string>(SECTIONS[0]!.id);
  const pinned = useRef<string|null>(null);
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

    let frame=0;
    function update(){
      frame=0;
      if(pinned.current)return;
      let lastTop=-Infinity, stop=0, current="brief";
      const ordered=sections.map(el=>({el,top:(el.closest(".layout > *") ?? el).getBoundingClientRect().top+window.scrollY})).sort((a,b)=>a.top-b.top);
      for(const [i,{el,top}] of ordered.entries()){
        stop=i===0?0:Math.abs(top-lastTop)<8?stop+1:Math.max(stop+1,top-window.innerHeight*.32);
        if(window.scrollY>=stop)current=el.dataset.horizonSection!;
        lastTop=top;
      }
      setActive(current);
    }
    function queue(){if(!frame)frame=requestAnimationFrame(update);}
    function release(){pinned.current=null;queue();}
    update();
    window.addEventListener("scroll",queue,{passive:true});
    window.addEventListener("resize",queue);
    const inputs=["wheel","touchstart","keydown","pointerdown"];
    inputs.forEach(k=>window.addEventListener(k,release,{passive:true}));
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",queue);window.removeEventListener("resize",queue);inputs.forEach(k=>window.removeEventListener(k,release));};
  }, []);

  function jumpTo(id: string) {
    const el = document.querySelector<HTMLElement>(
      `[data-horizon-section="${id}"]`
    );
    if (!el) return;
    pinned.current=id;setActive(id);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return <nav className="section-rail" aria-label="Section navigation" hidden={overlayOpen}>
    {SECTIONS.map(({id, label, icon}) =>
      <button key={id} onClick={() => jumpTo(id)} aria-current={id === active ? "location" : undefined}>
        <StudyGlyph kind={icon}/>{label}
      </button>
    )}
  </nav>;
}
