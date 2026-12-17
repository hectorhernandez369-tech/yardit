import { canRunPushWorkflow } from '../../shared/phonePush.ts';
import { isCurrentAlertAdmin } from '../../shared/alertAccess.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';

function buildAccountNumber(target) {
  if (target?.listingNumber) return target.listingNumber;
  const st = (target?.state || 'XX').toUpperCase().slice(0, 2);
  const zp = String(target?.zip || target?.zip_code || '0000').slice(-4).padStart(4, '0');
  const idSuffix = String(target?.id || '00000').slice(-5).toLowerCase();
  return `${st}${zp}-${idSuffix}`;
}

function normalizeReportRecord(report) {
  if (!report) return null;
  return report.data ? { id: report.id, ...report.data } : report;
}

async function ensureCaseForReport(base44, rawReport) {
  const report = normalizeReportRecord(rawReport);
  const targetId = report?.location_id || report?.listingId || report?.listing_id;
  const targetType = report?.target_type === 'location' || report?.location_id ? 'location' : 'listing';

  if (!targetId) {
    return { created: false, skipped: 'missing_target_id' };
  }

  const existingCases = await base44.asServiceRole.entities.Case.filter({ listing_id: targetId });
  const activeCase = existingCases.find((item) => item.status !== 'closed');

  if (activeCase) {
    return { created: false, skipped: 'active_case_exists', caseId: activeCase.id, targetId, targetType };
  }

  const targets = targetType === 'location'
    ? await base44.asServiceRole.entities.Location.filter({ id: targetId })
    : await base44.asServiceRole.entities.Listing.filter({ id: targetId });
  const target = targets[0];

  if (!target) {
    return { created: false, skipped: 'target_not_found', targetId, targetType };
  }

  const reasonCode = String(report?.reason_code || '');
  const safetyFlag = reasonCode.startsWith('SAFETY_');

  const createdCase = await base44.asServiceRole.entities.Case.create({
    listing_id: targetId,
    target_type: targetType,
    account_number: buildAccountNumber(target),
    status: 'in_queue',
    case_priority: safetyFlag ? 'high' : 'medium',
    safety_flag: safetyFlag,
  });

  await base44.asServiceRole.entities.AdminInboxItem.create({
    recipient_role: 'admin',
    type: 'admin_report',
    category: 'reports',
    title: safetyFlag ? 'Safety report needs review' : 'New report needs review',
    message: `A report created case ${createdCase.account_number || createdCase.id}.`,
    priority: safetyFlag ? 'high' : 'normal',
    status: 'unread',
    related_entity_type: 'case',
    related_entity_id: createdCase.id,
    deep_link: `/AdminLite?section=case_management&openCaseId=${createdCase.id}`,
    metadata: { target_id: targetId, target_type: targetType, listing_id: targetId, report_id: report.id || '', safety_flag: safetyFlag },
  });

  return { created: true, caseId: createdCase.id, targetId, targetType };
}

async function queueSafetyAlerts(e, report) {
  if (report.resolved || !report.id || !report.reason_code?.startsWith('SAFETY_')) return;
  const critical = ['SAFETY_THREAT','SAFETY_WEAPONS'].includes(report.reason_code);
  const profiles = await e.AdminProfile.filter({is_active:true},'-created_date',500);
  for (const userId of new Set(profiles.map(p=>p.user_id))) {
    if (!await isCurrentAlertAdmin(e,userId)) continue;
    const notice = {
      type:'admin_safety_priority', title:critical ? 'Critical Yardit safety report' : 'High-priority Yardit safety report',
      message:'A new report needs review in the admin inbox.',
      related_entity_type:'report',related_entity_id:report.id,deep_link:'/AdminLite?section=astra',
    };
    const key = 'admin_safety_priority:' + report.id + ':' + userId;
    const [inbox] = await e.AdminInboxItem.filter({type:notice.type,related_entity_id:report.id,recipient_admin_id:userId},'-created_date',1);
    if (!inbox) await e.AdminInboxItem.create({
      ...notice, recipient_admin_id:userId,category:'reports',priority:critical ? 'critical':'high',status:'unread',
    });
    const [prior] = await e.Notification.filter({user_id:userId,dedupe_key:key},'-created_date',1);
    if (!prior) await e.Notification.create({
      ...notice, user_id:userId,userId,delivery_methods:['push','admin_inbox'],dedupe_key:key,read:false,is_read:false,
    });
  }
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const actor = await base44.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(base44,actor)) return Response.json({error:'Workflow access required'}, {status:actor ? 403 : 401});

    let payload = {};
    try {
      payload = await req.json();
    } catch {
      payload = {};
    }

    let reportsToProcess = [];

    const reportId = payload?.event?.entity_id || payload?.entity_id || payload?.data?.id;
    const newReport = (payload?.event?.type || payload?.event_type || 'create') === 'create' && typeof reportId === 'string';
    if (newReport) {
      const [report] = await base44.asServiceRole.entities.Report.filter({id:reportId},'-created_date',1);
      if (report) reportsToProcess = [report];
    } else {
      const reports = await base44.asServiceRole.entities.Report.list('-created_date', 100);
      const unresolvedReports = reports
        .map(normalizeReportRecord)
        .filter((report) => report && report.resolved !== true);

      const latestUnqueuedByTarget = new Map();
      unresolvedReports.forEach((report) => {
        const targetId = report?.location_id || report?.listingId || report?.listing_id;
        const targetType = report?.target_type === 'location' || report?.location_id ? 'location' : 'listing';
        const key = targetId ? `${targetType}:${targetId}` : '';
        if (key && !latestUnqueuedByTarget.has(key)) {
          latestUnqueuedByTarget.set(key, report);
        }
      });

      reportsToProcess = [...latestUnqueuedByTarget.values()];
    }

    const results = [];
    for (const report of reportsToProcess) {
      const result = await ensureCaseForReport(base44, report);
      results.push(result);
      // The administrative backlog scan never replays historical phone alerts.
      if (newReport && result.caseId) await queueSafetyAlerts(base44.asServiceRole.entities,report);
    }

    return Response.json({ success: true, processed: reportsToProcess.length, results });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});