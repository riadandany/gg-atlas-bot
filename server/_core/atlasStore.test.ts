import { describe, expect, it, vi } from "vitest";
import { createAtlasStore, hashStoreCode, normalizeStoreCode, rpcPath, validateBio, validateEquip, validatePurchase, type StoreDeps } from "./atlasStore";

const identity = { userId: "11111111-1111-4111-8111-111111111111", discordId: "123456789012345678" };
function response(){ const out:any={statusCode:200,headers:{},status(n:number){this.statusCode=n;return this;},json(body:any){this.body=body;return this;},setHeader(k:string,v:string){this.headers[k]=v;}};return out; }
function request(body:any={}) { return {body, path:"/api/atlas/store",get:()=>"Bearer session"} as any; }
const botSecret="atlas-bot-test-secret-with-more-than-32-characters";
function deps(db:StoreDeps["db"]):StoreDeps{return{db,auth:((_q:any,_s:any,next:any)=>next()) as any,allow:()=>((_q:any,_s:any,next:any)=>next()) as any,dashboardUserAuth:vi.fn(async()=>identity),sameOrigin:()=>true,secret:()=>botSecret};}

describe("Atlas store validation",()=>{
 it("accepts only UUID products and bounded idempotency keys",()=>{
  expect(validatePurchase({product_id:"c5e5ec85-4444-4f81-a943-e143a252bc21",idempotency_key:"order-123456"})).toEqual({product_id:"c5e5ec85-4444-4f81-a943-e143a252bc21",idempotency_key:"order-123456"});
  expect(validatePurchase({product_id:"../wallet",idempotency_key:"abc"})).toBeNull();
  expect(validatePurchase({product_id:"c5e5ec85-4444-4f81-a943-e143a252bc21",idempotency_key:"x".repeat(129)})).toBeNull();
 });
 it("validates equip slots and allows explicit unequip",()=>{
  expect(validateEquip({product_id:null,slot:"avatar_frame"})).toEqual({product_id:null,slot:"avatar_frame"});
  expect(validateEquip({product_id:null,slot:"../admin"})).toBeNull();
 });
 it("supports empty profile bios but bounds their length",()=>{
  expect(validateBio({bio:"  hello  "})).toBe("hello");
  expect(validateBio({bio:" "})).toBe("");
  expect(validateBio({bio:"x".repeat(501)})).toBeNull();
 });
 it("normalizes cosmetic codes and hashes normalized values only",()=>{
  expect(normalizeStoreCode("atlas-abcd-1234-efgh")).toBe("ATLASABCD1234EFGH");
  expect(normalizeStoreCode("***")).toBeNull();
  expect(hashStoreCode("ABCD1234")).toMatch(/^[a-f0-9]{64}$/);
  expect(hashStoreCode("ABCD1234")).toBe(hashStoreCode("ABCD1234"));
 });
 it("maps only allowlisted RPC names",()=>{
  expect(rpcPath("atlas_store_purchase")).toBe("rpc/atlas_store_purchase");
  expect(()=>rpcPath("atlas_store_unknown")).toThrow("Unknown store RPC");
 });
});

