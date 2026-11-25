import { createElement } from 'react';
import Script from 'next/script';

export function VisualResearch({grouped=false}:{grouped?:boolean}={}) {
  return <><Script src="/horizon-visuals.js" strategy="afterInteractive" />{grouped ? ["assets","dashboards","datasets","models"].map(source=>createElement("horizon-visuals",{key:source,"asset-kind":source,"trace-module":"Analyze"})) : createElement("horizon-visuals")}</>;
}
