import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { widgetAdmin, widgetAction } from '../../shared/widgetTest.ts';
import { apk, digest } from '../../shared/widgetPackage.ts';

const send = (body, status) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export default async function(req) {
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(() => null);
    if (!widgetAdmin(user)) return send({ error: "Administrator sign-in required." }, user?.id ? 403 : 401);
    const input = await req.json().catch(() => null);
    const result = await widgetAction(user, input, client.asServiceRole.entities.VendorWidgetTestStop, { apk, digest });
    return send(result.body, result.status);
  } catch {
    return send({ error: "Couldn’t reach the widget test. Please try again." }, 500);
  }
}
