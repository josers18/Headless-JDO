export function websitePalette(site:string): Promise<{colors:string[];stylesheets:number}>;
export function websiteLogo(site:string): Promise<Buffer|null>;
