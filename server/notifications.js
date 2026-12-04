// In-app Citizen Notifications + optional Webhook/SMTP delivery

export function ensureNotificationsArray(db) {
  if (!Array.isArray(db.notifications)) {
    db.notifications = [];
  }
  if (!Number.isFinite(db.nextNotificationSeq)) {
    db.nextNotificationSeq = 1;
  }
}

async function sendOptionalWebhook(notification) {
  const url = process.env.WEBHOOK_NOTIFY_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify(notification),
    });
  } catch {
    // Non-blocking
  }
}

export function notifyComplaintRecipients(
  db,
  { complaints = [], hotspotId = null, type = 'status', title, message, atIso }
) {
  ensureNotificationsArray(db);
  const seenRecipients = new Set();
  const timestamp = atIso || new Date().toISOString();

  for (const c of complaints) {
    if (!c) continue;
    const recipientKey = c.submittedByUserId || c.submittedByEmail;
    if (!recipientKey || seenRecipients.has(`${recipientKey}:${c.id}`)) continue;
    seenRecipients.add(`${recipientKey}:${c.id}`);

    const notif = {
      id: `NTF-${db.nextNotificationSeq++}`,
      userId: c.submittedByUserId || null,
      email: c.submittedByEmail || null,
      complaintId: c.id,
      hotspotId: hotspotId || c.hotspotId || null,
      type,
      title,
      message,
      read: false,
      channel: process.env.WEBHOOK_NOTIFY_URL ? 'in-app+webhook' : 'in-app',
      createdAt: timestamp,
    };

    db.notifications.unshift(notif);
    sendOptionalWebhook(notif);
  }

  // Keep notifications bounded cleanly
  if (db.notifications.length > 500) {
    db.notifications = db.notifications.slice(0, 500);
  }
}
