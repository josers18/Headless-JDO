import { createElement } from 'react';
import Script from 'next/script';

export function VisualResearch() {
  return <><Script src="/horizon-visuals.js" strategy="afterInteractive" />{createElement('horizon-visuals')}</>;
}