describe("Atlas store RPC mapping",()=>{
 it("maps purchase payload into trusted RPC args and propagates result",async()=>{
  const db=vi.fn(async(path:string,init?:RequestInit)=>{
   expect(path).toBe("rpc/atlas_store_purchase");
   expect(init?.method).toBe("POST");
   return {balance:25,owned:true};
  });
	 const route=createAtlasStore(deps(db)).purchase;
	 const res=response();
	 await route(request({product_id:"c5e5ec85-4444-4f81-a943-e143a252bc21",idempotency_key:"order-123456"}),res);
	 expect(db).toHaveBeenCalledWith("rpc/atlas_store_purchase",expect.objectContaining({method:"POST",body:JSON.stringify({p_discord_id:identity.discordId,p_product_id:"c5e5ec85-4444-4f81-a943-e143a252bc21",p_idempotency_key:"order-123456",p_user_id:identity.userId})}));
	 expect(res.body).toEqual({balance:25,owned:true});
	});
	 it("returns a validation error without reaching RPC",async()=>{
  const db=vi.fn(); const res=response();
  await createAtlasStore(deps(db)).purchase(request({product_id:"bad",idempotency_key:"short"}),res);
  expect(res.statusCode).toBe(400); expect(res.body.code).toBe("invalid_input"); expect(db).not.toHaveBeenCalled();
 });
 it("hashes code before RPC and includes registered Supabase user_id",async()=>{
  const db=vi.fn(async()=>({type:"credits",credits_balance:12})); const res=response();
  await createAtlasStore(deps(db)).redeem(request({code:"ATLAS-ABCD-1234-EFGH"}),res);
  expect(db).toHaveBeenCalledWith("rpc/atlas_store_redeem",expect.objectContaining({body:JSON.stringify({p_code_hash:hashStoreCode("ATLASABCD1234EFGH"),p_user_id:identity.userId,p_discord_id:identity.discordId})}));
  expect(res.body).toEqual({type:"credits",credits_balance:12});
 });
 it("reads a bot profile using query discord_id and returns the central wallet shape",async()=>{
  const db=vi.fn(async(path:string)=>path.startsWith("atlas_store_wallets?")?[{balance:75}]:[]);
  const req={method:"GET",query:{discord_id:identity.discordId},get:(name:string)=>name.toLowerCase()==="authorization"?`Bearer ${botSecret}`:undefined} as any;
  const res=response(); await createAtlasStore(deps(db)).botProfile(req,res);
  expect(db).toHaveBeenCalledWith(`atlas_store_wallets?discord_id=eq.${identity.discordId}&select=balance&limit=1`);
  expect(res.body).toMatchObject({discord_id:identity.discordId,credits:75,wallet:{balance:75}});
 });
 it("rejects unauthenticated bot reads before touching database",async()=>{
  const db=vi.fn(); const req={method:"GET",query:{discord_id:identity.discordId},get:()=>""} as any; const res=response();
  await createAtlasStore(deps(db)).botProfile(req,res);
  expect(res.statusCode).toBe(401); expect(db).not.toHaveBeenCalled();
 });
 it("turns an atomic earn cooldown result into a safe 409 response",async()=>{
  const db=vi.fn(async()=>({success:false,claimed:false,remaining_seconds:41}));
  const req={method:"POST",body:{discord_id:identity.discordId,kind:"work",request_id:"123456789012345678"},get:(name:string)=>name.toLowerCase()==="authorization"?`Bearer ${botSecret}`:undefined} as any;
  const res=response(); await createAtlasStore(deps(db)).botEarn(req,res);
  expect(db).toHaveBeenCalledWith("rpc/atlas_store_earn",expect.objectContaining({body:JSON.stringify({p_discord_id:identity.discordId,p_reason:"work",p_idempotency_key:`bot:${identity.discordId}:work:123456789012345678`})}));
  expect(res.statusCode).toBe(409); expect(res.body).toMatchObject({code:"reward_cooldown",retry_after_seconds:41});
 });

 it("does not expose products assigned to hidden categories",async()=>{
  const db=vi.fn(async(path:string)=>path.startsWith("atlas_store_categories?")
   ?[{id:"visible",name:"عام"}]
   :[{id:"a",category_id:"visible"},{id:"b",category_id:"hidden"},{id:"c",category_id:null}]);
  const res=response(); await createAtlasStore(deps(db)).catalog(request(),res);
  expect(res.body.categories).toHaveLength(1);
  expect(res.body.products.map((p:any)=>p.id)).toEqual(["a","c"]);
 });

 it("rejects malformed product metadata and kind instead of silently replacing them",async()=>{
  const db=vi.fn();
  for (const body of [
   {name:"منتج",slug:"product",price_credits:10,metadata:"not-an-object"},
   {name:"منتج",slug:"product",price_credits:10,metadata:{x:"x".repeat(5001)}},
   {name:"منتج",slug:"product",price_credits:10,kind:"anything-else"},
  ]) {
   const res=response();
   await createAtlasStore(deps(db)).adminProductCreate(request(body),res);
   expect(res.statusCode).toBe(400);
   expect(res.body.code).toBe("invalid_input");
  }
  expect(db).not.toHaveBeenCalled();
 });
});
