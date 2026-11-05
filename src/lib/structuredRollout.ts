import * as cheerio from "cheerio";

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function hasPermanentClosureNotice(html:string):boolean{
  const $=cheerio.load(html);$('script,style,noscript').remove();
  const text=normalize($('body').text());
  return /\bpermanently closed\b|\bmade the (?:difficult )?decision to close this location\b|\bwe (?:are|have) permanently clos(?:ed|ing)\b/.test(text);
}

/** Location evidence from the restaurant's actual page, without depending on
 * one SEO format: a distinctive brand token, complete street and locality. */
export function visibleLocationProof(html:string,name:string,address?:string):string|undefined{
  if(!address||hasPermanentClosureNotice(html))return;
  const parts=address.split(',').map(x=>x.trim());if(parts.length<2||!/^\d+\s/.test(parts[0]))return;
  const canonical=(s:string)=>normalize(s).replace(/\b(?:street|avenue|boulevard|parkway|road|drive|lane|court|circle|north|south|east|west)\b/g,w=>({street:'st',avenue:'ave',boulevard:'blvd',parkway:'pkwy',road:'rd',drive:'dr',lane:'ln',court:'ct',circle:'cir',north:'n',south:'s',east:'e',west:'w'}[w]!));
  const $=cheerio.load(html);$('script,style,noscript,svg').remove();
  $('body *').each((_,el)=>{$(el).append(' ');});
  const text=canonical($('body').text()),title=normalize($('title').text());
  const names=normalize(name).split(' ').filter(t=>t.length>=4&&!/^(restaurant|kitchen|grill|cafe|coffee|maple|grove|food|american|italian|mexican|sushi|bar|cuisine|gourmet|pizza|pizzeria|chinese|korean|japanese|thai|indian|mediterranean|bakery|steakhouse)$/.test(t));
  if(!names.length||!names.some(t=>title.split(' ').includes(t)))return;
  const street=canonical(parts[0]).replace(/\b(?:suite|ste|unit)\s+\w+$/,'').trim(),city=canonical(parts[1]);
  const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const tokens=street.split(' '),direction=/^[nsew]$/.test(tokens.at(-1)??'')&&/^(?:st|ave|blvd|pkwy|rd|dr|ln|ct|cir)$/.test(tokens.at(-2)??'')?tokens.pop():undefined;
  const streetPattern=new RegExp(`(?:^| )${tokens.map(escape).join('\\s*')}${direction?`(?:\\s*${direction})?(?!\\s*[nsew]\\b)`:''}(?: |$)`);
  if(!streetPattern.test(text)||!text.includes(city))return;
  return `Visible official page identity: ${name}; ${parts[0]}; ${parts[1]}`;
}

/** Deliberately narrow automatic identity proof. A directory/multiple branches
 * is not proof that the menu applies to the requested location. */
export function structuredLocationProof(html: string, name: string, address?: string): string | undefined {
  if (!address||hasPermanentClosureNotice(html)) return;
  const $ = cheerio.load(html);
  const venues: any[] = [];
  function visit(value: any) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    const types = Array.isArray(value["@type"]) ? value["@type"] : [value["@type"]];
    if (types.some((t: string) => /^(Restaurant|CafeOrCoffeeShop|Bakery|BarOrPub|FoodEstablishment|FastFoodRestaurant)$/.test(t))) venues.push(value);
    Object.values(value).forEach(visit);
  }
  $('script[type="application/ld+json"]').each((_, el) => { try { visit(JSON.parse($(el).text())); } catch {} });
  const identities = new Map<string, any>();
  for (const venue of venues) identities.set(JSON.stringify([venue.name, venue.address]), venue);
  if (identities.size !== 1) return;
  const venue = [...identities.values()][0];
  if (typeof venue.name !== "string" || normalize(venue.name) !== normalize(name)) return;
  const street = venue.address?.streetAddress, city = venue.address?.addressLocality;
  if (typeof street !== "string" || typeof city !== "string" || !/\d/.test(street)) return;
  // Require a complete street and locality, not a matching city or brand alone.
  const target = ` ${normalize(address)} `;
  if (!target.includes(` ${normalize(street)} `) || !target.includes(` ${normalize(city)} `)) return;
  return `Single restaurant JSON-LD identity: ${venue.name}; ${street}; ${city}`;
}

export type RouteState = { at: string; status: string; hasPlatform?: boolean };
export function routeIsDue(state: RouteState | undefined, now = Date.now()): boolean {
  if (!state) return true;
  const days = state.status === "failed" || state.status === "blocked" ? 7 : state.hasPlatform ? 30 : 90;
  const age = now - Date.parse(state.at);
  return !Number.isFinite(age) || age >= days * 86400000;
}

export function automaticItemEligible(item: {confidence: number; method: string; evidenceUrl: string; item: {imageUrl?: string}}, provenUrls: Set<string>): boolean {
  return item.confidence >= 0.85 && Boolean(item.item.imageUrl) && provenUrls.has(item.evidenceUrl)
    && /schema_org|network_json|embedded_json|platform_/.test(item.method)
    && !item.method.includes("named_food_photo");
}
