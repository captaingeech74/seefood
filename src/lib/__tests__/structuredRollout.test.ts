import {describe, it, expect} from "vitest";
import {automaticItemEligible, routeIsDue, structuredLocationProof,visibleLocationProof,hasPermanentClosureNotice} from "../structuredRollout";
import {isBlockedWebsiteResponse} from "../../crawler/websiteV3";

const venue = {"@type":"Restaurant",name:"Good Kitchen",address:{streetAddress:"123 Main Street",addressLocality:"Spokane"}};
const html = (v: unknown) => `<script type="application/ld+json">${JSON.stringify(v)}</script>`;
describe("city-independent structured rollout", () => {
  it('holds explicit permanent closures, not ordinary closed hours',()=>{
    expect(hasPermanentClosureNotice('<p>We have made the difficult decision to close this location.</p>')).toBe(true);
    expect(hasPermanentClosureNotice('<p>Closed Mondays. Open Tuesday through Sunday.</p>')).toBe(false);
    expect(structuredLocationProof(html(venue)+'<p>Permanently closed</p>','Good Kitchen','123 Main Street, Spokane, WA')).toBeUndefined();
  });
  it('accepts an equivalent visible street address but not just a brand or a city',()=>{
    const page='<title>Good Kitchen | Our Menu</title><body>123 Main Street, Maple Grove, MN</body>';
    expect(visibleLocationProof(page,'Good Kitchen','123 Main St, Maple Grove, MN')).toBeTruthy();
    expect(visibleLocationProof(page,'Other Kitchen','123 Main St, Maple Grove, MN')).toBeUndefined();
    expect(visibleLocationProof('<title>Red Robin Gourmet Burgers</title><body>123 Main Street, Maple Grove</body>','Gourmet Italia','123 Main Street, Maple Grove, MN')).toBeUndefined();
    expect(visibleLocationProof(page,'Good Kitchen','125 Main St, Maple Grove, MN')).toBeUndefined();
    expect(visibleLocationProof(page,'Good Kitchen','123 Main St, Rochester, NH')).toBeUndefined();
    expect(visibleLocationProof('<title>Good Kitchen</title><body>Maple Grove</body>','Good Kitchen','123 Main St, Maple Grove, MN')).toBeUndefined();
    expect(visibleLocationProof(page,'Good Kitchen','123 Main St N, Maple Grove, MN')).toBeTruthy();
    expect(visibleLocationProof(page.replace('Street,','Street South,'),'Good Kitchen','123 Main St N, Maple Grove, MN')).toBeUndefined();
  });
  it("retries access restrictions rather than mistaking them for empty menus", () => {
    expect(isBlockedWebsiteResponse(403,"Just a moment...")).toBe(true);
    expect(isBlockedWebsiteResponse(429,"")).toBe(true);
    expect(isBlockedWebsiteResponse(404,"not found")).toBe(false);
    expect(isBlockedWebsiteResponse(200,"our menu")).toBe(false);
  });
  it("requires restaurant name AND street AND city", () => {
    expect(structuredLocationProof(html(venue), "Good Kitchen", "123 Main Street, Spokane, WA")).toBeTruthy();
    expect(structuredLocationProof(html(venue), "Other Kitchen", "123 Main Street, Spokane, WA")).toBeUndefined();
    expect(structuredLocationProof(html(venue), "Good Kitchen", "125 Main Street, Spokane, WA")).toBeUndefined();
    expect(structuredLocationProof(html(venue), "Good Kitchen", "123 Main Street, Carlsbad, CA")).toBeUndefined();
    expect(structuredLocationProof(html(venue), "Good Kitchen")).toBeUndefined();
  });
  it("holds branch directories and ignores malformed metadata", () => {
    expect(structuredLocationProof(html([venue,{...venue,name:"Other Kitchen"}]),"Good Kitchen","123 Main Street Spokane")).toBeUndefined();
    expect(structuredLocationProof('<script type="application/ld+json">oops</script>',"Good Kitchen","123 Main Street Spokane")).toBeUndefined();
    expect(structuredLocationProof(html({"@graph":[venue,venue]}),"Good Kitchen","123 Main Street Spokane")).toBeTruthy();
  });
  it("new cities enter immediately; failures back off; successful platforms refresh monthly", () => {
    const now=Date.parse("2026-09-27T00:00:00Z");
    expect(routeIsDue(undefined,now)).toBe(true);
    expect(routeIsDue({at:"2026-09-20",status:"completed",hasPlatform:true},now)).toBe(false);
    expect(routeIsDue({at:"2026-08-20",status:"completed",hasPlatform:true},now)).toBe(true);
    expect(routeIsDue({at:"2026-08-20",status:"completed",hasPlatform:false},now)).toBe(false);
    expect(routeIsDue({at:"2026-09-20",status:"failed"},now)).toBe(true);
  });
  it("does not infer photo matches or transfer identity to a different page", () => {
    const item={confidence:0.9,method:"http:schema_org",evidenceUrl:"https://example.com/menu",item:{imageUrl:"https://example.com/food.jpg"}};
    const proven=new Set([item.evidenceUrl]);
    expect(automaticItemEligible(item,proven)).toBe(true);
    expect(automaticItemEligible({...item,method:"visible_menu"},proven)).toBe(false);
    expect(automaticItemEligible({...item,method:"http:schema_org+gallery:named_food_photo"},proven)).toBe(false);
    expect(automaticItemEligible({...item,evidenceUrl:"https://other.com/menu"},proven)).toBe(false);
    expect(automaticItemEligible({...item,item:{}},proven)).toBe(false);
  });
});
