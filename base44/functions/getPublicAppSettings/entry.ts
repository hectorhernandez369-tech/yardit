import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { isInvited } from '../../shared/vendorAccess.ts';

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const rows = await base44.asServiceRole.entities.AppSetting.list();
    const list = rows.find(row => row.key === 'vendor_beta_allowlist');
    const settings = rows.filter(row => !['vendor_beta_allowlist', 'vendor_beta_access'].includes(row.key))
      .map(({ key, value }) => ({ key, value }));
    if (list) {
      const user = await base44.auth.me().catch(() => null);
      if (isInvited(user, list.value)) settings.push({ key: 'vendor_beta_access', value: 'true' });
    }
    const testData = req.headers?.get("X-Data-Env") === "dev";
    return Response.json({ settings, testData }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Settings unavailable.' }, { status: 500 });
  }
}
