import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { widgetAdmin, widgetAction } from '../../shared/widgetTest.ts';
import { businesses, deviceOwner, loginGrant } from '../../shared/widgetBusinesses.ts';
import { apk, digest } from '../../shared/widgetPackage.ts';

const send = (body, status) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export default async function(req) {
  try {
    const client = createClientFromRequest(req);
    const input = await req.json().catch(() => null);
    const secret = req.headers.get("X-Widget-Device");
    const entities = client.asServiceRole.entities;
    if (secret && !["options","start","pause","resume","end"].includes(input?.action)) return send({error:"Unavailable."},403);
    const user = secret ? await deviceOwner(secret,entities,Date.now()) : await client.auth.me().catch(() => null);
    if (!widgetAdmin(user)) return send({ error: "Administrator sign-in required.", connect:true }, user?.id ? 403 : 401);
    if(input?.action==="pair") return send({error:"Update Yardit Vendor to v0.4 and use your Yardit login."},400);
    if (input?.action==="authorize" || input?.action==="disconnect") {
      const devices=entities.VendorWidgetDevice;
      const grant=input.action==="authorize" ? await loginGrant(input.challenge) : null;
      if(input.action==="authorize" && (!grant || input.confirmed!==true))
        return send({error:"Start from the widget on your phone."},400);
      const previous=await devices.filter({tester:user.id});
      if(grant) await devices.create({tester:user.id,digest:grant.digest,expires:Date.now()+7*86400000});
      await Promise.all(previous.map(d=>devices.delete(d.id)));
      return send(grant ? {ok:true,salt:grant.salt} : {ok:true},200);
    }
    const options = input?.action==="options";
    const choices=options || (secret && input?.action==="start") ? await businesses(user,entities) : [];
    const selected=choices.find(b=>b.id===input?.businessId);
    if(secret && input.action==="start" && !selected) return send({error:"Select your business again."},403);
    const result = await widgetAction(user, options ? {action:"status"} : input, entities.VendorWidgetTestStop, {apk,digest},Date.now(),selected);
    if(options && result.status===200) return send({...result.body,businesses:choices},200);
    return send(result.body, result.status);
  } catch {
    return send({ error: "Couldn’t reach the widget test. Please try again." }, 500);
  }
}
