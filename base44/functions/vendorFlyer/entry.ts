import { createClientFromRequest } from "npm:@base44/sdk@0.8.67";
import { vendorFlyer } from "../../shared/vendorFlyer.ts";

export default async function (req) {
  const reply = (data, status = 200) => Response.json(data, {
    status, headers: { "Cache-Control": "no-store" }
  });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(e => e.status === 401 ? null : Promise.reject(e));
    if (!user?.id) return reply({error:"Sign in to Yardit to continue."},401);
    const data = await req.json().catch(() => null);
    const result = await vendorFlyer(user, data, client.asServiceRole.entities);
    return reply(result.body, result.status);
  } catch {
    return reply({ error:"Yardit could not confirm that request. Check your dashboard or try again." },503);
  }
}
