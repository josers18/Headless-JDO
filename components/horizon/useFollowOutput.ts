"use client";
import { useEffect, useRef } from "react";

export function useFollowOutput(generating:boolean) {
  const ref=useRef<HTMLDivElement>(null);
  const following=useRef(true);
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const bottom=()=>{if(following.current)el.scrollTop=el.scrollHeight;};
    const track=()=>{if(el.clientHeight)following.current=el.scrollHeight-el.clientHeight-el.scrollTop<32;};
    const changes=new MutationObserver(bottom);
    changes.observe(el,{subtree:true,childList:true,characterData:true});
    const resize=new ResizeObserver(bottom);
    resize.observe(el);
    el.addEventListener("scroll",track,{passive:true});
    return ()=>{changes.disconnect();resize.disconnect();el.removeEventListener("scroll",track);};
  },[]);
  useEffect(()=>{
    if(generating && ref.current){following.current=true;ref.current.scrollTop=ref.current.scrollHeight;}
  },[generating]);
  return ref;
}
